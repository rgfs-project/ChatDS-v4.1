import { Download, FileText } from "lucide-react";
import type { ArtifactDto } from "~/lib/dto";

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} kB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function FileCards({ artifacts }: { artifacts: ArtifactDto[] }) {
  if (artifacts.length === 0) return null;
  return (
    <ul className="file-cards">
      {artifacts.map((artifact) => (
        <li key={artifact.id} className="file-card">
          <FileText size={16} aria-hidden="true" />
          <div className="file-card__meta">
            <span className="file-card__name">{artifact.filename}</span>
            <span className="file-card__size">
              {artifact.mediaType === "text/plain" ? "Text" : artifact.mediaType} ·{" "}
              {formatSize(artifact.size)}
            </span>
          </div>
          <a
            className="file-card__action"
            href={`/api/artifacts/${artifact.id}/raw`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open
          </a>
          <a
            className="file-card__action"
            href={`/api/artifacts/${artifact.id}/raw`}
            download={artifact.filename}
          >
            <Download size={13} aria-hidden="true" /> Download
          </a>
        </li>
      ))}
    </ul>
  );
}
