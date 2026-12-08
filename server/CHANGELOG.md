# Server changelog

## Unreleased

- Configure the server identity with `KV_NSEC` or a mounted `KV_NSEC_FILE`.

- Clarified startup status and documented an end-to-end client check for Bun and Docker deployments.
- `ALLOW_PUBKEYS` accepts `npub` user keys alongside 64-character hex keys.
- Added encrypted, allowlisted KV storage with SQLite or PostgreSQL, bulk operations, per-key TTLs, and cursor scans.
- Added session and main-key login, optional discovery announcements, and pinned v1 tool schemas.
- Added a non-root Docker image with persistent data at `/data`. Release tags publish versioned images to GHCR.
