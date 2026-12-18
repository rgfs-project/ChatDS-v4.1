import type { DataPaths } from "@server/paths";
import { locks } from "@server/locks";
import { readJson, writeJson } from "@server/storage/fsutil";
import {
  providerFileSchema,
  publicProviderSchema,
  settingsSchema,
  type ProviderConfig,
  type ProviderFile,
  type PublicProvider,
  type Settings,
} from "@server/providers/types";

export function toPublicProvider(provider: ProviderConfig): PublicProvider {
  const { apiKey, ...rest } = provider;
  return publicProviderSchema.parse({
    ...rest,
    hasKey: apiKey !== null && apiKey.length > 0,
  });
}

export class ProviderStore {
  private cache: ProviderFile | null = null;
  private readonly key = "providers";

  constructor(private readonly paths: DataPaths) {}

  async read(): Promise<ProviderFile> {
    if (this.cache) return this.cache;
    const raw = await readJson<unknown>(this.paths.providersFile(), null);
    if (raw === null) {
      const empty: ProviderFile = { version: 1, providers: [] };
      this.cache = empty;
      return empty;
    }
    const parsed = providerFileSchema.safeParse(raw);
    const value: ProviderFile = parsed.success
      ? parsed.data
      : { version: 1, providers: [] };
    this.cache = value;
    return value;
  }

  async list(): Promise<ProviderConfig[]> {
    return (await this.read()).providers;
  }

  async get(id: string): Promise<ProviderConfig | null> {
    return (await this.list()).find((provider) => provider.id === id) ?? null;
  }

  async listPublic(): Promise<PublicProvider[]> {
    return (await this.list()).map(toPublicProvider);
  }

  async upsert(provider: ProviderConfig): Promise<void> {
    await locks.withLock(this.key, async () => {
      const current = await this.read();
      const providers = [...current.providers];
      const index = providers.findIndex((entry) => entry.id === provider.id);
      if (index === -1) providers.push(provider);
      else providers[index] = provider;
      const next: ProviderFile = { version: 1, providers };
      this.cache = next;
      await writeJson(this.paths.providersFile(), next);
    });
  }

  async remove(id: string): Promise<void> {
    await locks.withLock(this.key, async () => {
      const current = await this.read();
      const next: ProviderFile = {
        version: 1,
        providers: current.providers.filter((entry) => entry.id !== id),
      };
      this.cache = next;
      await writeJson(this.paths.providersFile(), next);
    });
  }

  async bootstrap(input: {
    name: string;
    baseUrl: string;
    apiKey: string | null;
  }): Promise<void> {
    await locks.withLock(this.key, async () => {
      const current = await this.read();
      if (current.providers.length > 0) return;
      const slug =
        input.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 40) || "local";
      const provider: ProviderConfig = {
        id: slug,
        name: input.name,
        kind: "openai-compatible",
        baseUrl: input.baseUrl,
        apiKey: input.apiKey,
        inputModalities: ["text"],
        reasoning: false,
        tools: false,
        contextLength: 8192,
        timeoutMs: 120_000,
        concurrency: 1,
      };
      const next: ProviderFile = { version: 1, providers: [provider] };
      this.cache = next;
      await writeJson(this.paths.providersFile(), next);
    });
  }
}

export class SettingsStore {
  private cache: Settings | null = null;
  private readonly key = "settings";

  constructor(
    private readonly paths: DataPaths,
    private readonly defaults: Settings,
  ) {}

  async read(): Promise<Settings> {
    if (this.cache) return this.cache;
    const raw = await readJson<unknown>(this.paths.settingsFile(), null);
    if (raw === null) {
      this.cache = this.defaults;
      return this.defaults;
    }
    const parsed = settingsSchema.safeParse(raw);
    const value = parsed.success ? parsed.data : this.defaults;
    this.cache = value;
    return value;
  }

  async write(settings: Settings): Promise<Settings> {
    return locks.withLock(this.key, async () => {
      const parsed = settingsSchema.parse(settings);
      this.cache = parsed;
      await writeJson(this.paths.settingsFile(), parsed);
      return parsed;
    });
  }

  async patch(mutate: (settings: Settings) => Settings): Promise<Settings> {
    const current = await this.read();
    const draft = JSON.parse(JSON.stringify(current)) as Settings;
    return this.write(mutate(draft));
  }
}

export function defaultSettings(input: {
  registrationMode: "closed" | "open";
  defaultModel: string | null;
  outputTokenCap: number;
  timeZone: string;
}): Settings {
  return settingsSchema.parse({
    version: 1,
    registrationMode: input.registrationMode,
    defaultModel: input.defaultModel,
    notice: null,
    outputTokenCap: input.outputTokenCap,
    timeZone: input.timeZone,
    models: {},
  });
}
