import { describe, expect, it } from "vitest";
import {
  isBlockedAddress,
  isBlockedIpv4,
  isBlockedIpv6,
  resolveProviderTarget,
} from "@server/providers/ssrf";
import { ApiError } from "@shared/errors";

const openPolicy = { allowedHosts: null };

describe("SSRF policy", () => {
  it("INV-19: refuses link-local, metadata and broadcast ranges", () => {
    expect(isBlockedIpv4("169.254.169.254")).toBe(true);
    expect(isBlockedIpv4("100.100.100.200")).toBe(true);
    expect(isBlockedIpv4("0.0.0.0")).toBe(true);
    expect(isBlockedIpv4("255.255.255.255")).toBe(true);
    expect(isBlockedIpv4("224.0.0.1")).toBe(true);
  });

  it("INV-19: allows loopback and private ranges for a self-hosted server", () => {
    expect(isBlockedIpv4("127.0.0.1")).toBe(false);
    expect(isBlockedIpv4("192.168.1.20")).toBe(false);
    expect(isBlockedIpv4("10.0.0.5")).toBe(false);
    expect(isBlockedIpv6("::1")).toBe(false);
  });

  it("INV-19: refuses IPv6 link-local and the AWS metadata address", () => {
    expect(isBlockedIpv6("fe80::1")).toBe(true);
    expect(isBlockedIpv6("fd00:ec2::254")).toBe(true);
    expect(isBlockedIpv6("::ffff:169.254.169.254")).toBe(true);
    expect(isBlockedAddress("not-an-address")).toBe(true);
  });

  it("rejects a metadata hostname by name", async () => {
    await expect(
      resolveProviderTarget("http://metadata.google.internal/v1", openPolicy),
    ).rejects.toBeInstanceOf(ApiError);
  });

  it("rejects non-http protocols and embedded credentials", async () => {
    await expect(resolveProviderTarget("file:///etc/passwd", openPolicy)).rejects.toThrow();
    await expect(
      resolveProviderTarget("http://user:pass@127.0.0.1/v1", openPolicy),
    ).rejects.toThrow(/credentials/);
  });

  it("pins the resolved address for a loopback provider", async () => {
    const target = await resolveProviderTarget("http://127.0.0.1:8080/v1", openPolicy);
    expect(target.address).toBe("127.0.0.1");
    expect(target.url.port).toBe("8080");
  });

  it("honours an allowlist when one is configured", async () => {
    const policy = { allowedHosts: ["llama.internal"] };
    await expect(resolveProviderTarget("http://127.0.0.1:8080/v1", policy)).rejects.toThrow(
      /allowlist/,
    );
  });
});
