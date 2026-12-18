# ADR-0005: Strict CSP with a hash-pinned theme script and a per-response nonce

- **Status:** accepted
- **Date:** 2026-12-18
- **Deciders:** engineering

## Context

The document needs one inline script before first paint to apply the stored theme, otherwise users
see a flash of the wrong theme. It also needs React's streaming bootstrap scripts. `unsafe-inline`
would allow any injected inline script in both cases.

## Decision

```
default-src 'self';
script-src 'self' 'sha256-<theme script>' 'nonce-<random>';
style-src 'self' 'unsafe-inline';
img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:;
connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self';
frame-ancestors 'none'
```

- The theme script is a single constant (`app/lib/appearance.ts`). The server hashes that constant at
  boot, so the policy cannot drift from the script.
- React's bootstrap scripts get a fresh nonce per response, passed to the SSR entry through a request
  header set by the Express middleware and read by `entry.server.tsx`.
- `style-src 'unsafe-inline'` is required by KaTeX's inline styles and by the spacer height; script
  execution remains closed.
- Also set: `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, COOP/CORP
  `same-origin`, a restrictive `Permissions-Policy`, HSTS, and `Cache-Control: no-store` on HTML and
  on `/api`.
- Development only: Vite injects inline module scripts, so the dev server relaxes `script-src`. It
  never enables `unsafe-eval`.

## Alternatives

| Option                     | Why not                                                                                              |
| -------------------------- | ---------------------------------------------------------------------------------------------------- |
| `unsafe-inline`            | Would make the CSP decorative.                                                                       |
| Nonce only, no hash        | Works, but the theme script is a constant across responses; hashing pins exactly the bytes we wrote. |
| External theme script file | Adds a blocking request before first paint, reintroducing the flash.                                 |
| `strict-dynamic`           | Requires nonce-only policies for scripts and weakens the guarantee for third-party bundles.          |

## Consequences

- Changing the theme script requires no policy edit: the hash is derived.
- A hash mismatch fails closed: the theme simply does not apply, and the app stays usable.
- Tests assert the header shape so a refactor cannot silently drop it (`tests/security.test.ts`).
