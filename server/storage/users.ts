import { createHash } from "node:crypto";
import { z } from "zod";
import { isUuid } from "@shared/ids";
import type { DataPaths } from "@server/paths";
import { locks } from "@server/locks";
import { listFilesWithExtension, readJson, writeJson } from "@server/storage/fsutil";

export const userRecordSchema = z.strictObject({
  id: z.string(),
  username: z.string(),
  role: z.enum(["user", "admin"]),
  status: z.enum(["active", "disabled"]),
  passwordHash: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type UserRecord = z.infer<typeof userRecordSchema>;

export interface PublicUser {
  id: string;
  username: string;
  role: "user" | "admin";
  status: "active" | "disabled";
  createdAt: string;
  updatedAt: string;
}

export const USERNAME_PATTERN = /^[a-z0-9_.-]{3,32}$/;

export function normaliseUsername(username: string): string {
  return username.trim().toLowerCase();
}

export function toPublicUser(record: UserRecord): PublicUser {
  return {
    id: record.id,
    username: record.username,
    role: record.role,
    status: record.status,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

interface UsersIndex {
  version: 1;
  users: { id: string; username: string; role: "user" | "admin"; status: string }[];
}

export class UserStore {
  constructor(private readonly paths: DataPaths) {}

  private registryKey = "users-registry";

  async getUser(id: string): Promise<UserRecord | null> {
    const raw = await readJson<unknown>(this.paths.userFile(id), null);
    if (raw === null) return null;
    const parsed = userRecordSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  }

  async findByUsername(username: string): Promise<UserRecord | null> {
    const normalised = normaliseUsername(username);
    const index = await this.readIndex();
    const entry = index.users.find((user) => user.username === normalised);
    if (!entry) return null;
    return this.getUser(entry.id);
  }

  async list(): Promise<PublicUser[]> {
    const index = await this.readIndex();
    const records: PublicUser[] = [];
    for (const entry of index.users) {
      const record = await this.getUser(entry.id);
      if (record) records.push(toPublicUser(record));
    }
    return records.sort((a, b) => a.username.localeCompare(b.username));
  }

  async countAdmins(): Promise<number> {
    const users = await this.list();
    return users.filter((user) => user.role === "admin" && user.status === "active").length;
  }

  async save(record: UserRecord): Promise<void> {
    await locks.withLock(this.registryKey, async () => {
      await writeJson(this.paths.userFile(record.id), record);
      await this.rebuildIndexUnlocked();
    });
  }

  async create(record: Omit<UserRecord, "createdAt" | "updatedAt">): Promise<UserRecord> {
    return locks.withLock(this.registryKey, async () => {
      const index = await this.readIndex();
      const normalised = normaliseUsername(record.username);
      if (index.users.some((user) => user.username === normalised)) {
        throw new UsernameTakenError(record.username);
      }
      const stamp = new Date().toISOString();
      const full: UserRecord = {
        ...record,
        username: normalised,
        createdAt: stamp,
        updatedAt: stamp,
      };
      await writeJson(this.paths.userFile(full.id), full);
      await this.rebuildIndexUnlocked();
      return full;
    });
  }

  async update(id: string, mutate: (record: UserRecord) => UserRecord): Promise<UserRecord> {
    return locks.withLock(this.registryKey, async () => {
      const current = await this.getUser(id);
      if (!current) throw new Error("user not found");
      const next = { ...mutate(current), updatedAt: new Date().toISOString() };
      const parsed = userRecordSchema.parse(next);
      await writeJson(this.paths.userFile(id), parsed);
      await this.rebuildIndexUnlocked();
      return parsed;
    });
  }

  async delete(id: string): Promise<void> {
    await locks.withLock(this.registryKey, async () => {
      const { rm } = await import("node:fs/promises");
      await rm(this.paths.userDir(id), { recursive: true, force: true });
      await this.rebuildIndexUnlocked();
    });
  }

  async rebuildIndex(): Promise<void> {
    await locks.withLock(this.registryKey, () => this.rebuildIndexUnlocked());
  }

  private async readIndex(): Promise<UsersIndex> {
    const raw = await readJson<unknown>(this.paths.usersIndexFile(), null);
    if (raw === null) return this.rebuildIndexUnlocked();
    const schema = z.strictObject({
      version: z.literal(1),
      users: z.array(
        z.strictObject({
          id: z.string(),
          username: z.string(),
          role: z.enum(["user", "admin"]),
          status: z.string(),
        }),
      ),
    });
    const parsed = schema.safeParse(raw);
    if (!parsed.success) return this.rebuildIndexUnlocked();
    return parsed.data;
  }

  private async rebuildIndexUnlocked(): Promise<UsersIndex> {
    const { readdir } = await import("node:fs/promises");
    let entries: string[] = [];
    try {
      entries = await readdir(this.paths.root);
    } catch {
      entries = [];
    }
    const users: UsersIndex["users"] = [];
    for (const entry of entries) {
      if (!isUuid(entry)) continue;
      const record = await this.getUser(entry);
      if (!record) continue;
      users.push({
        id: record.id,
        username: normaliseUsername(record.username),
        role: record.role,
        status: record.status,
      });
    }
    users.sort((a, b) => a.username.localeCompare(b.username));
    const index: UsersIndex = { version: 1, users };
    await writeJson(this.paths.usersIndexFile(), index);
    return index;
  }

  async sessionIds(): Promise<string[]> {
    return listFilesWithExtension(this.paths.sessionsDir(), ".json");
  }
}

export class UsernameTakenError extends Error {
  readonly username: string;
  constructor(username: string) {
    super(`username "${username}" is already taken`);
    this.name = "UsernameTakenError";
    this.username = username;
  }
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
