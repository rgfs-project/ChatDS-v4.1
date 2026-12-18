# ADR-0001: One Express process hosts the API and the server-rendered app

- **Status:** accepted
- **Date:** 2026-12-18
- **Deciders:** engineering

## Context

The product must serve a server-rendered app whose pages are usable before JavaScript loads, plus a
versioned JSON API, with one process per data directory and no second origin. The phase contracts
described a Vite SPA with a separate API server; the product specification asks for loaders/actions
and server rendering.

## Decision

Run React Router 7 in framework mode (file-based routes, loaders, actions, streaming SSR) inside one
Express 5 process:

- `/api/*` is a platform-neutral `(Request) => Response` dispatcher.
- Express adapts Node to that shape; in development the same dispatcher is mounted as a React Router
  splat route, so `npm run dev` needs no second server.
- The dispatcher and the SSR loaders share one `AppContext` through a `globalThis` symbol.

## Alternatives

| Option                         | Why not                                                                                                                            |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| Separate API and web processes | Two origins, CORS, duplicated auth, and an in-memory generation table split across processes.                                      |
| Next.js App Router             | Viable, but route handlers plus a custom server adapter give less control over the SSE lifecycle and the CSP nonce.                |
| TanStack Start                 | Compelling router, but its server-entry story around a custom Express host and streaming SSE was less certain than React Router's. |
| Hand-rolled SSR with Express   | Rebuilds routing, data loading and hydration for no product gain.                                                                  |

## Consequences

- One deployable, one lock file, one session cookie, one generation table. Reloads can reattach to a
  reply because the process that owns it also renders the page.
- Loaders read storage directly, so they are not subject to HTTP latency, but they also bypass the
  CSRF boundary: anything a loader does must therefore be a read.
- Client mutations must go through `/api`, which is where the CSRF and rate-limit checks live.
- React Router's `.server` convention becomes load-bearing. A component that imports a server module
  fails the build, which is the intended guard.
