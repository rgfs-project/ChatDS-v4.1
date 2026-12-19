# Phase progress

`.Phases/` holds the prompts this repository was built from. The folder is read-only input, so the
progress lives here.

| Phase                        | State                       | Evidence                                                                                       |
| ---------------------------- | --------------------------- | ---------------------------------------------------------------------------------------------- |
| 1 Foundation                 | done                        | `server/config.ts`, `server/logger.ts`, `server/storage/fsutil.ts`, `/api/health`, CI          |
| 2 llama.cpp provider and SSE | done                        | `server/providers/client.ts`, `tests/provider-stream.test.ts`                                  |
| 3 Persistence                | done                        | `shared/chat-format.ts`, `server/storage/chats.ts`, `tests/chat-format.test.ts`                |
| 4 Auth and multi-user        | done                        | Argon2id, `server/auth/`, CSRF, `tests/api.test.ts`                                            |
| 5 Providers and models       | done                        | `server/providers/models.ts`, SSRF pinning, `tests/ssrf.test.ts`                               |
| 6 Production streaming       | done                        | replay, resync, restart recovery, `tests/generations.test.ts`                                  |
| 7 Core UI                    | done                        | shell, transcript, composer, Markdown, scroll model                                            |
| 8 State and loading          | done                        | SSR loaders, `useGenerationStream`, `streamReducer`                                            |
| 9 Admin                      | done                        | accounts, providers, models, instance, audit, `tests/admin.test.ts`                            |
| 10 Mobile                    | done                        | `app/styles/phone.css`, 44 px targets                                                          |
| 11 Uploads                   | done                        | sniffing, quotas, `tests/uploads.test.ts`                                                      |
| 12 Security hardening        | done                        | CSP hash + nonce, SSRF, backup/restore, `tests/backup.test.ts`                                 |
| 13 Testing and reliability   | done except the browser job | 152 tests in 18 files; Playwright and axe are committed but unproven in this container (TD-02) |
| 14 Visual polish             | done                        | tokens, themes, measured contrast, reduced motion                                              |

Beyond the phases, three features from the product specification were also completed, each with a
document and tests:

| Feature             | Document                                                  | Code                                                         | Tests                                              |
| ------------------- | --------------------------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------- |
| Rich reply blocks   | `docs/threat-model-preview.md`                            | `shared/blocks.ts`, `app/components/Blocks.tsx`              | `tests/blocks.test.tsx`                            |
| Tools and artifacts | `ARCHITECTURE.md` INV-31…INV-34                           | `server/tools/`, `server/storage/artifacts.ts`               | `tests/tools.test.ts`, `tests/generations.test.ts` |
| Export and import   | `ARCHITECTURE.md` INV-35…INV-36, `docs/copy-inventory.md` | `shared/portability.ts`, `server/maintenance/portability.ts` | `tests/portability.test.ts`                        |

## What is deliberately not claimed

- The browser suite runs in CI only: Chromium needs system libraries this container cannot install, so
  no browser result is claimed from here. The CI `browser` job passes (13 tests, axe, both themes).
- React Router is 7.18.8, not 8.x, because that is the framework-mode API this code was written and
  tested against. It was raised from 7.9.3 to clear high-severity advisories. TD-03.
