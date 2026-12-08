import { expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { bytesToHex } from 'nostr-tools/utils';
import { npubEncode, nsecEncode } from 'nostr-tools/nip19';
import { loadServerKey, parseAllowedPubkeys, start } from '../index';

test('configured server identity overrides but never replaces the generated key', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kv-key-'));
  try {
    const key = generateSecretKey();
    const expected = { secret: bytesToHex(key), pubkey: getPublicKey(key) };
    const file = join(dir, 'mounted-key');
    await Bun.write(file, `${nsecEncode(key)}\n`);
    expect(await loadServerKey(dir, { KV_NSEC_FILE: file })).toEqual(expected);
    expect(existsSync(join(dir, 'server.key'))).toBe(false);
    const fallback = await loadServerKey(dir, { KV_NSEC: ' ' });
    for (const value of [nsecEncode(key), bytesToHex(key).toUpperCase()]) {
      expect(await loadServerKey(dir, { KV_NSEC: value })).toEqual(expected);
    }
    await expect(loadServerKey(dir, { KV_NSEC: 'invalid', KV_NSEC_FILE: file })).rejects.toThrow('not both');
    await expect(loadServerKey(dir, { KV_NSEC: npubEncode(expected.pubkey) })).rejects.toThrow(
      /^Invalid server key in KV_NSEC: expected an nsec or 64-character hex secret$/,
    );
    expect(await loadServerKey(dir, {})).toEqual(fallback);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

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
