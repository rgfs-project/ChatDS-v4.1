import { ApiError } from "@shared/errors";
import { getLoadedContext } from "@server/singleton";
import type { ChatDto } from "~/lib/dto";

export async function loadChatDto(userId: string, chatId: string): Promise<ChatDto> {
  const ctx = await getLoadedContext();
  const [loaded, artifacts] = await Promise.all([
    ctx.chats.load(userId, chatId),
    ctx.artifacts.listForChat(userId, chatId).catch(() => []),
  ]);
  return {
    id: chatId,
    title: loaded.file.title,
    createdAt: loaded.file.createdAt,
    updatedAt: loaded.file.updatedAt,
    pinned: loaded.meta.pinned,
    projectId: loaded.meta.projectId,
    modelResource: loaded.meta.modelId,
    temporary: loaded.meta.temporary,
    messages: loaded.file.messages
      .filter((message) => message.type !== "system")
      .map((message) => {
        if (message.type === "assistant") {
          return {
            id: message.id,
            role: "assistant" as const,
            text: message.body,
            status: message.status,
            modelResource:
              message.provider !== undefined && message.model !== undefined
                ? `${message.provider}/${message.model}`
                : null,
            reasoning:
              message.reasoning === undefined
                ? null
                : { text: message.reasoning.text, durationSeconds: null },
          };
        }
        return {
          id: message.id,
          role: "user" as const,
          text: message.body,
          status: null,
          modelResource: null,
          reasoning: null,
        };
      }),
    artifacts: artifacts.map((artifact) => ({
      id: artifact.id,
      chatId: artifact.chatId,
      messageId: artifact.messageId,
      filename: artifact.filename,
      size: artifact.size,
      mediaType: artifact.mediaType,
      createdAt: artifact.createdAt,
    })),
    activeGenerationId: ctx.generations.activeFor(userId, chatId),
    malformed: false,
  };
}

export function isMissingChat(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.code === "NOT_FOUND" || error.code === "CONVERSATION_MALFORMED")
  );
}
