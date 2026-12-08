import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AUTH_HASHES, KV_HASHES } from '../src/protocol';
import { computeHashes } from '../src/hashes';
import { SqlStore } from '../src/store';

test('live schemas match pinned KV and Battleship login profiles', async () => {
  expect(await computeHashes()).toEqual({ ...KV_HASHES, ...AUTH_HASHES });
});

for (const backend of ['sqlite', 'postgres']) test.skipIf(backend === 'postgres' && !process.env.TEST_POSTGRES)(
  `${backend}: atomic writes, ordered results, scope-bound cursors, expiry and persistence`, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cvm-kv-'));
  let now = Date.now();
  const open = () => backend === 'postgres'
    ? SqlStore.postgres(process.env.TEST_POSTGRES!, 'test-secret', () => now)
    : SqlStore.sqlite(join(dir, 'kv.sqlite'), 'test-secret', () => now);
  let store = await open();
  try {
    await store.setMany('one', [{ key: 'a', value: null }, { key: 'b', value: 2, ttlMs: 10 }, { key: 'c', value: 3 }]);
    await expect(store.setMany('one', [{ key: 'a', value: 'wrong' }, { key: 'z', value: 'x'.repeat(33000) }])).rejects.toThrow();
    expect((await store.getMany('one', ['b', 'z', 'a', 'b'])).results).toEqual([
      { found: true, value: 2 }, { found: false }, { found: true, value: null }, { found: true, value: 2 },
    ]);
    const first = await store.scan('one', 1);
    expect(first.entries).toEqual([{ key: 'a', value: null }]);
    await expect(store.scan('two', 1, first.nextCursor!)).rejects.toThrow('invalid cursor');
    expect((await store.deleteMany('one', ['a', 'a'])).results).toEqual([true, false]);
    now += 10;
    await store.close();
    store = await open();
    expect(await store.scan('one', 1, first.nextCursor!)).toEqual({ entries: [{ key: 'c', value: 3 }], nextCursor: null });
    expect((await store.hasMany('one', ['b', 'c'])).results).toEqual([false, true]);
    await store.clear('two');
    expect((await store.deleteMany('one', ['b', 'c'])).results).toEqual([false, true]);
    const keys = ['ä', 'Z', '😀', 'aa', 'a', 'é'];
    await store.setMany('one', keys.map(key => ({ key, value: key })));
    expect((await store.scan('one', 10)).entries.map(e => e.key)).toEqual(['Z', 'a', 'aa', 'ä', 'é', '😀']);
    await store.clear('one');
  } finally { await store.close(); rmSync(dir, { recursive: true }); }
});
