import { z } from "zod";
import { ApiError, jsonResponse } from "@shared/errors";
import type { AppContext } from "@server/context";
import type { ApiState, RouteDef } from "@server/api/router";
import { parseBody, queryParam, readJsonBody } from "@server/api/router";
import { DEFAULT_PREFERENCES, preferenceSchema } from "@shared/preferences";
import { readJson, writeJson } from "@server/storage/fsutil";

const projectCreateSchema = z.strictObject({ name: z.string().min(1).max(60) });
const projectPatchSchema = z.strictObject({ name: z.string().min(1).max(60) });
const memoryCreateSchema = z.strictObject({ text: z.string().min(1).max(2000) });
const memoryPatchSchema = z.strictObject({ text: z.string().min(1).max(2000) });
const profileSchema = z.strictObject({
  displayName: z.string().min(1).max(60),
  bio: z.string().max(280),
});

export function createMiscRoutes(ctx: AppContext): RouteDef[] {
  const requireUser = (state: ApiState) => {
    if (!state.user) throw new ApiError("UNAUTHENTICATED", "Sign in to continue");
    return state.user;
  };

  return [
    {
      method: "GET",
      path: "/api/models",
      auth: "user",
      handler: async (state) => {
        requireUser(state);
        const settings = await ctx.settings.read();
        const models = (await ctx.catalog.list()).filter((entry) => entry.visible);
        const fallback = await ctx.catalog.pickDefault();
        return jsonResponse({
          models: models.map((entry) => ({
            resource: entry.resource,
            label: entry.label,
            providerName: entry.providerName,
            capabilities: entry.capabilities,
            contextLength: entry.contextLength,
          })),
          defaultModel: settings.defaultModel ?? fallback?.resource ?? null,
        });
      },
    },
    {
      method: "GET",
      path: "/api/search",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const term = (queryParam(state.url, "q", 120) ?? "").trim();
        if (term.length < 2) return jsonResponse({ results: [] });
        const needle = term.toLowerCase();
        const chats = await ctx.chats.list(user.id);
        const results: { id: string; type: "chat"; title: string; snippet: string }[] = [];
        const empty: { id: string; type: "chat"; title: string; snippet: string }[] = [];
        for (const chat of chats) {
          let snippet = "";
          let matched = chat.title.toLowerCase().includes(needle);
          if (!matched) {
            try {
              const loaded = await ctx.chats.load(user.id, chat.id);
              const hit = loaded.file.messages.find((message) =>
                message.body.toLowerCase().includes(needle),
              );
              if (hit) {
                matched = true;
                const index = hit.body.toLowerCase().indexOf(needle);
                snippet = hit.body.slice(Math.max(0, index - 40), index + needle.length + 60);
              }
            } catch {
              continue;
            }
          }
          if (matched) {
            results.push({ id: chat.id, type: "chat", title: chat.title, snippet });
          }
          if (results.length >= 20) break;
        }
        return jsonResponse({ results });
      },
    },
    {
      method: "GET",
      path: "/api/projects",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        return jsonResponse({ projects: await ctx.projects.list(user.id) });
      },
    },
    {
      method: "POST",
      path: "/api/projects",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const body = parseBody(projectCreateSchema, await readJsonBody(state.request));
        const project = await ctx.projects.create(user.id, body.name);
        return jsonResponse({ project }, 201);
      },
    },
    {
      method: "PATCH",
      path: "/api/projects/:projectId",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const body = parseBody(projectPatchSchema, await readJsonBody(state.request));
        const project = await ctx.projects.rename(user.id, state.params.projectId ?? "", body.name);
        return jsonResponse({ project });
      },
    },
    {
      method: "DELETE",
      path: "/api/projects/:projectId",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const projectId = state.params.projectId ?? "";
        await ctx.projects.remove(user.id, projectId);
        const chats = await ctx.chats.list(user.id);
        for (const chat of chats) {
          if (chat.projectId === projectId) {
            await ctx.chats.setMeta(user.id, chat.id, { projectId: null });
          }
        }
        return jsonResponse({ ok: true });
      },
    },
    {
      method: "GET",
      path: "/api/memories",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        return jsonResponse({ memories: await ctx.memories.list(user.id) });
      },
    },
    {
      method: "POST",
      path: "/api/memories",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const body = parseBody(memoryCreateSchema, await readJsonBody(state.request));
        const memory = await ctx.memories.add(user.id, body.text);
        return jsonResponse({ memory }, 201);
      },
    },
    {
      method: "PATCH",
      path: "/api/memories/:memoryId",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const body = parseBody(memoryPatchSchema, await readJsonBody(state.request));
        await ctx.memories.update(user.id, state.params.memoryId ?? "", body.text);
        return jsonResponse({ ok: true });
      },
    },
    {
      method: "DELETE",
      path: "/api/memories/:memoryId",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        await ctx.memories.remove(user.id, state.params.memoryId ?? "");
        return jsonResponse({ ok: true });
      },
    },
    {
      method: "GET",
      path: "/api/preferences",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const raw = await readJson<unknown>(ctx.paths.preferencesFile(user.id), null);
        const parsed = preferenceSchema.safeParse(raw);
        return jsonResponse({ preferences: parsed.success ? parsed.data : DEFAULT_PREFERENCES });
      },
    },
    {
      method: "PUT",
      path: "/api/preferences",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const body = parseBody(preferenceSchema, await readJsonBody(state.request));
        await writeJson(ctx.paths.preferencesFile(user.id), body);
        return jsonResponse({ preferences: body });
      },
    },
    {
      method: "GET",
      path: "/api/profile",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const raw = await readJson<unknown>(ctx.paths.profileFile(user.id), null);
        const parsed = profileSchema.safeParse(raw);
        return jsonResponse({
          profile: parsed.success
            ? parsed.data
            : { displayName: user.username, bio: "" },
        });
      },
    },
    {
      method: "PUT",
      path: "/api/profile",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const body = parseBody(profileSchema, await readJsonBody(state.request));
        await writeJson(ctx.paths.profileFile(user.id), body);
        return jsonResponse({ profile: body });
      },
    },
    {
      method: "POST",
      path: "/api/attachments",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const limit = ctx.limiters.uploadPerUser.hit(`upload:${user.id}`);
        if (!limit.allowed) {
          throw new ApiError("RATE_LIMITED", "Too many uploads. Try again in a moment.");
        }
        const filename = state.request.headers.get("x-filename") ?? "upload";
        const declaredType = state.request.headers.get("content-type") ?? "application/octet-stream";
        const bytes = new Uint8Array(await state.request.arrayBuffer());
        const meta = await ctx.attachments.upload(user.id, {
          bytes,
          filename: filename.slice(0, 200),
          declaredType: declaredType.split(";")[0]?.trim() ?? "application/octet-stream",
        });
        return jsonResponse({ attachment: meta }, 201);
      },
    },
    {
      method: "GET",
      path: "/api/attachments/:attachmentId/raw",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const attachmentId = state.params.attachmentId ?? "";
        const meta = await ctx.attachments.meta(user.id, attachmentId);
        if (meta.ownerId !== user.id) throw new ApiError("NOT_FOUND", "Attachment not found");
        const bytes = await ctx.attachments.blob(user.id, attachmentId);
        const safeType = meta.kind === "image" ? meta.mediaType : "text/plain; charset=utf-8";
        return new Response(new Uint8Array(bytes), {
          headers: {
            "content-type": safeType,
            "content-disposition": `inline; filename="${meta.filename.replace(/"/g, "")}"`,
            "x-content-type-options": "nosniff",
            "content-security-policy": "default-src 'none'; sandbox",
          },
        });
      },
    },
    {
      method: "DELETE",
      path: "/api/attachments/:attachmentId",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        await ctx.attachments.remove(user.id, state.params.attachmentId ?? "");
        return jsonResponse({ ok: true });
      },
    },
  ];
}
