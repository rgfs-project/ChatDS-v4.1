# ADR-0004: Opaque sessions stored as hashes, CSRF bound to the session

- **Status:** accepted
- **Date:** 2026-12-18
- **Deciders:** engineering

## Context

The app is multi-user, self-hosted, and has no external identity provider. A session cookie is the
only credential on every request, so it must be worthless if the data directory leaks.

## Decision

- Passwords: Argon2id (`@node-rs/argon2`, maintained, prebuilt) with 19 MiB memory, 2 iterations.
  Minimum 10 characters. Never logged, never returned.
- Sessions: 256-bit random token in an `HttpOnly`, `SameSite=Lax` cookie, `Secure` when the instance
  is served over HTTPS. Only the SHA-256 of the token is stored
  (`_system/sessions/<hash>.json`), so the directory contains no usable session.
- Absolute and idle expiry, both configurable. A session is revoked on sign-out, on password change,
  and on any role or status change (`revokeAllForUser`).
- CSRF: a second random token stored in the session record, returned by `GET /api/auth/session`, and
  required as `X-CSRF-Token` on every non-GET request. Routes without a session (sign-in, register)
  require a same-origin `Origin` header or `Sec-Fetch-Site`.
- Login compares a constant-ish path: an unknown username still runs a password hash so timing does
  not distinguish it, and both cases return the same message.
- Rate limits: per IP and per account on sign-in, per IP on registration, per user on generations,
  uploads and admin actions.

## Alternatives

| Option                                 | Why not                                                                                          |
| -------------------------------------- | ------------------------------------------------------------------------------------------------ |
| JWT in a cookie                        | Cannot be revoked server-side without a denylist, which is a session store with extra steps.     |
| Signed cookie payload (`iron-session`) | Smaller, but can be replayed until expiry and cannot revoke a device.                            |
| Basic auth                             | No sign-in screen, no per-user roles, no revocation.                                             |
| `SameSite=Strict`                      | Breaks the "follow a link into the app while signed in" case; `Lax` plus a CSRF token covers it. |

## Consequences

- Revocation is immediate and device-specific.
- Every authenticated request costs one file read (mitigated by a 60 s touch cache); a shared cache
  would be the next step, not a requirement at this scale.
- The token is readable by JavaScript unless the CSP holds; the CSP is therefore part of the session
  threat model, not decoration.
