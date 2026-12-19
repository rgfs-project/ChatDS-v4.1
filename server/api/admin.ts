import { z } from "zod";
import { ApiError, jsonResponse } from "@shared/errors";
import { isUuid, newId } from "@shared/ids";
import type { AppContext } from "@server/context";
import type { ApiState, RouteDef } from "@server/api/router";
import { parseBody, queryParam, readJsonBody } from "@server/api/router";
import { hashPassword, isAcceptablePassword } from "@server/auth/passwords";
import { USERNAME_PATTERN, normaliseUsername, toPublicUser } from "@server/storage/users";
import { recordAudit } from "@server/api/audit";
import { probeProvider } from "@server/providers/client";
import { modelSettingsSchema, providerConfigSchema, settingsSchema } from "@server/providers/types";
import { toPublicProvider } from "@server/providers/store";
import { resolveProviderTarget } from "@server/providers/ssrf";

const userCreateSchema = z.strictObject({
  username: z.string().min(3).max(32),
  password: z.string().min(10).max(200),
  role: z.enum(["user", "admin"]).default("user"),
});

const userPatchSchema = z.strictObject({
  role: z.enum(["user", "admin"]).optional(),
  status: z.enum(["active", "disabled"]).optional(),
  password: z.string().min(10).max(200).optional(),
});

const providerCreateSchema = providerConfigSchema.omit({ id: true }).extend({
  id: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{0,40}$/)
    .optional(),
  apiKey: z.string().max(500).nullable().optional(),
});

const providerPatchSchema = z.strictObject({
  name: z.string().min(1).max(60).optional(),
  baseUrl: z.string().url().optional(),
  apiKey: z.string().max(500).nullable().optional(),
  inputModalities: z.array(z.enum(["text", "image", "audio"])).optional(),
  reasoning: z.boolean().optional(),
  tools: z.boolean().optional(),
  contextLength: z.number().int().min(512).max(4_000_000).optional(),
  timeoutMs: z.number().int().min(1000).max(600_000).optional(),
  concurrency: z.number().int().min(1).max(64).optional(),
});

const settingsPatchSchema = z.strictObject({
  registrationMode: z.enum(["closed", "open"]).optional(),
  defaultModel: z.string().nullable().optional(),
  notice: z
    .strictObject({ text: z.string().max(300), tone: z.enum(["info", "warning"]) })
    .nullable()
    .optional(),
  outputTokenCap: z.number().int().min(64).max(131072).optional(),
  timeZone: z.string().min(1).max(64).optional(),
  models: z.record(z.string(), modelSettingsSchema).optional(),
});

export function createAdminRoutes(ctx: AppContext): RouteDef[] {
  const requireAdmin = (state: ApiState) => {
    if (!state.user) throw new ApiError("UNAUTHENTICATED", "Sign in to continue");
    if (state.user.role !== "admin") throw new ApiError("FORBIDDEN", "Administrators only");
    return state.user;
  };

  const guardLastAdmin = async (targetId: string, next: { role?: string; status?: string }) => {
    const record = await ctx.users.getUser(targetId);
    if (!record) throw new ApiError("NOT_FOUND", "Account not found");
    const losesAdmin =
      record.role === "admin" &&
      record.status === "active" &&
      ((next.role !== undefined && next.role !== "admin") ||
        (next.status !== undefined && next.status !== "active"));
    if (!losesAdmin) return record;
    const admins = (await ctx.users.list()).filter(
      (user) => user.role === "admin" && user.status === "active",
    );
    if (admins.length <= 1) {
      throw new ApiError("LAST_ADMIN", "This is the last active administrator");
    }
    return record;
  };

  return [
    {
      method: "GET",
      path: "/api/admin/users",
      auth: "admin",
      handler: async (state) => {
        requireAdmin(state);
        return jsonResponse({ users: await ctx.users.list() });
      },
    },
    {
      method: "POST",
      path: "/api/admin/users",
      auth: "admin",
      handler: async (state) => {
        const admin = requireAdmin(state);
        const body = parseBody(userCreateSchema, await readJsonBody(state.request));
        const username = normaliseUsername(body.username);
        if (!USERNAME_PATTERN.test(username)) {
          throw new ApiError(
            "VALIDATION",
            "Usernames use 3-32 characters: a-z, 0-9, dot, dash, underscore",
          );
        }
        if (!isAcceptablePassword(body.password)) {
          throw new ApiError("VALIDATION", "Passwords must be at least 10 characters");
        }
        const record = await ctx.users.create({
          id: newId(),
          username,
          role: body.role,
          status: "active",
          passwordHash: await hashPassword(body.password),
        });
        await recordAudit(ctx, {
          actorId: admin.id,
          actorUsername: admin.username,
          action: "admin.user.create",
          target: record.id,
          detail: `${record.username} (${record.role})`,
        });
        return jsonResponse({ user: toPublicUser(record) }, 201);
      },
    },
    {
      method: "PATCH",
      path: "/api/admin/users/:userId",
      auth: "admin",
      handler: async (state) => {
        const admin = requireAdmin(state);
        const userId = state.params.userId ?? "";
        if (!isUuid(userId)) throw new ApiError("NOT_FOUND", "Account not found");
        const body = parseBody(userPatchSchema, await readJsonBody(state.request));
        await guardLastAdmin(userId, body);
        const digest = body.password !== undefined ? await hashPassword(body.password) : undefined;
        const updated = await ctx.users.update(userId, (record) => ({
          ...record,
          ...(body.role !== undefined ? { role: body.role } : {}),
          ...(body.status !== undefined ? { status: body.status } : {}),
          ...(digest !== undefined ? { passwordHash: digest } : {}),
        }));
        const privilegeChanged =
          body.role !== undefined || body.status !== undefined || body.password !== undefined;
        if (privilegeChanged) {
          await ctx.sessions.revokeAllForUser(userId);
        }
        await recordAudit(ctx, {
          actorId: admin.id,
          actorUsername: admin.username,
          action: "admin.user.update",
          target: userId,
          detail: JSON.stringify({ ...body, password: body.password ? "changed" : undefined }),
        });
        return jsonResponse({ user: toPublicUser(updated) });
      },
    },
    {
      method: "DELETE",
      path: "/api/admin/users/:userId",
      auth: "admin",
      handler: async (state) => {
        const admin = requireAdmin(state);
        const userId = state.params.userId ?? "";
        if (!isUuid(userId)) throw new ApiError("NOT_FOUND", "Account not found");
        if (userId === admin.id) {
          throw new ApiError("CONFLICT", "You cannot delete your own account");
        }
        await guardLastAdmin(userId, { role: "user", status: "disabled" });
        await ctx.sessions.revokeAllForUser(userId);
        await ctx.users.delete(userId);
        await recordAudit(ctx, {
          actorId: admin.id,
          actorUsername: admin.username,
          action: "admin.user.delete",
          target: userId,
          detail: null,
        });
        return jsonResponse({ ok: true });
      },
    },
    {
      method: "GET",
      path: "/api/admin/providers",
      auth: "admin",
      handler: async (state) => {
        requireAdmin(state);
        return jsonResponse({ providers: await ctx.providers.listPublic() });
      },
    },
    {
      method: "POST",
      path: "/api/admin/providers",
      auth: "admin",
      handler: async (state) => {
        const admin = requireAdmin(state);
        const body = parseBody(providerCreateSchema, await readJsonBody(state.request));
        const id = body.id ?? newId().slice(0, 8);
        await resolveProviderTarget(body.baseUrl, ctx.policy);
        const provider = providerConfigSchema.parse({
          ...body,
          id,
          apiKey: body.apiKey ?? null,
          inputModalities: body.inputModalities,
        });
        await ctx.providers.upsert(provider);
        ctx.catalog.invalidate(provider.id);
        await recordAudit(ctx, {
          actorId: admin.id,
          actorUsername: admin.username,
          action: "admin.provider.create",
          target: provider.id,
          detail: provider.baseUrl,
        });
        return jsonResponse({ provider: toPublicProvider(provider) }, 201);
      },
    },
    {
      method: "PATCH",
      path: "/api/admin/providers/:providerId",
      auth: "admin",
      handler: async (state) => {
        const admin = requireAdmin(state);
        const providerId = state.params.providerId ?? "";
        const current = await ctx.providers.get(providerId);
        if (!current) throw new ApiError("PROVIDER_NOT_FOUND", "Provider not found");
        const body = parseBody(providerPatchSchema, await readJsonBody(state.request));
        if (body.baseUrl !== undefined) {
          await resolveProviderTarget(body.baseUrl, ctx.policy);
        }
        const provider = providerConfigSchema.parse({
          ...current,
          ...body,
          id: current.id,
          apiKey: body.apiKey === undefined ? current.apiKey : body.apiKey,
        });
        await ctx.providers.upsert(provider);
        ctx.catalog.invalidate(provider.id);
        await recordAudit(ctx, {
          actorId: admin.id,
          actorUsername: admin.username,
          action: "admin.provider.update",
          target: provider.id,
          detail: JSON.stringify({
            ...body,
            apiKey:
              body.apiKey === undefined ? undefined : body.apiKey === null ? "cleared" : "set",
          }),
        });
        return jsonResponse({ provider: toPublicProvider(provider) });
      },
    },
    {
      method: "DELETE",
      path: "/api/admin/providers/:providerId",
      auth: "admin",
      handler: async (state) => {
        const admin = requireAdmin(state);
        const providerId = state.params.providerId ?? "";
        await ctx.providers.remove(providerId);
        ctx.catalog.invalidate(providerId);
        await recordAudit(ctx, {
          actorId: admin.id,
          actorUsername: admin.username,
          action: "admin.provider.delete",
          target: providerId,
          detail: null,
        });
        return jsonResponse({ ok: true });
      },
    },
    {
      method: "POST",
      path: "/api/admin/providers/:providerId/test",
      auth: "admin",
      handler: async (state) => {
        requireAdmin(state);
        const provider = await ctx.providers.get(state.params.providerId ?? "");
        if (!provider) throw new ApiError("PROVIDER_NOT_FOUND", "Provider not found");
        const result = await probeProvider(provider, ctx.policy);
        return jsonResponse({ ok: result.ok, models: result.models });
      },
    },
    {
      method: "GET",
      path: "/api/admin/tool-health",
      auth: "admin",
      handler: async (state) => {
        requireAdmin(state);
        return jsonResponse({ models: ctx.toolHealth.rows() });
      },
    },
    {
      method: "GET",
      path: "/api/admin/settings",
      auth: "admin",
      handler: async (state) => {
        requireAdmin(state);
        return jsonResponse({ settings: await ctx.settings.read() });
      },
    },
    {
      method: "PUT",
      path: "/api/admin/settings",
      auth: "admin",
      handler: async (state) => {
        const admin = requireAdmin(state);
        const body = parseBody(settingsPatchSchema, await readJsonBody(state.request));
        const current = await ctx.settings.read();
        const next = settingsSchema.parse({ ...current, ...body, version: 1 });
        const saved = await ctx.settings.write(next);
        await recordAudit(ctx, {
          actorId: admin.id,
          actorUsername: admin.username,
          action: "admin.settings.update",
          target: null,
          detail: JSON.stringify(Object.keys(body)),
        });
        return jsonResponse({ settings: saved });
      },
    },
    {
      method: "GET",
      path: "/api/admin/audit",
      auth: "admin",
      handler: async (state) => {
        requireAdmin(state);
        const month = queryParam(state.url, "month", 7) ?? ctx.audit.currentMonth();
        return jsonResponse({ entries: await ctx.audit.read(month) });
      },
    },
    {
      method: "POST",
      path: "/api/admin/maintenance/rebuild",
      auth: "admin",
      handler: async (state) => {
        const admin = requireAdmin(state);
        const userIds = await ctx.userDirectories();
        let chats = 0;
        for (const userId of userIds) {
          chats += await ctx.chats.rebuildIndex(userId);
        }
        await ctx.users.rebuildIndex();
        await recordAudit(ctx, {
          actorId: admin.id,
          actorUsername: admin.username,
          action: "admin.maintenance.rebuild",
          target: null,
          detail: `${chats} conversations`,
        });
        return jsonResponse({ ok: true, conversations: chats });
      },
    },
  ];
}
