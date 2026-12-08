import { Database } from 'bun:sqlite';
import { mkdirSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { bytesToHex, hexToBytes } from 'nostr-tools/utils';
import { nprofileEncode } from 'nostr-tools/nip19';
import { normalizeToPubkey } from 'applesauce-core/helpers/pointers';
import { EncryptionMode } from '@contextvm/sdk/core';
import { ApplesauceRelayPool } from '@contextvm/sdk/relay';
import { PrivateKeySigner } from '@contextvm/sdk/signer';
import { NostrServerTransport, withCommonToolSchemas } from '@contextvm/sdk/transport';
import { Auth } from './src/auth';
import { AUTH_HASHES, KV_HASHES } from '@cvm-kv/spec';
import { createServer } from './src/server';
import { SqlStore } from './src/store';
import { log } from './src/log';

export function parseAllowedPubkeys(value = ''): Set<string> {
  const allowed = new Set<string>();
  for (const entry of value.split(',')) {
    const key = entry.trim();
    if (!key) continue;
    // normalizeToPubkey also accepts secret keys and pointers; this list is for public keys only.
    const pubkey = /^(?:[0-9a-f]{64}|npub1[a-z0-9]{58})$/i.test(key) ? normalizeToPubkey(key) : null;
    if (!pubkey) throw Error('ALLOW_PUBKEYS must contain hex or npub public keys');
    allowed.add(pubkey);
  }
  return allowed;
}

export async function start(env = process.env) {
  const dir = env.DATA_DIR ?? '.data';
  const relays = (env.RELAYS ?? '').split(',').map(s => s.trim());
  if (!relays.every(relay => /^wss?:\/\//i.test(relay) && URL.canParse(relay))) {
    throw Error('RELAYS must contain a comma-separated list of ws:// or wss:// relay URLs');
  }
  const allowed = parseAllowedPubkeys(env.ALLOW_PUBKEYS);
  const announce = env.ANNOUNCE === '1';
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, 'server.key');
  if (!existsSync(path)) writeFileSync(path, bytesToHex(generateSecretKey()), { mode: 0o600, flag: 'wx' });
  const secret = (await Bun.file(path).text()).trim();
  const pubkey = getPublicKey(hexToBytes(secret));
  if (env.DATABASE_URL && !/^postgres(?:ql)?:\/\//.test(env.DATABASE_URL)) throw Error('DATABASE_URL must be a PostgreSQL URL');
  log(`Opening ${env.DATABASE_URL ? 'PostgreSQL' : 'SQLite'} KV store; ${allowed.size} allowed public keys`);
  const store = env.DATABASE_URL
    ? await SqlStore.postgres(env.DATABASE_URL, secret)
    : await SqlStore.sqlite(join(dir, 'kv.sqlite'), secret);
  const db = new Database(join(dir, 'auth.sqlite'), { create: true });
  db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL');
  const server = createServer(new Auth(db, pubkey, allowed), store);
  const pool = new ApplesauceRelayPool(relays);
  const metadata = { name: 'cvm-kv', about: 'ContextVM key-value store' };
  const transport = new NostrServerTransport({
    signer: new PrivateKeySigner(secret), relayHandler: pool, encryptionMode: EncryptionMode.REQUIRED,
    injectClientPubkey: true, isAnnouncedServer: announce, publishRelayList: announce, relayListUrls: relays,
    bootstrapRelayUrls: [], serverInfo: metadata, ...(announce ? { profileMetadata: metadata } : {}),
  });
  withCommonToolSchemas(transport, {
    tools: Object.keys({ ...KV_HASHES, ...AUTH_HASHES }).map(name => ({ name })), categories: ['kv'],
  });
  async function close() {
    log('Stopping server');
    try { await server.close(); } finally {
      try { await pool.disconnect(); } finally { db.close(); await store.close(); }
    }
    log('Server stopped');
  }
  log(`Connecting to ${relays.length} configured relay(s)`);
  try { await server.connect(transport); } catch (error) {
    log('Transport startup failed');
    await close();
    throw error;
  }
  log(`Transport initialized (discovery ${announce ? 'enabled' : 'disabled'}); relay reachability not verified`);
  return { pubkey, address: nprofileEncode({ pubkey, relays }), close };
}

if (import.meta.main) {
  const server = await start();
  log(`Server address: ${server.address}`);
  const stop = () => { void server.close().then(() => process.exit(0)); };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}
