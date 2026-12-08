# Client changelog

## Unreleased

- Added `createKv` for typed batch operations, per-key TTLs, and cursor iteration over an authenticated caller.
- Added `/nostr` for discovery, schema verification, encrypted connections, and login.
- Added `/keyv` for Keyv v6 integration. Neither the root entry point nor `/keyv` imports the relay transport.
