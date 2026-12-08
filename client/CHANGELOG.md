# Client changelog

## Unreleased

- Added `/napplet`, a connection through a napplet shell's NAP-CVM, NAP-OUTBOX and NAP-IDENTITY domains: it verifies the live schemas, has the shell sign the login proof, and exposes `call` for `createKv` plus `raw` results. It imports only the schema hash function, not the relay transport. `InvalidTokenError` is now also exported from the root entry point.
- Added a runnable encrypted round-trip example and `InvalidTokenError` on `/nostr` for recovering from rejected login tokens.
- Added `createKv` for typed batch operations, per-key TTLs, and cursor iteration over an authenticated caller.
- Added `/nostr` for discovery, schema verification, encrypted connections, and login.
- Added `/keyv` for Keyv v6 integration. Neither the root entry point nor `/keyv` imports the relay transport.
