import { createHash, randomBytes } from "node:crypto";
import { THEME_SCRIPT } from "~/lib/appearance";

export function themeScriptHash(): string {
  return createHash("sha256").update(THEME_SCRIPT, "utf8").digest("base64");
}

export function newNonce(): string {
  return randomBytes(16).toString("base64");
}

export function securityHeaders(nonce?: string): Record<string, string> {
  const scriptSources = ["'self'", `'sha256-${themeScriptHash()}'`];
  if (nonce) scriptSources.push(`'nonce-${nonce}'`);
  const csp = [
    "default-src 'self'",
    `script-src ${scriptSources.join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
  return {
    "content-security-policy": csp,
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
    "permissions-policy":
      "accelerometer=(), camera=(), geolocation=(), gyroscope=(), microphone=(self), payment=(), usb=()",
    "cross-origin-opener-policy": "same-origin",
    "cross-origin-resource-policy": "same-origin",
    "strict-transport-security": "max-age=31536000; includeSubDomains",
  };
}
