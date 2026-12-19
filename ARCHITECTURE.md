# Architecture

ChatUI is one Node process serving a server-rendered React app and a versioned JSON API from the
same origin. Everything it stores is a file under one data directory.

## Decisions in one line each

| ID   | Decision                                                                    | Record                                             |
| ---- | --------------------------------------------------------------------------- | -------------------------------------------------- |
| D-01 | One Express process serves both `/api` and the SSR app                      | [ADR-0001](adr/0001-single-process-ssr-host.md)    |
| D-02 | Conversations are canonical Markdown with `formatVersion: 1`                | [ADR-0002](adr/0002-markdown-canonical-storage.md) |
| D-03 | Replies are generated server-side and streamed over SSE                     | [ADR-0003](adr/0003-server-owned-generations.md)   |
| D-04 | Sessions are opaque tokens stored as SHA-256 hashes; CSRF is session-bound  | [ADR-0004](adr/0004-session-and-csrf-model.md)     |
| D-05 | Strict CSP with a hash-pinned inline theme script plus a per-response nonce | [ADR-0005](adr/0005-content-security-policy.md)    |

## Rendering model

- The app is React Router 7 in framework mode: file-based routes, loaders and actions, streaming SSR.
- `app/root.tsx` owns the document. It emits one inline script that sets `data-theme`, `data-accent`,
  `data-text-size` and `data-reduced-motion` before first paint, so there is no theme flash. That
  script is a constant (`app/lib/appearance.ts`) and its SHA-256 is in the CSP.
- Route loaders read through the server storage layer directly (no HTTP hop). Route components read
  DTOs from the loader. Client mutations go to `/api` with a session cookie and a CSRF header.
- Server-only modules end in `.server.ts` (`app/lib/*.server.ts`). React Router strips them from the
  client bundle; the build fails if a component imports one.

### Why loaders read storage, and the streaming break-out

A generation is owned by the process (`server/generations/manager.ts`), so a loader can report
`activeGenerationId` for a conversation. That is what lets a reload reattach to a reply in flight.
Both the Express server and the SSR bundle share one `AppContext` through a `globalThis` symbol
(`server/singleton.ts`), so there is never a second in-memory generation table.

## HTTP boundary

- `server/main.ts` builds the Express app: security headers, static assets, `/api/*`, then SSR, then
  a 404.
- `/api/*` is implemented as a platform-neutral `(Request) => Response` dispatcher
  (`server/api/index.ts`). Express adapts Node to that shape (`server/http/bridge.ts`), and in
  development the same dispatcher is mounted as a React Router splat route (`app/routes/api.$.ts`).
  One code path, two hosts.
- Every route declares `auth: public | user | admin` and is matched by an explicit path table. There
  is no dynamic routing library, so a request cannot reach a handler it was not matched to.
- Every body is parsed by a Zod `strictObject` that rejects unknown keys. Every response is built
  from an explicit DTO (`shared/dto.ts`). Cross-user access returns `404`, never `403`.

### Error contract

```json
{ "error": { "code": "VALIDATION", "message": "The request body is not valid", "details": {} } }
```

`details` never carries stack traces, paths, upstream bodies, or secrets.

## Storage model

```text
data/
├── <user-uuid>/
│   ├── user.json                 account record, password hash never leaves storage
│   ├── chats/<chat-id>.md        canonical conversation, formatVersion 1
│   ├── chat-meta.json            pin, project, per-chat model, temporary flag, title lock
│   ├── projects.json             project names
│   ├── preferences.json          appearance per account (server copy)
│   ├── profile/profile.json      display name, bio
│   ├── memories/<id>.md          notes injected into every prompt
│   ├── attachments/<id>/         blob + meta.json (sniffed type, sha-256, size)
│   └── index/chats.json          derived, deletable, rebuildable
└── _system/
    ├── providers.json            provider config including keys (0600)
    ├── settings.json             instance settings and per-model overrides
    ├── users.index.json          derived username → id map
    ├── sessions/<sha256>.json    server-side sessions
    ├── generations/<id>.json     in-flight generation snapshots for crash recovery
    └── audit/<yyyy-mm>.jsonl      append-only admin audit log
```

Rules:

- Path construction is centralised in `server/paths.ts`. It accepts only canonical lowercase UUIDs
  and a fixed set of file names, and asserts every resolved path stays inside `DATA_DIR`.
- Writes go through `writeFileAtomic`: temp file in the same directory, `fsync`, `rename`, `fsync`
  the directory. Startup removes only temp files matching the temp naming pattern.
- Locks are keyed per conversation, per attachment, per user registry and per derived index
  (`server/locks.ts`).
- A chat file that fails to parse is never repaired, rewritten or deleted. It is listed as unreadable
  and loading it returns `CONVERSATION_MALFORMED`.

### Crash recovery

`GenerationManager.recoverAtStartup()` reads `_system/generations/*.json`. Any snapshot still marked
`running` is turned into one assistant block with `status=interrupted` and its partial text, so no
generation survives a restart as non-terminal and nothing is written twice. Snapshot files are then
removed.

## Prompt assembly

System messages from the file, then memory notes, then the model's system prompt template with
`{username}`, `{date}`, `{time}` and `{timeZone}` substituted, then user and assistant bodies in
order. Reasoning blocks are never sent back. Token budget is the model context minus the reserved
output; the oldest whole messages are dropped until it fits. If system plus the newest user message
alone do not fit, the request fails with `CONTEXT_TOO_LARGE` before the provider is called.

## Provider integration

OpenAI-compatible over `node:http`/`node:https` with a pinned `lookup`, so the address that was
validated is the address that is dialled:

- resolve the host, refuse link-local, cloud-metadata and broadcast ranges always;
- private and loopback hosts allowed by default (self-hosted), restricted to an allowlist when
  `PROVIDER_ALLOWED_HOSTS` is set;
- never follow redirects, enforce a timeout, one semaphore per provider (concurrency);
- only send images or audio to models that advertise those modalities;
- enable tool calls and the think toggle only when the provider advertises them.

## Invariant register

Each invariant names the test that fails if it breaks.

| ID     | Invariant                                                                               | Enforcement                                       | Test                        |
| ------ | --------------------------------------------------------------------------------------- | ------------------------------------------------- | --------------------------- |
| INV-01 | Every API error uses the contract; unhandled errors become `INTERNAL` with no internals | `server/api/index.ts`                             | `tests/api.test.ts`         |
| INV-02 | Every body is schema-validated and unknown fields rejected                              | `server/api/router.ts`                            | `tests/api.test.ts`         |
| INV-03 | Responses are DTOs: no secrets, hashes or paths                                         | `shared/dto.ts`, `toPublicUser`                   | `tests/api.test.ts`         |
| INV-04 | Provider credentials never reach the browser                                            | `toPublicProvider`                                | `tests/providers.test.ts`   |
| INV-05 | A generation reaches exactly one terminal state                                         | `GenerationManager.finish`                        | `tests/generations.test.ts` |
| INV-06 | Closing an SSE connection never cancels a generation                                    | `subscribe` cancel handler                        | `tests/generations.test.ts` |
| INV-07 | The assistant message is written exactly once                                           | `persistAssistant` idempotence                    | `tests/generations.test.ts` |
| INV-08 | The user message is durable before `202`                                                | `GenerationManager.start`                         | `tests/generations.test.ts` |
| INV-09 | `formatVersion: 1` round-trips exactly                                                  | `shared/chat-format.ts`                           | `tests/chat-format.test.ts` |
| INV-10 | Malformed conversations are never modified                                              | `ChatStore.mutate` guard                          | `tests/chat-format.test.ts` |
| INV-11 | The index is derived and deletable                                                      | `ChatStore.rebuildIndex`                          | `tests/providers.test.ts`   |
| INV-12 | No path contains request-controlled input                                               | `server/paths.ts`                                 | `tests/paths.test.ts`       |
| INV-13 | One non-terminal generation per conversation                                            | `active` map guard                                | `tests/generations.test.ts` |
| INV-14 | Identity comes only from server state                                                   | `resolveActor`                                    | `tests/api.test.ts`         |
| INV-15 | No cross-user access, ever (404)                                                        | per-user paths                                    | `tests/api.test.ts`         |
| INV-16 | Every state change needs CSRF or same-origin                                            | `server/api/index.ts`                             | `tests/api.test.ts`         |
| INV-17 | Privilege change revokes sessions                                                       | `sessions.revokeAllForUser`                       | `tests/generations.test.ts` |
| INV-18 | Only validated `(provider, model)` pairs are sent                                       | `ModelCatalog.resolve`                            | `tests/providers.test.ts`   |
| INV-19 | Provider endpoints pass SSRF validation                                                 | `resolveProviderTarget`                           | `tests/ssrf.test.ts`        |
| INV-20 | SSE replay never silently skips events                                                  | `subscribe` resync                                | `tests/generations.test.ts` |
| INV-21 | No non-terminal generation after restart                                                | `recoverAtStartup`                                | `tests/generations.test.ts` |
| INV-22 | Rendered Markdown never executes script or HTML                                         | `Markdown.tsx` (no `rehype-raw`)                  | `tests/markdown.test.tsx`   |
| INV-23 | A stale response never overwrites newer state                                           | `streamReducer` stale-generation guard            | `tests/stream.test.ts`      |
| INV-24 | Admin authorization is server-side on every route                                       | `auth: "admin"` route table                       | `tests/api.test.ts`         |
| INV-25 | Secrets are write-only                                                                  | `toPublicProvider`                                | `tests/providers.test.ts`   |
| INV-26 | There is always one active admin                                                        | `guardLastAdmin`                                  | `tests/admin.test.ts`       |
| INV-27 | Attachment bytes are never served as executable content                                 | `sniffMediaType` + `text/plain`                   | `tests/uploads.test.ts`     |
| INV-28 | Storage paths never derive from an uploaded filename                                    | UUID-only path segments                           | `tests/paths.test.ts`       |
| INV-29 | A reply block never becomes executable markup                                           | `shared/blocks.ts` strict union, plain React only | `tests/blocks.test.tsx`     |
| INV-30 | An HTML preview runs only in an opaque origin with no network, on request               | `sandbox=""` iframe + explicit Load preview       | `tests/blocks.test.tsx`     |
| INV-31 | A tool never runs arguments it could not validate                                       | zod per tool, `executeTool` catch-all             | `tests/tools.test.ts`       |
| INV-32 | Tool rounds are bounded, so a model cannot loop forever                                 | `MAX_TOOL_ROUNDS` then `TOOL_LIMIT`               | `tests/generations.test.ts` |
| INV-33 | Files a reply creates are served as `text/plain` with `nosniff`                         | `GET /api/artifacts/:id/raw`                      | `tests/tools.test.ts`       |
| INV-34 | A memory suggestion is never stored without an explicit user action                     | `suggest_memory` returns `saved: false`           | `tests/tools.test.ts`       |
| INV-35 | No import resolves a conflict silently                                                  | `resolution` is required to write over a chat     | `tests/portability.test.ts` |
| INV-36 | An imported chat passes the same parser as an on-disk chat                              | `parseChatFile` in `applyImport`                  | `tests/portability.test.ts` |

Every invariant above now has a test that fails if it breaks. The remaining open items in
[docs/tech-debt.md](docs/tech-debt.md) are about environment and polish, not behaviour.

## Deviations from `.Phases/00-contracts.md`

The pasted product specification outranks the phase contracts where they disagree. Recorded
deviations:

1. **Router and host.** Contracts describe a Vite SPA with a separate API process. Built as React
   Router 7 framework mode with Express 5 hosting both (D-01).
2. **React Router version.** The design brief named React Router 8; this repo pins 7.18.8, the latest
   7.x, whose framework-mode API is the one implemented and tested here. It was raised from 7.9.3 after
   that version failed `npm audit` on a high-severity advisory set (XSS, open redirect, turbo-stream
   RCE, DoS). Moving to 8.x is the remaining step and is tracked in the tech-debt register.
3. **Chat attributes.** Pins, projects, per-chat model and the temporary flag live in
   `data/<user>/chat-meta.json` rather than the frozen four-key front matter, which stays exactly as
   specified.
4. **Attachment upload** is a raw-body `POST /api/attachments` with `X-Filename` rather than
   multipart, which removes a parser from the trusted surface.
