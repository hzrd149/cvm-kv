# TypeScript KV client

The private workspace exposes `createKv` at its root, `/nostr` for discovery, login and raw calls, and `/keyv` for the `CvmKeyv` adapter. `/napplet` is the next planned entry point.

## 1. Bind a namespace to an authenticated caller

Implemented: `createKv(call, namespace)` takes an authenticated caller, opens no sockets and imports neither Keyv nor a signer. Its six methods follow the [v1 contract](../spec/README.md). For example:

```ts
const prefs = createKv(connection.call, 'preferences');
await prefs.setMany([{ key: 'theme', value: 'dark' }]);
const [theme] = await prefs.getMany(['theme']); // {found:true,value} or {found:false}
for await (const { key, value } of prefs.entries()) { /* consume a page at a time */ }
```

Expose `scan({cursor, limit})` as well as the lazy iterator. Start at 100 items per page and stop only at `nextCursor === null`. Preserve result order, duplicates on reads, JSON null, and expiry semantics. Reject oversized atomic writes rather than splitting them silently. A limit of 500 is a wire maximum, not a promise that an encrypted page fits the relay; transport errors must reach the caller.

## 2. Add the shell transport

Follow `print-portal/client`'s structural adapter pattern: inject the shell's CVM, identity and proof-signing capabilities into `/napplet`. Select a server by pubkey and relay hints; use NAP-CVM for encrypted calls with payments denied. The shell owns the session; never open relay sockets or generate a substitute session key inside the iframe. Recheck the active user before calls and invalidate the binding on account change. Keep tokens scoped to server and user, with persistence controlled by the host.

First verify the target shell can list and verify live tool schemas, bind successive calls to one session, and obtain the signed kind-21316 challenge proof. Check exactly which session identity the shell can attest and whether signing publishes the proof; do not silently drop checks from `/nostr`. Demonstrate login against this server before promising shell support. A known server should work without public discovery.

## 3. Use the same caller from Keyv and verify both paths

Keep `/keyv` as a separate entry point accepting either transport's authenticated `call`. Keyv owns serialization and supplies absolute expiry; the adapter owns missing-value mapping and cursor traversal. Verify read-after-write, `null` versus missing, TTL, namespace isolation, and iteration through a caller-owned Keyv v6 instance.

Before publishing: exercise typed calls and Keyv over a local relay, run a shell smoke test that covers login, KV calls and account change, and bundle an external consumer of each entry. The core and napplet bundles should contain no relay or Bun server code. Package the pinned hashes with the release (or publish a versioned spec dependency) and check resolution outside the workspace.
