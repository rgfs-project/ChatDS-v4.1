import { z } from "zod";
import {
  parseChatFile,
  serializeChatFile,
  deriveTitle,
  type ChatFile,
  type ChatMessage,
} from "@shared/chat-format";
import { isUuid, newId } from "@shared/ids";
import { ApiError } from "@shared/errors";
import type { DataPaths } from "@server/paths";
import { locks } from "@server/locks";
import {
  listFilesWithExtension,
  readJson,
  readFileIfExists,
  writeFileAtomic,
  writeJson,
} from "@server/storage/fsutil";
import path from "node:path";

export const chatMetaSchema = z.strictObject({
  chatId: z.string(),
  pinned: z.boolean().default(false),
  projectId: z.string().nullable().default(null),
  modelId: z.string().nullable().default(null),
  temporary: z.boolean().default(false),
  titleLocked: z.boolean().default(false),
  lastMessageAt: z.string().nullable().default(null),
});

export type ChatMeta = z.infer<typeof chatMetaSchema>;

const metaFileSchema = z.strictObject({
  version: z.literal(1),
  chats: z.record(z.string(), chatMetaSchema),
});

export type ChatMetaFile = z.infer<typeof metaFileSchema>;

export interface ChatSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
  pinned: boolean;
  projectId: string | null;
  modelId: string | null;
  temporary: boolean;
  malformed: boolean;
  preview: string;
}

export interface LoadedChat {
  id: string;
  file: ChatFile;
  meta: ChatMeta;
}

export class ChatStore {
  constructor(private readonly paths: DataPaths) {}

  private metaKey(userId: string): string {
    return `chat-meta:${userId}`;
  }

  private chatLock(userId: string, chatId: string): string {
    return `chat:${userId}:${chatId}`;
  }

  async readMetaFile(userId: string): Promise<ChatMetaFile> {
    const raw = await readJson<unknown>(this.paths.chatMetaFile(userId), null);
    if (raw === null) return { version: 1, chats: {} };
    const parsed = metaFileSchema.safeParse(raw);
    return parsed.success ? parsed.data : { version: 1, chats: {} };
  }

  private async writeMetaFile(userId: string, file: ChatMetaFile): Promise<void> {
    await writeJson(this.paths.chatMetaFile(userId), file);
  }

  async getMeta(userId: string, chatId: string): Promise<ChatMeta> {
    const file = await this.readMetaFile(userId);
    return (
      file.chats[chatId] ?? {
        chatId,
        pinned: false,
        projectId: null,
        modelId: null,
        temporary: false,
        titleLocked: false,
        lastMessageAt: null,
      }
    );
  }

  async setMeta(userId: string, chatId: string, patch: Partial<ChatMeta>): Promise<ChatMeta> {
    return locks.withLock(this.metaKey(userId), async () => {
      const file = await this.readMetaFile(userId);
      const current = file.chats[chatId] ?? {
        chatId,
        pinned: false,
        projectId: null,
        modelId: null,
        temporary: false,
        titleLocked: false,
        lastMessageAt: null,
      };
      const next = chatMetaSchema.parse({ ...current, ...patch, chatId });
      file.chats = { ...file.chats, [chatId]: next };
      await this.writeMetaFile(userId, file);
      return next;
    });
  }

  async deleteMeta(userId: string, chatId: string): Promise<void> {
    await locks.withLock(this.metaKey(userId), async () => {
      const file = await this.readMetaFile(userId);
      if (!(chatId in file.chats)) return;
      const chats = { ...file.chats };
      delete chats[chatId];
      await this.writeMetaFile(userId, { version: 1, chats });
    });
  }

  async read(
    userId: string,
    chatId: string,
  ): Promise<{ file: ChatFile; malformed: { reason: string; line: number } | null }> {
    const raw = await readFileIfExists(this.paths.chatFile(userId, chatId));
    if (raw === null) throw new ApiError("NOT_FOUND", "Conversation not found");
    const parsed = parseChatFile(raw);
    if (!parsed.ok) {
      return {
        file: {
          formatVersion: 1,
          title: "Unreadable conversation",
          createdAt: new Date(0).toISOString(),
          updatedAt: new Date(0).toISOString(),
          messages: [],
        },
        malformed: { reason: parsed.reason, line: parsed.line },
      };
    }
    return { file: parsed.chat, malformed: null };
  }

  async load(userId: string, chatId: string): Promise<LoadedChat> {
    const { file, malformed } = await this.read(userId, chatId);
    if (malformed) {
      throw new ApiError(
        "CONVERSATION_MALFORMED",
        "This conversation file could not be read and has not been changed",
        { reason: malformed.reason, line: malformed.line },
      );
    }
    return { id: chatId, file, meta: await this.getMeta(userId, chatId) };
  }

  async create(
    userId: string,
    options: {
      title: string;
      temporary: boolean;
      projectId: string | null;
      modelId: string | null;
    },
  ): Promise<{ id: string; file: ChatFile }> {
    const chatId = newId();
    const now = new Date().toISOString();
    const file: ChatFile = {
      formatVersion: 1,
      title: options.title,
      createdAt: now,
      updatedAt: now,
      messages: [],
    };
    await writeFileAtomic(this.paths.chatFile(userId, chatId), serializeChatFile(file));
    await this.setMeta(userId, chatId, {
      projectId: options.projectId,
      modelId: options.modelId,
      temporary: options.temporary,
    });
    return { id: chatId, file };
  }

  async mutate(
    userId: string,
    chatId: string,
    mutate: (file: ChatFile) => ChatFile | void,
  ): Promise<ChatFile> {
    return locks.withLock(this.chatLock(userId, chatId), async () => {
      const { file, malformed } = await this.read(userId, chatId);
      if (malformed) {
        throw new ApiError(
          "CONVERSATION_MALFORMED",
          "This conversation file could not be read and has not been changed",
        );
      }
      const draft = JSON.parse(JSON.stringify(file)) as ChatFile;
      const result = mutate(draft);
      const next: ChatFile = { ...(result ?? draft), updatedAt: new Date().toISOString() };
      await writeFileAtomic(this.paths.chatFile(userId, chatId), serializeChatFile(next));
      return next;
    });
  }

  async importFile(userId: string, chatId: string, file: ChatFile): Promise<void> {
    await locks.withLock(this.chatLock(userId, chatId), async () => {
      await writeFileAtomic(this.paths.chatFile(userId, chatId), serializeChatFile(file));
    });
  }

  async appendMessage(
    userId: string,
    chatId: string,
    message: ChatMessage,
    options: { autoTitle?: boolean } = {},
  ): Promise<ChatFile> {
    return locks.withLock(this.chatLock(userId, chatId), async () => {
      const { file, malformed } = await this.read(userId, chatId);
      if (malformed) {
        throw new ApiError(
          "CONVERSATION_MALFORMED",
          "This conversation file could not be read and has not been changed",
        );
      }
      const meta = await this.getMeta(userId, chatId);
      const messages = [...file.messages, message];
      let title = file.title;
      if (
        options.autoTitle === true &&
        !meta.titleLocked &&
        message.type === "user" &&
        file.messages.every((entry) => entry.type !== "assistant")
      ) {
        title = deriveTitle(message.body);
      }
      const next: ChatFile = { ...file, title, messages, updatedAt: new Date().toISOString() };
      await writeFileAtomic(this.paths.chatFile(userId, chatId), serializeChatFile(next));
      await this.setMeta(userId, chatId, { lastMessageAt: next.updatedAt });
      return next;
    });
  }

  async deleteMessage(userId: string, chatId: string, messageId: string): Promise<ChatFile> {
    return this.mutate(userId, chatId, (file) => {
      const index = file.messages.findIndex((message) => message.id === messageId);
      if (index === -1) throw new ApiError("NOT_FOUND", "Message not found");
      file.messages.splice(index, 1);
    });
  }

  async truncateAfter(userId: string, chatId: string, messageId: string): Promise<ChatFile> {
    return this.mutate(userId, chatId, (file) => {
      const index = file.messages.findIndex((message) => message.id === messageId);
      if (index === -1) throw new ApiError("NOT_FOUND", "Message not found");
      file.messages.splice(index + 1);
    });
  }

  async deleteChat(userId: string, chatId: string): Promise<void> {
    await locks.withLock(this.chatLock(userId, chatId), async () => {
      const { rm } = await import("node:fs/promises");
      await rm(this.paths.chatFile(userId, chatId), { force: true });
    });
    await this.deleteMeta(userId, chatId);
  }

  async list(userId: string): Promise<ChatSummary[]> {
    const files = await listFilesWithExtension(this.paths.chatsDir(userId), ".md");
    const metaFile = await this.readMetaFile(userId);
    const summaries: ChatSummary[] = [];
    for (const file of files) {
      const chatId = path.basename(file, ".md");
      if (!isUuid(chatId)) continue;
      const raw = await readFileIfExists(this.paths.chatFile(userId, chatId));
      if (raw === null) continue;
      const parsed = parseChatFile(raw);
      const meta = metaFile.chats[chatId] ?? null;
      if (meta?.temporary === true) continue;
      if (!parsed.ok) {
        summaries.push({
          id: chatId,
          title: "Unreadable conversation",
          createdAt: new Date(0).toISOString(),
          updatedAt: new Date(0).toISOString(),
          messageCount: 0,
          pinned: meta?.pinned ?? false,
          projectId: meta?.projectId ?? null,
          modelId: meta?.modelId ?? null,
          temporary: false,
          malformed: true,
          preview: `${parsed.reason} (line ${parsed.line})`,
        });
        continue;
      }
      const lastBody = [...parsed.chat.messages]
        .reverse()
        .find((message) => message.type !== "system");
      summaries.push({
        id: chatId,
        title: parsed.chat.title,
        createdAt: parsed.chat.createdAt,
        updatedAt: parsed.chat.updatedAt,
        messageCount: parsed.chat.messages.length,
        pinned: meta?.pinned ?? false,
        projectId: meta?.projectId ?? null,
        modelId: meta?.modelId ?? null,
        temporary: false,
        malformed: false,
        preview: (lastBody?.body ?? "").slice(0, 160),
      });
    }
    return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async exportMarkdown(userId: string, chatId: string): Promise<string> {
    const raw = await readFileIfExists(this.paths.chatFile(userId, chatId));
    if (raw === null) throw new ApiError("NOT_FOUND", "Conversation not found");
    return raw.replace(/<!-- cc:(system|user|reasoning|assistant)[^>]*-->\n?/g, "").trimStart();
  }

  async sweepTemporary(userId: string): Promise<number> {
    const metaFile = await this.readMetaFile(userId);
    const temporary = Object.values(metaFile.chats).filter((meta) => meta.temporary);
    let removed = 0;
    for (const meta of temporary) {
      try {
        await this.deleteChat(userId, meta.chatId);
        removed += 1;
      } catch {
        continue;
      }
    }
    return removed;
  }

  async rebuildIndex(userId: string): Promise<number> {
    const summaries = await this.list(userId);
    await writeJson(this.paths.indexPath(userId), { version: 1, chats: summaries });
    return summaries.length;
  }
}
