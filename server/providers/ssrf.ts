import { promises as dns } from "node:dns";
import { isIP } from "node:net";
import { ApiError } from "@shared/errors";

const BLOCKED_HOSTNAMES = new Set([
  "metadata.google.internal",
  "metadata.goog",
  "metadata",
  "instance-data",
]);

function ipv4ToParts(address: string): number[] | null {
  const parts = address.split(".").map((part) => Number(part));
  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return null;
  }
  return parts;
}

export function isBlockedIpv4(address: string): boolean {
  const parts = ipv4ToParts(address);
  if (!parts) return false;
  const [a, b] = parts as [number, number, number, number];
  if (a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 100 && b === 100) return true;
  if (a >= 224) return true;
  return false;
}

export function isBlockedIpv6(address: string): boolean {
  const normalised = address.toLowerCase();
  if (normalised === "::" || normalised === "::1") return false;
  if (normalised.startsWith("fe80")) return true;
  if (normalised.startsWith("fd00:ec2")) return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(normalised);
  if (mapped && mapped[1]) return isBlockedIpv4(mapped[1]);
  return false;
}

export function isBlockedAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return isBlockedIpv4(address);
  if (version === 6) return isBlockedIpv6(address);
  return true;
}

export interface PinnedTarget {
  url: URL;
  address: string;
  family: number;
}

export interface SsrfPolicy {
  allowedHosts: string[] | null;
}

export async function resolveProviderTarget(
  baseUrl: string,
  policy: SsrfPolicy,
): Promise<PinnedTarget> {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new ApiError("ENDPOINT_NOT_ALLOWED", "Provider base URL is not a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ApiError("ENDPOINT_NOT_ALLOWED", "Provider base URL must use http or https");
  }
  if (url.username || url.password) {
    throw new ApiError("ENDPOINT_NOT_ALLOWED", "Provider base URL must not embed credentials");
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (BLOCKED_HOSTNAMES.has(hostname)) {
    throw new ApiError("ENDPOINT_NOT_ALLOWED", "Provider host is a cloud metadata endpoint");
  }
  if (policy.allowedHosts && !policy.allowedHosts.includes(hostname)) {
    throw new ApiError("ENDPOINT_NOT_ALLOWED", "Provider host is not in the allowlist");
  }
  if (isIP(hostname) !== 0) {
    if (isBlockedAddress(hostname)) {
      throw new ApiError("ENDPOINT_NOT_ALLOWED", "Provider address is in a blocked range");
    }
    return { url, address: hostname, family: isIP(hostname) };
  }
  let addresses: { address: string; family: number }[];
  try {
    addresses = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new ApiError("PROVIDER_UNAVAILABLE", "Provider host could not be resolved");
  }
  const usable = addresses.find((entry) => !isBlockedAddress(entry.address));
  if (!usable) {
    throw new ApiError("ENDPOINT_NOT_ALLOWED", "Provider host resolves only to blocked addresses");
  }
  return { url, address: usable.address, family: usable.family };
}
