# ChatUI

A self-hosted, multi-user chat app for models running on your own hardware. One Node process, one
data directory, every conversation a readable Markdown file. It speaks any OpenAI-compatible endpoint
(llama.cpp, vLLM, Ollama, LM Studio) and stores nothing off your machine.

## What it does today

- **Conversations as files.** `data/<user>/chats/<id>.md`, canonical Markdown with `formatVersion: 1`,
  hand-readable, exportable per chat, with a proven round-trip and no silent repair of unreadable
  files.
- **Server-owned replies.** The server persists your message, generates the reply, and streams it over
  SSE. Reload mid-reply and it reattaches. Stop it and the partial text is kept. Restart the process
  and the reply is marked interrupted with what arrived.
- **Real accounts.** Argon2id passwords, sessions stored only as SHA-256 hashes, CSRF tokens bound to
  the session, per-IP and per-account sign-in limits, and session revocation on any privilege change.
- **Markdown that is safe by construction.** GFM tables and task lists, highlighted code with a copy
  button, math, tables copyable as spreadsheet rows, links opened with `noopener noreferrer`. No raw
  HTML is ever rendered.
- **A transcript that does not fight you.** Sending pushes your message to the top; the reply grows
  into space that was already reserved, so nothing on screen moves.
- **Reasoning, labelled honestly.** A reasoning model shows `Thinking` while it thinks, then
  `Thought for 12s`, collapsible and never shifting the text around it.
- **Organising.** Pins, projects, a library of uploaded files, global search over titles and message
  text, and a `Ctrl`/`Cmd`+`K` palette.
- **Temporary chats.** A reply that is never listed, never searched, never exported, and deleted when
  you leave it — plus a startup sweep so a crashed tab cannot leave one behind.
- **Rich replies.** A small fenced block language (`chatui`) renders cards, steps, tabs, quizzes and
  charts as inert React components, and an `html`/`svg` block gets a preview only after an explicit
  click inside an opaque-origin iframe with no network and no same-origin access. The threat model was
  written first.
- **Tools.** Tool-capable models can run a calculator (a real parser, not `eval`), read the clock,
  search your earlier conversations, create a text file, and propose a memory note that is stored only
  when you press **Save note**. Chips show running, done or failed, and files land in the library.
- **Export and import.** One JSON file holds every conversation as Markdown plus your notes. Import
  shows a preview and asks what to do with conversations that already exist: skip, replace or keep
  both. Nothing is resolved silently, and an imported chat goes through the same parser as a stored
  one.
- **Backup and restore.** `npm run backup` writes a directory with a checksum per file; verify refuses a
  tampered archive, an unlisted file, or an unknown format; restore refuses to overwrite a non-empty
  data directory unless forced.
- **Admin.** Providers with write-only keys and a connection test, per-model overrides, registration
  mode, an instance notice banner, accounts, and an append-only audit log.
- **Design system, not a pile of styles.** One token layer, one accent, one icon family (Lucide),
  light and dark from the same tokens.

## Not built yet

These are gaps, not hidden features. See [docs/tech-debt.md](docs/tech-debt.md).

- Browser E2E and axe run in CI only, because Chromium needs system libraries this container cannot
  install. The CI `browser` job passes; no browser result is claimed from the development container.
- React Router is 7.18.8, the latest 7.x, rather than the 8.x the brief named. 7.9.3 failed
  `npm audit` on high-severity advisories, so it was raised; the 8.x step is still tracked (TD-03).

## Requirements

- Node.js 22.12 or newer (the container image uses 24).
- An OpenAI-compatible inference server, for example llama.cpp:

```bash
llama-server -m qwen3-8b-q4_k_m.gguf --port 8080 --host 127.0.0.1
```

## Quick start

```bash
npm install
cp .env.example .env          # point PROVIDER_BASE_URL at your server
npm run build
npm run user:create -- --username admin --admin
npm start                     # http://127.0.0.1:3000
npm run backup -- --out ./backups/first
```

Development, with hot reload and the same API mounted as a route:

```bash
npm run dev
```

A seeded demo account and conversation:

```bash
DATA_DIR=./data-demo npm run seed
# username: demo / password: demo-password-1
```

## Scripts

| Script                                               | What it does                                              |
| ---------------------------------------------------- | --------------------------------------------------------- |
| `npm run dev`                                        | React Router dev server (SSR + `/api` via a splat route)  |
| `npm run build`                                      | Client and server bundles, then the Express server bundle |
| `npm start`                                          | Production server from `build/server-main.js`             |
| `npm run typecheck`                                  | Route typegen plus `tsc --noEmit` (strict, no `any`)      |
| `npm run lint`                                       | ESLint, flat config, no `any`, no stray `console`         |
| `npm test`                                           | Vitest: 50 unit and HTTP integration tests                |
| `npm run test:e2e`                                   | Playwright with axe, desktop and phone projects           |
| `npm run verify`                                     | Format, lint, types, tests, build — the release gate      |
| `npm run user:create -- --username <name> [--admin]` | First admin or any account, password from stdin           |
| `npm run backup`                                     | Not implemented yet (see tech debt)                       |

## Configuration

Every value is validated at boot with Zod; an invalid environment stops the process with a readable
list of problems rather than running half-configured.

| Variable                                                   | Default              | Notes                                                                       |
| ---------------------------------------------------------- | -------------------- | --------------------------------------------------------------------------- |
| `DATA_DIR`                                                 | `./data`             | The only thing you need to back up                                          |
| `HOST` / `PORT`                                            | `127.0.0.1` / `3000` | Bind to loopback behind a TLS terminator                                    |
| `COOKIE_SECURE`                                            | `auto`               | `always` behind HTTPS; production defaults to secure                        |
| `ALLOW_INSECURE_HTTP`                                      | `false`              | The server refuses a public interface over plain HTTP without this          |
| `REGISTRATION_MODE`                                        | `closed`             | `open` lets anyone create an account                                        |
| `SESSION_ABSOLUTE_HOURS` / `SESSION_IDLE_MINUTES`          | `720` / `1440`       | Absolute and idle expiry                                                    |
| `OUTPUT_TOKEN_CAP`                                         | `4096`               | Per-reply token ceiling                                                     |
| `PROVIDER_NAME` / `PROVIDER_BASE_URL` / `PROVIDER_API_KEY` | —                    | Bootstraps the first provider, then `providers.json` is the source of truth |
| `PROVIDER_ALLOWED_HOSTS`                                   | —                    | Optional allowlist instead of "any non-metadata host"                       |
| `MAX_UPLOAD_BYTES` / `USER_QUOTA_BYTES`                    | 20 MiB / 1 GiB       | Upload limits                                                               |
| `TIME_ZONE`                                                | `UTC`                | Used by system prompt placeholders                                          |

## Accessibility

The bar is WCAG 2.2 AA in both themes, and it is treated as a defect when missed.

- **Keyboard.** Full operation without a mouse. The first Tab lands on a skip link. Every dialog and
  menu traps focus and restores it. Message actions stay in the tab order even while visually hidden
  on hover. `Ctrl`/`Cmd`+`K` opens search, `/` opens the composer commands, `Enter` sends,
  `Shift`+`Enter` makes a new line, `Escape` closes.
- **Streaming announcements.** The reply is not dumped into a live region token by token. A polite
  `role="status"` region receives the tail of the stream on a 700 ms debounce, then `Reply finished.`,
  so a screen reader reads new text without repeating the message.
- **Contrast.** Body text 19.5:1 light / 15.8:1 dark, secondary 5.4:1 / 7.0:1, accent 4.6:1 / 6.7:1,
  measured from the token values in `app/styles/themes.css`. Focus rings use a per-theme colour with a
  2 px offset. Status is never colour alone.
- **Reduced motion.** The OS preference and the in-app setting both remove the reasoning shimmer, all
  transitions and smooth scrolling.
- **Touch.** Targets are 44 px minimum on phones; the sidebar becomes an overlay drawer; dialogs
  become bottom sheets.
- **Text size.** Three root sizes (15/16/18 px) with no fixed-height text containers.

`docs/accessibility.md` records the findings, which were fixed, and which were deferred with a reason.

## Security posture

- Strict CSP with a hash-pinned theme script and a per-response nonce; no `unsafe-inline` scripts, no
  `unsafe-eval`. `nosniff`, `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `no-referrer`, COOP and
  CORP, a restrictive `Permissions-Policy`, HSTS, and `Cache-Control: no-store` on HTML and `/api`.
- Provider credentials are write-only: they are stored at `0600`, never returned in a response, never
  logged, and the admin UI shows only whether one exists.
- SSRF hard on every provider request: resolve, pin the address, refuse metadata and link-local
  ranges, never follow redirects, always time out.
- Uploads are sniffed, not trusted: SVG and HTML are rejected, images and text only, with size and
  quota caps, and bytes are never served as executable content.
- Malformed chat files are surfaced, never modified.

## Documentation

| Document                                             | Contents                                                                    |
| ---------------------------------------------------- | --------------------------------------------------------------------------- |
| [ARCHITECTURE.md](ARCHITECTURE.md)                   | Rendering model, HTTP boundary, storage model, recovery, invariant register |
| [docs/adr/](docs/adr)                                | Five decisions with alternatives and consequences                           |
| [docs/design-system.md](docs/design-system.md)       | Tokens, component inventory, hardcoded-value audit                          |
| [docs/design-handoff.md](docs/design-handoff.md)     | Props, states, breakpoints and edge cases per component                     |
| [docs/copy-inventory.md](docs/copy-inventory.md)     | Every user-visible string and why it says that                              |
| [docs/test-plan.md](docs/test-plan.md)               | What is unit, integration, E2E, and what is deliberately untested           |
| [docs/accessibility.md](docs/accessibility.md)       | WCAG 2.2 AA review with findings and deferrals                              |
| [docs/deploy-checklist.md](docs/deploy-checklist.md) | Release checklist, container posture, rollback triggers                     |
| [docs/tech-debt.md](docs/tech-debt.md)               | Debt register with severity and the trigger that forces a fix               |
| [.Phases/](.Phases)                                  | The phase prompts this build follows                                        |

## License

MIT. See [LICENSE](LICENSE).
