import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import { z } from "zod";
import { ApiError } from "@shared/errors";
import { newId } from "@shared/ids";
import type { DataPaths } from "@server/paths";
import { locks } from "@server/locks";
import {
  ensureDir,
  readFileIfExists,
  readJson,
  writeFileAtomic,
  writeJson,
} from "@server/storage/fsutil";

export const attachmentMetaSchema = z.strictObject({
  id: z.string(),
  ownerId: z.string(),
  conversationId: z.string().nullable(),
  messageId: z.string().nullable(),
  filename: z.string(),
  mediaType: z.string(),
  kind: z.enum(["image", "text", "audio"]),
  size: z.number().int(),
  sha256: z.string(),
  createdAt: z.string(),
});

export type AttachmentMeta = z.infer<typeof attachmentMetaSchema>;

const TEXT_TYPES = new Set([
  "text/plain",
  "text/markdown",
  "text/csv",
  "text/tab-separated-values",
  "application/json",
  "application/x-yaml",
  "text/yaml",
]);

export function sniffMediaType(
  bytes: Uint8Array,
  declared: string,
  filename: string,
): { kind: "image" | "text" | "audio"; mediaType: string } {
  const head = bytes.subarray(0, 64);
  const ascii = String.fromCharCode(...head);
  const lower = filename.toLowerCase();
  if (declared.includes("svg") || lower.endsWith(".svg") || ascii.includes("<svg")) {
    throw new ApiError("UNSUPPORTED_MEDIA_TYPE", "SVG files are not accepted");
  }
  if (
    declared.includes("html") ||
    lower.endsWith(".html") ||
    lower.endsWith(".htm") ||
    /^\s*<(!doctype|html)/i.test(ascii)
  ) {
    throw new ApiError("UNSUPPORTED_MEDIA_TYPE", "HTML files are not accepted");
  }
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { kind: "image", mediaType: "image/png" };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return { kind: "image", mediaType: "image/jpeg" };
  if (ascii.startsWith("GIF8")) return { kind: "image", mediaType: "image/gif" };
  if (ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WEBP") {
    return { kind: "image", mediaType: "image/webp" };
  }
  if (ascii.startsWith("ID3") || (bytes[0] === 0xff && bytes[1] === 0xfb)) {
    return { kind: "audio", mediaType: "audio/mpeg" };
  }
  if (ascii.startsWith("OggS")) return { kind: "audio", mediaType: "audio/ogg" };
  if (TEXT_TYPES.has(declared)) return { kind: "text", mediaType: declared };
  if (declared.startsWith("text/")) return { kind: "text", mediaType: "text/plain" };
  throw new ApiError("UNSUPPORTED_MEDIA_TYPE", "Only images, audio and text files are accepted");
}

export interface UploadInput {
  bytes: Uint8Array;
  filename: string;
  declaredType: string;
}

export class AttachmentStore {
  constructor(
    private readonly paths: DataPaths,
    private readonly maxBytes: number,
    private readonly quotaBytes: number,
  ) {}

  async upload(userId: string, input: UploadInput): Promise<AttachmentMeta> {
    if (input.bytes.byteLength === 0) throw new ApiError("VALIDATION", "That file is empty");
    if (input.bytes.byteLength > this.maxBytes) {
      throw new ApiError("PAYLOAD_TOO_LARGE", "That file is larger than this instance allows");
    }
    if ((await this.usedBytes(userId)) + input.bytes.byteLength > this.quotaBytes) {
      throw new ApiError("QUOTA_EXCEEDED", "This account has no storage left");
    }
    const { kind, mediaType } = sniffMediaType(input.bytes, input.declaredType, input.filename);
    const id = newId();
    const meta: AttachmentMeta = {
      id,
      ownerId: userId,
      conversationId: null,
      messageId: null,
      filename: input.filename.slice(0, 200),
      mediaType,
      kind,
      size: input.bytes.byteLength,
      sha256: createHash("sha256").update(input.bytes).digest("hex"),
      createdAt: new Date().toISOString(),
    };
    await locks.withLock(`attachment:${userId}:${id}`, async () => {
      await ensureDir(this.paths.attachmentDir(userId, id));
      await writeFileAtomic(this.paths.attachmentBlob(userId, id), input.bytes);
      await writeJson(this.paths.attachmentMeta(userId, id), meta);
    });
    return meta;
  }

  async meta(userId: string, id: string): Promise<AttachmentMeta> {
    const raw = await readJson<unknown>(this.paths.attachmentMeta(userId, id), null);
    const parsed = attachmentMetaSchema.safeParse(raw);
    if (!parsed.success || parsed.data.ownerId !== userId) {
      throw new ApiError("NOT_FOUND", "Attachment not found");
    }
    return parsed.data;
  }

  async blob(userId: string, id: string): Promise<Uint8Array> {
    await this.meta(userId, id);
    const buffer = await fs.readFile(this.paths.attachmentBlob(userId, id));
    return new Uint8Array(buffer);
  }

  async text(userId: string, id: string): Promise<string | null> {
    const meta = await this.meta(userId, id);
    if (meta.kind !== "text") return null;
    return readFileIfExists(this.paths.attachmentBlob(userId, id));
  }

  async usedBytes(userId: string): Promise<number> {
    const directory = `${this.paths.userDir(userId)}/attachments`;
    let entries: string[] = [];
    try {
      entries = await fs.readdir(directory);
    } catch {
      return 0;
    }
    let total = 0;
    for (const entry of entries) {
      const raw = await readJson<unknown>(this.paths.attachmentMeta(userId, entry), null);
      const parsed = attachmentMetaSchema.safeParse(raw);
      if (parsed.success) total += parsed.data.size;
    }
    return total;
  }

  async list(userId: string): Promise<AttachmentMeta[]> {
    const directory = `${this.paths.userDir(userId)}/attachments`;
    let entries: string[] = [];
    try {
      entries = await fs.readdir(directory);
    } catch {
      return [];
    }
    const metas: AttachmentMeta[] = [];
    for (const entry of entries) {
      const raw = await readJson<unknown>(this.paths.attachmentMeta(userId, entry), null);
      const parsed = attachmentMetaSchema.safeParse(raw);
      if (parsed.success && parsed.data.ownerId === userId) metas.push(parsed.data);
    }
    return metas.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async remove(userId: string, id: string): Promise<void> {
    await this.meta(userId, id);
    await fs.rm(this.paths.attachmentDir(userId, id), { recursive: true, force: true });
  }
}
