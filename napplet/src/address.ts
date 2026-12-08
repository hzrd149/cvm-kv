import { decode, nprofileEncode, npubEncode } from 'nostr-tools/nip19';

/** A cvm-kv server as NAP-CVM addresses it. */
export interface ServerRef {
  pubkey: string;
  relays: string[];
}

const HEX = /^[0-9a-f]{64}$/i;

function relayList(words: string[]) {
  const relays = words.map((w) => w.trim()).filter(Boolean);
  for (const relay of relays) {
    let url: URL;
    try {
      url = new URL(relay);
    } catch {
      throw Error(`Not a relay URL: ${relay}`);
    }
    if (url.protocol !== 'wss:' && url.protocol !== 'ws:') throw Error(`Not a relay URL: ${relay}`);
  }
  return [...new Set(relays)];
}

/**
 * Parse what a user pastes: an `nprofile` (optionally `nostr:`-prefixed), or
 * an `npub` / hex pubkey followed by relay URLs separated by spaces or commas.
 * The relays are where the shell sends the login proof, so one is required.
 */
export function parseServerAddress(input: string): ServerRef {
  const [first = '', ...rest] = input
    .trim()
    .replace(/^nostr:/i, '')
    .split(/[\s,]+/);
  let pubkey: string;
  let relays: string[] = [];
  if (HEX.test(first)) pubkey = first.toLowerCase();
  else {
    let decoded;
    try {
      decoded = decode(first);
    } catch {
      throw Error('Paste the server’s nprofile, or its npub or hex key followed by a relay URL');
    }
    if (decoded.type === 'nprofile') {
      pubkey = decoded.data.pubkey;
      relays = decoded.data.relays ?? [];
    } else if (decoded.type === 'npub') pubkey = decoded.data;
    else throw Error(`A ${decoded.type} is not a server address`);
  }
  relays = relayList([...relays, ...rest]);
  if (!relays.length) throw Error('The address needs at least one relay URL');
  return { pubkey, relays };
}

export const serverAddress = (server: { pubkey: string; relays?: string[] }) =>
  nprofileEncode({ pubkey: server.pubkey, relays: server.relays ?? [] });

/** `npub1abcd…wxyz` for status lines and lists. */
export function shortKey(pubkey: string) {
  const npub = npubEncode(pubkey);
  return `${npub.slice(0, 9)}…${npub.slice(-4)}`;
}

export const npub = (pubkey: string) => npubEncode(pubkey);
