# Remaining client work

The [client guide](README.md) covers the implemented typed API, relay transport, and Keyv adapter.

## Napplet shell transport

- Verify that the shell can check live tool schemas, keep calls on one session, and obtain a signed kind-21316 login proof. Establish which session pubkey the shell can attest and whether signing publishes the proof.
- Add a `/napplet` entry point that accepts the host's CVM, identity, and proof-signing capabilities. Connect to a known server through NAP-CVM with payments denied. Leave relay sockets, session keys, and token persistence to the host.
- Test login and KV calls in a real shell with both `createKv` and a caller-owned Keyv instance. Check the active user before calls: switching accounts must invalidate the old binding. Scope any saved token to its server and user.

## External consumer checks

Bundle each public entry point from outside the workspace and verify the pinned discovery hashes resolve. Check that the core and future napplet bundles import neither the relay transport nor Bun server code.
