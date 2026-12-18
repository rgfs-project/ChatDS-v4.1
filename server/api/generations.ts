import { z } from "zod";
import { ApiError, jsonResponse } from "@shared/errors";
import type { AppContext } from "@server/context";
import type { ApiState, RouteDef } from "@server/api/router";
import { parseBody, readJsonBody } from "@server/api/router";
import type { ChatFile } from "@shared/chat-format";

const startSchema = z.strictObject({
  conversationId: z.string(),
  content: z.string().max(32_000).optional(),
  model: z.string().min(3).max(200).optional(),
  think: z.boolean().optional(),
  regenerateMessageId: z.string().optional(),
});

const stopSchema = z.strictObject({
  reason: z.enum(["user"]).optional(),
});

export interface GenerationStartDto {
  generation: { id: string; seq: number; userMessageId: string | null };
}

function sseResponse(stream: ReadableStream<Uint8Array>): Response {
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
      connection: "keep-alive",
    },
  });
}

export function emptyFile(): ChatFile {
  return {
    formatVersion: 1,
    title: "New conversation",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    messages: [],
  };
}

export function createGenerationRoutes(ctx: AppContext): RouteDef[] {
  const requireUser = (state: ApiState) => {
    if (!state.user) throw new ApiError("UNAUTHENTICATED", "Sign in to continue");
    return state.user;
  };

  return [
    {
      method: "POST",
      path: "/api/generations",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const limit = ctx.limiters.generationPerUser.hit(`generation:${user.id}`);
        if (!limit.allowed) {
          throw new ApiError(
            "RATE_LIMITED",
            "You are sending messages faster than this instance allows",
          );
        }
        const body = parseBody(startSchema, await readJsonBody(state.request));
        const regenerate = body.regenerateMessageId !== undefined;
        if (!regenerate) {
          const content = (body.content ?? "").trim();
          if (content.length === 0) {
            throw new ApiError("VALIDATION", "A message cannot be empty");
          }
          if (content.length > 32_000) {
            throw new ApiError("VALIDATION", "Messages are limited to 32,000 characters");
          }
        }
        const loaded = await ctx.chats.load(user.id, body.conversationId);
        const settings = await ctx.settings.read();
        const modelResource =
          body.model ?? loaded.meta.modelId ?? (await ctx.catalog.pickDefault())?.resource ?? null;
        if (modelResource === null) {
          throw new ApiError(
            "MODEL_NOT_FOUND",
            "No model is configured. Ask an administrator to add a provider.",
          );
        }
        const active = ctx.generations.activeFor(user.id, body.conversationId);
        if (active) {
          throw new ApiError(
            "GENERATION_IN_PROGRESS",
            "A reply is already being generated in this conversation",
          );
        }
        const started = await ctx.generations.start({
          userId: user.id,
          chatId: body.conversationId,
          content: (body.content ?? "").trim(),
          modelResource,
          think: body.think ?? false,
          mode: regenerate ? "regenerate" : "append",
          ...(body.regenerateMessageId !== undefined
            ? { regenerateMessageId: body.regenerateMessageId }
            : {}),
          username: user.username,
          timeZone: settings.timeZone,
        });
        if (body.model !== undefined) {
          await ctx.chats.setMeta(user.id, body.conversationId, { modelId: body.model });
        }
        return jsonResponse(
          {
            generation: {
              id: started.id,
              seq: started.seq,
              userMessageId: started.userMessageId,
            },
          } satisfies GenerationStartDto,
          202,
        );
      },
    },
    {
      method: "GET",
      path: "/api/generations/:generationId/stream",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const generationId = state.params.generationId ?? "";
        const header = state.request.headers.get("last-event-id");
        const query = state.url.searchParams.get("lastEventId");
        const raw = header ?? query;
        const lastEventId = raw !== null && /^\d+$/.test(raw) ? Number(raw) : null;
        const stream = ctx.generations.subscribe(user.id, generationId, lastEventId);
        return sseResponse(stream);
      },
    },
    {
      method: "GET",
      path: "/api/generations/:generationId",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const generationId = state.params.generationId ?? "";
        const status = ctx.generations.status(user.id, generationId);
        if (!status) throw new ApiError("GENERATION_NOT_FOUND", "Generation not found");
        return jsonResponse(status);
      },
    },
    {
      method: "POST",
      path: "/api/generations/:generationId/stop",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const generationId = state.params.generationId ?? "";
        parseBody(stopSchema, await readJsonBody(state.request));
        await ctx.generations.stop(user.id, generationId);
        return jsonResponse({ ok: true });
      },
    },
  ];
}
