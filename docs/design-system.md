# Design system

The interface is one deliberate system: paper-white content on a pale grey shell, hairline rules, one
blue accent, and a single bold move — the shimmer that sweeps across the word "Thinking". Everything
else stays quiet.

## Tokens

Defined once in `app/styles/tokens.css`, swapped by theme in `themes.css`. Components never hardcode a
colour, radius, duration or spacing value; a review of the CSS should not find a raw hex code outside
`themes.css`.

### Colour (light)

| Token        | Value     | Role                             |
| ------------ | --------- | -------------------------------- |
| `--paper`    | `#ffffff` | content surfaces                 |
| `--shell`    | `#f7f7f8` | chrome, sidebar, composer strips |
| `--sunk`     | `#f0f0f1` | user turn, pressed rows          |
| `--ink`      | `#0d0d0d` | primary text, primary button     |
| `--ink-soft` | `#3c3c40` | secondary body text              |
| `--muted`    | `#6e6e73` | labels, metadata                 |
| `--faint`    | `#6b6b70` | placeholders, metadata (AA)      |
| `--hairline` | `#e6e6e8` | 1 px separators                  |
| `--accent`   | `#2f6fed` | the single accent                |

Dark theme (`[data-theme="dark"]`) is a token swap only: `--paper #0d0d0d`, `--shell #151517`,
`--sunk #1e1e21`, `--ink #ededee`, `--accent #6f9dff`. No component knows which theme is active.

Accents: `blue` (default), `ink`, `violet`, `teal`, `amber`, each with a `-wash` and `-ink` pair so
badges and focus rings stay readable.

### Type

One family: the system UI stack (`--font-sans`), and `ui-monospace` for code. No webfont is loaded, by
design: it keeps the app fast, removes a third-party asset, and forces hierarchy to come from weight,
size and spacing rather than novelty.

| Token         | Size  | Used for                      |
| ------------- | ----- | ----------------------------- |
| `--text-xs`   | 12 px | metadata, hints, chips        |
| `--text-sm`   | 13 px | rows, buttons, secondary copy |
| `--text-base` | 15 px | body, markdown                |
| `--text-md`   | 16 px | composer, user turn           |
| `--text-xl`   | 22 px | page titles                   |
| `--text-2xl`  | 28 px | empty-state headline          |

Tracking: `-0.011em` base, `-0.022em` on titles. Line height 1.65 for prose, 1.45 for dense rows.

### Space, radius, motion

- Space scale 4 → 80 px (`--space-1` … `--space-10`); only scale values are used.
- Radii: `6 / 10 / 14 / 20 / 26 / 999` px. The composer is 26 px, chips are pill, code blocks 14 px.
- Duration 110 / 180 / 320 ms, one easing curve (`--ease-out`). Every transition is a token.
- `prefers-reduced-motion` and `[data-reduced-motion="true"]` collapse all animation and smooth scroll.

## Component inventory

| Component       | File                                | Variants                             | States                               | Accessibility notes                                                      |
| --------------- | ----------------------------------- | ------------------------------------ | ------------------------------------ | ------------------------------------------------------------------------ |
| Shell           | `components/AppShell.tsx`           | desktop grid, phone drawer           | drawer open/closed, palette open     | skip link first in tab order; `main` is focusable via `tabindex="-1"`    |
| Top bar         | `AppShell.tsx`                      | default, temporary badge             | hover on title                       | title is a button, not an editable div                                   |
| Sidebar         | `components/Sidebar.tsx`            | full, overlay                        | active row, hover, focus-within      | `aria-current="page"` on the active row; overflow menu labelled per chat |
| Nav row         | `shell.css`                         | default, muted, active               | hover, focus, active                 | 36 px high on desktop, 44 px on touch                                    |
| Chat row        | `Sidebar.tsx`                       | pinned, unpinned, malformed          | hover, focus-within, active          | menu button labelled "Actions for {title}"                               |
| Account row     | `Sidebar.tsx`                       | member, admin                        | hover                                | avatar is decorative, name is text                                       |
| Avatar          | `shell.css`                         | initials                             | —                                    | `aria-hidden`; the name carries the meaning                              |
| Transcript      | `components/Thread.tsx`             | empty, populated                     | streaming, error                     | `role="status"` region announces streamed text politely                  |
| User turn       | `Thread.tsx`                        | —                                    | —                                    | text is selectable, wraps, preserves newlines                            |
| Assistant turn  | `Thread.tsx`                        | reasoning, error, plain              | streaming                            | actions revealed on hover, always present for keyboard                   |
| Thinking row    | `components/Thinking.tsx`           | Thinking (shimmer), Thought for Ns   | collapsed, expanded                  | `aria-expanded`; text stays in the DOM when collapsed is closed          |
| Message actions | `chat.css`                          | user set, assistant set              | hover, focus, pressed                | icon-only buttons have `aria-label`                                      |
| Composer        | `components/Composer.tsx`           | empty, with attachments, streaming   | focus, disabled, dragging            | labelled textarea, hint via `aria-describedby`                           |
| Attachment chip | `Composer.tsx`                      | image, text, audio                   | —                                    | remove button labelled with the file name                                |
| Model picker    | `Composer.tsx`                      | one model, many                      | focus                                | native `select` for keyboard and screen-reader support                   |
| Send / stop     | `Composer.tsx`                      | send, stop, disabled                 | disabled when empty or provider down | `aria-label` changes with the action                                     |
| Slash menu      | `Composer.tsx`                      | 4 commands                           | open, highlighted                    | `role="listbox"`/`option`, arrow keys, Enter                             |
| Reply blocks    | `components/Blocks.tsx`             | card, steps, tabs, quiz, chart       | open tab, answered quiz              | plain React only, no HTML; tabs are real `tab`/`tabpanel` pairs          |
| Preview card    | `Blocks.tsx`                        | html, svg                            | idle, loaded                         | explicit "Load preview"; `sandbox=""` iframe, no network, no top nav     |
| Tool chips      | `components/ToolChips.tsx`          | running, done, error, suggestion     | running, done, failed, expanded      | list of buttons with `aria-expanded`; spinner hidden from AT             |
| File cards      | `components/FileCards.tsx`          | created by a reply                   | —                                    | name, type, size; Open and Download are links with visible text          |
| Data panel      | `components/DataPanel.tsx`          | export, import preview               | idle, busy, conflict, error          | file input labelled via `htmlFor`; radio group inside a `fieldset`       |
| Table block     | `components/Markdown.tsx`           | scrollable                           | —                                    | wrapped in a scroll container, "Copy as rows"                            |
| Code block      | `Markdown.tsx`                      | with language label                  | copied                               | copy button announces "Copied"                                           |
| Dialog          | `components/Dialogs.tsx`            | prompt, choice, confirm              | open                                 | focus trapped and restored by Radix; title always present                |
| Menu            | Radix dropdown                      | sidebar, account, chat               | highlighted                          | arrow keys, typeahead, Escape                                            |
| Command palette | `components/CommandPalette.tsx`     | empty, results                       | active row                           | dialog with an input; results are buttons                                |
| Toast           | `components/Toasts.tsx`             | info, error                          | —                                    | `role="status"`, auto-dismiss 3.2 s                                      |
| Banner          | `chat.css`                          | info, warning, error                 | —                                    | `role="status"` for the notice banner                                    |
| Empty states    | `Thread.tsx`, `library`, `projects` | no chats, no files, no project chats | —                                    | one sentence of direction, no dead ends                                  |

## Hardcoded-value audit

The rule: a value may be hardcoded only if it is structural (a 1 px border, a percentage) or is a
one-off layout constant documented here. Current exceptions, all flagged in review:

| Location                            | Value                          | Why it stays                                                           |
| ----------------------------------- | ------------------------------ | ---------------------------------------------------------------------- |
| `shell.css` `.nav-row:hover`        | `rgba(13,13,13,.05)`           | needs alpha over two different surfaces; candidate for `--hover` token |
| `chat.css` `.composer:focus-within` | `0 1px 2px rgba(13,13,13,.06)` | one-off shadow; candidate for `--shadow-focus`                         |
| `markdown.css` syntax colours       | hex values                     | highlight.js token palette, mapped per theme                           |
| `overlays.css` `.overlay`           | `rgba(13,13,13,.4)`            | scrim; candidate for `--scrim`                                         |
| `Thread.tsx` spacer                 | inline `height`                | computed per frame from measurements                                   |

Everything else resolves through `var(--…)`. Follow-up work is in `docs/tech-debt.md`.

## Layout

```text
┌──────────────────────────────────────────────────────┐
│ ChatUI                                  title ⋯      │ 56 px, hairline under
├───────────────┬──────────────────────────────────────┤
│ search        │ transcript (max 46 rem, centred)      │
│ New chat      │                                       │
│ Library       │                                       │
│ Projects      │  … turns …                            │
│ Recents       │                                       │
│               │ ┌─ composer pill ──────────────────┐  │
│ account       │ └──────────────────────────────────┘  │
└───────────────┴──────────────────────────────────────┘
   272 px                 fluid, paper white, 20 px top-left radius
```

- Sidebar: shell grey, no card, separated by the content surface's hairline and radius.
- Content: left-aligned text in a centred column; never full-bleed prose on a wide monitor.
- Phone (< 48 rem): sidebar becomes an overlay drawer, dialogs become bottom sheets, targets 44 px.
