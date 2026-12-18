import { useOutletContext } from "react-router";
import type { Route } from "./+types/_app.library";
import type { ShellData } from "~/lib/types";
import { FileText, Image as ImageIcon, Trash2 } from "lucide-react";
import { api } from "~/lib/api";
import { libraryLoader } from "~/lib/routes.server";

export async function loader({ request }: Route.LoaderArgs) {
  return libraryLoader(request);
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function Library({ loaderData }: Route.ComponentProps) {
  useOutletContext<ShellData>();

  return (
    <div className="page">
      <div className="page__head">
        <div>
          <h1 className="page__title">Library</h1>
          <p className="page__subtitle">
            Files you attached and files a reply created, all kept on this server.
          </p>
        </div>
      </div>

      {loaderData.created.length > 0 ? (
        <section className="panel" aria-labelledby="created-title">
          <div className="panel__head">
            <h2 className="panel__title" id="created-title">
              Files replies created
            </h2>
          </div>
          <div className="rows">
            {loaderData.created.map((file) => (
              <div key={file.id} className="row">
                <div className="row__main">
                  <span className="row__title">
                    <FileText size={13} /> {file.filename}
                  </span>
                  <span className="row__meta">text/plain · {formatSize(file.size)}</span>
                </div>
                <div className="row__actions">
                  <a
                    className="secondary"
                    href={`/api/artifacts/${file.id}/raw`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open
                  </a>
                  <a
                    className="secondary"
                    href={`/api/artifacts/${file.id}/raw`}
                    download={file.filename}
                  >
                    Download
                  </a>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="panel">
        {loaderData.files.length === 0 ? (
          <div className="panel__body">
            <p className="row__meta" style={{ fontSize: "var(--text-sm)" }}>
              No attachments yet. Add a file from the composer and it will appear in this list.
            </p>
          </div>
        ) : (
          <div className="rows">
            {loaderData.files.map((file) => (
              <div key={file.id} className="row">
                <div className="row__main">
                  <span className="row__title">
                    {file.kind === "image" ? <ImageIcon size={13} /> : <FileText size={13} />}{" "}
                    {file.filename}
                  </span>
                  <span className="row__meta">
                    {file.mediaType} · {formatSize(file.size)}
                  </span>
                </div>
                <div className="row__actions">
                  <a
                    className="secondary"
                    href={`/api/attachments/${file.id}/raw`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open
                  </a>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={`Delete ${file.filename}`}
                    onClick={async () => {
                      try {
                        await api(`/api/attachments/${file.id}`, { method: "DELETE" });
                        window.location.reload();
                      } catch {
                        return;
                      }
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
