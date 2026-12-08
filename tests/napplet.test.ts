import { Database } from 'bun:sqlite';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { Client } from '@contextvm/mcp-sdk/client';
import { InMemoryTransport } from '@contextvm/mcp-sdk/inMemory';
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { createKv, InvalidTokenError } from '@hzrd149/cvm-kv';
import {
  IncompatibleSchemaError, nappletConnect, type NappletCvm, type NappletOutbox, type NappletTool,
} from '@hzrd149/cvm-kv/napplet';
import { Auth } from '../server/src/auth';
import { createServer } from '../server/src/server';
import { SqlStore } from '../server/src/store';

// A fake shell: the real server over an in-memory MCP link, with the shell's
// session key passed as the transport's authenticated client pubkey.
const serverKey = getPublicKey(generateSecretKey());
const userSecret = generateSecretKey();
const userKey = getPublicKey(userSecret);
const sessionKey = getPublicKey(generateSecretKey());
const server = { pubkey: serverKey, relays: ['wss://relay.example'] };

let client: Client;
let close: () => Promise<void>;
let published: { relays?: string[]; toOutbox?: boolean }[];
let signedIn: string;

beforeEach(async () => {
  const db = new Database(':memory:');
  const store = await SqlStore.sqlite(':memory:', 'secret');
  const mcp = createServer(new Auth(db, serverKey, new Set([userKey])), store);
  client = new Client({ name: 'shell', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await mcp.connect(b);
  await client.connect(a);
  published = [];
  signedIn = userKey;
  close = async () => { await client.close(); await mcp.close(); await store.close(); db.close(); };
});
afterEach(() => close());

function shell(tools?: (list: NappletTool[]) => NappletTool[]) {
  const cvm: NappletCvm = {
    async listTools(ref) {
      expect(ref).toEqual(server);
      const list = (await client.listTools()).tools as NappletTool[];
      return tools ? tools(list) : list;
    },
    async callTool(_ref, name, args, options) {
      expect(options?.payment).toBe('deny');
      return client.callTool({ name, arguments: args, _meta: { clientPubkey: sessionKey } }) as never;
    },
  };
  const outbox: NappletOutbox = {
    async publish(template, options) {
      published.push(options ?? {});
      return { ok: true, event: finalizeEvent({ ...template, tags: [...template.tags, ['client', 'shell']] }, userSecret) };
    },
  };
  return { cvm, outbox, identity: { getPublicKey: async () => signedIn } };
}

test('logs in through the shell signer and runs the KV tools', async () => {
  const connection = await nappletConnect(shell(), server);
  expect(connection.schemas.every(s => s.ok)).toBe(true);
  expect(connection.schemas.map(s => s.name)).toHaveLength(9);
  await expect(connection.call('scan', { namespace: 'n' })).rejects.toThrow('login required');

  const { pubkey, token } = await connection.login();
  expect(pubkey).toBe(userKey);
  expect(published).toEqual([{ relays: server.relays, toOutbox: false }]);

  const kv = createKv(connection.call, 'n');
  await kv.setMany([{ key: 'a', value: { x: 1 } }, { key: 'b', value: null }]);
  expect(await kv.getMany(['a', 'zz'])).toEqual([{ found: true, value: { x: 1 } }, { found: false }]);
  expect((await kv.scan()).entries.map(e => e.key)).toEqual(['a', 'b']);
  const failed = await connection.raw('get_many', { namespace: 'n', keys: [] });
  expect(failed.isError).toBe(true);

  // A token resumes without another signature; logout revokes it.
  expect((await connection.login(token)).token).toBe(token);
  expect(published).toHaveLength(1);
  await connection.logout();
  await expect(connection.login(token)).rejects.toBeInstanceOf(InvalidTokenError);
});

test('rejects changed schemas unless verification is off', async () => {
  const drop = (list: NappletTool[]) => list.filter(t => t.name !== 'scan');
  const error = await nappletConnect(shell(drop), server).catch(e => e);
  expect(error).toBeInstanceOf(IncompatibleSchemaError);
  expect((error as IncompatibleSchemaError).checks.filter(c => !c.ok)).toEqual([
    expect.objectContaining({ name: 'scan', actual: null }),
  ]);
  const loose = await nappletConnect(shell(drop), server, { verify: false });
  expect(loose.schemas.find(s => s.name === 'scan')?.ok).toBe(false);
});

test('refuses calls after the shell user changes', async () => {
  const connection = await nappletConnect(shell(), server);
  signedIn = getPublicKey(generateSecretKey());
  await expect(connection.call('scan', { namespace: 'n' })).rejects.toThrow('Shell identity changed');
  signedIn = '';
  await expect(nappletConnect(shell(), server)).rejects.toThrow('Sign in to the shell first');
});
