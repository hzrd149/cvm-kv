import { test, expect } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateSecretKey, finalizeEvent, getPublicKey } from 'nostr-tools/pure';
import { bytesToHex } from 'nostr-tools/utils';
import { PrivateKeySigner } from '@contextvm/sdk/signer';
import Keyv from 'keyv';
import { start } from '@cvm-kv/server';
import { connect, discover, InvalidTokenError } from '@hzrd149/cvm-kv/nostr';
import { CvmKeyv } from '@hzrd149/cvm-kv/keyv';
import { createKv } from '@hzrd149/cvm-kv';

// Set TEST_RELAY to a local disposable Nostr relay.
test.skipIf(!process.env.TEST_RELAY)('real encrypted relay login, discovery, bulk Keyv and iteration', async () => {
  const relay = process.env.TEST_RELAY!;
  const dir = mkdtempSync(join(tmpdir(), 'cvm-kv-relay-'));
  const userSecret = generateSecretKey();
  const user = { getPublicKey: async () => getPublicKey(userSecret), signEvent: async (e: Parameters<typeof finalizeEvent>[0]) => finalizeEvent(e, userSecret) };
  const session = new PrivateKeySigner(bytesToHex(generateSecretKey()));
  const other = new PrivateKeySigner(bytesToHex(generateSecretKey()));
  const env = { DATA_DIR: dir, RELAYS: relay, ALLOW_PUBKEYS: [await user.getPublicKey(), await other.getPublicKey()].join(',') };
  let server = await start(env);
  let client: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    expect(await discover([relay])).not.toContain(server.pubkey);
    client = await connect(server.pubkey, [relay], session);
    await expect(client.call('clear', { namespace: 'test' })).rejects.toThrow('login required');
    await expect(client.login(session)).rejects.toThrow('not authorized');
    const { token } = await client.login(user);
    const direct = createKv(client.call, 'direct');
    await direct.setMany([{ key: 'a', value: null }, { key: 'b', value: true }]);
    expect(await direct.getMany(['a', 'missing', 'a'])).toEqual([
      { found: true, value: null }, { found: false }, { found: true, value: null },
    ]);
    const first = await direct.scan({ limit: 1 });
    expect(first.entries).toEqual([{ key: 'a', value: null }]);
    expect(first.nextCursor).toBeString();
    expect(await Array.fromAsync(direct.entries({ cursor: first.nextCursor!, limit: 1 })))
      .toEqual([{ key: 'b', value: true }]);
    expect(await Array.fromAsync(direct.entries({ limit: 1 }))).toEqual([
      { key: 'a', value: null }, { key: 'b', value: true },
    ]);
    expect(await direct.deleteMany(['a', 'a'])).toEqual([true, false]);
    await direct.clear();
    expect(await direct.hasMany(['b'])).toEqual([false]);
    const keyv = new Keyv({ store: new CvmKeyv(client.call), namespace: 'test', throwOnErrors: true });
    await keyv.setMany([{ key: 'one', value: 1 }, { key: 'two', value: 2 }, { key: 'short', value: 3, ttl: 1 }]);
    expect(await keyv.getMany(['two', 'missing', 'one'])).toEqual([2, undefined, 1]);
    expect(await keyv.has('short')).toBe(false);
    const legacy = await connect(server.pubkey, [relay], other);
    try {
      await legacy.login(other);
      expect(await legacy.call('has_many', { namespace: 'test', keys: ['one'] })).toEqual({ results: [false] });
      await legacy.call('clear', { namespace: 'test' });
    } finally { await legacy.close(); }
    const entries = [];
    for await (const entry of keyv.iterator()) entries.push(entry);
    expect(entries).toEqual([['one', 1], ['two', 2]]);
    await client.close();
    client = undefined;
    await server.close();
    server = await start({ ...env, ANNOUNCE: '1' });
    expect(await discover([relay])).toContain(server.pubkey);
    client = await connect(server.pubkey, [relay], new PrivateKeySigner(bytesToHex(generateSecretKey())));
    await client.login(user, token);
    const reopened = new Keyv({ store: new CvmKeyv(client.call), namespace: 'test', throwOnErrors: true });
    expect(await reopened.get('one')).toBe(1);
    await client.logout();
    await expect(client.login(user, token)).rejects.toBeInstanceOf(InvalidTokenError);
    await expect(client.call('clear', { namespace: 'test' })).rejects.toThrow();
    await client.login(user);
    expect(await reopened.get('one')).toBe(1);
  } finally {
    await client?.close();
    await server.close();
    rmSync(dir, { recursive: true });
  }
}, 60_000);
