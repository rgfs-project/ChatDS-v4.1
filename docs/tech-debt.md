# Tech-debt register

Severity is about user harm, not effort. "Trigger" is the condition that forces the fix.

| ID    | Item                                                                                                                                                                      | Severity | Status                                                                                                              | Trigger to fix                                                |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| TD-01 | Generation invariants (INV-05/06/07/13/20/21) had no automated test                                                                                                       | high     | closed — `tests/generations.test.ts` drives a manual provider stream through every terminal path                    | Any new terminal state                                        |
| TD-02 | Browser E2E and axe cannot run in the development container (Chromium needs system libraries); harness and CI job are committed but unproven                              | high     | open                                                                                                                | The first environment where the `browser` job runs            |
| TD-03 | React Router pinned to 7.9.x while the brief named 8.x                                                                                                                    | medium   | open                                                                                                                | Before the first public release, or a 7.x security advisory   |
| TD-04 | Temporary chats had storage support but no UI toggle                                                                                                                      | medium   | closed — chat menu entry, header badge, delete-on-leave, startup sweep                                              | —                                                             |
| TD-05 | Rich reply blocks (cards, tabs, charts, quizzes) and the sandboxed HTML preview are not implemented                                                                       | medium   | closed — `shared/blocks.ts`, `app/components/Blocks.tsx`, threat model first, 10 tests                              | —                                                             |
| TD-06 | Tools (calculator, file creation, memory suggestions) are not implemented; the capability flag gates nothing                                                              | medium   | closed — `server/tools/`, provider `tool_calls` parsing, four tool rounds, artifacts and chips, 14 tests            | —                                                             |
| TD-07 | Import with per-conflict resolution is not implemented; export is                                                                                                         | medium   | closed — `GET /api/export`, `POST /api/import/preview`, `POST /api/import` with skip/overwrite/copy, 7 tests        | —                                                             |
| TD-08 | The backup/restore CLI was a stub                                                                                                                                         | high     | closed — `server/maintenance/backup.ts`: manifest schema, checksums, unknown-entry refusal, non-destructive restore | —                                                             |
| TD-09 | Rate limits are in-process, so a restart clears them                                                                                                                      | low      | open                                                                                                                | Multiple instances (unsupported) or an observed abuse pattern |
| TD-10 | Session lookup reads one file per request; no shared cache                                                                                                                | low      | open                                                                                                                | Measured p95 above 50 ms on `/api/*`                          |
| TD-11 | `--faint` is 2.9:1 on light paper                                                                                                                                         | medium   | closed — light `#6b6b70` (5.3:1), dark `#8b8b92` (5.7:1); measured on paper, shell and sunk                         | —                                                             |
| TD-12 | Hardcoded colours remain in five places (hover wash, focus shadow, scrim, syntax palette, spacer height)                                                                  | low      | open                                                                                                                | The next visual change that touches those components          |
| TD-13 | No i18n layer; all copy is English and inline                                                                                                                             | low      | open                                                                                                                | A second locale request                                       |
| TD-14 | `chat-meta.json` is a second file per user that can drift from the chat files                                                                                             | low      | open                                                                                                                | The first inconsistent pin or project report                  |
| TD-15 | Model catalog is discovered per provider with a 60 s cache and no admin-visible model list                                                                                | low      | open                                                                                                                | When an admin cannot tell why a model is missing              |
| TD-16 | INV-23 (a stale response must not overwrite newer state) is enforced by construction — one in-flight stream per chat, revalidate only on settle — but has no failing test | medium   | closed — `app/lib/streamReducer.ts` rejects stale generation ids, covered by `tests/stream.test.ts`                 | —                                                             |
| TD-17 | INV-26 (always one active admin) has no test; the guard is exercised only by hand                                                                                         | medium   | closed — `tests/admin.test.ts` (last-admin demote/disable, self-delete, second-admin demotion, session revocation)  | —                                                             |

## Remaining items

TD-02 (no Chromium in this container), TD-03 (router pin), TD-09 (in-process rate limits), TD-10
(session lookup per request), TD-12 (five hardcoded colours), TD-13 (no i18n), TD-14 (`chat-meta.json`
drift) and TD-15 (model discovery cache) are open by decision, each with a trigger above. Nothing
else known is missing: every item in the build order has code, tests and a matching document.

## Shortcuts taken deliberately

- **Raw-body uploads** instead of multipart: one fewer parser in the trusted path, at the cost of
  clients needing `X-Filename`. Revisit only if a browser client cannot set headers (all modern ones
  can).
- **Per-user `chat-meta.json`** instead of extending the frozen front matter: keeps the declared format
  at `formatVersion: 1`.
- **Loaders read storage directly**, bypassing the CSRF boundary. Only reads are allowed there; a
  write in a loader would be a defect, not a shortcut.
- **`globalThis` singleton** for the app context instead of dependency injection: one process, one
  context, and it makes the SSR bundle and the Express bundle share the generation table.
