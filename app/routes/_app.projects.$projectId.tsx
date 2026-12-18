import { Link, useOutletContext } from "react-router";
import type { Route } from "./+types/_app.projects.$projectId";
import type { ShellData } from "~/lib/types";
import { projectLoader } from "~/lib/routes.server";

export async function loader({ request, params }: Route.LoaderArgs) {
  return projectLoader(request, params.projectId ?? "");
}

export default function ProjectPage({ loaderData }: Route.ComponentProps) {
  useOutletContext<ShellData>();

  if (!loaderData.project) {
    return (
      <div className="page">
        <div className="empty-thread">
          <h1>Project not found</h1>
          <p>It may have been deleted. Create a new project from the sidebar.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page__head">
        <div>
          <h1 className="page__title">{loaderData.project.name}</h1>
          <p className="page__subtitle">
            {loaderData.chats.length === 0
              ? "No conversations in this project yet."
              : `${loaderData.chats.length} conversation${loaderData.chats.length === 1 ? "" : "s"}`}
          </p>
        </div>
      </div>

      <section className="panel">
        {loaderData.chats.length === 0 ? (
          <div className="panel__body">
            <p className="row__meta" style={{ fontSize: "var(--text-sm)" }}>
              Move a chat here from its menu in the sidebar.
            </p>
          </div>
        ) : (
          <div className="rows">
            {loaderData.chats.map((chat) => (
              <div key={chat.id} className="row">
                <div className="row__main">
                  <Link to={`/chat/${chat.id}`} className="row__title">
                    {chat.title}
                  </Link>
                  <span className="row__meta">{chat.preview}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
