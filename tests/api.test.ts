import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

type Dispatcher = { handle: (request: Request, ip: string) => Promise<Response> };

let dispatcher: Dispatcher;
let dataDir: string;
let firstCookies = "";
let firstCsrf = "";
let secondCookies = "";
void 0;
let firstChatId = "";

const ORIGIN = "http://127.0.0.1:3000";

function request(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    cookies?: string;
    csrf?: string;
    origin?: string;
  } = {},
): Request {
  const headers: Record<string, string> = { origin: options.origin ?? ORIGIN };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.cookies) headers.cookie = options.cookies;
  if (options.csrf) headers["x-csrf-token"] = options.csrf;
  return new Request(`${ORIGIN}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
}

function cookiesFrom(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .filter((cookie): cookie is string => cookie !== undefined && cookie.length > 0)
    .join("; ");
}

async function signUp(username: string) {
  const response = await dispatcher.handle(
    request("/api/auth/register", {
      method: "POST",
      body: { username, password: "correct-horse-1" },
    }),
    "127.0.0.1",
  );
  expect(response.status).toBe(201);
  const cookies = cookiesFrom(response);
  const session = await dispatcher.handle(request("/api/auth/session", { cookies }), "127.0.0.1");
  const payload = (await session.json()) as { csrfToken: string };
  return { cookies, csrf: payload.csrfToken };
}

beforeAll(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), "chatui-test-"));
  process.env.DATA_DIR = dataDir;
  process.env.NODE_ENV = "test";
  process.env.REGISTRATION_MODE = "open";
  const { getContext } = await import("@server/singleton");
  const { createApiDispatcher } = await import("@server/api");
  const ctx = await getContext();
  dispatcher = createApiDispatcher(ctx);

  const first = await signUp("alice");
  firstCookies = first.cookies;
  firstCsrf = first.csrf;
  const second = await signUp("bob");
  secondCookies = second.cookies;
  void second.csrf;

  const created = await dispatcher.handle(
    request("/api/chats", { method: "POST", body: {}, cookies: firstCookies, csrf: firstCsrf }),
    "127.0.0.1",
  );
  expect(created.status).toBe(201);
  const payload = (await created.json()) as { chat: { id: string } };
  firstChatId = payload.chat.id;
});

afterAll(async () => {
  const { getContext } = await import("@server/singleton");
  const ctx = await getContext();
  await ctx.shutdown();
  await rm(dataDir, { recursive: true, force: true });
});

describe("HTTP contract", () => {
  it("INV-01: reports health without authentication", async () => {
    const response = await dispatcher.handle(request("/api/health"), "127.0.0.1");
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { status: string };
    expect(payload.status).toBe("ok");
  });

  it("INV-01: uses the canonical error shape for unknown endpoints", async () => {
    const response = await dispatcher.handle(request("/api/nope"), "127.0.0.1");
    expect(response.status).toBe(404);
    const payload = (await response.json()) as { error: { code: string; message: string } };
    expect(payload.error.code).toBe("NOT_FOUND");
    expect(typeof payload.error.message).toBe("string");
  });

  it("INV-14: refuses conversation access without a session", async () => {
    const response = await dispatcher.handle(request("/api/chats"), "127.0.0.1");
    expect(response.status).toBe(401);
    const payload = (await response.json()) as { error: { code: string } };
    expect(payload.error.code).toBe("UNAUTHENTICATED");
  });

  it("INV-02: rejects unknown request fields", async () => {
    const response = await dispatcher.handle(
      request("/api/chats", {
        method: "POST",
        body: { title: "ok", sneak: true },
        cookies: firstCookies,
        csrf: firstCsrf,
      }),
      "127.0.0.1",
    );
    expect(response.status).toBe(400);
    const payload = (await response.json()) as { error: { code: string } };
    expect(payload.error.code).toBe("VALIDATION");
  });

  it("INV-16: rejects a state change without the CSRF token", async () => {
    const response = await dispatcher.handle(
      request("/api/chats", { method: "POST", body: {}, cookies: firstCookies }),
      "127.0.0.1",
    );
    expect(response.status).toBe(401);
  });

  it("INV-16: rejects a state change with the wrong CSRF token", async () => {
    const response = await dispatcher.handle(
      request("/api/chats", {
        method: "POST",
        body: {},
        cookies: firstCookies,
        csrf: "0".repeat(64),
      }),
      "127.0.0.1",
    );
    expect(response.status).toBe(403);
    const payload = (await response.json()) as { error: { code: string } };
    expect(payload.error.code).toBe("CSRF_INVALID");
  });

  it("INV-15: hides another user's conversation behind 404", async () => {
    const response = await dispatcher.handle(
      request(`/api/chats/${firstChatId}`, { cookies: secondCookies }),
      "127.0.0.1",
    );
    expect(response.status).toBe(404);
  });

  it("INV-15: never lists another user's conversations", async () => {
    const response = await dispatcher.handle(
      request("/api/chats", { cookies: secondCookies }),
      "127.0.0.1",
    );
    const payload = (await response.json()) as { chats: { id: string }[] };
    expect(payload.chats.some((chat) => chat.id === firstChatId)).toBe(false);
  });

  it("returns explicit DTOs without storage paths or secrets", async () => {
    const response = await dispatcher.handle(
      request(`/api/chats/${firstChatId}`, { cookies: firstCookies }),
      "127.0.0.1",
    );
    const text = await response.text();
    expect(text).not.toContain("data-demo");
    expect(text).not.toContain(".md");
    expect(text).not.toContain("passwordHash");
    const payload = JSON.parse(text) as { chat: { id: string; messages: unknown[] } };
    expect(payload.chat.id).toBe(firstChatId);
    expect(Array.isArray(payload.chat.messages)).toBe(true);
  });

  it("rejects a cross-origin registration", async () => {
    const response = await dispatcher.handle(
      request("/api/auth/register", {
        method: "POST",
        body: { username: "mallory", password: "correct-horse-2" },
        origin: "http://evil.example",
      }),
      "127.0.0.1",
    );
    expect(response.status).toBe(403);
  });

  it("gives the same answer for a wrong password and an unknown account", async () => {
    const wrongPassword = await dispatcher.handle(
      request("/api/auth/login", {
        method: "POST",
        body: { username: "alice", password: "not-the-password" },
      }),
      "127.0.0.1",
    );
    const unknownUser = await dispatcher.handle(
      request("/api/auth/login", {
        method: "POST",
        body: { username: "nobody", password: "not-the-password" },
      }),
      "127.0.0.1",
    );
    const first = (await wrongPassword.json()) as { error: { message: string } };
    const second = (await unknownUser.json()) as { error: { message: string } };
    expect(wrongPassword.status).toBe(unknownUser.status);
    expect(first.error.message).toBe(second.error.message);
  });

  it("INV-24: refuses admin routes to a non-admin, server-side", async () => {
    const response = await dispatcher.handle(
      request("/api/admin/users", { cookies: firstCookies }),
      "127.0.0.1",
    );
    expect(response.status).toBe(403);
    const payload = (await response.json()) as { error: { code: string } };
    expect(payload.error.code).toBe("FORBIDDEN");
  });

  it("INV-03: keeps sessions out of responses", async () => {
    const response = await dispatcher.handle(
      request("/api/auth/session", { cookies: firstCookies }),
      "127.0.0.1",
    );
    const text = await response.text();
    expect(text).not.toContain(firstCookies.split("=")[1] ?? "never-matches");
  });
});
