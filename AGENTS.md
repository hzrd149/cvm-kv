# Commits

- After making and verifying changes, commit the work for the current task. Leave unrelated edits out of the commit.

# Releases and wire compatibility

- Both MCP implementations read the release version from root `deno.json`. Keep pending notes in each component's `CHANGELOG.md`; follow [the shared release checklist](README.md#releases) to publish the server image and manual JSR client release from one tagged commit.
- The `v1` in `spec/v1/` identifies the wire contract, not the package release. A package version bump alone does not change the schema hashes. For a tool change, compare `bun run server:hashes` against `spec/v1/tool-hashes.json` and run `bun test server/tests/store.test.ts`. The manifest pins the six KV tools separately from auth; clients verify live schemas before login. Treat a changed hash as a compatibility decision, not a snapshot to refresh blindly.
- For a client entry point or dependency change, check both `client/package.json` (Bun workspace) and root `deno.json` (JSR exports, npm mappings and publish allowlist). Run `bun run client:check:jsr` with Deno 2 before publishing; a passing Bun build does not validate the release package.

# Runtime and verification

- Run Bun commands from the repo root: `bun install --frozen-lockfile`, `bun check`, `bun test`. `bun start` requires explicit `RELAYS` and resolves `.data/` relative to the working directory. Use a disposable `DATA_DIR` for experiments; even with PostgreSQL, `.data/` holds the server identity and auth state.
- A passing `bun test` can skip encrypted relay and PostgreSQL coverage. Set `TEST_RELAY=ws://localhost:10547` for `bun run client:test` with a running local relay; set `TEST_POSTGRES` to a disposable database URL for `bun run server:test`.
- Keep `createKv` transport-independent: the root client entry takes an authenticated `call`, `/keyv` adds the storage adapter, `/napplet` adapts the shell's NAP domains through structural types (no `@napplet/sdk` import), and only `/nostr` owns relay connections. Do not re-export `/nostr` from the root or import it into napplet code. `bun test tests/client-bundle.test.ts` checks the emitted browser bundles.
- `napplet/` is a Vite build with its own `tsconfig.json`, excluded from the root `bun check`; run `bun run napplet:type-check`, `bun run napplet:build` and `bun run napplet:test:conformance` after changing it. Its `bun test` suites run with the root `bun test`.
