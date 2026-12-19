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
let adminId = "";
let adminCookies = "";
let adminCsrf = "";

function request(
  path: string,
  options: { method?: string; body?: unknown; cookies?: string; csrf?: string } = {},
): Request {
  const headers: Record<string, string> = { origin: ORIGIN };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.cookies) headers.cookie = options.cookies;
  if (options.csrf) headers["x-csrf-token"] = options.csrf;
  return new Request(`${ORIGIN}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
}

beforeAll(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), "chatui-admin-"));
  process.env.DATA_DIR = dataDir;
  process.env.NODE_ENV = "test";
  process.env.REGISTRATION_MODE = "closed";
  const { getContext } = await import("@server/singleton");
  const { createApiDispatcher } = await import("@server/api");
  const ctx = await getContext();
  dispatcher = createApiDispatcher(ctx);

  const admin = await ctx.users.create({
    id: newId(),
    username: "root",
    role: "admin",
    status: "active",
    passwordHash: await hashPassword("correct-horse-1"),
  });
  adminId = admin.id;
  const session = await ctx.sessions.create(admin.id);
  adminCookies = `${SESSION_COOKIE}=${session.token}`;
  adminCsrf = session.session.csrfToken;
});

afterAll(async () => {
  const { getContext } = await import("@server/singleton");
  const ctx = await getContext();
  await ctx.shutdown();
  await rm(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 });
});

describe("admin safeguards", () => {
  it("INV-26: refuses to demote the last active admin", async () => {
    const response = await dispatcher.handle(
      request(`/api/admin/users/${adminId}`, {
        method: "PATCH",
        body: { role: "user" },
        cookies: adminCookies,
        csrf: adminCsrf,
      }),
      "127.0.0.1",
    );
    expect(response.status).toBe(409);
    const payload = (await response.json()) as { error: { code: string } };
    expect(payload.error.code).toBe("LAST_ADMIN");
  });

  it("INV-26: refuses to disable the last active admin", async () => {
    const response = await dispatcher.handle(
      request(`/api/admin/users/${adminId}`, {
        method: "PATCH",
        body: { status: "disabled" },
        cookies: adminCookies,
        csrf: adminCsrf,
      }),
      "127.0.0.1",
    );
    expect(response.status).toBe(409);
  });

  it("refuses to delete your own account", async () => {
    const response = await dispatcher.handle(
      request(`/api/admin/users/${adminId}`, {
        method: "DELETE",
        cookies: adminCookies,
        csrf: adminCsrf,
      }),
      "127.0.0.1",
    );
    expect(response.status).toBe(409);
    const payload = (await response.json()) as { error: { code: string } };
    expect(payload.error.code).toBe("CONFLICT");
  });

  it("allows demotion once a second admin exists", async () => {
    const created = await dispatcher.handle(
      request("/api/admin/users", {
        method: "POST",
        body: { username: "second", password: "correct-horse-2", role: "admin" },
        cookies: adminCookies,
        csrf: adminCsrf,
      }),
      "127.0.0.1",
    );
    expect(created.status).toBe(201);
    const secondBody = (await created.json()) as { user: { id: string } };

    const demote = await dispatcher.handle(
      request(`/api/admin/users/${secondBody.user.id}`, {
        method: "PATCH",
        body: { role: "user" },
        cookies: adminCookies,
        csrf: adminCsrf,
      }),
      "127.0.0.1",
    );
    expect(demote.status).toBe(200);
  });

  it("INV-17: revokes the sessions of a user whose role changed", async () => {
    const created = await dispatcher.handle(
      request("/api/admin/users", {
        method: "POST",
        body: { username: "third", password: "correct-horse-3", role: "admin" },
        cookies: adminCookies,
        csrf: adminCsrf,
      }),
      "127.0.0.1",
    );
    expect(created.status).toBe(201);
    const createdBody = (await created.json()) as { user: { id: string } };
    const { getContext } = await import("@server/singleton");
    const ctx = await getContext();
    const target = await ctx.sessions.create(createdBody.user.id);
    expect(await ctx.sessions.read(target.token)).not.toBeNull();

    const patched = await dispatcher.handle(
      request(`/api/admin/users/${createdBody.user.id}`, {
        method: "PATCH",
        body: { status: "disabled" },
        cookies: adminCookies,
        csrf: adminCsrf,
      }),
      "127.0.0.1",
    );
    expect(patched.status).toBe(200);
    expect(await ctx.sessions.read(target.token)).toBeNull();
  });
});
