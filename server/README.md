# Running the KV server

Run these commands from the **repository root**. You need Bun, a reachable Nostr relay, and the public key (`npub` or 64-character hex) of each user who should have access.

```sh
bun install --frozen-lockfile
RELAYS="$RELAY_URLS" ALLOW_PUBKEYS="$USER_PUBKEY" bun start
```

Set `RELAY_URLS` to your comma-separated relay URLs and `USER_PUBKEY` to your user's public key before running the examples. The server prints an `nprofile` containing its pubkey and the configured relay hints. Give that address to the [client](../client/README.md); public discovery is optional.

## Configuration

### Docker

Build from the repository root and run with a named volume:

```sh
docker build -t cvm-kv:local .
docker run --rm --name cvm-kv \
  -e RELAYS="$RELAY_URLS" \
  -e ALLOW_PUBKEYS="$USER_PUBKEY" \
  -v cvm-kv-data:/data cvm-kv:local
```

The process runs as `bun` and makes outbound relay connections; it needs no published port. Reuse the volume to retain the identity, login state and SQLite data. The configured relays must be reachable from the container.

On GitHub, pull requests build the image without pushing. To publish a release, push `v<version>` to the GitHub repository at the same commit used for the JSR client release. The workflow checks the tag against `deno.json` and publishes `ghcr.io/<owner>/<repository>:<version>` with `GITHUB_TOKEN` (`packages: write`). Substitute that reference for `cvm-kv:local` to run the released image.

### Environment

Set environment variables in the shell or a root `.env` file.

| Variable | Default | Meaning |
| --- | --- | --- |
| `ALLOW_PUBKEYS` | Empty (deny all users) | Comma-separated **user** pubkeys in `npub` or hex format, not session pubkeys. Restart after changing the list; existing sessions are checked against it. |
| `RELAYS` | Required; no default | Comma-separated `ws://` or `wss://` relay URLs. Rename any previous `RELAY` setting to `RELAYS`. |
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
