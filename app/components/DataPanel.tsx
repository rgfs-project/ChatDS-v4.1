import { useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import type { ConflictResolution, ImportPreviewDto, ImportResultDto } from "@shared/portability";
import { api, ApiClientError } from "~/lib/api";
import { useToast } from "~/components/Toasts";

export function DataPanel() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [bundle, setBundle] = useState<unknown>(null);
  const [preview, setPreview] = useState<ImportPreviewDto | null>(null);
  const [resolution, setResolution] = useState<ConflictResolution>("skip");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  const readFile = async (file: File) => {
    setError(null);
    setPreview(null);
    setBundle(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text()) as unknown;
    } catch {
      setError("That file is not JSON. Choose the file you exported from ChatUI.");
      return;
    }
    setBundle(parsed);
    setBusy(true);
    try {
      const result = await api<{ preview: ImportPreviewDto }>("/api/import/preview", {
        method: "POST",
        body: { bundle: parsed },
      });
      setPreview(result.preview);
    } catch (caught) {
      setError(
        caught instanceof ApiClientError
          ? caught.message
          : "The export could not be read. Try another file.",
      );
    } finally {
      setBusy(false);
    }
  };

  const runImport = async () => {
    if (bundle === null || preview === null) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api<{ result: ImportResultDto }>("/api/import", {
        method: "POST",
        body: { bundle, resolution },
      });
      const summary = [
        result.result.imported > 0 ? `${result.result.imported} imported` : null,
        result.result.overwritten > 0 ? `${result.result.overwritten} overwritten` : null,
        result.result.skipped > 0 ? `${result.result.skipped} skipped` : null,
        result.result.rejected > 0 ? `${result.result.rejected} rejected` : null,
      ]
        .filter((part) => part !== null)
        .join(", ");
      toast(summary.length > 0 ? summary : "Nothing to import");
      setPreview(null);
      setBundle(null);
      if (inputRef.current) inputRef.current.value = "";
    } catch (caught) {
      setError(
        caught instanceof ApiClientError ? caught.message : "The import did not finish. Try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  const conflicts = preview?.items.filter((item) => item.conflict).length ?? 0;

  return (
    <>
      <div className="row" style={{ padding: 0, border: 0 }}>
        <div className="row__main">
          <span className="row__title">Export everything</span>
          <span className="row__meta">
            Every conversation as Markdown, plus your notes, in one JSON file.
          </span>
        </div>
        <a className="secondary" href="/api/export" download>
          <Download size={14} aria-hidden="true" /> Export
        </a>
      </div>

      <div className="row" style={{ padding: 0, border: 0 }}>
        <div className="row__main">
          <span className="row__title">Import an export</span>
          <span className="row__meta">You will see what is inside before anything is written.</span>
        </div>
        <label className="secondary" htmlFor="importFile">
          <Upload size={14} aria-hidden="true" /> Choose file
        </label>
        <input
          ref={inputRef}
          id="importFile"
          type="file"
          accept="application/json,.json"
          className="visually-hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void readFile(file);
          }}
        />
      </div>

      {busy ? (
        <p className="row__meta" role="status">
          Working…
        </p>
      ) : null}

      {error !== null ? (
        <p className="auth__error" role="alert">
          {error}
        </p>
      ) : null}

      {preview !== null ? (
        <div className="import-preview">
          <p className="import-preview__head">
            {preview.items.length} conversation{preview.items.length === 1 ? "" : "s"}
            {preview.memories > 0
              ? `, ${preview.memories} note${preview.memories === 1 ? "" : "s"}`
              : ""}
            {conflicts > 0 ? ` · ${conflicts} already exist${conflicts === 1 ? "s" : ""}` : ""}
          </p>
          <ul className="import-preview__list">
            {preview.items.slice(0, 20).map((item) => (
              <li key={item.id} className="import-preview__item">
                <span className="import-preview__title">{item.title}</span>
                <span className="import-preview__meta">
                  {item.messageCount} message{item.messageCount === 1 ? "" : "s"}
                  {item.conflict ? ` · replaces "${item.existingTitle ?? "Untitled"}"` : ""}
                </span>
              </li>
            ))}
          </ul>
          {preview.rejected.length > 0 ? (
            <p className="import-preview__meta">
              {preview.rejected.length} file
              {preview.rejected.length === 1 ? "" : "s"} cannot be read and will be skipped.
            </p>
          ) : null}
          {conflicts > 0 ? (
            <fieldset className="import-preview__choices">
              <legend>Conversations that already exist</legend>
              {(
                [
                  ["skip", "Skip them"],
                  ["overwrite", "Replace them"],
                  ["copy", "Keep both"],
                ] as const
              ).map(([value, label]) => (
                <label key={value} className="import-preview__choice">
                  <input
                    type="radio"
                    name="resolution"
                    value={value}
                    checked={resolution === value}
                    onChange={() => setResolution(value)}
                  />
                  {label}
                </label>
              ))}
            </fieldset>
          ) : null}
          <div>
            <button
              type="button"
              className="primary"
              onClick={() => void runImport()}
              disabled={busy}
            >
              Import now
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
