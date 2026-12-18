# Test plan

## What is tested, and why at that level

| Level              | Tool                               | Covers                                                                               | Runs                             |
| ------------------ | ---------------------------------- | ------------------------------------------------------------------------------------ | -------------------------------- |
| Unit               | Vitest                             | Markdown format, scroll maths, reasoning labels, security headers, config validation | every push                       |
| Integration (HTTP) | Vitest against the real dispatcher | auth, CSRF, isolation, error contract, DTO shape, rate limits                        | every push                       |
| Browser E2E        | Playwright (Chromium)              | sign-in, send, stream, resume, phone layout                                          | CI, where system libraries exist |
| Manual             | browser + screen reader            | accessibility tree, focus order, contrast                                            | each UI phase                    |

Current counts: **46 unit + integration tests** across 5 files. They run in about one second against a
temporary data directory.

### Unit: `tests/chat-format.test.ts` (19)

Round-trip (`parse(serialize(x))` equals `x`, `serialize(parse(serialize(x)))` is stable), body
escaping, delimiter escaping, quoted-value escaping of `<`, `>`, `&`, CRLF and BOM handling, empty
conversations, and every malformed class the parser must refuse: missing front matter, wrong version,
wrong key order, text before the first delimiter, unknown attribute, missing status, duplicate id,
uppercase id, trailing reasoning block.

### Unit: `tests/scroll.test.ts` (9)

The push-up model as arithmetic: spacer fills the viewport for a short conversation, is never
negative, keeps total height constant while the reply grows (checked across three growth steps),
stops shrinking once the reply exceeds the viewport, computes the scroll offset that pins a message to
the top, clamps at zero, and the "at latest" threshold.

### Unit: `tests/reasoning.test.ts` (6)

`Thinking` while reasoning streams with no answer text; the switch to `Thought for Ns` on the first
answer token; elapsed label kept after the stream ends; never shimmering on a stored conversation;
no view when there is nothing to show; duration formatting (`9s`, `1m`, `2m 5s`).

### Unit: `tests/security.test.ts` (4)

No `unsafe-inline` or `unsafe-eval` in `script-src`; the theme script is pinned by the hash of the
exact string that ships; a fresh nonce per response; frame, referrer, object and COOP headers.

### Integration: `tests/api.test.ts` (12)

Health without auth; canonical error shape for an unknown endpoint; 401 without a session; unknown
body field rejected; CSRF missing and CSRF wrong; cross-user read and list hidden behind 404; DTOs
carrying no paths, no `.md`, no `passwordHash`; cross-origin registration refused; identical answer
for a wrong password and an unknown account; the session token never echoed back.

## Deliberately not tested

- **Live provider calls.** A generation needs a real model server. The transport is unit-testable
  through the SSE parser, but token-by-token generation is not asserted here; it is exercised by hand
  against llama.cpp.
- **SSE replay and process restart** as automated tests: they need a second process and a fixture
  provider. Tracked as `INV-05/06/07/13/20/21` in `docs/tech-debt.md` with a severity, rather than
  claimed as covered.
- **Visual regression.** No snapshot baseline; contrast is checked by hand and by the token table in
  `docs/accessibility.md`.
- **Browser E2E in this environment.** The Playwright harness is committed, but Chromium cannot launch
  in the build container this was developed in (missing `libglib-2.0`), so no browser run is claimed.

## Failure-path coverage for each new surface

The rule from the brief: a feature is not implemented if only the happy path exists. For each
user-facing action, the failure path that must exist and be tested or verified by hand:

| Action                | Failure path                                                          | State                    |
| --------------------- | --------------------------------------------------------------------- | ------------------------ |
| Send a message        | provider down → error turn with Retry, text preserved                 | implemented, manual      |
| Stream a reply        | connection drops → `EventSource` reconnects with `Last-Event-ID`      | implemented, manual      |
| Stream a reply        | process restarts mid-reply → `status=interrupted` with partial text   | implemented, manual      |
| Upload a file         | SVG/HTML rejected, oversize rejected, quota rejected                  | implemented, unit        |
| Delete a chat         | confirmation names the entity, then a 404 on the next load is handled | implemented, manual      |
| Sign in               | wrong password, disabled account, rate limit                          | implemented, integration |
| Change password       | wrong current password                                                | implemented, integration |
| Read a malformed chat | `CONVERSATION_MALFORMED`, file untouched                              | implemented, unit        |

## Gates

```bash
npm run typecheck   # react-router typegen + tsc --noEmit
npm run lint
npm run format:check
npm run test
npm run build
npm run verify      # all of the above
```

`npm run test:e2e` requires `npx playwright install chromium` and the Chromium system libraries.
