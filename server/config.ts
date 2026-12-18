import path from "node:path";
import { z } from "zod";

export class ConfigError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`Invalid configuration:\n- ${problems.join("\n- ")}`);
    this.name = "ConfigError";
    this.problems = problems;
  }
}

function booleanish(fallback: boolean) {
  return z
    .string()
    .optional()
    .transform((value) =>
      value === undefined || value === "" ? fallback : value === "true" || value === "1",
    );
}

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().min(1).default("127.0.0.1"),
  DATA_DIR: z.string().min(1).default("./data"),
  INSTANCE_NAME: z.string().min(1).max(60).default("ChatUI"),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  REGISTRATION_MODE: z.enum(["closed", "open"]).default("closed"),
  SESSION_ABSOLUTE_HOURS: z.coerce.number().int().min(1).max(8760).default(720),
  SESSION_IDLE_MINUTES: z.coerce.number().int().min(5).max(525600).default(1440),
  COOKIE_SECURE: z
    .enum(["auto", "always", "never"])
    .default("auto"),
  ALLOW_INSECURE_HTTP: booleanish(false),
  TRUST_PROXY: booleanish(false),
  PROVIDER_NAME: z.string().min(1).max(60).optional(),
  PROVIDER_BASE_URL: z.string().url().optional(),
  PROVIDER_API_KEY: z.string().min(1).optional(),
  PROVIDER_MODEL: z.string().min(1).optional(),
  DEFAULT_MODEL: z.string().min(1).optional(),
  OUTPUT_TOKEN_CAP: z.coerce.number().int().min(64).max(131072).default(4096),
  MAX_UPLOAD_BYTES: z.coerce.number().int().min(1024).default(20 * 1024 * 1024),
  USER_QUOTA_BYTES: z.coerce
    .number()
    .int()
    .min(1024)
    .default(1024 * 1024 * 1024),
  TIME_ZONE: z.string().min(1).default("UTC"),
  PROVIDER_ALLOWED_HOSTS: z.string().optional(),
});

export interface AppConfig {
  nodeEnv: "development" | "production" | "test";
  port: number;
  host: string;
  dataDir: string;
  instanceName: string;
  logLevel: string;
  registrationMode: "closed" | "open";
  sessionAbsoluteMs: number;
  sessionIdleMs: number;
  cookieSecure: boolean;
  allowInsecureHttp: boolean;
  trustProxy: boolean;
  bootstrapProvider: {
    name: string;
    baseUrl: string;
    apiKey: string | null;
    model: string | null;
  } | null;
  defaultModel: string | null;
  outputTokenCap: number;
  maxUploadBytes: number;
  userQuotaBytes: number;
  timeZone: string;
  providerHostAllowlist: string[] | null;
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1", "localhost"]);

export function isLoopbackHost(host: string): boolean {
  return LOOPBACK_HOSTS.has(host) || host.startsWith("127.");
}

export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new ConfigError(
      parsed.error.issues.map(
        (issue) => `${issue.path.join(".") || "env"}: ${issue.message}`,
      ),
    );
  }
  const value = parsed.data;
  const problems: string[] = [];

  if ((value.PROVIDER_BASE_URL === undefined) !== (value.PROVIDER_NAME === undefined)) {
    problems.push("PROVIDER_NAME and PROVIDER_BASE_URL must be set together");
  }
  if (value.PROVIDER_API_KEY !== undefined && value.PROVIDER_BASE_URL === undefined) {
    problems.push("PROVIDER_API_KEY requires PROVIDER_BASE_URL");
  }
  if (value.DEFAULT_MODEL !== undefined && !value.DEFAULT_MODEL.includes("/")) {
    problems.push("DEFAULT_MODEL must look like <provider-id>/<model-id>");
  }

  const behindHttps = value.COOKIE_SECURE === "always";
  const plainHttpElsewhere =
    value.NODE_ENV === "production" &&
    !isLoopbackHost(value.HOST) &&
    !behindHttps &&
    !value.ALLOW_INSECURE_HTTP;
  if (plainHttpElsewhere) {
    problems.push(
      "refusing to serve a public interface over plain HTTP: set COOKIE_SECURE=always behind HTTPS, bind HOST to loopback, or set ALLOW_INSECURE_HTTP=true if you understand the risk",
    );
  }

  if (problems.length > 0) throw new ConfigError(problems);

  const cookieSecure = behindHttps || value.NODE_ENV === "production";

  return {
    nodeEnv: value.NODE_ENV,
    port: value.PORT,
    host: value.HOST,
    dataDir: path.resolve(value.DATA_DIR),
    instanceName: value.INSTANCE_NAME,
    logLevel: value.LOG_LEVEL,
    registrationMode: value.REGISTRATION_MODE,
    sessionAbsoluteMs: value.SESSION_ABSOLUTE_HOURS * 60 * 60 * 1000,
    sessionIdleMs: value.SESSION_IDLE_MINUTES * 60 * 1000,
    cookieSecure,
    allowInsecureHttp: value.ALLOW_INSECURE_HTTP,
    trustProxy: value.TRUST_PROXY,
    bootstrapProvider:
      value.PROVIDER_BASE_URL !== undefined && value.PROVIDER_NAME !== undefined
        ? {
            name: value.PROVIDER_NAME,
            baseUrl: value.PROVIDER_BASE_URL,
            apiKey: value.PROVIDER_API_KEY ?? null,
            model: value.PROVIDER_MODEL ?? null,
          }
        : null,
    defaultModel: value.DEFAULT_MODEL ?? null,
    outputTokenCap: value.OUTPUT_TOKEN_CAP,
    maxUploadBytes: value.MAX_UPLOAD_BYTES,
    userQuotaBytes: value.USER_QUOTA_BYTES,
    timeZone: value.TIME_ZONE,
    providerHostAllowlist:
      value.PROVIDER_ALLOWED_HOSTS === undefined
        ? null
        : value.PROVIDER_ALLOWED_HOSTS.split(",")
            .map((entry) => entry.trim().toLowerCase())
            .filter((entry) => entry.length > 0),
  };
}
