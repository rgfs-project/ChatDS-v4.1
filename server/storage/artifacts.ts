import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { ApiError } from "@shared/errors";
import { newId } from "@shared/ids";
import type { DataPaths } from "@server/paths";
import { locks } from "@server/locks";
import { ensureDir, readJson, writeFileAtomic, writeJson } from "@server/storage/fsutil";

export const artifactMetaSchema = z.strictObject({
  id: z.string(),
  ownerId: z.string(),
  chatId: z.string(),
  messageId: z.string(),
  filename: z.string(),
  mediaType: z.literal("text/plain"),
  size: z.number().int(),
  sha256: z.string(),
  createdAt: z.string(),
});

export type ArtifactMeta = z.infer<typeof artifactMetaSchema>;

export function safeArtifactName(input: string): string {
  const base = path.basename(input.trim()).replace(/[^A-Za-z0-9._-]/g, "-");
  const trimmed = base.replace(/^[-.]+/, "").slice(0, 80);
  if (trimmed.length === 0) return "file.txt";
  return /\.[A-Za-z0-9]{1,8}$/.test(trimmed) ? trimmed : `${trimmed}.txt`;
}

export class ArtifactStore {
  constructor(private readonly paths: DataPaths) {}

  async create(input: {
    ownerId: string;
    chatId: string;
    messageId: string;
    filename: string;
    content: string;
  }): Promise<ArtifactMeta> {
    const content = input.content;
    if (content.length === 0) throw new ApiError("VALIDATION", "A file needs some content");
    if (content.length > 100_000) {
      throw new ApiError("VALIDATION", "A created file is limited to 100,000 characters");
    }
    const id = newId();
    const filename = safeArtifactName(input.filename);
    const meta: ArtifactMeta = {
      id,
      ownerId: input.ownerId,
      chatId: input.chatId,
      messageId: input.messageId,
      filename,
      mediaType: "text/plain",
      size: Buffer.byteLength(content, "utf8"),
      sha256: createHash("sha256").update(content).digest("hex"),
      createdAt: new Date().toISOString(),
    };
    await locks.withLock(`artifact:${input.ownerId}:${id}`, async () => {
      const directory = this.paths.artifactDir(input.ownerId, id);
      await ensureDir(directory);
      await writeFileAtomic(this.paths.artifactFile(input.ownerId, id, filename), content);
      await writeJson(path.join(directory, "meta.json"), meta);
    });
    return meta;
  }

  async meta(ownerId: string, id: string): Promise<ArtifactMeta> {
    const raw = await readJson<unknown>(
      path.join(this.paths.artifactDir(ownerId, id), "meta.json"),
      null,
    );
    const parsed = artifactMetaSchema.safeParse(raw);
    if (!parsed.success || parsed.data.ownerId !== ownerId) {
      throw new ApiError("NOT_FOUND", "File not found");
    }
    return parsed.data;
  }

  async read(ownerId: string, id: string): Promise<{ meta: ArtifactMeta; content: string }> {
    const meta = await this.meta(ownerId, id);
    const content = await fs.readFile(this.paths.artifactFile(ownerId, id, meta.filename), "utf8");
    return { meta, content };
  }

  async listForUser(ownerId: string): Promise<ArtifactMeta[]> {
    const directory = `${this.paths.userDir(ownerId)}/artifacts`;
    let entries: string[];
    try {
      entries = await fs.readdir(directory);
    } catch {
      return [];
    }
    const metas: ArtifactMeta[] = [];
    for (const entry of entries) {
      const raw = await readJson<unknown>(path.join(directory, entry, "meta.json"), null);
      const parsed = artifactMetaSchema.safeParse(raw);
      if (parsed.success && parsed.data.ownerId === ownerId) metas.push(parsed.data);
    }
    return metas.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async listForChat(ownerId: string, chatId: string): Promise<ArtifactMeta[]> {
    const directory = `${this.paths.userDir(ownerId)}/artifacts`;
    let entries: string[];
    try {
      entries = await fs.readdir(directory);
    } catch {
      return [];
    }
    const metas: ArtifactMeta[] = [];
    for (const entry of entries) {
      const raw = await readJson<unknown>(path.join(directory, entry, "meta.json"), null);
      const parsed = artifactMetaSchema.safeParse(raw);
      if (parsed.success && parsed.data.ownerId === ownerId && parsed.data.chatId === chatId) {
        metas.push(parsed.data);
      }
    }
    return metas.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
}
