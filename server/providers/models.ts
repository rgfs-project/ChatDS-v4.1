import { ApiError } from "@shared/errors";
import type { SsrfPolicy } from "@server/providers/ssrf";
import { listProviderModels } from "@server/providers/client";
import type { ProviderStore, SettingsStore } from "@server/providers/store";
import type { ModelCatalogEntry, ProviderConfig } from "@server/providers/types";

const CACHE_TTL_MS = 60_000;

interface CacheEntry {
  at: number;
  models: string[];
}

export interface ModelResource {
  providerId: string;
  modelId: string;
}

export function parseModelResource(resource: string): ModelResource {
  const index = resource.indexOf("/");
  if (index <= 0 || index === resource.length - 1) {
    throw new ApiError("MODEL_NOT_FOUND", "Model must be given as <provider-id>/<model-id>");
  }
  return { providerId: resource.slice(0, index), modelId: resource.slice(index + 1) };
}

export class ModelCatalog {
  private readonly cache = new Map<string, CacheEntry>();

  constructor(
    private readonly providers: ProviderStore,
    private readonly settings: SettingsStore,
    private readonly policy: SsrfPolicy,
  ) {}

  invalidate(providerId?: string): void {
    if (providerId === undefined) this.cache.clear();
    else this.cache.delete(providerId);
  }

  private async modelsFor(providerId: string): Promise<string[]> {
    const cached = this.cache.get(providerId);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.models;
    const provider = await this.providers.get(providerId);
    if (!provider) return [];
    try {
      const models = await listProviderModels(provider, this.policy);
      this.cache.set(providerId, { at: Date.now(), models });
      return models;
    } catch {
      const fallback = cached?.models ?? [];
      this.cache.set(providerId, { at: Date.now(), models: fallback });
      return fallback;
    }
  }

  async list(): Promise<ModelCatalogEntry[]> {
    const providers = await this.providers.list();
    const settings = await this.settings.read();
    const entries: ModelCatalogEntry[] = [];
    for (const provider of providers) {
      const models = await this.modelsFor(provider.id);
      for (const modelId of models) {
        const resource = `${provider.id}/${modelId}`;
        const override = settings.models[resource];
        entries.push({
          id: modelId,
          providerId: provider.id,
          providerName: provider.name,
          label: modelId,
          visible: override?.visible ?? true,
          capabilities: {
            image:
              (override?.capabilities.image ?? false) || provider.inputModalities.includes("image"),
            audio:
              (override?.capabilities.audio ?? false) || provider.inputModalities.includes("audio"),
            reasoning: (override?.capabilities.reasoning ?? false) || provider.reasoning,
            tools: (override?.capabilities.tools ?? false) || provider.tools,
          },
          contextLength: provider.contextLength,
          resource,
        });
      }
    }
    return entries;
  }

  async resolve(resource: string): Promise<{ provider: ProviderConfig; entry: ModelCatalogEntry }> {
    const { providerId, modelId } = parseModelResource(resource);
    const provider = await this.providers.get(providerId);
    if (!provider) throw new ApiError("PROVIDER_NOT_FOUND", "Provider not found");
    const entry = (await this.list()).find(
      (candidate) => candidate.providerId === providerId && candidate.id === modelId,
    );
    if (!entry) {
      throw new ApiError("MODEL_NOT_FOUND", "Model is not offered by that provider");
    }
    return { provider, entry };
  }

  async pickDefault(): Promise<ModelCatalogEntry | null> {
    const settings = await this.settings.read();
    const models = (await this.list()).filter((entry) => entry.visible);
    if (settings.defaultModel) {
      const match = models.find((entry) => entry.resource === settings.defaultModel);
      if (match) return match;
    }
    return models[0] ?? null;
  }
}
