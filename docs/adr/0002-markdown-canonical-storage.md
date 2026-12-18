# ADR-0002: Conversations are canonical Markdown with an explicit format version

- **Status:** accepted
- **Date:** 2026-12-18
- **Deciders:** engineering

## Context

Users must own their data: readable files, exportable, backup-able offline. The data also has to
survive being edited by a human in a text editor, and a failed parse must never destroy a
conversation.

## Decision

`data/<user>/chats/<chat-id>.md` is the canonical record, `formatVersion: 1`:

```text
---
formatVersion: 1
title: "Trip planning"
createdAt: "2026-09-11T17:03:12.000Z"
updatedAt: "2026-09-11T17:05:40.512Z"
---

<!-- cc:system id=6f1c… -->
You are a concise assistant.

<!-- cc:user id=0b7e… attachments="a1f2…" -->
What's in these photos?

<!-- cc:reasoning id=9d44… -->
The user attached two images…

<!-- cc:assistant id=9d44… status=complete provider="local" model="qwen3-8b" -->
The first photo shows…
```

- Front matter: exactly four keys in a fixed order, YAML core-schema values, validated explicitly.
- Bodies are escaped: a content line that looks like a delimiter gets one leading backslash.
- Quoted values escape `<`, `>` and `&` as `\u003c`, `\u003e`, `\u0026`, so a value can never close
  the comment early.
- The parser returns `ok | malformed(reason, line)` and never throws for content problems.
- `serialize(parse(serialize(x))) === serialize(x)`; `parse(serialize(x))` deep-equals `x`.

## Alternatives

| Option                                   | Why not                                                                                                       |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| SQLite                                   | Fast and transactional, but the data is a binary blob: not readable, not diff-able, not the user's.           |
| JSON per conversation                    | Readable, but every export becomes a JSON document and no one can skim a chat in a text editor.               |
| Markdown with fenced roles (`> user:`)   | Ambiguous when message bodies legitimately contain the same markers.                                          |
| Front-matter YAML library for everything | A parser with anchors, aliases and tags is a larger trusted surface than the four scalars this format allows. |

## Consequences

- A human can read and hand-edit a conversation; the parser accepts edits it can validate and reports
  the line it could not.
- Malformed files are surfaced, never repaired. That trades a broken chat for never losing one.
- Line-oriented parsing is easy to test exhaustively, which is why the format has 19 tests.
- Attributes added later need a version bump; the four-key front matter is frozen on purpose.
