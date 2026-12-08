# cvm-kv

A key-value store that apps reach through encrypted ContextVM calls over Nostr relays. Each allowlisted user can store JSON values in named namespaces, read and write in batches, expire individual keys, and scan a namespace one page at a time.

The Bun server stores data in SQLite by default or PostgreSQL when configured. A server can be shared directly by `nprofile` or opt into public discovery. The TypeScript client supports both the native KV tools and Keyv v6.

| If you want to… | Start here |
| --- | --- |
| Run a server, allow users, or configure storage and relays | [Server guide](server/README.md) |
| Connect an app, call the typed API, or use your own Keyv instance | [Client library](client/README.md) |
| Implement a compatible client or server | [v1 wire specification](spec/README.md) and [discovery hashes](spec/v1/tool-hashes.json) |
