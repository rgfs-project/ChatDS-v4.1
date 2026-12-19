# Component handoff: transcript, composer, thinking row

Behavioural spec for the three components that carry the product. Values refer to tokens in
`app/styles/tokens.css`.

## Transcript (`app/components/Thread.tsx`)

**Layout.** Scroll container fills the main column. Inner column: `max-width: 46rem`, centred,
padding `--space-7 --space-6 --space-2`, gap `--space-6`.

**Turn structure**

| Role      | Markup                           | Visual                                                                                               |
| --------- | -------------------------------- | ---------------------------------------------------------------------------------------------------- |
| user      | `.turn.turn--user > .turn__body` | `--sunk` surface, `--radius-lg`, padding `--space-4 --space-5`, `--text-md`, `white-space: pre-wrap` |
| assistant | `.turn > .turn__body > .prose`   | no surface, markdown typography                                                                      |

**Props**

```ts
interface ThreadProps {
  messages: MessageDto[]; // server DTOs, no storage objects
  stream: StreamState; // status, text, reasoning, elapsedSeconds, error
  pendingUserText: string | null; // optimistic echo while the reply streams
  onRegenerate(messageId: string): void;
  onEditAndResend(messageId: string, text: string): void;
  onDeleteFrom(messageId: string): void;
  onRetry(): void;
  reducedMotion: boolean;
}
```

**Interaction states**

- Actions row: `opacity: 0` normally, `1` on `:hover` or `:focus-within`; always `1` on touch
  (`@media (hover: none)`), so keyboard and phone users never lose the controls.
- Streaming: partial markdown plus a blinking cursor after the last character; the "Stop" control in
  the composer is the only way to end it.
- Error: inline `.error-turn` with the server message and a Retry button; the failed assistant block
  is already on disk with `status=failed`, so Retry is a regenerate, not a resend.
- Empty: headline, one sentence about data ownership, three suggestions.

**Scroll model (push-up).** Pure maths in `app/lib/scroll.ts`:

1. On send, compute `pushUpTarget` and scroll so the user turn sits at the top of the viewport
   (`paddingTop: 24`), smooth unless reduced motion is on.
2. `spacerHeight = max(0, viewport − userTurnHeight − replyHeight)`. A `ResizeObserver` on the
   scroller, the user turn and the reply recomputes it.
3. Because the reply grows by exactly what the spacer loses, total height is constant while text
   streams: nothing on screen moves.
4. When the reply is taller than the viewport the spacer is 0 and the rest continues below the fold.
   No auto-follow.
5. "Jump to latest" appears only while streaming and only when the viewport is more than 48 px from
   the end.

**Reasoning toggle ≠ layout jump.** Toggling measures `scrollHeight` before and after the state
change and adds the delta to `scrollTop` on the next frame, so the surrounding text does not shift.

**Breakpoints.** ≤ 56 rem: column full width, padding `--space-5 --space-4`, gap `--space-5`.
≤ 48 rem: user turn text 16 px, action targets 36 px.

**Edge cases.** Empty conversation with no messages; a conversation whose last message is a user turn;
attachments missing from disk (rendered as text only until attachment cards land); `status=interrupted`
after a restart (shown like a cancelled reply).

## Thinking row (`app/components/Thinking.tsx`)

**Props**

```ts
interface ThinkingProps {
  view: ReasoningView; // { label, shimmer, expanded }
  text: string;
  onToggle(): void;
}
```

**States**

| Condition                                   | Label                             | Animation                                    |
| ------------------------------------------- | --------------------------------- | -------------------------------------------- |
| reasoning streaming, no answer text yet     | `Thinking`                        | shimmer, left → right, 1.4 s linear infinite |
| first answer token arrives, still streaming | `Thought for Ns`                  | none                                         |
| reply finished                              | `Thought for Ns`                  | none                                         |
| stored conversation (reload)                | `Thought for Ns` (0 s if unknown) | none                                         |

Shimmer is CSS only: a `linear-gradient` at `250%` width, `background-clip: text`, animated
`background-position` from `-150%` to `150%`. No inline style, no script, no glow, no box. Under
reduced motion the animation collapses to 0.001 ms, leaving the static label.

`reasoningView()` in `app/lib/reasoning.ts` owns the label switch and is unit-tested; the component
only renders.

**Edge cases.** Reasoning with no detail text (toggle disabled, label still shown); a toggle clicked
while streaming (stays open until the first answer token, then collapses); very long reasoning
(`max-height: 14rem`, scrollable, `tabindex="0"` so it can be scrolled by keyboard).

## Composer (`app/components/Composer.tsx`)

**Layout.** Pill: `--radius-xl`, 1 px `--hairline-strong`, `--paper`, padding `--space-3`. Textarea
autogrows to `12rem`. Bar row holds tools at the start and send at the end. Disclaimer below, outside
the pill, `--text-xs` `--faint`.

**Props**

```ts
interface ComposerProps {
  chatId: string;
  models: ModelDto[];
  model: string | null;
  onModelChange(resource: string): void;
  think: boolean;
  onThinkChange(value: boolean): void;
  onSend(input: { text: string; attachments: AttachmentDto[] }): void;
  onStop(): void;
  streaming: boolean;
  providerDown: boolean;
  supportsThinking: boolean;
  supportsImages: boolean;
  initialText: string;
  seedNonce: number;
  onRename(): void;
  onMoveToProject(): void;
  onNewChat(): void;
  onReadLastAloud(): void;
}
```

**Interaction states**

| State           | Rendering                                                                                           |
| --------------- | --------------------------------------------------------------------------------------------------- |
| empty           | placeholder "Ask anything" (or "Ask anything, or attach an image" for vision models), send disabled |
| typed           | send enabled, black circle with an up arrow                                                         |
| streaming       | send becomes stop (square), input stays editable                                                    |
| provider down   | send disabled, disclaimer replaced with an offline sentence                                         |
| uploading       | attach button disabled, chip appears when the upload lands                                          |
| dragging a file | composer accepts the drop                                                                           |
| dictating       | mic `aria-pressed`, transcript appended                                                             |
| slash           | text exactly `/` opens a 4-item listbox                                                             |

**Behaviour.** Enter sends, Shift+Enter inserts a newline; `compositionstart`/`compositionend` sets a
ref so an IME composition never sends. Draft is written to `localStorage` per chat (400 ms debounce)
and removed on send. Attachments upload on pick, paste or drop; failures toast and do not clear the
text. Model choice persists per conversation through `PATCH /api/chats/:id`.

**Edge cases.** File too large or rejected type → toast, text preserved. Send while offline → the
server returns `PROVIDER_UNAVAILABLE`, the message stays in the box, the error names the problem.
Second send while streaming is impossible (the button is a stop control).

## Tool chips

- **Layout.** A single column above the answer text, `--space-2` apart, full column width. Each chip is
  a bordered surface (`--radius-md`, 1 px `--hairline`, `--sunk`) with 8 px by 12 px padding.
- **Content.** 13 px icon, then the human name in `--ink` at 500 weight, then an optional state word in
  `--faint`. Expanding reveals the summary (`font-variant-numeric: tabular-nums`) and, for a created
  file, an `Open the file` link.
- **States.** running (spinner, 0.9 s linear, hidden from AT and stopped under reduced motion), done,
  failed (`--danger` border and text).
- **Touch.** On phones the chip button is `--touch-target` (44 px) high.
- **Edge cases.** No summary and no artifact means the button is disabled rather than expanding to
  nothing. Ten chips push the answer down, which is intended: the transcript is not compressed.

## File cards

- **Layout.** Rows under the assistant body: 16 px icon, then name over `type · size`, then
  `Open` and `Download` links. `--space-2` gaps, `--radius-md`, hairline border, `--shadow-card`.
- **Breakpoints.** Links stay on one line down to 360 px; the name wraps rather than truncating, so a
  long generated filename is still readable.
- **Edge cases.** Zero artifacts renders nothing. Sizes are formatted to one decimal above 1 kB.

## Data panel (settings)

- **Layout.** Two rows (export, import) using the shared `row` pattern, then, once a file is chosen, a
  bordered preview card: a count line, a scrollable list capped at 20 entries, a `fieldset` of three
  radios when conflicts exist, and `Import now`.
- **States.** idle, reading, previewing, importing, error (alert), empty (`Nothing to import` toast).
- **Accessibility.** The hidden file input is reached through a `label`, the radio group is a real
  `fieldset` with a `legend`, and progress is announced with `role="status"`.
- **Edge cases.** A file that is not JSON, a JSON file that is not a ChatUI export, an export with
  unreadable conversations, and an export with hundreds of conversations all have a defined result.
