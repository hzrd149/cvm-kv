# Running the KV server

Start from a checkout. Run commands from the **repository root**. You need Bun (or Docker for the server), a relay reachable by **both** server and client, and the public key (`npub` or 64-character hex) of each user who should have access.

For a first-run check, start the [client round-trip example](../client/README.md#first-write-from-a-checkout) in a separate terminal first. It prints a disposable user pubkey and waits for the server address.

Create `.env` in the repository root, replacing **both** example values:

```dotenv
RELAYS=wss://your-relay.example
ALLOW_PUBKEYS=replace-with-your-user-pubkey
```

An empty `ALLOW_PUBKEYS` starts the server but denies every login. Bun reads `.env` automatically:

```sh
bun install --frozen-lockfile
bun start
```

Copy the `nprofile` from the `Server address:` log into the waiting client. Startup initializes the transport; the client's `Verified encrypted login, write, and read-back.` confirms the address works end to end. After testing, remove the disposable pubkey and restart. Public discovery is optional.

## Configuration

### Docker

Pull the server image and run it with a named volume:

```sh
docker pull ghcr.io/hzrd149/cvm-kv:latest
docker run --rm --name cvm-kv --env-file .env \
  -v cvm-kv-data:/data ghcr.io/hzrd149/cvm-kv:latest
```

The process runs as `bun` and makes outbound relay connections; it needs no published port. Reuse the volume to retain the identity, login state and SQLite data. Inside the container, `localhost` refers to the container itself. Clients also use the configured URLs as relay hints, so choose addresses that resolve from both locations.

`latest` tracks `master`. To pin a build, use `sha-<short-commit>` or a [release version](../README.md#releases). The image supports Linux amd64 and arm64.

### Environment

Set environment variables in the shell or a root `.env` file.

| Variable | Default | Meaning |
| --- | --- | --- |
| `ALLOW_PUBKEYS` | Empty (deny all users) | Comma-separated **user** pubkeys in `npub` or hex format, not session pubkeys. Restart after changing the list; existing sessions are checked against it. |
| `RELAYS` | Required; no default | Comma-separated `ws://` or `wss://` relay URLs. Rename any previous `RELAY` setting to `RELAYS`. |
| `ANNOUNCE` | Off | `1` publishes the server profile, relay list, and tool announcements for discovery. Unlisted servers still accept direct connections. Turning this off does not retract previous announcements. |
| `DATA_DIR` | `.data` | Directory containing `server.key`, `auth.sqlite`, and, with default storage, `kv.sqlite`. |
| `KV_NSEC` | Unset | Server signing key as an `nsec` or 64-character hex secret. Overrides `DATA_DIR/server.key` without writing to it. |
| `KV_NSEC_FILE` | Unset | Read the same key formats from a mounted secret file. Set this or `KV_NSEC`, not both. If both are empty, the server reuses or generates `DATA_DIR/server.key`. |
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
