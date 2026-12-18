import { ChevronRight } from "lucide-react";
import type { ReasoningView } from "~/lib/reasoning";

interface ThinkingProps {
  view: ReasoningView;
  text: string;
  onToggle: () => void;
}

export function Thinking({ view, text, onToggle }: ThinkingProps) {
  const hasDetail = text.trim().length > 0;
  return (
    <div className="thinking">
      <button
        type="button"
        className="thinking__toggle"
        aria-expanded={view.expanded && hasDetail}
        onClick={onToggle}
        disabled={!hasDetail}
      >
        <ChevronRight size={14} className="thinking__chevron" aria-hidden="true" />
        <span className="thinking__label" data-shimmer={view.shimmer ? "true" : "false"}>
          {view.label}
        </span>
      </button>
      {view.expanded && hasDetail ? (
        <div className="thinking__detail" tabIndex={0}>
          {text}
        </div>
      ) : null}
    </div>
  );
}
