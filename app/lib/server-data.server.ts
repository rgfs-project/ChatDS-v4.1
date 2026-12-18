import { redirect } from "react-router";
import { resolveActor } from "@server/auth/actor";
import { getLoadedContext } from "@server/singleton";
import { toPublicUser } from "@server/storage/users";
import type { SessionRecord } from "@server/auth/sessions";
import type { UserRecord } from "@server/storage/users";
import type { ShellData } from "~/lib/types";

export async function requireActor(
  request: Request,
): Promise<{ user: UserRecord; session: SessionRecord | null }> {
  const ctx = await getLoadedContext();
  const actor = await resolveActor(ctx, request);
  if (!actor.user) {
    const url = new URL(request.url);
    const target = url.pathname === "/" ? "" : `?next=${encodeURIComponent(url.pathname)}`;
    throw redirect(`/signin${target}`);
  }
  return { user: actor.user, session: actor.session };
}

export async function buildShellData(
  user: UserRecord,
  session: SessionRecord | null,
): Promise<ShellData> {
  const ctx = await getLoadedContext();
  const settings = await ctx.settings.read();
  const [chats, projects, catalog] = await Promise.all([
    ctx.chats.list(user.id),
    ctx.projects.list(user.id),
    ctx.catalog.list(),
  ]);

  return {
    session: {
      user: toPublicUser(user),
      csrfToken: session?.csrfToken ?? null,
      registrationMode: settings.registrationMode,
      instanceName: ctx.config.instanceName,
      defaultModel: settings.defaultModel,
      notice: settings.notice,
    },
    chats: chats.map((chat) => ({
      id: chat.id,
      title: chat.title,
      createdAt: chat.createdAt,
      updatedAt: chat.updatedAt,
      pinned: chat.pinned,
      projectId: chat.projectId,
      malformed: chat.malformed,
      preview: chat.preview,
    })),
    projects: projects.map((project) => ({
      id: project.id,
      name: project.name,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
    })),
    models: catalog
      .filter((entry) => entry.visible)
      .map((entry) => ({
        resource: entry.resource,
        label: entry.label,
        providerName: entry.providerName,
        capabilities: entry.capabilities,
        contextLength: entry.contextLength,
      })),
  };
}
