# Test plan

**Current state: 152 tests in 18 files, all passing in about 4 seconds** against temporary data
directories. No network, no model server, no database.

| Level                  | Tool                                 | Covers                                                                                                                                                                                                                  | Runs           |
| ---------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| Unit                   | Vitest                               | Markdown format, scroll maths, reasoning labels, security headers, SSRF, paths, upload sniffing, provider DTOs, backup integrity, the calculator parser, every tool's argument validation, block schema, stream reducer | every push     |
| Integration (HTTP)     | Vitest against the real dispatcher   | auth, CSRF, isolation, error contract, DTO shape, admin authorization                                                                                                                                                   | every push     |
| Generation integration | Vitest with a manual provider stream | terminal states, exactly-once writes, stop, replay, resync, restart recovery, tool rounds and the round limit                                                                                                           | every push     |
| Provider wire          | Vitest against a local SSE server    | `tool_calls` accumulated across deltas, tools only sent when supported, nameless deltas ignored                                                                                                                         | every push     |
| Component              | Vitest + `renderToStaticMarkup`      | Markdown never executing script or HTML, blocks and previews inert                                                                                                                                                      | every push     |
| Browser E2E            | Playwright + axe                     | sign-in, send, reasoning toggle, palette, axe in both themes                                                                                                                                                            | CI             |
| Manual                 | browser + screen reader              | accessibility tree, focus order, contrast                                                                                                                                                                               | each UI change |

## Files

| File                            | Tests | What it pins down                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/chat-format.test.ts`     | 19    | Round-trip, body and delimiter escaping, quoted-value escaping, CRLF/BOM, empty conversations, nine malformed classes                                                                                                                                                                                                                                                 |
| `tests/generations.test.ts`     | 11    | INV-05/06/07/08/13/17/20/21 against a manual stream: durable user message, one terminal state, one assistant write, closed connection does not cancel, cooperative stop keeps partial text, resync instead of skipping, `Last-Event-ID` replay, restart recovery, reasoning never resent, session revocation                                                          |
| `tests/api.test.ts`             | 13    | Health without auth, canonical errors, 401 without session, unknown-field rejection, CSRF missing and wrong, cross-user 404 and list isolation, DTO leakage, cross-origin registration, identical sign-in errors, admin 403, session token never echoed                                                                                                               |
| `tests/backup.test.ts`          | 9     | Manifest checksums, empty-directory refusal, tamper detection, unlisted file, unknown top-level entry, unknown format, byte-exact restore, non-empty refusal, forced restore displacing old data                                                                                                                                                                      |
| `tests/scroll.test.ts`          | 9     | Push-up model: spacer fills the viewport, never negative, total height constant while the reply grows, stops at zero, scroll offset, at-latest threshold, above-viewport compensation                                                                                                                                                                                 |
| `tests/markdown.test.tsx`       | 7     | Raw HTML and `javascript:` URLs stay inert, links get `noopener noreferrer`, GFM tables with copy-as-rows, fenced code with a language label, KaTeX, headings/lists/blockquotes                                                                                                                                                                                       |
| `tests/reasoning.test.ts`       | 6     | `Thinking` while reasoning streams, switch to `Thought for Ns` on the first token, elapsed label after the stream, no shimmer on stored conversations, nothing to show, duration formatting                                                                                                                                                                           |
| `tests/ssrf.test.ts`            | 7     | Metadata, link-local, broadcast and IPv6 ranges refused; loopback and private allowed; allowlist honoured; protocol and credential rejection; address pinning                                                                                                                                                                                                         |
| `tests/paths.test.ts`           | 6     | UUID-only segments, traversal attempts, containment inside `DATA_DIR`, artifact filename rules, session hash, audit month                                                                                                                                                                                                                                             |
| `tests/uploads.test.ts`         | 7     | PNG/GIF/WebP/MP3 detected by signature, SVG and HTML refused however declared, text downgrade, unknown binary refused                                                                                                                                                                                                                                                 |
| `tests/providers.test.ts`       | 4     | Provider keys never leave the layer, model resource parsing, index rebuild is lossless, temporary chats excluded and swept                                                                                                                                                                                                                                            |
| `tests/security.test.ts`        | 4     | No `unsafe-inline`/`unsafe-eval` in `script-src`, theme script pinned by hash, per-response nonce, frame/referrer/COOP headers                                                                                                                                                                                                                                        |
| `tests/tools.test.ts`           | 11    | Calculator precedence, unary and right-associative `^`, division by zero, length cap, unknown characters; strict argument schemas reject extra fields and bad JSON; current time honours the zone; chat search matches title and body; `create_file` sanitises `../../etc/passwd` and stores text plain; `suggest_memory` never saves; unknown tool answered honestly |
| `tests/blocks.test.tsx`         | 10    | Strict block union, 20-block cap, unknown block type rejected, every block rendered without `dangerouslySetInnerHTML`, preview stays unloaded until clicked, `sandbox=""` and `default-src 'none'`, parse failure falls back to source                                                                                                                                |
| `tests/portability.test.ts`     | 7     | Export is canonical Markdown with `formatVersion`, re-import previews as a conflict, skip/overwrite/copy honored, import into an empty account keeps messages, non-export JSON rejected, missing envelope rejected, no cross-account leak                                                                                                                             |
| `tests/stream.test.ts`          | 10    | Stale generation events ignored, one chip per tool call replaced in place, tool chips never from another generation or after `done`, resync, elapsed clock only while running, a notice that does not end the reply, reset                                                                                                                                            |
| `tests/generations.test.ts`     | 14    | Adds tool rounds: a tool result is appended as a `role: "tool"` message and generation continues, no tools offered to a non-tool provider, and a model that keeps calling tools stops with `TOOL_LIMIT`                                                                                                                                                               |
| `tests/provider-stream.test.ts` | 3     | Deltas assembled into one call with split arguments, `tools` and `tool_choice` in the request body, absent when not offered, nameless delta dropped                                                                                                                                                                                                                   |
| `tests/admin.test.ts`           | 5     | Last admin cannot be demoted, disabled or deleted; a demotion is allowed once a second admin exists; a role change revokes the sessions                                                                                                                                                                                                                               |

## Failure paths that have a test

| Action            | Failure path                                                               | Test          |
| ----------------- | -------------------------------------------------------------------------- | ------------- |
| Send a message    | second send while generating → `GENERATION_IN_PROGRESS`, nothing persisted | `generations` |
| Stream a reply    | client disconnects → generation continues and still persists               | `generations` |
| Stream a reply    | client reconnects with an old id → `resync`, not silence                   | `generations` |
| Stream a reply    | process restarts mid-reply → one `interrupted` message                     | `generations` |
| Stop a reply      | partial text kept with `status=cancelled`                                  | `generations` |
| Sign in           | wrong password, unknown account, rate limit, disabled account              | `api`         |
| State change      | missing or wrong CSRF token                                                | `api`         |
| Cross-user access | read and list both 404                                                     | `api`         |
| Admin route       | non-admin gets 403 server-side                                             | `api`         |
| Upload            | SVG, HTML, unknown binary refused                                          | `uploads`     |
| Backup            | tampered file, unlisted file, unknown format, non-empty target             | `backup`      |
| Read a chat       | malformed file surfaced, never rewritten                                   | `chat-format` |
| Render a reply    | raw HTML and `javascript:` URLs inert                                      | `markdown`    |
| Provider URL      | metadata host, blocked range, allowlist                                    | `ssrf`        |

## Deliberately not tested, and why

- **A live model server.** Generation is covered with a manual stream, so the terminal-state logic is
  tested without a model. The wire format against llama.cpp was not exercised here: there is no model
  server in this environment.
- **Browser E2E and axe.** `playwright.config.ts` and `tests/e2e/chat.spec.ts` exist and CI runs them,
  but Chromium cannot launch in the development container (missing `libglib-2.0`, no root). No browser
  result is claimed.
- **INV-23 and INV-26.** Enforced in code, not covered by a failing test. Recorded as TD-16 and TD-17
  in `docs/tech-debt.md`.
- **Visual regression.** No snapshot baseline; contrast is reasoned from token values in
  `docs/accessibility.md`.
- **Load and concurrency at scale.** One process per data directory is the stated limit, so there is no
  multi-instance test to write.

## Gates

```bash
npm run typecheck   # react-router typegen + tsc --noEmit
npm run lint
npm run format:check
npm run test
npm run build
npm run verify      # all of the above
```

`npm run test:e2e` needs `npx playwright install --with-deps chromium` and a Chromium-capable host.
