import { promises as fs } from "node:fs";
import { z } from "zod";
import { ApiError } from "@shared/errors";
import { newId } from "@shared/ids";
import { parseChatFile, serializeChatFile, type ChatFile } from "@shared/chat-format";
import {
  EXPORT_FORMAT,
  EXPORT_VERSION,
  MAX_IMPORT_CHATS,
  importBundleSchema,
  type ConflictResolution,
  type ImportBundle,
  type ImportPreviewDto,
  type ImportResultDto,
} from "@shared/portability";
import type { AppContext } from "@server/context";
import { writeFileAtomic } from "@server/storage/fsutil";

export interface ExportBundle {
  format: typeof EXPORT_FORMAT;
  version: typeof EXPORT_VERSION;
  exportedAt: string;
  username: string;
  chats: { id: string; markdown: string }[];
  memories: string[];
}

export async function buildExport(
  ctx: Pick<AppContext, "chats" | "memories" | "users">,
  userId: string,
): Promise<ExportBundle> {
  const [chats, memories, user] = await Promise.all([
    ctx.chats.list(userId),
    ctx.memories.texts(userId),
    ctx.users.getUser(userId),
  ]);
  const exported: { id: string; markdown: string }[] = [];
  for (const summary of chats) {
    const { file, malformed } = await ctx.chats.read(userId, summary.id);
    if (malformed) continue;
    exported.push({ id: summary.id, markdown: serializeChatFile(file) });
  }
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    username: user?.username ?? "",
    chats: exported,
    memories,
  };
}

export function parseBundle(raw: unknown): ImportBundle {
  const result = importBundleSchema.safeParse(raw);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new ApiError(
      "VALIDATION",
      `This is not a ChatUI export: ${issue?.path.join(".") ?? "bundle"} ${issue?.message ?? "is invalid"}`,
    );
  }
  if (result.data.chats.length > MAX_IMPORT_CHATS) {
    throw new ApiError("VALIDATION", "This export holds more conversations than one import allows");
  }
  return result.data;
}

function parseEntry(entry: { id: string; markdown: string }): ChatFile | { reason: string } {
  const parsed = parseChatFile(entry.markdown);
  if (!parsed.ok) return { reason: parsed.reason };
  if (parsed.chat.messages.length > 20_000) return { reason: "too many messages" };
  return parsed.chat;
}

async function exists(ctx: Pick<AppContext, "chats">, userId: string, chatId: string) {
  try {
    await ctx.chats.read(userId, chatId);
    return true;
  } catch {
    return false;
  }
}

export async function previewImport(
  ctx: Pick<AppContext, "chats" | "memories">,
  userId: string,
  bundle: ImportBundle,
): Promise<ImportPreviewDto> {
  const items: ImportPreviewDto["items"] = [];
  const rejected: ImportPreviewDto["rejected"] = [];
  for (const entry of bundle.chats) {
    const parsed = parseEntry(entry);
    if ("reason" in parsed) {
      rejected.push({ id: entry.id, reason: parsed.reason });
      continue;
    }
    const conflict = await exists(ctx, userId, entry.id);
    let existingTitle: string | null = null;
    if (conflict) {
      try {
        const { file } = await ctx.chats.read(userId, entry.id);
        existingTitle = file.title;
      } catch {
        existingTitle = null;
      }
    }
    items.push({
      id: entry.id,
      title: parsed.title,
      messageCount: parsed.messages.length,
      updatedAt: parsed.updatedAt,
      conflict,
      existingTitle,
    });
  }
  const existingNotes = new Set(await ctx.memories.texts(userId));
  const memories = bundle.memories.filter((note) => !existingNotes.has(note)).length;
  return { items, rejected, memories };
}

export async function applyImport(
  ctx: Pick<AppContext, "chats" | "memories">,
  userId: string,
  bundle: ImportBundle,
  resolution: ConflictResolution,
): Promise<ImportResultDto> {
  const result: ImportResultDto = {
    imported: 0,
    overwritten: 0,
    skipped: 0,
    rejected: 0,
    memoriesAdded: 0,
  };
  for (const entry of bundle.chats) {
    const parsed = parseEntry(entry);
    if ("reason" in parsed) {
      result.rejected += 1;
      continue;
    }
    const conflict = await exists(ctx, userId, entry.id);
    if (conflict && resolution === "skip") {
      result.skipped += 1;
      continue;
    }
    if (conflict && resolution === "overwrite") {
      await ctx.chats.importFile(userId, entry.id, parsed);
      result.overwritten += 1;
      continue;
    }
    if (conflict && resolution === "copy") {
      const copyId = newId();
      await ctx.chats.importFile(userId, copyId, {
        ...parsed,
        title: `${parsed.title} (imported)`,
      });
      result.imported += 1;
      continue;
    }
    await ctx.chats.importFile(userId, entry.id, parsed);
    result.imported += 1;
  }
  const existingNotes = new Set(await ctx.memories.texts(userId));
  for (const note of bundle.memories) {
    if (existingNotes.has(note)) continue;
    await ctx.memories.add(userId, note);
    existingNotes.add(note);
    result.memoriesAdded += 1;
  }
  await ctx.chats.rebuildIndex(userId);
  return result;
}

export const bundleEnvelopeSchema = z.strictObject({
  bundle: z.unknown(),
  resolution: z.enum(["skip", "overwrite", "copy"]).optional(),
});

export async function readBundleFile(path: string): Promise<ImportBundle> {
  const raw = await fs.readFile(path, "utf8");
  return parseBundle(JSON.parse(raw) as unknown);
}

export async function writeBundleFile(path: string, bundle: ExportBundle): Promise<void> {
  await writeFileAtomic(path, JSON.stringify(bundle, null, 2));
}
