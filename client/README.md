# `@hzrd149/cvm-kv`

Use `createKv` for JSON values and typed operations, or `CvmKeyv` to give an existing Keyv v6 app a remote store. Both accept the same authenticated caller. Only the `/nostr` entry point opens relay connections.

## Installation

Before the first JSR release, use the checkout instructions below. Once published, install in an external app with `bunx jsr add @hzrd149/cvm-kv` or `deno add jsr:@hzrd149/cvm-kv`. For the Keyv example, also install `keyv@^6`.

## First write from a checkout

From the repository root:

```sh
bun install --frozen-lockfile
bun client/examples/round-trip.ts
```

1. Leave the example running. It prints a fresh **public** key and keeps the corresponding disposable user signer in memory.
2. In another terminal, [configure and start the server](../server/README.md) with that key in `ALLOW_PUBKEYS`. For an existing server, ask its operator to add the key and restart.
3. Paste the server's `nprofile` into the waiting example. It decodes the pubkey and relay hints, creates a separate session signer, verifies the live schemas, logs in, and reads back a value it just wrote. Expect `Verified encrypted login, write, and read-back.` The key expires after one minute and the example logs out.

`client/examples/round-trip.ts` uses `nostr-tools` for NIP-19 decoding and `@contextvm/sdk/signer` for the in-memory signers. Both are installed by the workspace. In a real app, use the actual user's signer.

## Connect and log in

Use the pubkey and relay hints from the server's `nprofile`. If you don't already know a server, `await discover(relays)` from `/nostr` returns candidate pubkeys for publicly announced servers. Keep the user's selection: two compatible servers need not hold the same data.

```ts
import { connect } from '@hzrd149/cvm-kv/nostr';
import { createKv } from '@hzrd149/cvm-kv';

// Supply the selected server's hex pubkey, relay URLs, and your app's signers.
const connection = await connect(serverPubkey, relays, sessionSigner);
try {
  await connection.login(userSigner);
  const prefs = createKv(connection.call, 'preferences');
  await prefs.setMany([{ key: 'theme', value: 'dark' }]);
  const [theme] = await prefs.getMany(['theme']);
  if (theme?.found) console.log(theme.value);
} finally {
  await connection.close();
}
```

`connect` verifies the live tool schemas. The session signer handles transport signing and NIP-44 encryption. The allowlisted user's signer needs only `getPublicKey()` and `signEvent()` to sign the session challenge. A main-key transport can use the same signer for both.

Login returns `{pubkey, token}`. A new connection can resume with `await connection.login(userSigner, token)`. Keep this bearer token private and scoped to the server and user. Its 30-day expiry renews on token login. `close()` releases transport resources; use `await connection.logout()` before closing if you intend to revoke the token and its sessions.

When the server rejects an expired or revoked token, `/nostr` throws `InvalidTokenError`. Discard that token and retry once without it. Keep the token on transport errors or other failures:

```ts
import { InvalidTokenError } from '@hzrd149/cvm-kv/nostr';

const login = await connection.login(userSigner, savedToken).catch(async error => {
  if (!(error instanceof InvalidTokenError)) throw error;
  await forgetSavedToken(); // your app's storage, scoped to this server and user
  return connection.login(userSigner);
});
// Save login.token for the next connection.
```

## Direct KV and cursor reads

`createKv(call, namespace)` binds operations to one namespace. `setMany` and `deleteMany` each make one atomic request. Bulk calls take 1–128 items. `getMany` distinguishes `{found: false}` from `{found: true, value: null}`. `hasMany` and `deleteMany` return booleans in input order; `clear()` removes all keys in the bound namespace.

```ts
await prefs.setMany([{ key: 'draft', value: { text: 'hello' }, ttlMs: 60_000 }]);

// Stream the whole namespace without collecting it in memory.
for await (const { key, value } of prefs.entries()) console.log(key, value);

// Or fetch a single page and keep its cursor for the next request.
const page = await prefs.scan({ limit: 100 });
if (page.nextCursor !== null) {
  const next = await prefs.scan({ cursor: page.nextCursor, limit: 100 });
}
```

For expiration, use `ttlMs` (relative milliseconds) or `expiresAt` (absolute Unix milliseconds). A scan is not a snapshot. Stop only at `nextCursor === null`; a short page can still have a continuation.

## Keyv adapter

Inside the authenticated connection's lifetime, pass `connection.call` to your own Keyv instance. Keyv handles serialization and uses `undefined` for missing values.

```ts
import Keyv from 'keyv';
import { CvmKeyv } from '@hzrd149/cvm-kv/keyv';

const cache = new Keyv({
  store: new CvmKeyv(connection.call), namespace: 'cache', throwOnErrors: true,
});
await cache.set('theme', 'dark', 60_000); // Keyv TTL in milliseconds
const [theme] = await cache.getMany(['theme']);
for await (const [key, value] of cache.iterator()) console.log(key, value);
```

The adapter forwards each nonempty batch as one request. The server allows **128 items per batch**, **32 KiB per JSON-encoded value** (including Keyv serialization), and **256 KiB each for encoded arguments and results**. Relay event limits may require smaller batches. For large reads, split the keys and keep the results in order:

```ts
const values = [];
for (let i = 0; i < keys.length; i += 128) {
  values.push(...await cache.getMany(keys.slice(i, i + 128)));
}
```

Use fewer keys per request when values are large. If you split writes, each request is atomic, but the full set of writes is not.

## Raw calls and other transports

Use `await connection.call('has_many', { namespace: 'preferences', keys: ['theme'] })` to work with the [wire tools](../spec/README.md) directly. Raw calls return the successful tool's `structuredContent` (here, `{results: [true]}` if the key exists) and reject on errors.

If a host already provides an authenticated transport, pass a `KvCall` with that same behavior to `createKv` or `CvmKeyv`. This lets a sandbox use a host-owned session without opening sockets in the app.

## Napplets

In a [napplet](https://github.com/napplet/napplet) (a sandboxed NIP-5D iframe), the shell owns the relays, the session key, and the user's signer. Pass the `@napplet/sdk` domain objects to `nappletConnect` from `/napplet`:

```ts
import { cvm, identity, outbox } from '@napplet/sdk';
import { createKv, InvalidTokenError } from '@hzrd149/cvm-kv';
import { nappletConnect } from '@hzrd149/cvm-kv/napplet';

// The server's hex pubkey and relays, e.g. from its nprofile.
const connection = await nappletConnect({ cvm, identity, outbox }, { pubkey, relays });
const { token } = await connection.login(savedToken).catch(error => {
  if (!(error instanceof InvalidTokenError)) throw error;
  return connection.login(); // the shell asks the user to sign a fresh proof
});
const prefs = createKv(connection.call, 'preferences');
```

- `nappletConnect` lists the tools through NAP-CVM and checks all nine against the v1 manifest. On a mismatch it throws `IncompatibleSchemaError`, whose `checks` compare each expected and live hash; pass `{ verify: false }` to connect anyway. `connection.schemas` keeps the comparison either way.
- `login()` calls `auth_challenge`, has the shell sign the proof through NAP-OUTBOX (`outbox.publish` to the server's relays only, never the user's outbox), and logs in. The shell's session key is not visible to the napplet, so the challenge's `session` is checked only for shape. `login(token)` resumes without a signature.
- Every call first checks that the shell still has the same user signed in, and fails with `Shell identity changed; reconnect` otherwise. Payments are always denied.
- `connection.call` is a `KvCall` for `createKv` or `CvmKeyv`. `connection.raw(name, args)` returns the unmodified tool result, errors included.

The napplet needs the `cvm`, `identity` and `outbox` domains, and the server address needs at least one relay for the login proof. The adapter is written against structural types, so this package has no `@napplet/sdk` dependency, and `/napplet` imports only the CEP-15 schema hash function (canonical JSON and SHA-256), not the ContextVM transport. The repository's [KV Inspector napplet](https://github.com/hzrd149/cvm-kv/tree/master/napplet) is a complete store inspector built on it.

The root has no runtime dependencies. Import `/keyv` only for Keyv integration; it adds Keyv and Hookified. Keep `/nostr` out of the iframe: `connect` and `discover` are for apps that manage their own relay connections.

## Development and publishing

Run commands from the repository root. `bun run client:build` bundles all four browser entry points. `TEST_RELAY=ws://localhost:10547 bun run client:test` exercises the typed and Keyv clients against a local relay.

To prepare a JSR release, install Bun and Deno 2, run `bun install --frozen-lockfile`, then `bun run client:check:jsr`. This dry run checks public types and lists the files to upload. `deno.json` defines the version, exports, and publish allowlist. For subsequent releases, bump the version and commit the release changes. Run `bun run client:publish` from a clean tree with publish access to `@hzrd149`. The client is [MIT licensed](LICENSE).
