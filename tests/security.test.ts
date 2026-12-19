import { describe, expect, it } from "vitest";
import { newNonce, securityHeaders, themeScriptHash } from "@server/http/security";
import { THEME_SCRIPT } from "~/lib/appearance";

describe("security headers", () => {
  it("INV-22: never allows inline or eval scripts", () => {
    const headers = securityHeaders(newNonce());
    const csp = headers["content-security-policy"] ?? "";
    const scriptSrc = csp.split(";").find((part) => part.trim().startsWith("script-src")) ?? "";
    expect(scriptSrc).not.toContain("unsafe-inline");
    expect(scriptSrc).not.toContain("unsafe-eval");
    expect(scriptSrc).not.toContain("*");
  });

  it("pins the theme script by hash of the exact bytes it ships", () => {
    const csp = securityHeaders(newNonce())["content-security-policy"] ?? "";
    expect(csp).toContain(`'sha256-${themeScriptHash()}'`);
    expect(THEME_SCRIPT).toContain("dataset.theme");
  });

  it("issues a different nonce per response", () => {
    expect(newNonce()).not.toBe(newNonce());
  });

  it("locks the document down", () => {
    const headers = securityHeaders(newNonce());
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["referrer-policy"]).toBe("no-referrer");
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(headers["content-security-policy"]).toContain("object-src 'none'");
    expect(headers["cross-origin-opener-policy"]).toBe("same-origin");
  });
});
