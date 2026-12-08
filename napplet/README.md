# KV Inspector napplet

A [napplet](https://github.com/napplet/napplet) for inspecting and managing your data on a cvm-kv server. It runs inside a napplet shell, which provides your Nostr account and the encrypted ContextVM connection, and it doubles as a working example of the [client library](../client/README.md#napplets): every call goes through `nappletConnect` from `@hzrd149/cvm-kv/napplet` and `createKv` from `@hzrd149/cvm-kv`.

## What it does

- **Connect.** Paste the server's `nprofile` (or an `npub` / hex key followed by relay URLs). The inspector lists the server's tools and checks all nine against the [v1 schema hashes](../spec/v1/tool-hashes.json). On a mismatch it shows which tools differ and lets you connect anyway.
- **Log in.** With a saved token it resumes silently. Otherwise it asks the server for a challenge and your shell signs the proof (kind 21316, sent only to the server's relays). Accounts not on the server's allowlist see that reason.
- **Entries.** Scan a namespace page by page (25–500 per page), load more or everything, filter loaded keys, and look up an exact key that has not been loaded yet. View any value as formatted JSON with its type and encoded size. Create, edit, duplicate, re-read and delete entries; write with a relative TTL or an absolute expiry. Select keys to delete them in bulk. Import an object or an exported array of entries, export what is loaded, or clear the namespace after typing its name.
- **Tools.** Call any tool the server lists with raw JSON arguments, prefilled with an example for the current namespace. See the unmodified result (`structuredContent`, `content`, `isError`), its timing, the tool's input and output schemas, and a history of calls. Logging in or out here keeps the rest of the inspector in step.
- **Session.** The server and account keys, the full `nprofile`, the login state, and the schema comparison. Log out (revokes the token and its sessions), sign a fresh proof, forget the saved token, or disconnect.

The server cannot list namespaces, so the inspector remembers the ones you open per server and account. The server does not report when a key expires, so the inspector cannot show it.

## Shell capabilities

| Domain | Required | Used for | Without it |
| --- | --- | --- | --- |
| `cvm` | yes | Every tool call, over the shell's encrypted session | — |
| `identity` | yes | The account that logs in; calls stop if it changes | — |
| `outbox` | yes | Signing the login proof | — |
| `storage` | no | Recent servers, opened namespaces, login tokens | Kept until the napplet closes |
| `theme` | no | The shell's colors | System light or dark |
| `keys` | no | Shortcuts: switch tab, reload, new entry, filter, run tool | Buttons only |

`src/naps.ts` drives both the manifest's `requires`/`optional` tags and the notice shown in a shell that lacks a required domain. There is no relay, network or browser-storage access in napplet code. Login tokens are bearer secrets; they are kept only in the shell's per-napplet storage, scoped to server and account.

## Layout

The napplet fills its frame at any size. Below 480 px wide it shows the list or the selected entry; from 480 px the list and entry side by side; from 900 px a namespace column as well. The tool console splits into arguments and result from 720 px.

## Development

From the repository root:

```sh
bun install --frozen-lockfile
bun run napplet:dev                  # Kehto Paja runtime with Vite HMR; opens the runtime URL
bun run napplet:dev:vite             # Vite alone (an asset server, not a napplet runtime)
bun run napplet:type-check
bun run napplet:test                 # pure modules; also part of the root `bun test`
bun run napplet:build                # one self-contained dist/index.html plus .nip5a-manifest.json
bun run napplet:preview              # serve the built dist/
bun run napplet:test:conformance     # build, then NIP-5D conformance in Chromium
bun run napplet:test:conformance:ui  # live conformance report, rebuilding on change
bun run napplet:deploy --dry-run     # build and show the manifest that would be published
bun run napplet:deploy               # build, sign with the configured signer, publish
```

Paja's identity starts anonymous, so the inspector shows its signed-out state; `bun run dev --identity-mode fixed --identity-pubkey <hex>` (from `napplet/`) previews the signed-in screens. Other options, such as `--theme light`, are forwarded to `kehto paja` the same way; `PAJA_RELAYS` and `PAJA_NO_OPEN=1` change the relays and skip opening a browser. Deployment metadata (relays, Blossom servers, signer) is in `.napplet/config.yaml`. `napplet:deploy` downloads the napplet CLI release pinned in `scripts/deploy.ts`, checks its SHA-256, and caches it under `node_modules/.cache/napplet/`; extra arguments go to `napplet deploy`, which defaults here to `--format current --no-zapstore`.
