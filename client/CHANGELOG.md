# Client changelog

## Unreleased

- Added a runnable encrypted round-trip example and `InvalidTokenError` on `/nostr` for recovering from rejected login tokens.
- Added `createKv` for typed batch operations, per-key TTLs, and cursor iteration over an authenticated caller.
- Added `/nostr` for discovery, schema verification, encrypted connections, and login.
- Added `/keyv` for Keyv v6 integration. Neither the root entry point nor `/keyv` imports the relay transport.
