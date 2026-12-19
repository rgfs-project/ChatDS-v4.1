import { redirect } from "react-router";
import { getLoadedContext } from "@server/singleton";
import { resolveActor } from "@server/auth/actor";
import { hashPassword, isAcceptablePassword, verifyPassword } from "@server/auth/passwords";
import { sessionCookie } from "@server/api/auth";
import { SESSION_COOKIE } from "@server/auth/sessions";
import { clearCookie, parseCookies } from "@server/http/cookies";
import { USERNAME_PATTERN, normaliseUsername, UsernameTakenError } from "@server/storage/users";
import { newId } from "@shared/ids";
import { createHash } from "node:crypto";
import { requireActor } from "~/lib/server-data.server";

export async function signInLoader(request: Request) {
  const ctx = await getLoadedContext();
  const actor = await resolveActor(ctx, request);
  const url = new URL(request.url);
  if (actor.user) {
    const next = url.searchParams.get("next");
    throw redirect(next && next.startsWith("/") ? next : "/");
  }
  const settings = await ctx.settings.read();
  return {
    registrationMode: settings.registrationMode,
    instanceName: ctx.config.instanceName,
    next: url.searchParams.get("next") ?? "",
  };
}

export async function signInAction(request: Request) {
  const form = await request.formData();
  const username = normaliseUsername(String(form.get("username") ?? ""));
  const password = String(form.get("password") ?? "");
  const next = String(form.get("next") ?? "");
  const ctx = await getLoadedContext();

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const ipLimit = ctx.limiters.signInPerIp.hit(`login-ip:${ip}`);
  const accountLimit = ctx.limiters.signInPerAccount.hit(`login-user:${username}`);
  if (!ipLimit.allowed || !accountLimit.allowed) {
    return { error: "Too many attempts. Try again in a few minutes." };
  }

  const record = await ctx.users.findByUsername(username);
  const generic = { error: "Incorrect username or password" };
  if (!record) {
    await hashPassword(password.length > 0 ? password : "placeholder-value-x");
    return generic;
  }
  if (!(await verifyPassword(record.passwordHash, password))) return generic;
  if (record.status !== "active") return { error: "This account is disabled." };

  const { token } = await ctx.sessions.create(record.id);
  const headers = new Headers();
  headers.append("set-cookie", sessionCookie(ctx, token));
  return redirect(next.startsWith("/") ? next : "/", { headers });
}

export async function registerLoader(_request: Request) {
  const ctx = await getLoadedContext();
  const settings = await ctx.settings.read();
  if (settings.registrationMode !== "open") throw redirect("/signin");
  return { instanceName: ctx.config.instanceName };
}

export async function registerAction(request: Request) {
  const ctx = await getLoadedContext();
  const settings = await ctx.settings.read();
  if (settings.registrationMode !== "open") {
    return { error: "Registration is closed on this instance." };
  }
  const form = await request.formData();
  const username = normaliseUsername(String(form.get("username") ?? ""));
  const password = String(form.get("password") ?? "");

  if (!USERNAME_PATTERN.test(username)) {
    return { error: "Usernames use 3-32 characters: a-z, 0-9, dot, dash or underscore." };
  }
  if (!isAcceptablePassword(password)) {
    return { error: "Passwords need at least 10 characters." };
  }

  try {
    const record = await ctx.users.create({
      id: newId(),
      username,
      role: "user",
      status: "active",
      passwordHash: await hashPassword(password),
    });
    const { token } = await ctx.sessions.create(record.id);
    const headers = new Headers();
    headers.append("set-cookie", sessionCookie(ctx, token));
    return redirect("/", { headers });
  } catch (error) {
    if (error instanceof UsernameTakenError) {
      return { error: "That username is not available." };
    }
    throw error;
  }
}

export async function signOutAction(request: Request) {
  const ctx = await getLoadedContext();
  const token = parseCookies(request.headers.get("cookie"))[SESSION_COOKIE];
  if (token) {
    await ctx.sessions.revoke(createHash("sha256").update(token).digest("hex"));
  }
  const headers = new Headers();
  headers.append("set-cookie", clearCookie(SESSION_COOKIE, ctx.config.cookieSecure));
  return redirect("/signin", { headers });
}

export async function changePasswordAction(request: Request) {
  const { user } = await requireActor(request);
  const ctx = await getLoadedContext();
  const form = await request.formData();
  const currentPassword = String(form.get("currentPassword") ?? "");
  const newPassword = String(form.get("newPassword") ?? "");

  if (!(await verifyPassword(user.passwordHash, currentPassword))) {
    return { error: "The current password is incorrect." };
  }
  if (!isAcceptablePassword(newPassword)) {
    return { error: "New passwords need at least 10 characters." };
  }
  const digest = await hashPassword(newPassword);
  await ctx.users.update(user.id, (record) => ({ ...record, passwordHash: digest }));
  await ctx.sessions.revokeAllForUser(user.id);
  const { token } = await ctx.sessions.create(user.id);
  const headers = new Headers();
  headers.append("set-cookie", sessionCookie(ctx, token));
  return redirect("/settings", { headers });
}
