# ADR-0003: Replies are owned by the server and streamed over SSE

- **Status:** accepted
- **Date:** 2026-12-18
- **Deciders:** engineering

## Context

A reply takes tens of seconds and must survive a reload, a dropped connection, and a process restart.
It must be written to disk exactly once, and the client must be able to stop it.

## Decision

- `POST /api/generations` persists the user message, creates a generation, returns `202` with its id,
  and runs the provider call in the background.
- `GET /api/generations/:id/stream` is SSE: monotonic `id`, `: ping` every 15 s, events `status`,
  `delta`, `reasoning`, `done`, `error`, `resync`. `Last-Event-ID` (or `?lastEventId=`) replays from
  the buffer; if the requested id is older than the buffer, the server sends `resync` instead of
  pretending continuity.
- The generation buffers its events and keeps subscribers in a set. Closing a connection removes only
  that subscriber: it never aborts the generation.
- A terminal state is reached once, guarded by a `persisted` flag, and the assistant block is written
  under the conversation lock. Writing is idempotent: if the message id is already in the file, the
  write is skipped.
- Snapshots in `_system/generations/` let startup recovery turn a non-terminal generation into one
  `interrupted` message with its partial text.

## Alternatives

| Option                                   | Why not                                                                                                                         |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Generate in the browser, POST the result | A reload loses the reply; a closed tab loses the reply; two tabs can write it twice.                                            |
| WebSocket                                | Bidirectional, but this app only needs server → client events plus ordinary POSTs, and SSE survives proxies with less ceremony. |
| Long-polling                             | More round trips, more state, worse latency for token streams.                                                                  |
| Client-side `EventSource` only           | Cannot set headers, but it reconnects with `Last-Event-ID` natively, which is exactly the resume behaviour needed.              |

## Consequences

- Reload, network drop and restart all have defined behaviour: reattach, replay, interrupt.
- The process must hold generation state in memory, which is why one process per data directory is a
  constraint rather than a preference.
- Stopping is cooperative: abort the controller, mark `cancelled`, persist whatever text arrived.
