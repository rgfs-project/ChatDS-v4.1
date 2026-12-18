import path from "node:path";
import { isUuid } from "@shared/ids";

export class PathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PathError";
  }
}

export const SYSTEM_DIR = "_system";

export class DataPaths {
  readonly root: string;
  private readonly resolvedRoot: string;

  constructor(root: string) {
    this.root = root;
    this.resolvedRoot = path.resolve(root);
  }

  private assertInside(candidate: string): string {
    const resolved = path.resolve(candidate);
    if (resolved !== this.resolvedRoot && !resolved.startsWith(this.resolvedRoot + path.sep)) {
      throw new PathError("resolved path escapes the data directory");
    }
    return resolved;
  }

  private requireUuid(value: string, label: string): string {
    if (!isUuid(value)) throw new PathError(`${label} must be a lowercase UUIDv4`);
    return value;
  }

  userDir(userId: string): string {
    return this.assertInside(path.join(this.root, this.requireUuid(userId, "user id")));
  }

  chatFile(userId: string, chatId: string): string {
    return this.assertInside(
      path.join(this.userDir(userId), "chats", `${this.requireUuid(chatId, "chat id")}.md`),
    );
  }

  chatsDir(userId: string): string {
    return this.assertInside(path.join(this.userDir(userId), "chats"));
  }

  userFile(userId: string): string {
    return this.assertInside(path.join(this.userDir(userId), "user.json"));
  }

  chatMetaFile(userId: string): string {
    return this.assertInside(path.join(this.userDir(userId), "chat-meta.json"));
  }

  projectsFile(userId: string): string {
    return this.assertInside(path.join(this.userDir(userId), "projects.json"));
  }

  preferencesFile(userId: string): string {
    return this.assertInside(path.join(this.userDir(userId), "preferences.json"));
  }

  profileFile(userId: string): string {
    return this.assertInside(path.join(this.userDir(userId), "profile", "profile.json"));
  }

  attachmentDir(userId: string, attachmentId: string): string {
    return this.assertInside(
      path.join(
        this.userDir(userId),
        "attachments",
        this.requireUuid(attachmentId, "attachment id"),
      ),
    );
  }

  attachmentBlob(userId: string, attachmentId: string): string {
    return this.assertInside(path.join(this.attachmentDir(userId, attachmentId), "blob"));
  }

  attachmentMeta(userId: string, attachmentId: string): string {
    return this.assertInside(path.join(this.attachmentDir(userId, attachmentId), "meta.json"));
  }

  artifactDir(userId: string, artifactId: string): string {
    return this.assertInside(
      path.join(this.userDir(userId), "artifacts", this.requireUuid(artifactId, "artifact id")),
    );
  }

  artifactFile(userId: string, artifactId: string, fileName: string): string {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/.test(fileName)) {
      throw new PathError("artifact file name is not allowed");
    }
    return this.assertInside(path.join(this.artifactDir(userId, artifactId), fileName));
  }

  memoryFile(userId: string, memoryId: string): string {
    return this.assertInside(
      path.join(this.userDir(userId), "memories", `${this.requireUuid(memoryId, "memory id")}.md`),
    );
  }

  memoriesDir(userId: string): string {
    return this.assertInside(path.join(this.userDir(userId), "memories"));
  }

  indexPath(userId: string): string {
    return this.assertInside(path.join(this.userDir(userId), "index", "chats.json"));
  }

  systemDir(): string {
    return this.assertInside(path.join(this.root, SYSTEM_DIR));
  }

  providersFile(): string {
    return this.assertInside(path.join(this.root, SYSTEM_DIR, "providers.json"));
  }

  settingsFile(): string {
    return this.assertInside(path.join(this.root, SYSTEM_DIR, "settings.json"));
  }

  usersIndexFile(): string {
    return this.assertInside(path.join(this.root, SYSTEM_DIR, "users.index.json"));
  }

  sessionFile(tokenHash: string): string {
    if (!/^[0-9a-f]{64}$/.test(tokenHash)) {
      throw new PathError("session id must be a hex sha-256");
    }
    return this.assertInside(path.join(this.root, SYSTEM_DIR, "sessions", `${tokenHash}.json`));
  }

  sessionsDir(): string {
    return this.assertInside(path.join(this.root, SYSTEM_DIR, "sessions"));
  }

  generationFile(generationId: string): string {
    return this.assertInside(
      path.join(
        this.root,
        SYSTEM_DIR,
        "generations",
        `${this.requireUuid(generationId, "generation id")}.json`,
      ),
    );
  }

  generationsDir(): string {
    return this.assertInside(path.join(this.root, SYSTEM_DIR, "generations"));
  }

  auditFile(month: string): string {
    if (!/^\d{4}-\d{2}$/.test(month)) throw new PathError("audit month must be YYYY-MM");
    return this.assertInside(path.join(this.root, SYSTEM_DIR, "audit", `${month}.jsonl`));
  }

  auditDir(): string {
    return this.assertInside(path.join(this.root, SYSTEM_DIR, "audit"));
  }

  portabilityFile(userId: string, name: "export.json"): string {
    return this.assertInside(path.join(this.userDir(userId), "operations", name));
  }
}
