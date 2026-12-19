import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newId } from "@shared/ids";
import { hashPassword } from "@server/auth/passwords";
import { SESSION_COOKIE } from "@server/auth/sessions";

type Dispatcher = { handle: (request: Request, ip: string) => Promise<Response> };

const ORIGIN = "http://127.0.0.1:3000";
let dispatcher: Dispatcher;
let dataDir: string;
let userId = "";
let cookies = "";
let csrf = "";

function request(path: string, options: { method?: string; body?: unknown } = {}): Request {
  const headers: Record<string, string> = { origin: ORIGIN, cookie: cookies };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.method !== "GET") headers["x-csrf-token"] = csrf;
  return new Request(`${ORIGIN}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
}

beforeAll(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), "chatui-portability-"));
  process.env.DATA_DIR = dataDir;
  process.env.NODE_ENV = "test";
  process.env.REGISTRATION_MODE = "closed";
  const { getContext } = await import("@server/singleton");
  const { createApiDispatcher } = await import("@server/api");
  const ctx = await getContext();
  dispatcher = createApiDispatcher(ctx);
  const user = await ctx.users.create({
    id: newId(),
    username: "porter",
    role: "user",
    status: "active",
    passwordHash: await hashPassword("correct-horse-1"),
  });
  userId = user.id;
  const session = await ctx.sessions.create(user.id);
  cookies = `${SESSION_COOKIE}=${session.token}`;
  csrf = session.session.csrfToken;
});

afterAll(async () => {
  const { getContext } = await import("@server/singleton");
  const ctx = await getContext();
  await ctx.shutdown();
  await rm(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 });
});

async function createChat(title: string, body: string): Promise<string> {
  const created = await dispatcher.handle(
    request("/api/chats", { method: "POST", body: { title } }),
    "127.0.0.1",
  );
  const payload = (await created.json()) as { chat: { id: string } };
  const chatId = payload.chat.id;
  await dispatcher.handle(
    request(`/api/chats/${chatId}`, { method: "PATCH", body: { title } }),
    "127.0.0.1",
  );
  const { getContext } = await import("@server/singleton");
  const ctx = await getContext();
  await ctx.chats.appendMessage(userId, chatId, {
    type: "user",
    id: newId(),
    body,
    attachments: [],
  });
  return chatId;
}

describe("portability", () => {
  it("exports every conversation as canonical Markdown with a format version", async () => {
    await createChat("Roast plan", "Sunday roast for six.");
    const response = await dispatcher.handle(request("/api/export"), "127.0.0.1");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("content-disposition")).toContain("attachment");
    const bundle = (await response.json()) as {
      format: string;
      version: number;
      chats: { id: string; markdown: string }[];
    };
    expect(bundle.format).toBe("chatui-export");
    expect(bundle.version).toBe(1);
    expect(bundle.chats.length).toBeGreaterThan(0);
    for (const chat of bundle.chats) {
      expect(chat.markdown).toContain("formatVersion: 1");
    }
  });

  it("previews a re-import as a conflict instead of silently writing", async () => {
    const exported = await dispatcher.handle(request("/api/export"), "127.0.0.1");
    const bundle = await exported.json();
    const preview = await dispatcher.handle(
      request("/api/import/preview", { method: "POST", body: { bundle } }),
      "127.0.0.1",
    );
    expect(preview.status).toBe(200);
    const payload = (await preview.json()) as {
      preview: { items: { conflict: boolean; title: string }[] };
    };
    expect(payload.preview.items.length).toBeGreaterThan(0);
    expect(payload.preview.items.every((item) => item.conflict)).toBe(true);
  });

  it("skips, overwrites or copies existing conversations on request", async () => {
    const exported = await dispatcher.handle(request("/api/export"), "127.0.0.1");
    const bundle = (await exported.json()) as {
      chats: { id: string; markdown: string }[];
    };

    const skipped = await dispatcher.handle(
      request("/api/import", { method: "POST", body: { bundle, resolution: "skip" } }),
      "127.0.0.1",
    );
    const skipResult = (await skipped.json()) as { result: { skipped: number } };
    expect(skipResult.result.skipped).toBe(bundle.chats.length);

    const copied = await dispatcher.handle(
      request("/api/import", { method: "POST", body: { bundle, resolution: "copy" } }),
      "127.0.0.1",
    );
    const copyResult = (await copied.json()) as { result: { imported: number } };
    expect(copyResult.result.imported).toBe(bundle.chats.length);

    const { getContext } = await import("@server/singleton");
    const ctx = await getContext();
    const chats = await ctx.chats.list(userId);
    expect(chats.some((chat) => chat.title.includes("(imported)"))).toBe(true);

    const overwritten = await dispatcher.handle(
      request("/api/import", { method: "POST", body: { bundle, resolution: "overwrite" } }),
      "127.0.0.1",
    );
    const overwriteResult = (await overwritten.json()) as { result: { overwritten: number } };
    expect(overwriteResult.result.overwritten).toBe(bundle.chats.length);
  });

  it("imports into an empty account and keeps the messages", async () => {
    const exported = await dispatcher.handle(request("/api/export"), "127.0.0.1");
    const bundle = (await exported.json()) as {
      chats: { id: string; markdown: string }[];
      memories: string[];
    };

    const { getContext } = await import("@server/singleton");
    const ctx = await getContext();
    const other = await ctx.users.create({
      id: newId(),
      username: "fresh",
      role: "user",
      status: "active",
      passwordHash: await hashPassword("correct-horse-2"),
    });
    const session = await ctx.sessions.create(other.id);
    const otherCookies = `${SESSION_COOKIE}=${session.token}`;
    const otherCsrf = session.session.csrfToken;
    const asOther = (pathName: string, body: unknown) =>
      new Request(`${ORIGIN}${pathName}`, {
        method: "POST",
        headers: {
          origin: ORIGIN,
          "content-type": "application/json",
          cookie: otherCookies,
          "x-csrf-token": otherCsrf,
        },
        body: JSON.stringify(body),
      });

    const imported = await dispatcher.handle(
      asOther("/api/import", { bundle, resolution: "skip" }),
      "127.0.0.1",
    );
    expect(imported.status).toBe(200);
    const listResponse = await dispatcher.handle(
      new Request(`${ORIGIN}/api/chats`, { headers: { origin: ORIGIN, cookie: otherCookies } }),
      "127.0.0.1",
    );
    const list = (await listResponse.json()) as { chats: { id: string; title: string }[] };
    expect(list.chats.length).toBe(bundle.chats.length);
    const target = list.chats[0];
    if (!target) throw new Error("missing imported chat");
    const loaded = await ctx.chats.load(other.id, target.id);
    expect(loaded.file.messages.length).toBeGreaterThan(0);
  });

  it("rejects a file that is not a ChatUI export", async () => {
    const response = await dispatcher.handle(
      request("/api/import/preview", { method: "POST", body: { bundle: { hello: "world" } } }),
      "127.0.0.1",
    );
    expect(response.status).toBe(400);
    const payload = (await response.json()) as { error: { code: string } };
    expect(payload.error.code).toBe("VALIDATION");
  });

  it("rejects a bundle without the envelope", async () => {
    const response = await dispatcher.handle(
      request("/api/import", { method: "POST", body: { notABundle: true } }),
      "127.0.0.1",
    );
    expect(response.status).toBe(400);
  });

  it("never returns another account's conversation on import preview", async () => {
    const { getContext } = await import("@server/singleton");
    const ctx = await getContext();
    const stranger = await ctx.users.create({
      id: newId(),
      username: "stranger",
      role: "user",
      status: "active",
      passwordHash: await hashPassword("correct-horse-3"),
    });
    const session = await ctx.sessions.create(stranger.id);
    const response = await dispatcher.handle(
      new Request(`${ORIGIN}/api/import/preview`, {
        method: "POST",
        headers: {
          origin: ORIGIN,
          "content-type": "application/json",
          cookie: `${SESSION_COOKIE}=${session.token}`,
          "x-csrf-token": session.session.csrfToken,
        },
        body: JSON.stringify({
          bundle: { format: "chatui-export", version: 1, exportedAt: "", chats: [] },
        }),
      }),
      "127.0.0.1",
    );
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { preview: { items: unknown[] } };
    expect(payload.preview.items).toEqual([]);
  });
});
