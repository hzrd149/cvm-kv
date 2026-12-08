import { Client } from '@contextvm/mcp-sdk/client';
import { computeCommonSchemaHash, EncryptionMode, type NostrSigner } from '@contextvm/sdk/core';
import { ApplesauceRelayPool } from '@contextvm/sdk/relay';
import { NostrClientTransport } from '@contextvm/sdk/transport';
import { SimplePool } from 'nostr-tools/pool';
import { AUTH_HASHES, KV_HASHES } from '../../spec/protocol.ts';
import type { KvCall } from './index.ts';
import release from '../../deno.json' with { type: 'json' };

/** The server rejected a saved login token. Retry login without it to request a fresh proof. */
export class InvalidTokenError extends Error {
  constructor() {
    super('invalid token');
    this.name = 'InvalidTokenError';
  }
}

export interface KvConnection {
  call: KvCall;
  login(user: Pick<NostrSigner, 'getPublicKey' | 'signEvent'>, token?: string): Promise<{ pubkey: string; token: string }>;
  logout(): Promise<unknown>;
  close(): Promise<void>;
}

/** Announcement matches are candidates. connect() verifies the actual live schemas. */
export async function discover(relays: string[]): Promise<string[]> {
  const pool = new SimplePool();
  try {
    const events = await pool.querySync(relays, { kinds: [11317], '#i': Object.values(KV_HASHES), limit: 256 }, { maxWait: 5000 });
    const newest = events.sort((a, b) => b.created_at - a.created_at || a.id.localeCompare(b.id));
    const seen = new Set<string>();
    return newest.filter(event => {
      if (seen.has(event.pubkey)) return false;
      seen.add(event.pubkey);
      return Object.entries(KV_HASHES).every(([name, hash]) =>
        event.tags.some(([tag, value, tool]) => tag === 'i' && value === hash && tool === name));
    }).map(event => event.pubkey);
  } finally { pool.close(relays); }
}

export async function connect(pubkey: string, relays: string[], session: NostrSigner): Promise<KvConnection> {
  if (pubkey.startsWith('nprofile1')) throw Error('Decode the server nprofile and pass its hex pubkey and relay hints to connect');
  const pool = new ApplesauceRelayPool(relays);
  const client = new Client({ name: 'cvm-kv-client', version: release.version });
  const close = async () => { try { await client.close(); } finally { await pool.disconnect(); } };
  try {
    await client.connect(new NostrClientTransport({
      serverPubkey: pubkey, relayHandler: pool, signer: session, encryptionMode: EncryptionMode.REQUIRED,
    }));
    const { tools } = await client.listTools();
    for (const [name, hash] of Object.entries({ ...KV_HASHES, ...AUTH_HASHES })) {
      const tool = tools.find(t => t.name === name);
      if (!tool || computeCommonSchemaHash(tool) !== hash) throw Error(`incompatible schema: ${name}`);
    }
  } catch (error) { await close(); throw error; }
  async function call<T>(name: string, args: Record<string, unknown>): Promise<T> {
    const result = await client.callTool({ name, arguments: args });
    if (result.isError || !result.structuredContent) {
      const content = result.content;
      const message = Array.isArray(content) && content[0]?.type === 'text' ? content[0].text : `${name} failed`;
      if (result.isError && name === 'login' && args.token !== undefined && message === 'invalid token') {
        throw new InvalidTokenError();
      }
      throw Error(message);
    }
    return result.structuredContent as T;
  }
  async function login(user: Pick<NostrSigner, 'getPublicKey' | 'signEvent'>, token?: string) {
    const userKey = await user.getPublicKey();
    const sessionKey = await session.getPublicKey();
    const args: Record<string, unknown> = { pubkey: userKey };
    if (token !== undefined) args.token = token;
    else if (sessionKey !== userKey) {
      const c = await call<{ server: string; session: string; challenge: string; kind: number }>('auth_challenge', {});
      if (c.server !== pubkey || c.session !== sessionKey || c.kind !== 21316 || !/^[0-9a-f]{64}$/.test(c.challenge))
        throw Error('invalid login challenge');
      args.proof = await user.signEvent({ kind: c.kind, content: '', created_at: Math.floor(Date.now() / 1000),
        tags: [['p', pubkey], ['session', sessionKey], ['challenge', c.challenge]] });
    }
    return call<{ pubkey: string; token: string }>('login', args);
  }
  return { call, login, logout: () => call('logout', {}), close };
}
