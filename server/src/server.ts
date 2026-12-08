import { McpServer } from '@contextvm/mcp-sdk/server/mcp.js';
import { z } from 'zod';
import { Auth } from './auth';
import { log } from './log';
import release from '../../deno.json' with { type: 'json' };
import { MAX_BATCH, MAX_BYTES, type KvStore } from './store';

const hex = /^[0-9a-f]{64}$/;
const event = z.object({
  id: z.string().regex(hex), pubkey: z.string().regex(hex), created_at: z.number().int(), kind: z.number().int(),
  tags: z.array(z.array(z.string())).max(20), content: z.string().max(1000), sig: z.string().regex(/^[0-9a-f]{128}$/),
});
const name = z.string().min(1).max(255).refine(s => s.isWellFormed() && !s.includes('\0'), 'invalid name');
const keys = z.array(name).min(1).max(MAX_BATCH);
const json = z.json();
const entry = z.object({ key: name, value: json });
const bools = z.object({ results: z.array(z.boolean()) });

export function createServer(auth: Auth, store: KvStore) {
  const server = new McpServer({ name: 'cvm-kv', version: release.version });
  function register<S extends z.ZodRawShape>(
    tool: string, description: string, inputSchema: S, outputSchema: z.ZodObject | undefined,
    run: (args: z.infer<z.ZodObject<S>>, session: string) => object | Promise<object>,
  ) {
    const handler = async (args: z.infer<z.ZodObject<S>>, extra: { _meta?: Record<string, unknown> }) => {
      const started = performance.now();
      let outcome = 'failed';
      try {
        const session = extra._meta?.clientPubkey;
        if (typeof session !== 'string' || !hex.test(session)) throw Error('authenticated transport required');
        if (Buffer.byteLength(JSON.stringify(args)) > MAX_BYTES) throw Error('request too large');
        const result = await run(args, session);
        if (Buffer.byteLength(JSON.stringify(result)) > MAX_BYTES) throw Error('response too large; request fewer keys');
        outcome = 'ok';
        return { structuredContent: result, content: [{ type: 'text', text: JSON.stringify(result) }] };
      } catch (error) {
        return { isError: true, content: [{ type: 'text', text: error instanceof Error ? error.message : 'request failed' }] };
      } finally {
        log(`${tool} ${outcome} (${Math.round(performance.now() - started)} ms)`);
      }
    };
    server.registerTool(tool, { description, inputSchema, outputSchema }, handler as never);
  }
  function scope(session: string, namespace: string) { return JSON.stringify([auth.user(session), namespace]); }
  register('auth_challenge', 'Issue a session-bound login challenge.', {}, undefined, (_, s) => auth.challenge(s));
  register('login', 'Bind this session to an allowed user.', {
    pubkey: z.string().regex(/^[0-9a-fA-F]{64}$/), proof: event.optional(), token: z.string().regex(hex).optional(),
  }, undefined, (args, s) => auth.login(s, args));
  register('logout', 'Revoke the login token for this session.', {}, undefined, (_, s) => auth.logout(s));
  register('set_many', 'Atomically upsert entries; ttlMs is relative (zero or absent means persistent).',
    { namespace: name, entries: z.array(entry.extend({
      ttlMs: z.int().nonnegative().optional(), expiresAt: z.int().nonnegative().optional(),
    })).min(1).max(MAX_BATCH) },
    z.object({}), (a, s) => store.setMany(scope(s, a.namespace), a.entries));
  register('get_many', 'Read keys in request order.', { namespace: name, keys },
    z.object({ results: z.array(z.discriminatedUnion('found', [
      z.object({ found: z.literal(false) }), z.object({ found: z.literal(true), value: json }),
    ])) }), (a, s) => store.getMany(scope(s, a.namespace), a.keys));
  register('has_many', 'Check live keys in request order.', { namespace: name, keys }, bools,
    (a, s) => store.hasMany(scope(s, a.namespace), a.keys));
  register('delete_many', 'Atomically delete keys; report which were live in request order.', { namespace: name, keys }, bools,
    (a, s) => store.deleteMany(scope(s, a.namespace), a.keys));
  register('clear', 'Clear only this namespace.', { namespace: name }, z.object({}), (a, s) => store.clear(scope(s, a.namespace)));
  register('scan', 'Read live entries in UTF-8 byte order. Resume until nextCursor is null.',
    { namespace: name, cursor: z.string().max(2048).optional(), limit: z.int().min(1).max(500).optional() },
    z.object({ entries: z.array(entry), nextCursor: z.string().nullable() }),
    (a, s) => store.scan(scope(s, a.namespace), a.limit ?? 100, a.cursor));
  return server;
}
