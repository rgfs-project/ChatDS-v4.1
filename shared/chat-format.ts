import { isUuid } from "./ids";

export const CHAT_FORMAT_VERSION = 1;

export type MessageStatus =
  | "complete"
  | "cancelled"
  | "failed"
  | "timed_out"
  | "interrupted";

export type ReasoningBlock = { text: string; startedAt?: string };

export interface SystemMessage {
  type: "system";
  id: string;
  body: string;
}

export interface UserMessage {
  type: "user";
  id: string;
  body: string;
  attachments: string[];
}

export interface AssistantMessage {
  type: "assistant";
  id: string;
  body: string;
  status: MessageStatus;
  provider?: string;
  model?: string;
  reasoning?: ReasoningBlock;
}

export type ChatMessage = SystemMessage | UserMessage | AssistantMessage;

export interface ChatFile {
  formatVersion: 1;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export type ParseFailure = { ok: false; reason: string; line: number };
export type ParseSuccess = { ok: true; chat: ChatFile };
export type ParseResult = ParseSuccess | ParseFailure;

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const DELIMITER_LIKE = /^[ \t]*<!--[ \t]*cc:/;
const FULL_DELIMITER =
  /^[ \t]*<!--[ \t]*cc:(system|user|reasoning|assistant)((?:[ \t]+[A-Za-z]+=(?:"(?:[^"\\]|\\.)*"|[A-Za-z0-9._-]+))*)[ \t]*-->[ \t]*$/;
const ATTRIBUTE =
  /(?:^|[ \t]+)([A-Za-z]+)=("(?:[^"\\]|\\.)*"|[A-Za-z0-9._-]+)/g;
const ESCAPED_DELIMITER_LIKE = /^\\+[ \t]*<!--[ \t]*cc:/;

type BlockType = ChatMessage["type"] | "reasoning";

const ALLOWED_KEYS: Record<string, readonly string[]> = {
  system: ["id"],
  user: ["id", "attachments"],
  reasoning: ["id"],
  assistant: ["id", "status", "provider", "model"],
};

const STATUSES: readonly MessageStatus[] = [
  "complete",
  "cancelled",
  "failed",
  "timed_out",
  "interrupted",
];

function normaliseText(text: string): string {
  const withoutBom = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  return withoutBom.replace(/\r\n/g, "\n");
}

function fail(reason: string, line: number): ParseFailure {
  return { ok: false, reason, line };
}

function trimBlankEdges(lines: string[]): string[] {
  let start = 0;
  let end = lines.length;
  while (start < end && lines[start] === "") start += 1;
  while (end > start && lines[end - 1] === "") end -= 1;
  return lines.slice(start, end);
}

function parseQuotedOrBare(raw: string): string {
  if (raw.startsWith('"')) {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "string") throw new Error("not a string");
    return parsed;
  }
  return raw;
}

function parseFrontMatter(lines: string[]): ParseSuccess | ParseFailure {
  if (lines[0] !== "---") return fail("front matter must start the file", 1);
  let closing = -1;
  for (let index = 1; index < lines.length; index += 1) {
    if (lines[index] === "---") {
      closing = index;
      break;
    }
  }
  if (closing === -1) return fail("front matter is not closed", 1);

  const entries = lines.slice(1, closing);
  if (entries.length !== 4) {
    return fail("front matter must have exactly four keys", 2);
  }
  const keys = ["formatVersion", "title", "createdAt", "updatedAt"];
  const values: Record<string, string> = {};
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index] ?? "";
    const expected = keys[index] ?? "";
    const prefix = `${expected}:`;
    if (!entry.startsWith(prefix)) {
      return fail(`expected key "${expected}"`, index + 2);
    }
    values[expected] = entry.slice(prefix.length).trim();
  }

  if (values.formatVersion !== "1") {
    return fail("unsupported formatVersion", 2);
  }
  const rawTitle = values.title ?? "";
  let title: string;
  try {
    title = parseQuotedOrBare(rawTitle);
  } catch {
    return fail("title is not a valid quoted string", 3);
  }
  if (title.length < 1 || title.length > 200 || /[\r\n]/.test(title)) {
    return fail("title must be 1-200 characters without line breaks", 3);
  }
  const createdAt = values.createdAt ?? "";
  const updatedAt = values.updatedAt ?? "";
  for (const [index, stamp] of [createdAt, updatedAt].entries()) {
    let unquoted: string;
    try {
      unquoted = parseQuotedOrBare(stamp);
    } catch {
      return fail("timestamp is not a valid quoted string", 4 + index);
    }
    if (!ISO_UTC.test(unquoted) || Number.isNaN(Date.parse(unquoted))) {
      return fail("timestamp must be ISO-8601 UTC", 4 + index);
    }
    if (index === 0) values.createdAt = unquoted;
    else values.updatedAt = unquoted;
  }

  const chat: ChatFile = {
    formatVersion: 1,
    title,
    createdAt: values.createdAt ?? createdAt,
    updatedAt: values.updatedAt ?? updatedAt,
    messages: [],
  };
  return { ok: true, chat };
}

interface ParsedAttribute {
  key: string;
  value: string;
}

function parseAttributes(
  type: string,
  raw: string,
  line: number,
): ParsedAttribute[] | ParseFailure {
  const attributes: ParsedAttribute[] = [];
  const seen = new Set<string>();
  ATTRIBUTE.lastIndex = 0;
  let match = ATTRIBUTE.exec(raw);
  while (match !== null) {
    const key = match[1] ?? "";
    const rawValue = match[2] ?? "";
    if (!(ALLOWED_KEYS[type] ?? []).includes(key)) {
      return fail(`attribute "${key}" is not allowed on ${type}`, line);
    }
    if (seen.has(key)) return fail(`duplicate attribute "${key}"`, line);
    seen.add(key);
    let value: string;
    try {
      value = parseQuotedOrBare(rawValue);
    } catch {
      return fail(`attribute "${key}" has an invalid value`, line);
    }
    attributes.push({ key, value });
    match = ATTRIBUTE.exec(raw);
  }
  const keys = new Set(attributes.map((attribute) => attribute.key));
  if (!keys.has("id")) return fail(`${type} block requires an id`, line);
  if (type === "assistant" && !keys.has("status")) {
    return fail("assistant block requires a status", line);
  }
  return attributes;
}

export function parseChatFile(text: string): ParseResult {
  const lines = normaliseText(text).split("\n");
  const front = parseFrontMatter(lines);
  if (!front.ok) return front;

  const messages: ChatMessage[] = [];
  const ids = new Set<string>();
  let pendingReasoning: { id: string; text: string; line: number } | null = null;
  let closing = -1;
  for (let index = 0; index < lines.length; index += 1) {
    if (index > 0 && lines[index] === "---") {
      closing = index;
      break;
    }
  }

  let current: { type: BlockType; line: number; attrs: ParsedAttribute[] } | null = null;
  let body: string[] = [];

  const flush = (): ParseFailure | null => {
    if (!current) return null;
    const bodyText = trimBlankEdges(body).join("\n");
    const attribute = (key: string): string | undefined =>
      current?.attrs.find((entry) => entry.key === key)?.value;
    const id = attribute("id") ?? "";
    if (current.type === "system") {
      messages.push({ type: "system", id, body: bodyText });
    } else if (current.type === "user") {
      const attachmentsRaw = attribute("attachments");
      const attachments =
        attachmentsRaw === undefined
          ? []
          : attachmentsRaw.split(",").filter((entry) => entry.length > 0);
      messages.push({ type: "user", id, body: bodyText, attachments });
    } else if (current.type === "reasoning") {
      if (pendingReasoning) {
        return fail("reasoning block must be followed by its assistant block", current.line);
      }
      pendingReasoning = { id, text: bodyText, line: current.line };
    } else {
      const pending = pendingReasoning as
        | { id: string; text: string; line: number }
        | null;
      if (pending && pending.id !== id) {
        return fail("reasoning id must match the assistant id", pending.line);
      }
      pendingReasoning = null;
      const message: AssistantMessage = {
        type: "assistant",
        id,
        body: bodyText,
        status: (attribute("status") ?? "complete") as MessageStatus,
      };
      const provider = attribute("provider");
      const model = attribute("model");
      if (provider !== undefined) message.provider = provider;
      if (model !== undefined) message.model = model;
      if (pending) message.reasoning = { text: pending.text };
      messages.push(message);
    }
    current = null;
    body = [];
    return null;
  };

  for (let index = closing + 1; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const lineNumber = index + 1;
    if (DELIMITER_LIKE.test(line)) {
      const full = FULL_DELIMITER.exec(line);
      if (!full) return fail("malformed message delimiter", lineNumber);
      const error = flush();
      if (error) return error;
      const type = (full[1] ?? "") as BlockType;
      const attributes = parseAttributes(type, full[2] ?? "", lineNumber);
      if ("ok" in attributes) return attributes;
      const id = attributes.find((entry) => entry.key === "id")?.value ?? "";
      if (!isUuid(id)) {
        return fail("message id must be a lowercase UUIDv4", lineNumber);
      }
      if (type !== "reasoning") {
        if (ids.has(id)) return fail("duplicate message id", lineNumber);
        ids.add(id);
      }
      const status = attributes.find((entry) => entry.key === "status")?.value;
      if (status !== undefined && !STATUSES.includes(status as MessageStatus)) {
        return fail("unknown assistant status", lineNumber);
      }
      current = { type, line: lineNumber, attrs: attributes };
      body = [];
      continue;
    }
    if (current === null) {
      if (line.trim() === "") continue;
      return fail("content before the first message delimiter", lineNumber);
    }
    if (ESCAPED_DELIMITER_LIKE.test(line)) body.push(line.slice(1));
    else body.push(line);
  }
  const error = flush();
  if (error) return error;
  const leftover = pendingReasoning as { id: string; text: string; line: number } | null;
  if (leftover) {
    return fail("reasoning block must be followed by its assistant block", leftover.line);
  }

  return { ok: true, chat: { ...front.chat, messages } };
}

const NEEDS_ESCAPE = (line: string): boolean => DELIMITER_LIKE.test(line);

function escapeBody(body: string): string {
  return body
    .split("\n")
    .map((line) => (NEEDS_ESCAPE(line) ? `\\${line}` : line))
    .join("\n");
}

function quote(value: string): string {
  const encoded = JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
  return encoded;
}

function serializeAttributes(message: ChatMessage): string {
  const parts: string[] = [];
  if (message.type === "user" && message.attachments.length > 0) {
    parts.push(`<!-- cc:user id=${message.id} attachments=${quote(message.attachments.join(","))} -->`);
    return parts[0] ?? "";
  }
  parts.push(`id=${message.id}`);
  if (message.type === "assistant") {
    parts.push(`status=${message.status}`);
    if (message.provider !== undefined) parts.push(`provider=${quote(message.provider)}`);
    if (message.model !== undefined) parts.push(`model=${quote(message.model)}`);
  }
  return `<!-- cc:${message.type} ${parts.join(" ")} -->`;
}

export function serializeChatFile(chat: ChatFile): string {
  const header = [
    "---",
    "formatVersion: 1",
    `title: ${quote(chat.title)}`,
    `createdAt: ${quote(chat.createdAt)}`,
    `updatedAt: ${quote(chat.updatedAt)}`,
    "---",
  ].join("\n");

  const blocks: string[] = [];
  for (const message of chat.messages) {
    if (message.type === "assistant" && message.reasoning) {
      blocks.push(
        `<!-- cc:reasoning id=${message.id} -->\n${escapeBody(message.reasoning.text)}`,
      );
    }
    blocks.push(
      `${serializeAttributes(message)}\n${escapeBody(message.body)}`,
    );
  }
  if (blocks.length === 0) return `${header}\n`;
  return `${header}\n\n${blocks.join("\n\n")}\n`;
}

export function emptyChatFile(title: string, now: Date): ChatFile {
  const stamp = now.toISOString();
  return {
    formatVersion: 1,
    title,
    createdAt: stamp,
    updatedAt: stamp,
    messages: [],
  };
}

export function deriveTitle(text: string): string {
  const flattened = text.replace(/\s+/g, " ").trim();
  if (flattened.length === 0) return "New conversation";
  if (flattened.length <= 60) return flattened;
  const cut = flattened.slice(0, 60);
  const boundary = cut.lastIndexOf(" ");
  return (boundary > 20 ? cut.slice(0, boundary) : cut).trim();
}

export function isReasoning(message: ChatMessage): message is AssistantMessage & {
  reasoning: ReasoningBlock;
} {
  return message.type === "assistant" && message.reasoning !== undefined;
}

