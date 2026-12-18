import { z } from "zod";
import { ApiError, jsonResponse } from "@shared/errors";
import type { AppContext } from "@server/context";
import type { ApiState, RouteDef } from "@server/api/router";
import { parseBody, readJsonBody } from "@server/api/router";
import type { ChatFile, ChatMessage } from "@shared/chat-format";
import type { ChatSummary } from "@server/storage/chats";

export interface MessageDto {
  id: string;
  role: "system" | "user" | "assistant";
  text: string;
  status: string | null;
  modelResource: string | null;
  reasoning: { text: string; durationSeconds: number | null } | null;
}

export interface ArtifactDto {
  id: string;
  chatId: string;
  messageId: string;
  filename: string;
  size: number;
  mediaType: string;
  createdAt: string;
}

export interface ChatDto {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  pinned: boolean;
  projectId: string | null;
  modelResource: string | null;
  temporary: boolean;
  messages: MessageDto[];
  artifacts: ArtifactDto[];
  activeGenerationId: string | null;
  malformed: boolean;
}

const createChatSchema = z.strictObject({
  title: z.string().min(1).max(200).optional(),
  temporary: z.boolean().optional(),
  projectId: z.string().nullable().optional(),
  model: z.string().min(3).max(200).nullable().optional(),
});

const patchChatSchema = z.strictObject({
  title: z.string().min(1).max(200).optional(),
  pinned: z.boolean().optional(),
  projectId: z.string().nullable().optional(),
  model: z.string().min(3).max(200).nullable().optional(),
});

function toMessageDto(message: ChatMessage, file: ChatFile): MessageDto {
  if (message.type === "system") {
    return {
      id: message.id,
      role: "system",
      text: message.body,
      status: null,
      modelResource: null,
      reasoning: null,
    };
  }
  if (message.type === "user") {
    return {
      id: message.id,
      role: "user",
      text: message.body,
      status: null,
      modelResource: null,
      reasoning: null,
    };
  }
  const modelResource =
    message.provider !== undefined && message.model !== undefined
      ? `${message.provider}/${message.model}`
      : null;
  const index = file.messages.findIndex((entry) => entry.id === message.id);
  const previous = index > 0 ? file.messages[index - 1] : undefined;
  void previous;
  const reasoning =
    message.reasoning === undefined
      ? null
      : { text: message.reasoning.text, durationSeconds: null };
  return {
    id: message.id,
    role: "assistant",
    text: message.body,
    status: message.status,
    modelResource,
    reasoning,
  };
}

export function toChatDto(
  chatId: string,
  file: ChatFile,
  meta: { pinned: boolean; projectId: string | null; modelId: string | null; temporary: boolean },
  activeGenerationId: string | null,
  artifacts: ArtifactDto[] = [],
): ChatDto {
  return {
    id: chatId,
    title: file.title,
    createdAt: file.createdAt,
    updatedAt: file.updatedAt,
    pinned: meta.pinned,
    projectId: meta.projectId,
    modelResource: meta.modelId,
    temporary: meta.temporary,
    messages: file.messages
      .filter((message) => message.type !== "system")
      .map((message) => toMessageDto(message, file)),
    artifacts,
    activeGenerationId,
    malformed: false,
  };
}

export function createChatRoutes(ctx: AppContext): RouteDef[] {
  const requireUser = (state: ApiState) => {
    if (!state.user) throw new ApiError("UNAUTHENTICATED", "Sign in to continue");
    return state.user;
  };

  const buildChat = async (_state: ApiState, userId: string, chatId: string) => {
    const [loaded, artifacts] = await Promise.all([
      ctx.chats.load(userId, chatId),
      ctx.artifacts.listForChat(userId, chatId).catch(() => []),
    ]);
    return toChatDto(
      chatId,
      loaded.file,
      loaded.meta,
      ctx.generations.activeFor(userId, chatId),
      artifacts.map((artifact) => ({
        id: artifact.id,
        chatId: artifact.chatId,
        messageId: artifact.messageId,
        filename: artifact.filename,
        size: artifact.size,
        mediaType: artifact.mediaType,
        createdAt: artifact.createdAt,
      })),
    );
  };

  return [
    {
      method: "GET",
      path: "/api/chats",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const [chats, projects] = await Promise.all([
          ctx.chats.list(user.id),
          ctx.projects.list(user.id),
        ]);
        const summaries = chats.map((summary: ChatSummary) => ({
          id: summary.id,
          title: summary.title,
          updatedAt: summary.updatedAt,
          createdAt: summary.createdAt,
          pinned: summary.pinned,
          projectId: summary.projectId,
          malformed: summary.malformed,
          preview: summary.preview,
        }));
        return jsonResponse({ chats: summaries, projects });
      },
    },
    {
      method: "POST",
      path: "/api/chats",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const body = parseBody(createChatSchema, await readJsonBody(state.request));
        const created = await ctx.chats.create(user.id, {
          title: body.title ?? "New conversation",
          temporary: body.temporary ?? false,
          projectId: body.projectId ?? null,
          modelId: body.model ?? null,
        });
        return jsonResponse(
          {
            chat: await buildChat(state, user.id, created.id),
          },
          201,
        );
      },
    },
    {
      method: "GET",
      path: "/api/chats/:chatId",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const chatId = state.params.chatId ?? "";
        return jsonResponse({ chat: await buildChat(state, user.id, chatId) });
      },
    },
    {
      method: "PATCH",
      path: "/api/chats/:chatId",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const chatId = state.params.chatId ?? "";
        const body = parseBody(patchChatSchema, await readJsonBody(state.request));
        await ctx.chats.load(user.id, chatId);
        if (body.title !== undefined) {
          await ctx.chats.mutate(user.id, chatId, (file) => {
            file.title = body.title ?? file.title;
          });
          await ctx.chats.setMeta(user.id, chatId, { titleLocked: true });
        }
        if (body.pinned !== undefined || body.projectId !== undefined || body.model !== undefined) {
          await ctx.chats.setMeta(user.id, chatId, {
            ...(body.pinned !== undefined ? { pinned: body.pinned } : {}),
            ...(body.projectId !== undefined ? { projectId: body.projectId } : {}),
            ...(body.model !== undefined ? { modelId: body.model } : {}),
          });
        }
        return jsonResponse({ chat: await buildChat(state, user.id, chatId) });
      },
    },
    {
      method: "DELETE",
      path: "/api/chats/:chatId",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const chatId = state.params.chatId ?? "";
        await ctx.chats.load(user.id, chatId);
        await ctx.chats.deleteChat(user.id, chatId);
        return jsonResponse({ ok: true });
      },
    },
    {
      method: "GET",
      path: "/api/artifacts",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const artifacts = await ctx.artifacts.listForUser(user.id);
        return jsonResponse({
          artifacts: artifacts.map((artifact) => ({
            id: artifact.id,
            chatId: artifact.chatId,
            messageId: artifact.messageId,
            filename: artifact.filename,
            size: artifact.size,
            mediaType: artifact.mediaType,
            createdAt: artifact.createdAt,
          })),
        });
      },
    },
    {
      method: "GET",
      path: "/api/artifacts/:artifactId/raw",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const artifactId = state.params.artifactId ?? "";
        const { meta, content } = await ctx.artifacts.read(user.id, artifactId);
        const filename = meta.filename.replace(/"/g, "").replace(/[\\\r\n]/g, "");
        return new Response(content, {
          headers: {
            "content-type": "text/plain; charset=utf-8",
            "content-disposition": `inline; filename="${filename}"`,
            "x-content-type-options": "nosniff",
            "content-security-policy": "default-src 'none'; sandbox",
          },
        });
      },
    },
    {
      method: "GET",
      path: "/api/chats/:chatId/export",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const chatId = state.params.chatId ?? "";
        const markdown = await ctx.chats.exportMarkdown(user.id, chatId);
        return new Response(markdown, {
          headers: {
            "content-type": "text/markdown; charset=utf-8",
            "content-disposition": `attachment; filename="conversation-${chatId}.md"`,
          },
        });
      },
    },
    {
      method: "DELETE",
      path: "/api/chats/:chatId/messages/:messageId",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const chatId = state.params.chatId ?? "";
        const messageId = state.params.messageId ?? "";
        await ctx.chats.deleteMessage(user.id, chatId, messageId);
        return jsonResponse({ chat: await buildChat(state, user.id, chatId) });
      },
    },
    {
      method: "POST",
      path: "/api/chats/:chatId/messages/:messageId/truncate",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const chatId = state.params.chatId ?? "";
        const messageId = state.params.messageId ?? "";
        await ctx.chats.truncateAfter(user.id, chatId, messageId);
        return jsonResponse({ chat: await buildChat(state, user.id, chatId) });
      },
    },
  ];
}
