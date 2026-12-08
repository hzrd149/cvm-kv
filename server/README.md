# Running the KV server

Run these commands from the **repository root**. You need Bun, a reachable Nostr relay, and the 64-character hex pubkey of each user who should have access.

```sh
bun install --frozen-lockfile
ALLOW_PUBKEYS="$USER_HEX_PUBKEY" bun start
```

Set `USER_HEX_PUBKEY` to your user's public key before running the example. The server prints an `nprofile` containing its pubkey and relay hints. Give that address to the [client](../client/README.md); public discovery is optional.

## Configuration

Set environment variables in the shell or a root `.env` file.

| Variable | Default | Meaning |
| --- | --- | --- |
| `ALLOW_PUBKEYS` | Empty (deny all users) | Comma-separated hex **user** pubkeys, not session pubkeys. Restart after changing the list; existing sessions are checked against it. |
| `RELAY` | `wss://relay.contextvm.org` | Comma-separated relay URLs. For a local relay, set `RELAY=ws://localhost:10547` and point clients there too. |
| `ANNOUNCE` | Off | `1` publishes the server profile, relay list, and tool announcements for discovery. Unlisted servers still accept direct connections. Turning this off does not retract previous announcements. |
| `DATA_DIR` | `.data` | Directory containing `server.key`, `auth.sqlite`, and, with default storage, `kv.sqlite`. |
| `DATABASE_URL` | Unset (SQLite) | PostgreSQL connection URL for KV data. The database must exist; the server creates `cvm_kv_entries`. |

Preserve `DATA_DIR` across restarts, including when using PostgreSQL: it holds the server identity that clients reconnect to and the login state. Changing `DATABASE_URL` selects a different store; it does not migrate existing data. Both backends support atomic bulk mutations and cursor scans. Arbitrary Keyv adapters are not interchangeable server backends.

## Development and verification

| Command (from the root) | Purpose |
| --- | --- |
| `bun start` or `bun run server:start` | Run the server. |
| `bun run server:dev` | Restart on source changes. |
| `bun run server:test` | Run auth, storage, and schema tests. |
| `bun run server:hashes` | Print the current tool schema hashes. |

Run `bun check` and `bun test` for the whole workspace. To include the optional integration tests, point them at disposable local services:

```sh
TEST_RELAY=ws://localhost:10547 TEST_POSTGRES=postgres://user:password@localhost/test bun test
```
