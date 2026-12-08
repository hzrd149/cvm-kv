import { expect, test } from 'bun:test';
import { start } from '../index';

test('startup requires explicit WebSocket URLs in RELAYS', async () => {
  for (const RELAYS of [undefined, '', '  ', ',', 'https://example.org', 'ws://']) {
    await expect(start({ RELAYS, RELAY: 'wss://legacy.invalid', DATA_DIR: '/dev/null/unused' }))
      .rejects.toThrow('RELAYS must contain');
  }
});
