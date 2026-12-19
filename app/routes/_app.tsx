import { Outlet, useLocation } from "react-router";
import type { Route } from "./+types/_app";
import { AppShell } from "~/components/AppShell";
import { ToastProvider } from "~/components/Toasts";
import { TemporaryChatProvider } from "~/components/TemporaryChat";
import { buildShellData, requireActor } from "~/lib/server-data.server";
import { setCsrfToken } from "~/lib/api";

export async function loader({ request }: Route.LoaderArgs) {
  const { user, session } = await requireActor(request);
  return buildShellData(user, session);
}

export default function AppLayout({ loaderData }: Route.ComponentProps) {
  const location = useLocation();
  setCsrfToken(loaderData.session.csrfToken);
  const match = /^\/chat\/([0-9a-f-]{36})/.exec(location.pathname);
  const currentChatId = match?.[1] ?? null;

  return (
    <ToastProvider>
      <TemporaryChatProvider>
        <AppShell
          session={loaderData.session}
          chats={loaderData.chats}
          projects={loaderData.projects}
          currentChatId={currentChatId}
        >
          <Outlet context={loaderData} />
        </AppShell>
      </TemporaryChatProvider>
    </ToastProvider>
  );
}
