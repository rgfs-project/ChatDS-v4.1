# Tech-debt register

Severity is about user harm, not effort. "Trigger" is the condition that forces the fix.

| ID    | Item                                                                                                                                 | Severity | Trigger to fix                                                                                                |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------ | -------- | ------------------------------------------------------------------------------------------------------------- |
| TD-01 | Generation invariants (INV-05/06/07/13/20/21) are enforced in one place but have no automated test; they were verified by hand       | high     | Any change to `server/generations/manager.ts`, or the first incident involving a duplicated or lost reply     |
| TD-02 | Browser E2E and axe cannot run in the development container (Chromium needs system libraries); the harness is committed but unproven | high     | The first environment where `npx playwright install --with-deps chromium` runs — wire the CI job there        |
| TD-03 | React Router pinned to 7.9.x while the brief named 8.x                                                                               | medium   | Before the first public release, or when a security advisory lands for 7.x                                    |
| TD-04 | Temporary chats have DTO and storage support but no UI toggle, so the feature is not delivered                                       | medium   | Any user asking for non-persisted chats; do not claim it before the toggle and the delete-on-leave path exist |
| TD-05 | Rich reply blocks (cards, tabs, charts, quizzes) and the sandboxed HTML preview are not implemented                                  | medium   | A reply that needs them, and only after the threat model is written                                           |
| TD-06 | Tools (calculator, file creation, memory suggestions) are not implemented; the provider capability flag exists and gates nothing     | medium   | The first tool-capable model deployment                                                                       |
| TD-07 | Import (with per-conflict choice) is not implemented; export is                                                                      | medium   | Any restore drill, which currently requires the CLI                                                           |
| TD-08 | The backup/restore CLI verifies nothing yet — `npm run backup` points at a file that does not exist                                  | high     | Before the first production backup is relied upon                                                             |
| TD-09 | Rate limits are in-process, so a restart clears them                                                                                 | low      | Multiple instances (unsupported today) or an observed abuse pattern                                           |
| TD-10 | Session lookup reads one file per request; the 60 s touch cache helps but there is no shared cache                                   | low      | Measured p95 above 50 ms on `/api/*`                                                                          |
| TD-11 | `--faint` is 2.9:1 on light paper                                                                                                    | medium   | A user report, or a WCAG 2.2 AA audit failure on placeholder text                                             |
| TD-12 | Hardcoded colours remain in five places (hover wash, focus shadow, scrim, syntax palette, spacer height)                             | low      | The next visual change that touches those components                                                          |
| TD-13 | No i18n layer; all copy is English and inline                                                                                        | low      | A second locale request                                                                                       |
| TD-14 | `chat-meta.json` is a second file per user that can drift from the chat files                                                        | low      | The first inconsistent pin/project report                                                                     |
| TD-15 | Model catalog is discovered per provider with a 60 s cache and no admin-visible model list                                           | low      | When an admin cannot tell why a model is missing                                                              |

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
