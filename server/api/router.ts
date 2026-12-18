import { ApiError, errorResponse, jsonResponse } from "@shared/errors";
import type { UserRecord } from "@server/storage/users";
import type { SessionRecord } from "@server/auth/sessions";

export interface ApiState {
  request: Request;
  url: URL;
  params: Record<string, string>;
  ip: string;
  user: UserRecord | null;
  session: SessionRecord | null;
  headers: Headers;
}

export type ApiHandler = (state: ApiState) => Promise<Response> | Response;

export interface RouteDef {
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  path: string;
  auth: "public" | "user" | "admin";
  handler: ApiHandler;
  contentType?: string;
}

export interface MatchedRoute {
  route: RouteDef;
  params: Record<string, string>;
}

function segmentsOf(pathname: string): string[] {
  return pathname.split("/").filter((segment) => segment.length > 0);
}

export function matchRoute(
  routes: readonly RouteDef[],
  method: string,
  pathname: string,
): MatchedRoute | null {
  const requestSegments = segmentsOf(pathname);
  let methodMismatch = false;
  for (const route of routes) {
    const routeSegments = segmentsOf(route.path);
    if (routeSegments.length !== requestSegments.length) continue;
    const params: Record<string, string> = {};
    let matches = true;
    for (let index = 0; index < routeSegments.length; index += 1) {
      const routeSegment = routeSegments[index] ?? "";
      const requestSegment = requestSegments[index] ?? "";
      if (routeSegment.startsWith(":")) {
        if (requestSegment.length === 0) {
          matches = false;
          break;
        }
        params[routeSegment.slice(1)] = decodeURIComponent(requestSegment);
      } else if (routeSegment !== requestSegment) {
        matches = false;
        break;
      }
    }
    if (!matches) continue;
    if (route.method !== method) {
      methodMismatch = true;
      continue;
    }
    return { route, params };
  }
  if (methodMismatch) return null;
  return null;
}

export function parseBody<T>(
  schema: {
    safeParse: (
      value: unknown,
    ) =>
      | { success: true; data: T }
      | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } };
  },
  raw: unknown,
): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new ApiError("VALIDATION", "The request body is not valid", {
      issues: result.error.issues.slice(0, 8).map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    });
  }
  return result.data;
}

export async function readJsonBody(request: Request, maxBytes = 1024 * 1024): Promise<unknown> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    throw new ApiError("VALIDATION", "Expected a JSON request body");
  }
  const text = await request.text();
  if (text.length > maxBytes) {
    throw new ApiError("PAYLOAD_TOO_LARGE", "The request body is too large");
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError("VALIDATION", "The request body is not valid JSON");
  }
}

export function queryParam(url: URL, name: string, maxLength = 200): string | null {
  const value = url.searchParams.get(name);
  if (value === null) return null;
  if (value.length > maxLength) {
    throw new ApiError("VALIDATION", `Query parameter "${name}" is too long`);
  }
  return value;
}

export { ApiError, errorResponse, jsonResponse };
