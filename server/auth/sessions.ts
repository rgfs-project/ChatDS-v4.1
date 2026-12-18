import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { DataPaths } from "@server/paths";
import { isNotFound, readJson, writeJson, listFilesWithExtension } from "@server/storage/fsutil";

const sessionSchema = z.strictObject({
  userId: z.string(),
  csrfToken: z.string(),
  createdAt: z.string(),
  lastSeenAt: z.string(),
  expiresAt: z.string(),
});

export type SessionRecord = z.infer<typeof sessionSchema>;

export interface SessionPolicy {
  absoluteMs: number;
  idleMs: number;
}

export const SESSION_COOKIE = "chatui_session";

export class SessionStore {
  private readonly touchCache = new Map<string, number>();
  private readonly sweeper: ReturnType<typeof setInterval>;

  constructor(
    private readonly paths: DataPaths,
    private readonly policy: SessionPolicy,
  ) {
    this.sweeper = setInterval(
      () => {
        void this.sweep();
      },
      60 * 60 * 1000,
    );
    this.sweeper.unref?.();
  }

  private hash(token: string): string {
    return createHash("sha256").update(token).digest("hex");
  }

  async create(userId: string): Promise<{ token: string; session: SessionRecord }> {
    const token = randomBytes(32).toString("hex");
    const now = new Date();
    const session: SessionRecord = {
      userId,
      csrfToken: randomBytes(32).toString("hex"),
      createdAt: now.toISOString(),
      lastSeenAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + this.policy.absoluteMs).toISOString(),
    };
    await writeJson(this.paths.sessionFile(this.hash(token)), session);
    return { token, session };
  }

  async read(token: string): Promise<{ session: SessionRecord; tokenHash: string } | null> {
    if (!/^[0-9a-f]{64}$/.test(token)) return null;
    const tokenHash = this.hash(token);
    const raw = await readJson<unknown>(this.paths.sessionFile(tokenHash), null);
    if (raw === null) return null;
    const parsed = sessionSchema.safeParse(raw);
    if (!parsed.success) return null;
    const now = Date.now();
    const expires = Date.parse(parsed.data.expiresAt);
    const lastSeen = Date.parse(parsed.data.lastSeenAt);
    if (Number.isNaN(expires) || Number.isNaN(lastSeen)) return null;
    if (expires <= now || now - lastSeen > this.policy.idleMs) {
      await this.revoke(tokenHash);
      return null;
    }
    const cached = this.touchCache.get(tokenHash) ?? 0;
    if (now - cached > 60_000) {
      this.touchCache.set(tokenHash, now);
      const touched = { ...parsed.data, lastSeenAt: new Date(now).toISOString() };
      await writeJson(this.paths.sessionFile(tokenHash), touched);
    }
    return { session: parsed.data, tokenHash };
  }

  async revoke(tokenHash: string): Promise<void> {
    this.touchCache.delete(tokenHash);
    try {
      const { rm } = await import("node:fs/promises");
      await rm(this.paths.sessionFile(tokenHash), { force: true });
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
  }

  async revokeAllForUser(userId: string): Promise<number> {
    const files = await listFilesWithExtension(this.paths.sessionsDir(), ".json");
    let revoked = 0;
    for (const file of files) {
      const tokenHash = file.replace(/\.json$/, "");
      const raw = await readJson<unknown>(this.paths.sessionFile(tokenHash), null);
      const parsed = sessionSchema.safeParse(raw);
      if (parsed.success && parsed.data.userId === userId) {
        await this.revoke(tokenHash);
        revoked += 1;
      }
    }
    return revoked;
  }

  async sweep(): Promise<void> {
    const files = await listFilesWithExtension(this.paths.sessionsDir(), ".json");
    const now = Date.now();
    for (const file of files) {
      const tokenHash = file.replace(/\.json$/, "");
      const raw = await readJson<unknown>(this.paths.sessionFile(tokenHash), null);
      const parsed = sessionSchema.safeParse(raw);
      if (!parsed.success) {
        await this.revoke(tokenHash);
        continue;
      }
      const expires = Date.parse(parsed.data.expiresAt);
      const lastSeen = Date.parse(parsed.data.lastSeenAt);
      if (expires <= now || now - lastSeen > this.policy.idleMs) {
        await this.revoke(tokenHash);
      }
    }
  }

  close(): void {
    clearInterval(this.sweeper);
  }
}

export function constantTimeEquals(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}
