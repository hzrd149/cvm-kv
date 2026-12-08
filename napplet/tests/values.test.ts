import { expect, test } from 'bun:test';
import {
  chunks,
  compareKeys,
  expiryFields,
  nameProblem,
  parseImport,
  parseValue,
  preview,
  upsertSorted,
  valueBytes,
} from '../src/values.ts';

test('validates keys and namespaces like the server', () => {
  expect(nameProblem('ok')).toBeNull();
  expect(nameProblem('')).toBe('Must not be empty');
  expect(nameProblem('x'.repeat(256))).toBe('At most 255 characters');
  expect(nameProblem('a\0b')).toBe('Must not contain NUL');
  expect(nameProblem('\ud800')).toBe('Contains a broken Unicode character');
});

test('orders keys by UTF-8 bytes, as scan does', () => {
  // U+FF5E sorts before U+1F600 in UTF-8 but after it in UTF-16.
  const keys = ['😀', '～', 'b', 'B', 'a'];
  expect(keys.sort(compareKeys)).toEqual(['B', 'a', 'b', '～', '😀']);
  const list = [
    { key: 'a', value: 1 },
    { key: 'c', value: 3 },
  ];
  expect(upsertSorted(list, { key: 'b', value: 2 }).map((e) => e.key)).toEqual(['a', 'b', 'c']);
  expect(upsertSorted(list, { key: 'c', value: 4 })).toEqual([
    { key: 'a', value: 1 },
    { key: 'c', value: 4 },
  ]);
});

test('parses edited values within the 32 KiB limit', () => {
  expect(parseValue('{"a": [1, null]}')).toEqual({ value: { a: [1, null] } });
  expect(parseValue('nope')).toHaveProperty('error');
  expect(parseValue(JSON.stringify('x'.repeat(33 * 1024)))).toEqual({ error: expect.stringContaining('32 KiB') });
  expect(valueBytes('é')).toBe(4);
});

test('turns the expiry choice into one wire field', () => {
  expect(expiryFields({ mode: 'none' })).toEqual({});
  expect(expiryFields({ mode: 'ttl', seconds: 1.5 })).toEqual({ ttlMs: 1500 });
  expect(expiryFields({ mode: 'ttl', seconds: 0 })).toHaveProperty('error');
  const at = Date.now() + 60_000;
  expect(expiryFields({ mode: 'at', at })).toEqual({ expiresAt: at });
  expect(expiryFields({ mode: 'at', at: Date.now() - 1 })).toHaveProperty('error');
  expect(expiryFields({ mode: 'at', at: Number.NaN })).toHaveProperty('error');
});

test('imports an object or an exported array', () => {
  expect(parseImport('{"a": 1, "b": {"c": true}}')).toEqual({
    entries: [
      { key: 'a', value: 1 },
      { key: 'b', value: { c: true } },
    ],
  });
  expect(parseImport('[{"key":"a","value":null,"ttlMs":5}]')).toEqual({
    entries: [{ key: 'a', value: null, ttlMs: 5 }],
  });
  expect(parseImport('[{"key":"a","value":1},{"key":"a","value":2}]')).toEqual({
    error: expect.stringContaining('twice'),
  });
  expect(parseImport('[{"key":"a"}]')).toEqual({ error: 'Item 1 is not {key, value}' });
  expect(parseImport('[{"key":"a","value":1,"ttlMs":1,"expiresAt":2}]')).toHaveProperty('error');
  expect(parseImport('{}')).toEqual({ error: 'Nothing to import' });
  expect(parseImport('3')).toHaveProperty('error');
});

test('splits batches at the server maximum and previews values', () => {
  expect(chunks(Array.from({ length: 300 }, (_, i) => i)).map((c) => c.length)).toEqual([128, 128, 44]);
  expect(preview({ a: 1, b: 2 })).toBe('{2} {"a":1,"b":2}');
  expect(preview('x'.repeat(200), 10)).toHaveLength(10);
});
