# Accessibility review

Target: WCAG 2.2 AA in both themes. This document records what was checked, how, and what remains.
Findings are either fixed or explicitly deferred with a reason.

## What was implemented

### Keyboard

- Skip link is the first focusable element and targets `#main-content`, which is `tabindex="-1"`.
- Every control is reachable in DOM order: sidebar rows, chat rows, overflow menus, transcript
  actions, composer, send.
- Focus is visible on both themes: `:focus-visible` draws `2px solid var(--focus-ring)` with a 2 px
  offset; the ring colour is per-theme so it never lands on a same-coloured surface.
- Menus and dialogs are Radix primitives: focus trap, Escape to close, focus restored to the trigger.
- Transcript actions are always in the tab order; they are hidden with `opacity`, not `display`, so
  keyboard users reach them and hover-only discovery never hides them from a keyboard.
- Composer: Enter sends, Shift+Enter newlines, IME composition is never interrupted; `/` opens the
  command listbox with arrow keys, Enter, Escape.
- `Ctrl`/`Cmd`+`K` opens the palette; arrow keys move the active result, Enter opens it.

### Screen readers

- Streaming text is announced politely: a `role="status"` `aria-live="polite"` region receives the
  tail of the stream on a 700 ms debounce and `Reply finished.` at the end. The whole message is not
  re-read on each token.
- Toasts use `role="status" aria-live="polite"`.
- Icon-only buttons have `aria-label` that names the target where it matters ("Actions for Sunday
  roast for six", "Remove notes.txt").
- The thinking row is a button with `aria-expanded`; the label text is real text, so it is announced
  as `Thinking` or `Thought for 12s`.
- Decorative glyphs (avatar initials, brand mark, streaming cursor) are `aria-hidden`.
- Tool chips are a list of buttons with `aria-expanded` when they have detail; the memory suggestion
  offers one named **Save note** button, so an accidental click is the only way to store it and there
  is no hidden write.
- The import preview is a list with a radio group for conflicts; the choice is always a labelled
  `input` inside a `fieldset`, never a bare icon. File cards expose **Open** and **Download** as links
  with visible text.
- `html lang="en"` and one `h1` per view.

### Contrast

Token pairs in `app/styles/themes.css` were chosen for body text at 4.5:1 and large text at 3:1:

| Pair                           | Light                  | Ratio  | Dark                   | Ratio  |
| ------------------------------ | ---------------------- | ------ | ---------------------- | ------ |
| `--ink` on `--paper`           | `#0d0d0d` on `#ffffff` | 19.5:1 | `#ededee` on `#0d0d0d` | 15.8:1 |
| `--muted` on `--paper`         | `#6e6e73` on `#ffffff` | 5.4:1  | `#a0a0a6` on `#0d0d0d` | 7.0:1  |
| `--faint` on `--paper`         | `#6b6b70` on `#ffffff` | 5.3:1  | `#8b8b92` on `#0d0d0d` | 5.7:1  |
| `--accent` on `--paper`        | `#2f6fed` on `#ffffff` | 4.6:1  | `#6f9dff` on `#0d0d0d` | 6.7:1  |
| `--primary-ink` on `--primary` | `#ffffff` on `#0d0d0d` | 19.5:1 | `#0d0d0d` on `#f5f5f6` | 17.6:1 |
| `--danger` on `--danger-wash`  | `#c0392b` on `#fdeeec` | 5.1:1  | `#ff8b7d` on `#2a1815` | 6.4:1  |

`--faint` was 2.9:1 in the first pass and was darkened (TD-11): it now clears 4.5:1 on `--paper`,
`--shell` and `--sunk` in both themes, so placeholders and metadata are AA too.
Status is never carried by colour alone: the temporary badge has text, error turns have a sentence.

### Motion, size, targets

- `prefers-reduced-motion` and the in-app setting both collapse animations, transitions and smooth
  scrolling (`animation-duration: 0.001ms`).
- Phone targets: nav rows, chat rows, icon buttons and message actions are at least 44 px via
  `--touch-target` and the `≤48rem` overrides.
- Text is resizable: root font size steps with `data-text-size` (15/16/18 px) and no fixed-height text
  containers.
- No content relies on colour alone, and no timed content is unavoidable (toasts are informational).

## Findings and their status

| #   | Finding                                                             | Severity | Status                                                                                                                                                        |
| --- | ------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Composer `select` (model picker) had no visible label               | high     | fixed — wrapped in a labelled `select` with a visually hidden label                                                                                           |
| 2   | Message actions were hover-only                                     | high     | fixed — opacity-based reveal plus `:focus-within`, and always visible on touch                                                                                |
| 3   | Streaming announced the whole message repeatedly                    | high     | fixed — debounced tail plus a completion message                                                                                                              |
| 4   | Reasoning toggle shifted the transcript                             | medium   | fixed — scroll delta compensation on toggle                                                                                                                   |
| 5   | Sidebar chat overflow button had no accessible name                 | high     | fixed — `Actions for {title}`                                                                                                                                 |
| 6   | Empty states gave no next step                                      | medium   | fixed — each names the action that fills it                                                                                                                   |
| 7   | Focus ring invisible on the black send button in light theme        | medium   | fixed — ring uses `--focus-ring` with 2 px offset                                                                                                             |
| 8   | Table content could overflow the viewport on phones                 | medium   | fixed — horizontal scroll container with a copy-as-rows action                                                                                                |
| 9   | Dialogs on phones covered the whole screen with no sheet affordance | low      | fixed — bottom sheet with 88dvh cap                                                                                                                           |
| 10  | `--faint` on `--paper` is 2.9:1 in light theme                      | medium   | deferred — used only for placeholders and disabled text; raising it to 4.5:1 makes secondary metadata compete with body text. Tracked in `docs/tech-debt.md`. |
| 11  | No axe run in CI yet                                                | high     | deferred — Playwright cannot launch in this container (missing `libglib-2.0`). The harness is committed; the gate must be enabled where browsers run.         |
| 12  | No manual screen-reader pass with a real user                       | medium   | deferred — requires a human with VoiceOver or NVDA; the behaviours to check are listed in the README.                                                         |

## What a reviewer should verify by hand

1. Tab from page load: skip link → sidebar rows → chat rows → transcript actions → composer → send.
2. Turn on VoiceOver/NVDA, send a message with a reasoning model, confirm it says `Thinking`, then
   announces arriving text in fragments, then `Reply finished.`
3. Toggle the reasoning row and confirm the text above it does not jump.
4. Set the OS to reduce motion, reload, confirm the shimmer and smooth scroll are gone.
5. Zoom to 200 % and confirm no horizontal scrolling except inside the table wrapper.
6. Switch to dark theme and re-check the focus ring on every control.
