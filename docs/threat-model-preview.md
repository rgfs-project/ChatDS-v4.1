# Threat model: rich reply blocks and previews

Written before the code, as the build order requires.

## What we are defending against

A model reply is hostile input. It is untrusted text that may be crafted by a user, by a prompt
injection in an uploaded file, or by a model that has been manipulated. Two surfaces turn that text
into something richer than a paragraph:

1. **Declarative blocks** — a fenced ` ```chatui ` code block whose JSON body becomes cards, steps,
   tabs, quizzes or charts.
2. **Preview blocks** — a fenced ` ```html ` or ` ```svg ` code block that the user may choose to
   render.

| Asset                      | Why it matters here                                                                 |
| -------------------------- | ----------------------------------------------------------------------------------- |
| The session cookie         | `HttpOnly`, but any script that runs on the app origin can still act as the user    |
| The CSRF token             | Returned by `/api/auth/session`; script on the origin can read it and post          |
| Other users' conversations | The server enforces isolation, but same-origin script can call the API as this user |
| The app's DOM and focus    | A reply must not be able to overlay the app, capture keys or steal input            |
| User trust                 | A "card" that looks like a system dialog is a phishing surface                      |

## Attack classes and the control for each

| Attack                            | Example                                                           | Control                                                                                                                                              |
| --------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Script execution                  | `<img onerror=…>`, `javascript:` href, `<script>` in a preview    | Blocks are React elements, never `dangerouslySetInnerHTML`; Markdown runs no raw-HTML plugin; previews are sandboxed iframes                         |
| Same-origin access from a preview | A preview calling `fetch('/api/chats')` with the user's cookie    | `sandbox` without `allow-same-origin` gives the frame an opaque origin: no cookies, no storage, no access to the parent                              |
| Top navigation / frame busting    | `top.location = 'https://evil.example'`                           | `sandbox` without `allow-top-navigation`; the app also sends `frame-ancestors 'none'`                                                                |
| Network exfiltration              | A preview image pointing at an attacker host with data in the URL | Preview documents carry `default-src 'none'`, so no image, script, style or font request leaves; the app's own CSP has no third-party origins either |
| Form-based data theft             | A fake login form inside a preview                                | `sandbox` without `allow-forms`; the app CSP sets `form-action 'self'`                                                                               |
| Widget spoofing                   | A block labelled "Confirm your password"                          | Block vocabulary is fixed and visually distinct; no block can render an input, a password field or a button that calls the API                       |
| Resource exhaustion               | 10 000 chart points, a 1 MB title, 500 tabs                       | Strict schema limits per block and per reply; anything over the limit is rejected whole                                                              |
| Partial/interrupted JSON          | A stream cut mid-block                                            | A block that does not parse falls back to the plain code block: content is never lost, nothing half-rendered                                         |
| Block-driven state mutation       | A quiz that "submits" an answer to the server                     | Blocks have no network access at all; quiz answers are local component state, discarded on reload                                                    |

## Invariants

- **BLK-01** No block can produce a `<script>`, an inline event handler, or a `javascript:` URL. Test:
  `tests/blocks.test.tsx` renders every block kind and asserts the markup.
- **BLK-02** A preview document is mounted only in an iframe whose `sandbox` attribute omits
  `allow-same-origin`, `allow-scripts`, `allow-forms`, `allow-top-navigation` and
  `allow-popups`. Test: same file.
- **BLK-03** A preview document is served with `default-src 'none'`. Test: the `srcDoc` is asserted to
  contain the CSP meta tag before the user markup.
- **BLK-04** A block that fails validation is shown as source, never partially rendered. Test:
  malformed and oversized payloads.
- **BLK-05** No block can call the API: the block layer imports no fetch client. Enforced by review and
  by the absence of any import of `~/lib/api` in `app/components/Blocks.tsx`.

## Residual risk

- A preview is still a document the user chose to render. It can render misleading _content_ (a fake
  "your session expired" message) without executing anything. The card around it is labelled `Preview`
  and the frame is visually distinct, but a determined attacker can still draw a convincing picture.
- SVG previews can be expensive to rasterise. The frame is capped in height and the block is
  user-initiated.
- We do not sanitise the preview markup, because the sandbox makes sanitisation unnecessary. If the
  sandbox policy ever gains `allow-scripts`, this document must be revisited: script inside an opaque
  origin is still script, and would then need a sanitiser plus a same-origin check.

## What we deliberately do not do

- No third-party sanitiser dependency: the sandbox is the control, not a regex.
- No `allow-scripts`, even for charts: charts are declarative data rendered by app code, not by model
  code.
- No auto-run of previews: the user clicks to load one.
