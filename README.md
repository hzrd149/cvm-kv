# cvm-kv

A key-value store that apps reach through encrypted ContextVM calls over Nostr relays. Each allowlisted user can store JSON values in named namespaces, read and write in batches, expire individual keys, and scan a namespace one page at a time.

The Bun server stores data in SQLite by default or PostgreSQL when configured. A server can be shared directly by `nprofile` or opt into public discovery. The TypeScript client supports both the native KV tools and Keyv v6, from apps that hold their own relay connections or from napplets through the shell.

| If you want to… | Start here |
| --- | --- |
| Run a server, allow users, or configure storage and relays | [Server guide](server/README.md) |
| Connect an app, call the typed API, or use your own Keyv instance | [Client library](client/README.md) |
| Inspect and manage a store from a napplet shell | [KV Inspector napplet](napplet/README.md) |
| Implement a compatible client or server | [v1 wire specification](spec/README.md) and [discovery hashes](spec/v1/tool-hashes.json) |

## Releases

Record pending user-visible changes under `## Unreleased` in the [client changelog](client/CHANGELOG.md), the [server changelog](server/CHANGELOG.md), or both when a change affects both.

1. Set the shared release version in `deno.json`. In **both** changelogs, move the pending notes under `## <version> - YYYY-MM-DD`, leaving `## Unreleased` above it for the next cycle. If one component has no changes, say so in its release entry.
2. From the repository root, run `bun check`, `bun test`, and `bun run client:check:jsr` (requires Deno 2). Commit the release changes.
3. Tag that commit `v<version>` and push the tag to the **GitHub** repository. The server workflow smoke-tests and publishes `ghcr.io/<owner>/<repository>:<version>`.
4. From a clean checkout of the same tag, run `bun run client:publish` locally to publish `@hzrd149/cvm-kv` to JSR. This step is manual.
