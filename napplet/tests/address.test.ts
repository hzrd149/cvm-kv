import { expect, test } from 'bun:test';
import { nprofileEncode, npubEncode } from 'nostr-tools/nip19';
import { parseServerAddress, serverAddress } from '../src/address.ts';

const pubkey = 'a'.repeat(63) + 'b';

test('reads an nprofile, with or without the nostr: prefix', () => {
  const address = nprofileEncode({ pubkey, relays: ['wss://relay.example'] });
  expect(parseServerAddress(address)).toEqual({ pubkey, relays: ['wss://relay.example'] });
  expect(parseServerAddress(` nostr:${address} `)).toEqual({ pubkey, relays: ['wss://relay.example'] });
  expect(
    parseServerAddress(serverAddress({ pubkey, relays: ['wss://a.example', 'wss://b.example'] })).relays,
  ).toHaveLength(2);
});

test('reads an npub or hex key followed by relays, deduplicated', () => {
  expect(parseServerAddress(`${npubEncode(pubkey)} wss://a.example, wss://a.example ws://localhost:10547`)).toEqual({
    pubkey,
    relays: ['wss://a.example', 'ws://localhost:10547'],
  });
  expect(parseServerAddress(`${pubkey.toUpperCase()} wss://a.example`).pubkey).toBe(pubkey);
});

test('explains what is wrong with an address', () => {
  expect(() => parseServerAddress(pubkey)).toThrow('at least one relay');
  expect(() => parseServerAddress(`${pubkey} https://a.example`)).toThrow('Not a relay URL');
  expect(() => parseServerAddress('hello')).toThrow('nprofile');
  expect(() => parseServerAddress(nprofileEncode({ pubkey, relays: [] }))).toThrow('at least one relay');
});
