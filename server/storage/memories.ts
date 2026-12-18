import path from "node:path";
import { promises as fs } from "node:fs";
import { ApiError } from "@shared/errors";
import { newId } from "@shared/ids";
import type { DataPaths } from "@server/paths";
import { listFilesWithExtension, readFileIfExists, writeFileAtomic } from "@server/storage/fsutil";

export interface MemoryNote {
  id: string;
  text: string;
}

export class MemoryStore {
  constructor(private readonly paths: DataPaths) {}

  async list(userId: string): Promise<MemoryNote[]> {
    const files = await listFilesWithExtension(this.paths.memoriesDir(userId), ".md");
    const notes: MemoryNote[] = [];
    for (const file of files) {
      const id = path.basename(file, ".md");
      const raw = await readFileIfExists(this.paths.memoryFile(userId, id));
      if (raw === null) continue;
      notes.push({ id, text: raw.replace(/\n+$/, "") });
    }
    return notes.sort((a, b) => a.id.localeCompare(b.id));
  }

  async texts(userId: string): Promise<string[]> {
    return (await this.list(userId)).map((note) => note.text);
  }

  private validate(text: string): string {
    const trimmed = text.trim();
    if (trimmed.length === 0 || trimmed.length > 2000) {
      throw new ApiError("VALIDATION", "A note must be between 1 and 2000 characters");
    }
    return trimmed;
  }

  async add(userId: string, text: string): Promise<MemoryNote> {
    const trimmed = this.validate(text);
    const id = newId();
    await writeFileAtomic(this.paths.memoryFile(userId, id), `${trimmed}\n`);
    return { id, text: trimmed };
  }

  async update(userId: string, id: string, text: string): Promise<void> {
    const trimmed = this.validate(text);
    const existing = await readFileIfExists(this.paths.memoryFile(userId, id));
    if (existing === null) throw new ApiError("NOT_FOUND", "Note not found");
    await writeFileAtomic(this.paths.memoryFile(userId, id), `${trimmed}\n`);
  }

  async remove(userId: string, id: string): Promise<void> {
    const existing = await readFileIfExists(this.paths.memoryFile(userId, id));
    if (existing === null) throw new ApiError("NOT_FOUND", "Note not found");
    await fs.rm(this.paths.memoryFile(userId, id), { force: true });
  }
}
