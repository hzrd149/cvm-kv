# cvm-kv

A Bun key-value server for ContextVM (MCP over encrypted Nostr messages). Web apps can use the tools directly or use the Keyv v6 adapter. Each allowlisted user owns an independent set of named namespaces.

Integrating another app? Start with the [v1 wire specification](spec/README.md) and [machine-readable discovery hashes](spec/v1/tool-hashes.json).

## Run

```sh
bun install
ALLOW_PUBKEYS=<64-character-hex-user-pubkey> bun start
```

The server prints its `nprofile`, containing the server pubkey and relay hints. Share this address for direct connections. It keeps its identity, login state, and default SQLite database in `.data/`; preserve this directory across restarts.

| Setting | Meaning |
| --- | --- |
| `ALLOW_PUBKEYS` | Comma-separated hex **user** pubkeys. Empty denies all access to data. Restart after editing; existing sessions are checked against the new list. |
| `RELAY` | Comma-separated relay URLs. Default: `wss://relay.contextvm.org`. Use `ws://127.0.0.1:10547` with a local `nak serve`. |
| `ANNOUNCE` | Only `1` enables public server/tool announcements, profile, and relay list. Unlisted servers still answer direct connections. Disabling future publication does not erase previous announcements. |
| `DATA_DIR` | Directory for `server.key`, `auth.sqlite`, and `kv.sqlite`. Default: `.data`. |
| `DATABASE_URL` | Optional PostgreSQL URL for **KV data**. The server creates `cvm_kv_entries` in the configured database. Login state and identity still use `DATA_DIR`. Switching databases does not migrate data. |

## Browser or other TypeScript client

```ts
import Keyv from 'keyv';
import { connect, discover } from './src/client';
import { CvmKeyv } from './src/keyv';

// Optional: show these candidate pubkeys to the user, then remember their choice.
const candidates = await discover(relays);

// Can also use a known server: decode its nprofile for selectedPubkey and relays.
const connection = await connect(selectedPubkey, relays, sessionSigner);
try {
  await connection.login(userSigner);
  const kv = new Keyv({
    store: new CvmKeyv(connection.call), namespace: 'preferences', throwOnErrors: true,
  });
  await kv.setMany([{ key: 'theme', value: 'dark' }, { key: 'draft', value: 'hello', ttl: 60_000 }]);
  const [theme, draft] = await kv.getMany(['theme', 'draft']);
  for await (const [key, value] of kv.iterator()) console.log(key, value);
} finally {
  await connection.close();
}
```

`sessionSigner` signs events and supports NIP-44; `userSigner` only needs `getPublicKey()` and `signEvent()`. With a separate session key, `login` gets a five-minute challenge and asks the user to sign one kind-21316 proof naming the server, session, and challenge. The session key handles CVM encryption. Passing the user's main signer as both signers supports legacy login without the challenge.

Login returns `{pubkey, token}`. A later session can call `connection.login(userSigner, token)` without prompting for another signature. Treat this token as a bearer credential scoped to this server and user. The server stores its hash and renews its 30-day expiry on token login. `close()` only closes the transport; `logout()` revokes the token and its associated sessions.

## Wire contract

Every KV tool takes a nonempty `namespace`. The server derives its owner from the verified session, never from arguments. Keys and namespaces are well-formed Unicode strings up to 255 UTF-16 code units, without NUL. Namespaces separate data within an account; apps acting for the same account have the same authority.

| Tool | Additional arguments | Result |
| --- | --- | --- |
| `set_many` | `entries: [{key, value, ttlMs?}]` | `{}` after all writes commit. Values are JSON. Duplicate keys reject the whole request. |
| `get_many` | `keys` | `{results}` in input order, including duplicates: `{found:true,value}` or `{found:false}`. JSON `null` is a value. |
| `has_many` | `keys` | `{results: boolean[]}` in input order. |
| `delete_many` | `keys` | `{results: boolean[]}` in input order. Only the first deletion of a live key returns `true`. Atomic. |
| `clear` | — | `{}`; deletes only the caller's specified namespace. |
| `scan` | `cursor?`, `limit?` | `{entries:[{key,value}], nextCursor}`. Stop only at `null`. Default 100 entries, maximum 500. |

`ttlMs` is a nonnegative integer duration measured by the server. Zero or omitted removes any prior expiration. Alternatively, `expiresAt` is an absolute Unix millisecond timestamp, used by the Keyv adapter to preserve deadlines across the network. Do not supply both. Expired keys disappear from reads, scans and deletion results immediately; physical cleanup runs in bounded batches.

Bulk tools accept 1–128 items per call; each JSON value can occupy up to 32 KiB and the encoded tool arguments/result up to 256 KiB each. Split an oversized `get_many` into smaller requests. Scans automatically shorten pages for the byte limit. Cursors are authenticated, scoped to the account and namespace, and resume after the last key in UTF-8 byte order. Each page sees current live data; a scan is not a snapshot.

## Discovery and storage compatibility

`src/protocol.ts` pins the six KV schema hashes separately from the three Battleship-compatible authentication hashes. Clients search kind `11317` by `#i` and check the advertised `(hash, tool name)` pairs. `connect()` then recomputes the live tool hashes before login. Compatible providers need not host the same data; reconnect to the selected pubkey.

SQLite uses `@keyv/sqlite` with `bun:sqlite`. PostgreSQL uses Bun's native SQL client: Keyv's generic async iterator does not expose a resumable cursor, and generic bulk methods do not guarantee whole-request atomicity. Both backends use indexed keyset scans and single-statement bulk mutations. Additional Keyv storage engines need to implement the same `KvStore` contract; installing an arbitrary Keyv adapter alone does not enable it.

## Verify

```sh
bun check
bun test
bun run hashes
# Run the optional integration cases against disposable local services:
TEST_RELAY=ws://127.0.0.1:10547 TEST_POSTGRES=postgres://user:password@localhost/test bun test
```
