import { redirect } from "react-router";
import { getLoadedContext } from "@server/singleton";
import { requireActor } from "~/lib/server-data.server";

export async function indexLoader(request: Request) {
  const { user } = await requireActor(request);
  const ctx = await getLoadedContext();
  const chats = await ctx.chats.list(user.id);
  const target = chats[0];
  if (target) throw redirect(`/chat/${target.id}`);
  const created = await ctx.chats.create(user.id, {
    title: "New conversation",
    temporary: false,
    projectId: null,
    modelId: null,
  });
  throw redirect(`/chat/${created.id}`);
}

export async function libraryLoader(request: Request) {
  const { user } = await requireActor(request);
  const ctx = await getLoadedContext();
  const [attachments, artifacts] = await Promise.all([
    ctx.attachments.list(user.id),
    ctx.artifacts.listForUser(user.id),
  ]);
  return {
    files: attachments.map((file) => ({
      id: file.id,
      filename: file.filename,
      size: file.size,
      kind: file.kind,
      mediaType: file.mediaType,
      createdAt: file.createdAt,
    })),
    created: artifacts.map((artifact) => ({
      id: artifact.id,
      chatId: artifact.chatId,
      filename: artifact.filename,
      size: artifact.size,
      createdAt: artifact.createdAt,
    })),
  };
}

export async function projectLoader(request: Request, projectId: string) {
  const { user } = await requireActor(request);
  const ctx = await getLoadedContext();
  const projects = await ctx.projects.list(user.id);
  const project = projects.find((entry) => entry.id === projectId) ?? null;
  const chats = await ctx.chats.list(user.id);
  return {
    project,
    chats: chats
      .filter((chat) => chat.projectId === projectId)
      .map((chat) => ({ id: chat.id, title: chat.title, preview: chat.preview })),
  };
}

export async function adminLoader(request: Request) {
  const { user } = await requireActor(request);
  if (user.role !== "admin") throw redirect("/");
  const ctx = await getLoadedContext();
  const [providers, settings, users] = await Promise.all([
    ctx.providers.listPublic(),
    ctx.settings.read(),
    ctx.users.list(),
  ]);
  return { providers, settings, users };
}

export async function apiBridge(request: Request): Promise<Response> {
  if (process.env.NODE_ENV === "production") {
    return new Response("Not found", { status: 404 });
  }
  const { createApiDispatcher } = await import("@server/api");
  const ctx = await getLoadedContext();
  const dispatcher = createApiDispatcher(ctx);
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "127.0.0.1";
  return dispatcher.handle(request, ip);
}
