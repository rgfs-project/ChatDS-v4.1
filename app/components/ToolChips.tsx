import { useState } from "react";
import {
  Calculator,
  Check,
  Clock,
  FilePlus2,
  Lightbulb,
  Loader2,
  Search,
  TriangleAlert,
} from "lucide-react";
import type { ToolEventDto } from "@shared/tools";
import { api } from "~/lib/api";
import { useToast } from "~/components/Toasts";

const LABELS: Record<string, string> = {
  calculator: "Calculator",
  current_time: "Current time",
  search_chats: "Searched earlier chats",
  create_file: "Created a file",
  suggest_memory: "Suggested a note",
};

function ToolIcon({ name, status }: { name: string; status: ToolEventDto["status"] }) {
  if (status === "running") return <Loader2 size={13} className="tool-chip__spin" />;
  if (status === "error") return <TriangleAlert size={13} />;
  switch (name) {
    case "calculator":
      return <Calculator size={13} />;
    case "current_time":
      return <Clock size={13} />;
    case "search_chats":
      return <Search size={13} />;
    case "create_file":
      return <FilePlus2 size={13} />;
    case "suggest_memory":
      return <Lightbulb size={13} />;
    default:
      return <Check size={13} />;
  }
}

function ToolChip({ tool }: { tool: ToolEventDto }) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const toast = useToast();
  const label = LABELS[tool.name] ?? tool.name.replace(/_/g, " ");
  const expandable = tool.summary.length > 0 || tool.artifactId !== undefined;

  const saveNote = async () => {
    if (tool.suggestion === undefined) return;
    try {
      await api("/api/memories", { method: "POST", body: { text: tool.suggestion } });
      setSaved(true);
      toast("Note saved");
    } catch {
      toast("The note could not be saved", "error");
    }
  };

  return (
    <li className="tool-chip" data-status={tool.status}>
      <button
        type="button"
        className="tool-chip__button"
        aria-expanded={expandable ? open : undefined}
        disabled={!expandable}
        onClick={() => setOpen((previous) => !previous)}
      >
        <ToolIcon name={tool.name} status={tool.status} />
        <span className="tool-chip__label">{label}</span>
        {tool.status === "running" ? <span className="tool-chip__state">running</span> : null}
        {tool.status === "error" ? <span className="tool-chip__state">failed</span> : null}
      </button>
      {open && tool.summary.length > 0 ? <p className="tool-chip__detail">{tool.summary}</p> : null}
      {open && tool.artifactId !== undefined ? (
        <p className="tool-chip__detail">
          <a
            className="tool-chip__link"
            href={`/api/artifacts/${tool.artifactId}/raw`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open the file
          </a>
        </p>
      ) : null}
      {tool.suggestion !== undefined ? (
        <div className="tool-chip__suggestion">
          <p>{tool.suggestion}</p>
          {saved ? (
            <span className="tool-chip__saved">Saved to memory</span>
          ) : (
            <button type="button" className="turn__action" onClick={() => void saveNote()}>
              Save note
            </button>
          )}
        </div>
      ) : null}
    </li>
  );
}

export function ToolChips({ tools }: { tools: ToolEventDto[] }) {
  if (tools.length === 0) return null;
  return (
    <ul className="tool-chips" aria-label="Tool calls">
      {tools.map((tool) => (
        <ToolChip key={tool.callId} tool={tool} />
      ))}
    </ul>
  );
}
