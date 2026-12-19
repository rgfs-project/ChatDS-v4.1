export const THINKING_LABEL = "Thinking";

export function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return remainder === 0 ? `${minutes}m` : `${minutes}m ${remainder}s`;
}

export function thoughtLabel(totalSeconds: number): string {
  return `Thought for ${formatDuration(totalSeconds)}`;
}

export interface ReasoningView {
  label: string;
  shimmer: boolean;
  expanded: boolean;
}

export interface ReasoningInput {
  hasReasoning: boolean;
  hasAnswerText: boolean;
  streaming: boolean;
  elapsedMs: number;
  userExpanded: boolean;
}

export function reasoningView(input: ReasoningInput): ReasoningView | null {
  if (!input.hasReasoning && !input.streaming) return null;
  const elapsedSeconds = input.elapsedMs / 1000;

  if (input.streaming && !input.hasAnswerText) {
    return { label: THINKING_LABEL, shimmer: true, expanded: input.userExpanded };
  }
  return {
    label: thoughtLabel(elapsedSeconds),
    shimmer: false,
    expanded: input.userExpanded,
  };
}
