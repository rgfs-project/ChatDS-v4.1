import pino, { type Logger } from "pino";

const REDACTED = [
  "req.headers.cookie",
  "req.headers.authorization",
  "res.headers['set-cookie']",
  "password",
  "*.password",
  "passwordHash",
  "*.passwordHash",
  "apiKey",
  "*.apiKey",
  "token",
  "*.token",
  "csrfToken",
  "*.csrfToken",
];

export function createLogger(level: string, name = "chatui"): Logger {
  return pino({
    name,
    level,
    redact: { paths: REDACTED, censor: "[redacted]" },
    base: undefined,
    timestamp: pino.stdTimeFunctions.isoTime,
  });
}

export type { Logger };
