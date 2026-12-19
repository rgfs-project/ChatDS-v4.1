import path from "node:path";
import type { AppConfig } from "@server/config";
import { createLogger, type Logger } from "@server/logger";
import { DataPaths } from "@server/paths";
import { KeyedLock } from "@server/locks";
import { createLimiters, type Limiters } from "@server/auth/rateLimit";
import { SessionStore } from "@server/auth/sessions";
import { ArtifactStore } from "@server/storage/artifacts";
import { AttachmentStore } from "@server/storage/attachments";
import { AuditLog } from "@server/storage/audit";
import { ChatStore } from "@server/storage/chats";
import { MemoryStore } from "@server/storage/memories";
import { ProjectStore } from "@server/storage/projects";
import { UserStore } from "@server/storage/users";
import { ensureDir, listFilesWithExtension, removeStaleTempFiles } from "@server/storage/fsutil";
import { GenerationManager } from "@server/generations/manager";
import { ToolHealth } from "@server/tools/metrics";
import { ModelCatalog } from "@server/providers/models";
import { defaultSettings, ProviderStore, SettingsStore } from "@server/providers/store";
import type { SsrfPolicy } from "@server/providers/ssrf";
import { isUuid } from "@shared/ids";
import { promises as fs } from "node:fs";

export class AppContext {
  readonly logger: Logger;
  readonly paths: DataPaths;
  readonly users: UserStore;
  readonly sessions: SessionStore;
  readonly chats: ChatStore;
  readonly projects: ProjectStore;
  readonly providers: ProviderStore;
  readonly settings: SettingsStore;
  readonly catalog: ModelCatalog;
  readonly generations: GenerationManager;
  readonly limiters: Limiters;
  readonly audit: AuditLog;
  readonly memories: MemoryStore;
  readonly attachments: AttachmentStore;
  readonly artifacts: ArtifactStore;
  readonly toolHealth = new ToolHealth();
  readonly policy: SsrfPolicy;
  readonly registryLock = new KeyedLock();

  private constructor(readonly config: AppConfig) {
    this.logger = createLogger(config.logLevel);
    this.paths = new DataPaths(config.dataDir);
    this.users = new UserStore(this.paths);
    this.sessions = new SessionStore(this.paths, {
      absoluteMs: config.sessionAbsoluteMs,
      idleMs: config.sessionIdleMs,
    });
    this.chats = new ChatStore(this.paths);
    this.projects = new ProjectStore(this.paths);
    this.providers = new ProviderStore(this.paths);
    this.settings = new SettingsStore(
      this.paths,
      defaultSettings({
        registrationMode: config.registrationMode,
        defaultModel: config.defaultModel,
        outputTokenCap: config.outputTokenCap,
        timeZone: config.timeZone,
      }),
    );
    this.policy = { allowedHosts: config.providerHostAllowlist };
    this.catalog = new ModelCatalog(this.providers, this.settings, this.policy);
    this.limiters = createLimiters();
    this.audit = new AuditLog(this.paths, this.logger);
    this.memories = new MemoryStore(this.paths);
    this.attachments = new AttachmentStore(
      this.paths,
      config.maxUploadBytes,
      config.userQuotaBytes,
    );
    this.artifacts = new ArtifactStore(this.paths);
    this.generations = GenerationManager.withDefaults({
      paths: this.paths,
      logger: this.logger,
      chats: this.chats,
      catalog: this.catalog,
      settings: this.settings,
      policy: this.policy,
      artifacts: this.artifacts,
      health: this.toolHealth,
      memories: (userId: string) => this.memories.texts(userId),
    });
  }

  static async create(config: AppConfig): Promise<AppContext> {
    const context = new AppContext(config);
    await context.prepare();
    return context;
  }

  private async prepare(): Promise<void> {
    await ensureDir(this.paths.root);
    for (const directory of [
      this.paths.systemDir(),
      path.join(this.paths.systemDir(), "sessions"),
      path.join(this.paths.systemDir(), "generations"),
      path.join(this.paths.systemDir(), "audit"),
    ]) {
      await ensureDir(directory);
    }
    await removeStaleTempFiles(this.paths.systemDir(), 1000);
    if (this.config.bootstrapProvider) {
      await this.providers.bootstrap(this.config.bootstrapProvider);
    }
    const users = await this.users.list();
    for (const user of users) {
      const swept = await this.chats.sweepTemporary(user.id);
      if (swept > 0) {
        this.logger.info({ userId: user.id, swept }, "removed temporary chats left behind");
      }
      await this.rebuildUserIndexes(user.id);
    }
  }

  async rebuildUserIndexes(userId: string): Promise<void> {
    await this.chats.rebuildIndex(userId);
  }

  async userDirectories(): Promise<string[]> {
    let entries: string[] = [];
    try {
      entries = await fs.readdir(this.paths.root);
    } catch {
      return [];
    }
    return entries.filter((entry) => isUuid(entry));
  }

  async shutdown(): Promise<void> {
    this.sessions.close();
  }

  async generationSnapshotCount(): Promise<number> {
    return (await listFilesWithExtension(this.paths.generationsDir(), ".json")).length;
  }
}
