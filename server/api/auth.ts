import { z } from "zod";
import { ApiError } from "@shared/errors";
import { newId } from "@shared/ids";
import type { AppContext } from "@server/context";
import { type ApiState, type RouteDef, parseBody, readJsonBody } from "@server/api/router";
import { createHash } from "node:crypto";
import { SESSION_COOKIE } from "@server/auth/sessions";
import { hashPassword, isAcceptablePassword, verifyPassword } from "@server/auth/passwords";
import {
  USERNAME_PATTERN,
  normaliseUsername,
  toPublicUser,
  UsernameTakenError,
} from "@server/storage/users";
import { clearCookie, serializeCookie } from "@server/http/cookies";
import { jsonResponse } from "@shared/errors";
import { recordAudit } from "@server/api/audit";

const credentialsSchema = z.strictObject({
  username: z.string().min(3).max(32),
  password: z.string().min(1).max(200),
});

const passwordChangeSchema = z.strictObject({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(1).max(200),
});

function clientIp(request: Request, fallback: string): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() ?? fallback;
  return fallback;
}

export function sessionCookie(ctx: AppContext, token: string): string {
  return serializeCookie(SESSION_COOKIE, token, {
    secure: ctx.config.cookieSecure,
    maxAgeSeconds: Math.floor(ctx.config.sessionAbsoluteMs / 1000),
  });
}

export function createAuthRoutes(ctx: AppContext): RouteDef[] {
  return [
    {
      method: "GET",
      path: "/api/health",
      auth: "public",
      handler: async () => jsonResponse({ status: "ok", instance: ctx.config.instanceName }),
    },
    {
      method: "GET",
      path: "/api/auth/session",
      auth: "public",
      handler: async (state) => {
        const settings = await ctx.settings.read();
        const user = state.user;
        return jsonResponse({
          user: user ? toPublicUser(user) : null,
          csrfToken: state.session?.csrfToken ?? null,
          registrationMode: settings.registrationMode,
          instanceName: ctx.config.instanceName,
          defaultModel: settings.defaultModel,
          notice: settings.notice,
        });
      },
    },
    {
      method: "POST",
      path: "/api/auth/register",
      auth: "public",
      handler: async (state) => {
        const settings = await ctx.settings.read();
        if (settings.registrationMode !== "open") {
          throw new ApiError("REGISTRATION_CLOSED", "Registration is closed on this instance");
        }
        const ip = clientIp(state.request, state.ip);
        const limit = ctx.limiters.registerPerIp.hit(`register:${ip}`);
        if (!limit.allowed) {
          throw new ApiError("RATE_LIMITED", "Too many attempts. Try again later.");
        }
        const body = parseBody(credentialsSchema, await readJsonBody(state.request));
        const username = normaliseUsername(body.username);
        if (!USERNAME_PATTERN.test(username)) {
          throw new ApiError(
            "VALIDATION",
            "Usernames use 3-32 characters: a-z, 0-9, dot, dash, underscore",
          );
        }
        if (!isAcceptablePassword(body.password)) {
          throw new ApiError("VALIDATION", "Passwords must be at least 10 characters");
        }
        let record;
        try {
          record = await ctx.users.create({
            id: newId(),
            username,
            role: "user",
            status: "active",
            passwordHash: await hashPassword(body.password),
          });
        } catch (error) {
          if (error instanceof UsernameTakenError) {
            throw new ApiError("CONFLICT", "That username is not available");
          }
          throw error;
        }
        const { token } = await ctx.sessions.create(record.id);
        state.headers.append("set-cookie", sessionCookie(ctx, token));
        await recordAudit(ctx, {
          actorId: record.id,
          actorUsername: record.username,
          action: "account.register",
          target: record.id,
          detail: null,
        });
        return jsonResponse({ user: toPublicUser(record) }, 201);
      },
    },
    {
      method: "POST",
      path: "/api/auth/login",
      auth: "public",
      handler: async (state) => {
        const body = parseBody(credentialsSchema, await readJsonBody(state.request));
        const username = normaliseUsername(body.username);
        const ip = clientIp(state.request, state.ip);
        const ipLimit = ctx.limiters.signInPerIp.hit(`login-ip:${ip}`);
        const accountLimit = ctx.limiters.signInPerAccount.hit(`login-user:${username}`);
        if (!ipLimit.allowed || !accountLimit.allowed) {
          throw new ApiError("RATE_LIMITED", "Too many sign-in attempts. Try again later.");
        }
        const record = await ctx.users.findByUsername(username);
        const genericError = new ApiError("UNAUTHENTICATED", "Incorrect username or password");
        if (!record) {
          await hashPassword(body.password);
          throw genericError;
        }
        const valid = await verifyPassword(record.passwordHash, body.password);
        if (!valid) throw genericError;
        if (record.status !== "active") {
          throw new ApiError("FORBIDDEN", "This account is disabled");
        }
        if (state.session && state.user) {
          await ctx.sessions.revokeAllForUser(state.user.id);
        }
        const { token, session } = await ctx.sessions.create(record.id);
        state.headers.append("set-cookie", sessionCookie(ctx, token));
        await recordAudit(ctx, {
          actorId: record.id,
          actorUsername: record.username,
          action: "account.signin",
          target: record.id,
          detail: null,
        });
        return jsonResponse({
          user: toPublicUser(record),
          csrfToken: session.csrfToken,
        });
      },
    },
    {
      method: "POST",
      path: "/api/auth/logout",
      auth: "user",
      handler: async (state) => {
        const cookieHeader = state.request.headers.get("cookie") ?? "";
        const match = /(?:^|; )chatui_session=([^;]+)/.exec(cookieHeader);
        if (match?.[1]) {
          const hash = createHash("sha256").update(decodeURIComponent(match[1])).digest("hex");
          await ctx.sessions.revoke(hash);
        }
        state.headers.append("set-cookie", clearCookie(SESSION_COOKIE, ctx.config.cookieSecure));
        return jsonResponse({ ok: true });
      },
    },
    {
      method: "POST",
      path: "/api/auth/password",
      auth: "user",
      handler: async (state) => {
        if (!state.user) throw new ApiError("UNAUTHENTICATED", "Sign in to continue");
        const body = parseBody(passwordChangeSchema, await readJsonBody(state.request));
        const valid = await verifyPassword(state.user.passwordHash, body.currentPassword);
        if (!valid) {
          throw new ApiError("FORBIDDEN", "The current password is incorrect");
        }
        if (!isAcceptablePassword(body.newPassword)) {
          throw new ApiError("VALIDATION", "Passwords must be at least 10 characters");
        }
        const digest = await hashPassword(body.newPassword);
        await ctx.users.update(state.user.id, (record) => ({ ...record, passwordHash: digest }));
        await ctx.sessions.revokeAllForUser(state.user.id);
        const { token } = await ctx.sessions.create(state.user.id);
        state.headers.append("set-cookie", sessionCookie(ctx, token));
        await recordAudit(ctx, {
          actorId: state.user.id,
          actorUsername: state.user.username,
          action: "account.password",
          target: state.user.id,
          detail: null,
        });
        return jsonResponse({ ok: true });
      },
    },
  ];
}

export type { ApiState };
