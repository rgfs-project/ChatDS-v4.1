import { createHash } from "node:crypto";
import { ApiError, errorResponse } from "@shared/errors";
import { constantTimeEquals, SESSION_COOKIE } from "@server/auth/sessions";
import { parseCookies } from "@server/http/cookies";
import { toPublicUser } from "@server/storage/users";
import type { AppContext } from "@server/context";
import { matchRoute, type ApiState, type RouteDef } from "@server/api/router";
import { createAuthRoutes } from "@server/api/auth";
import { createChatRoutes } from "@server/api/chats";
import { createGenerationRoutes } from "@server/api/generations";
import { createMiscRoutes } from "@server/api/misc";
import { createAdminRoutes } from "@server/api/admin";
import { createPortabilityRoutes } from "@server/api/portability";

export interface ApiDispatcher {
  handle(request: Request, ip: string): Promise<Response>;
}

function sameOrigin(request: Request): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite === "same-origin" || fetchSite === "none") return true;
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    const url = new URL(request.url);
    const originUrl = new URL(origin);
    return originUrl.host === url.host;
  } catch {
    return false;
  }
}

export function createApiDispatcher(ctx: AppContext): ApiDispatcher {
  const routes: RouteDef[] = [
    ...createAuthRoutes(ctx),
    ...createChatRoutes(ctx),
    ...createGenerationRoutes(ctx),
    ...createMiscRoutes(ctx),
    ...createAdminRoutes(ctx),
    ...createPortabilityRoutes(ctx),
  ];

  return {
    async handle(request: Request, ip: string): Promise<Response> {
      const url = new URL(request.url);
      const matched = matchRoute(routes, request.method, url.pathname);
      if (!matched) return errorResponse("NOT_FOUND", "No such endpoint");
      const headers = new Headers();
      const state: ApiState = {
        request,
        url,
        params: matched.params,
        ip,
        user: null,
        session: null,
        headers,
      };
      try {
        const token = parseCookies(request.headers.get("cookie"))[SESSION_COOKIE];
        if (token) {
          const found = await ctx.sessions.read(token);
          if (found) {
            state.session = found.session;
            const record = await ctx.users.getUser(found.session.userId);
            if (record && record.status === "active") state.user = record;
          }
        }

        const method = request.method.toUpperCase();
        const mutating = method !== "GET" && method !== "HEAD" && method !== "OPTIONS";
        if (mutating) {
          if (matched.route.auth === "public") {
            if (!sameOrigin(request)) {
              return errorResponse("CSRF_INVALID", "Cross-site requests are not allowed");
            }
          } else {
            const tokenHeader = request.headers.get("x-csrf-token");
            if (!state.session || !tokenHeader) {
              return errorResponse("UNAUTHENTICATED", "Sign in to continue");
            }
            if (!constantTimeEquals(tokenHeader, state.session.csrfToken)) {
              return errorResponse("CSRF_INVALID", "The request token is missing or invalid");
            }
          }
        }

        if (matched.route.auth !== "public") {
          if (!state.user) {
            return errorResponse("UNAUTHENTICATED", "Sign in to continue");
          }
          if (matched.route.auth === "admin" && state.user.role !== "admin") {
            return errorResponse("FORBIDDEN", "Administrators only");
          }
        }

        const response = await matched.route.handler(state);
        return mergeHeaders(response, headers);
      } catch (error) {
        if (error instanceof ApiError) {
          return mergeHeaders(errorResponse(error.code, error.message, error.details), headers);
        }
        ctx.logger.error(
          {
            path: url.pathname,
            method: request.method,
            error: error instanceof Error ? error.message : String(error),
          },
          "unhandled api error",
        );
        return mergeHeaders(errorResponse("INTERNAL", "Something went wrong"), headers);
      }
    },
  };

  function mergeHeaders(response: Response, extra: Headers): Response {
    if ([...extra.keys()].length === 0) return response;
    const merged = new Headers(response.headers);
    for (const [key, value] of extra) {
      if (key.toLowerCase() === "set-cookie") continue;
      merged.append(key, value);
    }
    for (const cookie of extra.getSetCookie()) {
      merged.append("set-cookie", cookie);
    }
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: merged,
    });
  }
}

export function sessionTokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export { toPublicUser };
