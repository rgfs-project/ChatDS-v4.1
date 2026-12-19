import type { AppContext } from "@server/context";
import type { SessionRecord } from "@server/auth/sessions";
import { SESSION_COOKIE } from "@server/auth/sessions";
import { parseCookies } from "@server/http/cookies";
import type { UserRecord } from "@server/storage/users";

export interface Actor {
  user: UserRecord | null;
  session: SessionRecord | null;
}

export async function resolveActor(ctx: AppContext, request: Request): Promise<Actor> {
  const token = parseCookies(request.headers.get("cookie"))[SESSION_COOKIE];
  if (!token) return { user: null, session: null };
  const found = await ctx.sessions.read(token);
  if (!found) return { user: null, session: null };
  const user = await ctx.users.getUser(found.session.userId);
  if (!user || user.status !== "active") return { user: null, session: null };
  return { user, session: found.session };
}
