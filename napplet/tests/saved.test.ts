import { expect, test } from 'bun:test';
import {
  addNamespace,
  EMPTY,
  forgetServer,
  parseSaved,
  rememberServer,
  removeNamespace,
  scopeOf,
  setToken,
} from '../src/saved.ts';

const a = 'a'.repeat(64);
const b = 'b'.repeat(64);
const user = 'c'.repeat(64);

test('drops malformed stored state instead of failing', () => {
  expect(parseSaved(null)).toEqual(EMPTY);
  expect(parseSaved('{not json')).toEqual(EMPTY);
  expect(
    parseSaved(
      JSON.stringify({
        servers: [
          { pubkey: a, relays: ['wss://r'], lastUsed: 1 },
          { pubkey: 'short', relays: [], lastUsed: 1 },
        ],
        namespaces: { x: ['n'], y: [1] },
        tokens: { x: b, y: 'secret' },
      }),
    ),
  ).toEqual({ servers: [{ pubkey: a, relays: ['wss://r'], lastUsed: 1 }], namespaces: { x: ['n'] }, tokens: { x: b } });
});

test('keeps recent servers newest first and forgets one with its data', () => {
  let state = rememberServer(EMPTY, { pubkey: a, relays: ['wss://1'] }, 1);
  state = rememberServer(state, { pubkey: b, relays: ['wss://2'] }, 2);
  state = rememberServer(state, { pubkey: a, relays: ['wss://3'] }, 3);
  expect(state.servers.map((s) => [s.pubkey, s.relays[0]])).toEqual([
    [a, 'wss://3'],
    [b, 'wss://2'],
  ]);

  state = addNamespace(state, scopeOf(a, user), 'prefs');
  state = addNamespace(state, scopeOf(a, user), 'cache');
  state = addNamespace(state, scopeOf(a, user), 'prefs');
  state = addNamespace(state, scopeOf(b, user), 'other');
  state = setToken(state, scopeOf(a, user), b);
  expect(state.namespaces[scopeOf(a, user)]).toEqual(['cache', 'prefs']);
  expect(removeNamespace(state, scopeOf(a, user), 'cache').namespaces[scopeOf(a, user)]).toEqual(['prefs']);

  const forgotten = forgetServer(state, a);
  expect(forgotten.servers.map((s) => s.pubkey)).toEqual([b]);
  expect(forgotten.namespaces).toEqual({ [scopeOf(b, user)]: ['other'] });
  expect(forgotten.tokens).toEqual({});
  expect(setToken(state, scopeOf(a, user), undefined).tokens).toEqual({});
});
