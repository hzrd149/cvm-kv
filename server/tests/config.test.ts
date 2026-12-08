import { expect, test } from 'bun:test';
import { npubEncode, nsecEncode } from 'nostr-tools/nip19';
import { parseAllowedPubkeys, start } from '../index';

test('allowlist normalizes npub and hex to the same user', () => {
  const hex = 'ab'.repeat(32);
  expect([...parseAllowedPubkeys(` ${npubEncode(hex)}, ${hex.toUpperCase()}, `)]).toEqual([hex]);
  expect(parseAllowedPubkeys().size).toBe(0);
});

test('allowlist rejects malformed npubs and secret keys', () => {
  const npub = npubEncode('ab'.repeat(32));
  for (const invalid of [npub.slice(0, -1) + (npub.endsWith('q') ? 'p' : 'q'), nsecEncode(new Uint8Array(32).fill(1))]) {
    expect(() => parseAllowedPubkeys(`${npub},${invalid}`)).toThrow('ALLOW_PUBKEYS');
  }
});

test('startup requires explicit WebSocket URLs in RELAYS', async () => {
  for (const RELAYS of [undefined, '', '  ', ',', 'https://example.org', 'ws://']) {
    await expect(start({ RELAYS, RELAY: 'wss://legacy.invalid', DATA_DIR: '/dev/null/unused' }))
      .rejects.toThrow('RELAYS must contain');
  }
});
