# ContextVM KV v1

An app needs a ContextVM client, a Nostr signer for encrypted calls, and either a known server address or relays to search. No Bun, SQLite, or Keyv dependency is required. The [v1 tool manifest](v1/tool-hashes.json) lists the **exact tool names and CEP-15 schema hashes**. Its `kv` object identifies the storage interface; its `auth` object identifies the current Battleship-compatible login flow.

## 1. Find and verify a server

For public discovery, load the manifest and send this Nostr filter to your discovery relays:

```js
const filter = { kinds: [11317], "#i": Object.values(manifest.kv) };
```

The relay matches **any** hash in `#i`. To identify a compatible candidate, check that the provider's newest tool announcement contains **all six** `["i", hash, name]` tags from `manifest.kv` together. Do not combine tags from different announcements or providers. For example, the tag for `get_many` is:

```json
["i", "1be29e7f49520bf6c4c20d97a32f72759097e03542f49f3c372cf27f4b99317f", "get_many"]
```

Use the announcement author's pubkey as the server identity. Public discovery is opt-in; for an unlisted server, decode its `nprofile` to obtain the pubkey and relay hints directly. In **both** cases, initialize the encrypted MCP connection and call `tools/list`. For each required tool, recompute its CEP-15 hash from the live `name`, `inputSchema`, and `outputSchema` (when present), e.g. with `computeCommonSchemaHash` from `@contextvm/sdk/core`. Match against the pinned manifest, including `auth` if using the login flow below. Extra tools are fine. Keep the selected pubkey: the hashes identify an interface, not a shared dataset or permission to use it.

## 2. Log in

Use signed, encrypted ContextVM messages for every call. With a session signer distinct from the allowlisted user's signer:

1. Call `auth_challenge` with `{}`. It returns `{session, server, kind, challenge}`. Verify that `session` is the calling signer's hex pubkey, `server` is the selected server, `kind` is `21316`, and `challenge` is a 64-character lowercase hex nonce.
2. Have the **user** sign a Nostr event with that kind, current Unix `created_at` in **seconds**, empty `content`, and these tags: `[["p", server], ["session", session], ["challenge", challenge]]`. The challenge is single-use and expires after five minutes. Send the signed event to the server as proof; it need not be published to a relay.
3. Using the **session** signer, call `login` with `{pubkey: userPubkey, proof: signedEvent}`. Success returns `{pubkey, token}`. Subsequent KV calls use that session and do not carry a token or owner argument.

For a returning user, `login({pubkey, token})` can bind a new session. For legacy clients whose transport signer **is** the user's main key, `login({pubkey})` suffices. Tokens are server-specific bearer secrets with a 30-day expiry renewed on token login. `logout({})` returns `{}` and revokes the token and sessions bound through it. Closing a connection alone does not log out.

## 3. Call the KV tools

Use MCP `tools/call` with `params: {name, arguments}`. Every call below requires `namespace` in `arguments`; the authenticated user owns it. The result column describes **`structuredContent` on success**. Handle transport/MCP errors and test `isError` before interpreting the result. A denied read is an error, not a missing key.

| Tool | Arguments besides `namespace` | Successful result |
| --- | --- | --- |
| `set_many` | `entries`: array of `{key, value, ttlMs?, expiresAt?}` | `{}`. Upserts the entire batch atomically; duplicate write keys reject it. |
| `get_many` | `keys`: string array | `{results}` in request order, including duplicates. Each item is `{found:true, value}` or `{found:false}`. |
| `has_many` | `keys`: string array | `{results}`: one boolean per input key, in order. |
| `delete_many` | `keys`: string array | `{results}`: one boolean per input key, in order. Atomic; only the first deletion of a live key returns `true`. |
| `clear` | None | `{}`. Clears only this user's specified namespace. |
| `scan` | Optional `limit` (1–500, default 100) and `cursor` | `{entries:[{key,value}], nextCursor}`. Entries are ordered by UTF-8 key bytes. |

For example, send these two `tools/call` parameter objects in sequence:

```json
{"name":"set_many","arguments":{"namespace":"prefs","entries":[{"key":"theme","value":"dark"},{"key":"draft","value":null,"ttlMs":60000}]}}
```
```json
{"name":"get_many","arguments":{"namespace":"prefs","keys":["draft","missing","theme"]}}
```

Before `draft` expires, the read returns this `structuredContent` in a fresh namespace:

```json
{"results":[{"found":true,"value":null},{"found":false},{"found":true,"value":"dark"}]}
```

**Keys and limits.** Keys and namespaces are well-formed Unicode strings of 1–255 UTF-16 code units, without NUL. Values are JSON. Bulk calls accept 1–128 items; encoded JSON values are limited to 32 KiB each, and encoded tool arguments and results to 256 KiB each (UTF-8). Request fewer keys if a bulk read exceeds the result limit. Single-key clients can send one-item batches; a Keyv adapter maps `{found:false}` to `undefined`.

**Expiry.** `ttlMs` is a nonnegative safe integer relative to server time. Zero or omitted means persistent, including when overwriting an expiring key. Alternatively, `expiresAt` sets an absolute Unix timestamp in **milliseconds**. Supply at most one; the resulting deadline must fit a safe integer. At or after that deadline a key is absent for reads, existence checks, deletion results, and scans.

**Iteration.** Omit `cursor` on the first `scan`. Consume the entries and pass the returned opaque cursor unchanged to the same provider and namespace as the same user. Stop only when `nextCursor` is `null`; a byte-limited page can be shorter than `limit`. Pagination resumes after the last key even if that key is deleted. It is not a snapshot: later pages see current values, and keys inserted behind the cursor will not be visited.

For a working JavaScript integration, see the [Keyv client example](../README.md#browser-or-other-typescript-client). To check the published manifest against this implementation's live schemas, run `bun test tests/store.test.ts`; `bun run hashes` prints the computed values.
