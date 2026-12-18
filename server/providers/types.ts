import { z } from "zod";

export const providerConfigSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,40}$/),
  name: z.string().min(1).max(60),
  kind: z.literal("openai-compatible"),
  baseUrl: z.string().url(),
  apiKey: z.string().nullable().default(null),
  inputModalities: z.array(z.enum(["text", "image", "audio"])).default(["text"]),
  reasoning: z.boolean().default(false),
  tools: z.boolean().default(false),
  contextLength: z.number().int().min(512).max(4_000_000).default(8192),
  timeoutMs: z.number().int().min(1000).max(600_000).default(120_000),
  concurrency: z.number().int().min(1).max(64).default(1),
});

export type ProviderConfig = z.infer<typeof providerConfigSchema>;

export const providerFileSchema = z.strictObject({
  version: z.literal(1),
  providers: z.array(providerConfigSchema),
});

export type ProviderFile = z.infer<typeof providerFileSchema>;

export const publicProviderSchema = providerConfigSchema.omit({ apiKey: true }).extend({
  hasKey: z.boolean(),
});

export type PublicProvider = z.infer<typeof publicProviderSchema>;

export const modelCapabilitiesSchema = z.strictObject({
  image: z.boolean().default(false),
  audio: z.boolean().default(false),
  reasoning: z.boolean().default(false),
  tools: z.boolean().default(false),
});

export const modelSettingsSchema = z.strictObject({
  visible: z.boolean().default(true),
  temperature: z.number().min(0).max(2).nullable().default(null),
  topP: z.number().min(0).max(1).nullable().default(null),
  maxTokens: z.number().int().min(64).max(131072).nullable().default(null),
  systemPrompt: z.string().max(8000).nullable().default(null),
  capabilities: modelCapabilitiesSchema.default({
    image: false,
    audio: false,
    reasoning: false,
    tools: false,
  }),
});

export type ModelSettings = z.infer<typeof modelSettingsSchema>;

export const settingsSchema = z.strictObject({
  version: z.literal(1),
  registrationMode: z.enum(["closed", "open"]),
  defaultModel: z.string().nullable(),
  notice: z
    .strictObject({
      text: z.string().max(300),
      tone: z.enum(["info", "warning"]),
    })
    .nullable(),
  outputTokenCap: z.number().int().min(64).max(131072),
  timeZone: z.string().min(1).max(64),
  models: z.record(z.string(), modelSettingsSchema),
});

export type Settings = z.infer<typeof settingsSchema>;

export interface ModelCatalogEntry {
  id: string;
  providerId: string;
  providerName: string;
  label: string;
  visible: boolean;
  capabilities: { image: boolean; audio: boolean; reasoning: boolean; tools: boolean };
  contextLength: number;
  resource: string;
}
