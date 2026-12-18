import { promises as fs } from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { DataPaths } from "@server/paths";
import { ensureDir } from "@server/storage/fsutil";
import type { Logger } from "@server/logger";

export const auditEntrySchema = z.strictObject({
  at: z.string(),
  actorId: z.string(),
  actorUsername: z.string(),
  action: z.string(),
  target: z.string().nullable(),
  detail: z.string().nullable(),
});

export type AuditEntry = z.infer<typeof auditEntrySchema>;

export class AuditLog {
  constructor(
    private readonly paths: DataPaths,
    private readonly logger: Logger,
  ) {}

  private month(now = new Date()): string {
    return now.toISOString().slice(0, 7);
  }

  async append(entry: Omit<AuditEntry, "at">): Promise<void> {
    const now = new Date();
    const file = this.paths.auditFile(this.month(now));
    await ensureDir(path.dirname(file), 0o700);
    const record: AuditEntry = { at: now.toISOString(), ...entry };
    await fs.appendFile(file, `${JSON.stringify(record)}\n`, { mode: 0o600 });
  }

  async read(month: string, limit = 200): Promise<AuditEntry[]> {
    let raw: string;
    try {
      raw = await fs.readFile(this.paths.auditFile(month), "utf8");
    } catch {
      return [];
    }
    const entries: AuditEntry[] = [];
    for (const line of raw.split("\n")) {
      if (line.trim().length === 0) continue;
      try {
        const parsed = auditEntrySchema.safeParse(JSON.parse(line));
        if (parsed.success) entries.push(parsed.data);
      } catch {
        this.logger.warn("skipping unreadable audit line");
      }
    }
    return entries.slice(-limit).reverse();
  }

  currentMonth(): string {
    return this.month();
  }
}
