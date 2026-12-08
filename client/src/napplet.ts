/**
 * Napplet adapter: a cvm-kv connection through the napplet shell. NAP-CVM
 * carries the tool calls over the shell's own encrypted session, NAP-OUTBOX
 * has the shell sign the login proof, and NAP-IDENTITY names the user. The
 * types here are structural: pass the `@napplet/sdk` domain objects. This
 * entry never imports them, nor a relay or transport library, so a napplet
 * bundle carries only the schema hash function besides this file.
 *
 * @example
 * ```ts
 * import { cvm, identity, outbox } from '@napplet/sdk';
 * import { createKv } from '@hzrd149/cvm-kv';
 * import { nappletConnect } from '@hzrd149/cvm-kv/napplet';
 *
 * const connection = await nappletConnect({ cvm, identity, outbox }, { pubkey, relays });
 * const { token } = await connection.login(); // the shell asks the user to sign
 * const prefs = createKv(connection.call, 'preferences');
 * ```
 *
 * @module
 */
import { computeCommonSchemaHash } from '@contextvm/sdk/core/utils/common-schema';
import { AUTH_HASHES, KV_HASHES } from '../../spec/protocol.ts';
import { InvalidTokenError, type KvCall } from './index.ts';

/** A ContextVM server as NAP-CVM addresses it: hex pubkey plus relay hints. */
export interface NappletServer {
  pubkey: string;
  relays?: string[];
}

/** A tool definition from `tools/list`. */
export interface NappletTool {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
}

/** An MCP `tools/call` result as the shell returns it. */
export interface NappletToolResult {
  isError?: boolean;
  structuredContent?: unknown;
  content?: unknown[];
}

/** Options NAP-CVM accepts on each request. */
export interface NappletCvmOptions {
  timeoutMs?: number;
  initialize?: boolean;
  payment?: 'deny' | 'prompt' | 'allow';
}

/** The part of NAP-CVM (`cvm` from `@napplet/sdk`) the adapter uses. */
export interface NappletCvm {
  listTools(server: NappletServer, options?: NappletCvmOptions): Promise<NappletTool[]>;
  callTool(server: NappletServer, name: string, args?: Record<string, unknown>, options?: NappletCvmOptions): Promise<NappletToolResult>;
  close?(server: NappletServer): Promise<void>;
}

/** The part of NAP-IDENTITY (`identity`) the adapter uses. */
export interface NappletIdentity {
  /** The signed-in user's hex pubkey, or `""` when signed out. */
  getPublicKey(): Promise<string>;
}

export interface NappletEventTemplate {
  kind: number;
  content: string;
  tags: string[][];
  created_at: number;
}
export interface NappletSignedEvent extends NappletEventTemplate {
  id: string;
  pubkey: string;
  sig: string;
}

/** The part of NAP-OUTBOX (`outbox`) the adapter uses to have the shell sign. */
export interface NappletOutbox {
  publish(
    template: NappletEventTemplate,
    options?: { relays?: string[]; toOutbox?: boolean },
  ): Promise<{ ok: boolean; event?: NappletSignedEvent; error?: string }>;
}

/** One pinned tool compared with the live schema; `actual` is null when the server lacks the tool. */
export interface SchemaCheck {
  name: string;
  group: 'kv' | 'auth';
  expected: string;
  actual: string | null;
  ok: boolean;
}

/** The live schemas differ from the v1 manifest. `checks` lists every pinned tool. */
export class IncompatibleSchemaError extends Error {
  constructor(readonly checks: SchemaCheck[]) {
    super(`incompatible schema: ${checks.filter(c => !c.ok).map(c => c.name).join(', ')}`);
    this.name = 'IncompatibleSchemaError';
  }
}

/** Compare live tool definitions with every tool the v1 manifest pins. */
export function checkSchemas(tools: readonly NappletTool[]): SchemaCheck[] {
  const pinned = [
    ...Object.entries(KV_HASHES).map(([name, hash]) => ({ name, hash, group: 'kv' as const })),
    ...Object.entries(AUTH_HASHES).map(([name, hash]) => ({ name, hash, group: 'auth' as const })),
  ];
  return pinned.map(({ name, hash, group }) => {
    const tool = tools.find(t => t.name === name);
    const actual = tool ? computeCommonSchemaHash(tool as Parameters<typeof computeCommonSchemaHash>[0]) : null;
    return { name, group, expected: hash, actual, ok: actual === hash };
  });
}

export interface NappletKvConnection {
  readonly server: NappletServer;
  /** The user this connection was opened for; every call checks the shell still has them signed in. */
  readonly user: string;
  /** The live `tools/list` result and its comparison with the manifest. */
  readonly tools: NappletTool[];
  readonly schemas: SchemaCheck[];
  /** Structured content of a successful call; rejects with the server's message otherwise. */
  call: KvCall;
  /** The unmodified tool result, errors included, for inspection. */
  raw(name: string, args: Record<string, unknown>, options?: { timeoutMs?: number }): Promise<NappletToolResult>;
  /**
   * Bind the shell's session to the user. With a token, resume (rejects with
   * `InvalidTokenError` if the server no longer accepts it); without one, the
   * shell signs a fresh challenge proof and publishes it only to the server's relays.
   */
  login(token?: string): Promise<{ pubkey: string; token: string }>;
  /** Revoke the token and every session bound through it. */
  logout(): Promise<unknown>;
  /** Ask the shell to drop its session state for this server. */
  close(): Promise<void>;
}

export interface NappletConnectOptions {
  /** Throw `IncompatibleSchemaError` when a live schema differs from the manifest (default true). */
  verify?: boolean;
  /** Per call, in milliseconds; 20 s by default. */
  timeoutMs?: number;
}

const HEX = /^[0-9a-f]{64}$/;
const PROOF_KIND = 21316;

function failure(name: string, result: NappletToolResult) {
  const first = Array.isArray(result.content) ? result.content[0] as { type?: string; text?: unknown } | undefined : undefined;
  return first?.type === 'text' && typeof first.text === 'string' ? first.text : `${name} failed`;
}

/**
 * Open a cvm-kv connection through the shell: list the server's tools and,
 * unless `verify` is false, check them against the pinned v1 schema hashes.
 * Payments are always denied.
 */
export async function nappletConnect(
  { cvm, identity, outbox }: { cvm: NappletCvm; identity: NappletIdentity; outbox: NappletOutbox },
  server: NappletServer,
  { verify = true, timeoutMs = 20_000 }: NappletConnectOptions = {},
): Promise<NappletKvConnection> {
  if (!HEX.test(server.pubkey)) throw Error('Server pubkey must be 64 lowercase hex characters');
  const user = await identity.getPublicKey();
  if (!user) throw Error('Sign in to the shell first');
  const tools = await cvm.listTools(server, { initialize: true, payment: 'deny', timeoutMs });
  const schemas = checkSchemas(tools);
  if (verify && schemas.some(s => !s.ok)) throw new IncompatibleSchemaError(schemas);

  async function raw(name: string, args: Record<string, unknown>, options: { timeoutMs?: number } = {}) {
    if ((await identity.getPublicKey()) !== user) throw Error('Shell identity changed; reconnect');
    return cvm.callTool(server, name, args, { payment: 'deny', timeoutMs: options.timeoutMs ?? timeoutMs });
  }
  async function call<T>(name: string, args: Record<string, unknown>): Promise<T> {
    const result = await raw(name, args);
    if (result.isError || result.structuredContent === undefined) {
      const message = failure(name, result);
      if (result.isError && name === 'login' && args.token !== undefined && message === 'invalid token')
        throw new InvalidTokenError();
      throw Error(message);
    }
    return result.structuredContent as T;
  }
  async function login(token?: string) {
    if (token !== undefined) return call<{ pubkey: string; token: string }>('login', { pubkey: user, token });
    const c = await call<{ server: string; session: string; challenge: string; kind: number }>('auth_challenge', {});
    // The shell owns the session key, so `session` can only be checked for shape.
    if (c.server !== server.pubkey || !HEX.test(c.session) || c.kind !== PROOF_KIND || !HEX.test(c.challenge))
      throw Error('invalid login challenge');
    if (!server.relays?.length) throw Error('The server address has no relays to send the login proof to');
    const tags = [['p', server.pubkey], ['session', c.session], ['challenge', c.challenge]];
    const signed = await outbox.publish(
      { kind: c.kind, content: '', created_at: Math.floor(Date.now() / 1000), tags },
      // Kind 21316 is ephemeral; send it to the server's relays, never the user's outbox.
      { relays: server.relays, toOutbox: false },
    );
    const proof = signed.event;
    if (!proof) throw Error(signed.error ? `The shell did not sign: ${signed.error}` : 'The shell did not sign');
    const kept = tags.every(([k, v]) => proof.tags.some(t => t[0] === k && t[1] === v));
    if (proof.pubkey !== user || proof.kind !== c.kind || !kept) throw Error('The shell signed a different event');
    return call<{ pubkey: string; token: string }>('login', { pubkey: user, proof });
  }
  return {
    server, user, tools, schemas, call, raw, login,
    logout: () => call('logout', {}),
    close: async () => { await cvm.close?.(server); },
  };
}
