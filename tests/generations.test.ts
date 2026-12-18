import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "@shared/errors";
import { newId } from "@shared/ids";
import { DataPaths } from "@server/paths";
import { ChatStore } from "@server/storage/chats";
import { SessionStore } from "@server/auth/sessions";
import { createLogger } from "@server/logger";
import { GenerationManager } from "@server/generations/manager";
import { writeJson } from "@server/storage/fsutil";
import type { Settings } from "@server/providers/types";
import type { ProviderMessage, StreamHandlers, StreamOptions } from "@server/providers/client";

const USER_ID = "0b7e7f1a-6f43-4c1c-9a54-1c0e4a2b3f11";
const MODEL = "local/test-model";
const logger = createLogger("silent");

class ManualStream {
  handlers: StreamHandlers | null = null;
  signal: AbortSignal | null = null;
  prompts: ProviderMessage[] = [];
  private settle: ((value: { finishReason: string }) => void) | null = null;

  stream = (options: StreamOptions, handlers: StreamHandlers) => {
    this.handlers = handlers;
    this.signal = options.signal;
    this.prompts = options.messages;
    return new Promise<{ finishReason: string }>((resolve) => {
      this.settle = resolve;
      options.signal.addEventListener("abort", () => resolve({ finishReason: "cancelled" }), {
        once: true,
      });
    });
  };

  async ready(timeoutMs = 2000): Promise<void> {
    await waitFor(() => this.handlers !== null, timeoutMs);
  }

  push(text: string): void {
    this.handlers?.onDelta(text);
  }

  pushReasoning(text: string): void {
    this.handlers?.onReasoning(text);
  }

  finish(): void {
    this.settle?.({ finishReason: "stop" });
  }
}

const settings: Settings = {
  version: 1,
  registrationMode: "closed",
  defaultModel: MODEL,
  notice: null,
  outputTokenCap: 512,
  timeZone: "UTC",
  models: {},
};

const provider = {
  id: "local",
  name: "Local",
  kind: "openai-compatible" as const,
  baseUrl: "http://127.0.0.1:8080/v1",
  apiKey: null,
  inputModalities: ["text" as const],
  reasoning: true,
  tools: false,
  contextLength: 8192,
  timeoutMs: 30_000,
  concurrency: 1,
};

const entry = {
  id: "test-model",
  providerId: "local",
  providerName: "Local",
  label: "test-model",
  visible: true,
  capabilities: { image: false, audio: false, reasoning: true, tools: false },
  contextLength: 8192,
  context: undefined,
  resource: MODEL,
};

let dir: string;
let paths: DataPaths;
let chats: ChatStore;
let manager: GenerationManager;
let manual: ManualStream;
let chatId: string;

function makeManager(streamFn: ManualStream["stream"]): GenerationManager {
  return new GenerationManager({
    paths,
    logger,
    chats,
    catalog: { resolve: async () => ({ provider, entry }) },
    settings: { read: async () => settings },
    policy: { allowedHosts: null },
    memories: async () => [],
    streamChat: streamFn,
  });
}

async function waitFor(check: () => Promise<boolean> | boolean, timeoutMs = 3000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("timed out waiting for condition");
}

async function assistantMessages() {
  const { file } = await chats.read(USER_ID, chatId);
  return file.messages.filter((message) => message.type === "assistant");
}

async function readEvents(
  stream: ReadableStream<Uint8Array>,
  stopAfter = 1,
): Promise<{ id: number; type: string; data: Record<string, unknown> }[]> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  const events: { id: number; type: string; data: Record<string, unknown> }[] = [];
  let buffer = "";
  while (events.length < stopAfter) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let index = buffer.indexOf("\n\n");
    while (index !== -1) {
      const raw = buffer.slice(0, index);
      buffer = buffer.slice(index + 2);
      const id = /^id: (\d+)$/m.exec(raw)?.[1];
      const type = /^event: (.+)$/m.exec(raw)?.[1];
      const data = /^data: (.+)$/m.exec(raw)?.[1];
      if (type && data) {
        events.push({
          id: Number(id ?? 0),
          type,
          data: JSON.parse(data) as Record<string, unknown>,
        });
      }
      index = buffer.indexOf("\n\n");
    }
  }
  reader.cancel().catch(() => undefined);
  return events;
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "chatui-gen-"));
  paths = new DataPaths(dir);
  chats = new ChatStore(paths);
  manual = new ManualStream();
  manager = makeManager(manual.stream);
  const created = await chats.create(USER_ID, {
    title: "Test conversation",
    temporary: false,
    projectId: null,
    modelId: MODEL,
  });
  chatId = created.id;
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 });
});

const baseInput = {
  userId: USER_ID,
  chatId: "",
  content: "Plan a Sunday roast.",
  modelResource: MODEL,
  think: false,
  mode: "append" as const,
  username: "alice",
  timeZone: "UTC",
};

describe("generation invariants", () => {
  it("INV-08: persists the user message before start() resolves", async () => {
    await manager.start({ ...baseInput, chatId });
    const { file } = await chats.read(USER_ID, chatId);
    expect(file.messages).toHaveLength(1);
    expect(file.messages[0]?.type).toBe("user");
    expect(file.messages[0]?.body).toBe("Plan a Sunday roast.");
  });

  it("INV-05 / INV-07: reaches one terminal state and writes the assistant message once", async () => {
    const started = await manager.start({ ...baseInput, chatId });
    await manual.ready();
    const events = readEvents(manager.subscribe(USER_ID, started.id, null), 999);
    manual.push("Here is ");
    manual.push("a plan.");
    manual.pushReasoning("Six people, one oven.");
    manual.finish();

    const received = await events;
    const done = received.find((event) => event.type === "done");
    expect(done?.data.status).toBe("complete");
    expect(await assistantMessages()).toHaveLength(1);
    const [assistant] = await assistantMessages();
    expect(assistant?.type).toBe("assistant");
    if (assistant?.type !== "assistant") return;
    expect(assistant.body).toBe("Here is a plan.");
    expect(assistant.status).toBe("complete");
    expect(assistant.reasoning?.text).toBe("Six people, one oven.");
  });

  it("INV-13: refuses a second generation and does not persist its user message", async () => {
    await manager.start({ ...baseInput, chatId });
    await expect(
      manager.start({ ...baseInput, chatId, content: "Second message" }),
    ).rejects.toBeInstanceOf(ApiError);
    const { file } = await chats.read(USER_ID, chatId);
    expect(file.messages).toHaveLength(1);
    manual.finish();
  });

  it("INV-06: closing the stream does not cancel the generation", async () => {
    const started = await manager.start({ ...baseInput, chatId });
    await manual.ready();
    const stream = manager.subscribe(USER_ID, started.id, null);
    const reader = stream.getReader();
    await reader.read();
    await reader.cancel();
    manual.push("Still working.");
    manual.finish();
    await waitFor(async () => (await assistantMessages()).length === 1);
    const [assistant] = await assistantMessages();
    if (assistant?.type !== "assistant") throw new Error("missing assistant");
    expect(assistant.status).toBe("complete");
  });

  it("stops cooperatively and keeps the partial reply", async () => {
    const started = await manager.start({ ...baseInput, chatId });
    await manual.ready();
    manual.push("Half a pl");
    await manager.stop(USER_ID, started.id);
    await waitFor(async () => (await assistantMessages()).length === 1);
    const [assistant] = await assistantMessages();
    if (assistant?.type !== "assistant") throw new Error("missing assistant");
    expect(assistant.status).toBe("cancelled");
    expect(assistant.body).toBe("Half a pl");
  });

  it("INV-20: sends resync instead of silently skipping events", async () => {
    const started = await manager.start({ ...baseInput, chatId });
    await manual.ready();
    manual.push("one ");
    manual.push("two ");
    manual.push("three");
    const events = await readEvents(manager.subscribe(USER_ID, started.id, -1), 1);
    expect(events[0]?.type).toBe("resync");
    manual.finish();
    await waitFor(async () => (await assistantMessages()).length === 1);
  });

  it("replays buffered events after a reconnect with Last-Event-ID", async () => {
    const started = await manager.start({ ...baseInput, chatId });
    await manual.ready();
    manual.push("first ");
    manual.push("second");
    const all = await readEvents(manager.subscribe(USER_ID, started.id, null), 3);
    const firstDelta = all.find((event) => event.type === "delta");
    expect(firstDelta?.data.text).toBe("first ");

    const resumed = await readEvents(
      manager.subscribe(USER_ID, started.id, firstDelta?.id ?? 0),
      1,
    );
    expect(resumed[0]?.data.text).toBe("second");
    manual.finish();
    await waitFor(async () => (await assistantMessages()).length === 1);
  });

  it("INV-21: recovery turns a running snapshot into one interrupted message", async () => {
    const generationId = newId();
    const messageId = newId();
    await writeJson(paths.generationFile(generationId), {
      id: generationId,
      userId: USER_ID,
      chatId,
      messageId,
      modelResource: MODEL,
      status: "running",
      seq: 3,
      text: "Partial answer",
      reasoning: "Still thinking",
      startedAt: new Date().toISOString(),
    });

    const recovered = await manager.recoverAtStartup();
    expect(recovered).toBe(1);
    const [assistant] = await assistantMessages();
    if (assistant?.type !== "assistant") throw new Error("missing assistant");
    expect(assistant.status).toBe("interrupted");
    expect(assistant.body).toBe("Partial answer");
    expect(assistant.reasoning?.text).toBe("Still thinking");
    expect(await readdir(paths.generationsDir())).toHaveLength(0);

    expect(await manager.recoverAtStartup()).toBe(0);
    expect(await assistantMessages()).toHaveLength(1);
  });

  it("never sends a stored reasoning block back to the model", async () => {
    await chats.mutate(USER_ID, chatId, (file) => {
      file.messages.push({
        type: "assistant",
        id: newId(),
        body: "Earlier answer",
        status: "complete",
        reasoning: { text: "SECRET-REASONING" },
      });
    });
    await manager.start({ ...baseInput, chatId });
    await manual.ready();
    manual.push("ok");
    manual.finish();
    const serialized = JSON.stringify(manual.prompts);
    expect(serialized).not.toContain("SECRET-REASONING");
    expect(serialized).toContain("Earlier answer");
  });
});

describe("session revocation", () => {
  it("INV-17: revoking a user invalidates every session they hold", async () => {
    const sessions = new SessionStore(paths, { absoluteMs: 60_000, idleMs: 60_000 });
    const first = await sessions.create(USER_ID);
    const second = await sessions.create(USER_ID);
    expect(await sessions.read(first.token)).not.toBeNull();
    expect(await sessions.read(second.token)).not.toBeNull();

    const revoked = await sessions.revokeAllForUser(USER_ID);
    expect(revoked).toBe(2);
    expect(await sessions.read(first.token)).toBeNull();
    expect(await sessions.read(second.token)).toBeNull();
    sessions.close();
  });

  it("rejects an expired session", async () => {
    const sessions = new SessionStore(paths, { absoluteMs: 1, idleMs: 1 });
    const created = await sessions.create(USER_ID);
    await writeFile(paths.sessionFile("0".repeat(64)), "{}", "utf8").catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await sessions.read(created.token)).toBeNull();
    sessions.close();
  });
});
