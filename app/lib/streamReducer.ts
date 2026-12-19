import type { ToolEventDto } from "@shared/tools";

export type StreamStatus = "idle" | "running" | "done" | "error";

export interface StreamState {
  status: StreamStatus;
  text: string;
  reasoning: string;
  generationId: string | null;
  messageId: string | null;
  elapsedSeconds: number;
  errorMessage: string | null;
  errorCode: string | null;
  notice: string | null;
  tools: ToolEventDto[];
}

export type StreamAction =
  | { type: "attach"; generationId: string }
  | { type: "delta"; generationId: string; text: string }
  | { type: "reasoning"; generationId: string; text: string }
  | { type: "done"; generationId: string; status: string; messageId: string | null }
  | { type: "error"; generationId: string; code: string; message: string }
  | { type: "tool"; generationId: string; tool: ToolEventDto }
  | { type: "notice"; generationId: string; message: string }
  | { type: "resync"; generationId: string }
  | { type: "tick"; elapsedSeconds: number }
  | { type: "reset" };

export const EMPTY_STREAM: StreamState = {
  status: "idle",
  text: "",
  reasoning: "",
  generationId: null,
  messageId: null,
  elapsedSeconds: 0,
  errorMessage: null,
  errorCode: null,
  notice: null,
  tools: [],
};

function isStale(state: StreamState, generationId: string): boolean {
  return state.generationId !== null && state.generationId !== generationId;
}

export function reduceStream(state: StreamState, action: StreamAction): StreamState {
  switch (action.type) {
    case "attach":
      return {
        ...EMPTY_STREAM,
        status: "running",
        generationId: action.generationId,
      };
    case "reset":
      return EMPTY_STREAM;
    case "tick":
      return state.status === "running"
        ? { ...state, elapsedSeconds: action.elapsedSeconds }
        : state;
    default:
      break;
  }

  if (isStale(state, action.generationId)) return state;

  switch (action.type) {
    case "delta":
      return state.status === "running" ? { ...state, text: state.text + action.text } : state;
    case "reasoning":
      return state.status === "running"
        ? { ...state, reasoning: state.reasoning + action.text }
        : state;
    case "done":
      return {
        ...state,
        status: action.status === "failed" || action.status === "timed_out" ? "error" : "done",
        messageId: action.messageId ?? state.messageId,
        errorMessage:
          action.status === "failed"
            ? "The model did not finish this reply. Regenerate to try again."
            : action.status === "timed_out"
              ? "The model server stopped responding."
              : state.errorMessage,
      };
    case "error":
      return state.status === "done"
        ? state
        : { ...state, status: "error", errorCode: action.code, errorMessage: action.message };
    case "notice":
      return state.status === "running" ? { ...state, notice: action.message } : state;
    case "tool": {
      if (state.status !== "running") return state;
      const existing = state.tools.findIndex((tool) => tool.callId === action.tool.callId);
      const tools =
        existing === -1
          ? [...state.tools, action.tool]
          : state.tools.map((tool, index) => (index === existing ? action.tool : tool));
      return { ...state, tools };
    }
    case "resync":
      return { ...state, status: "done" };
    default:
      return state;
  }
}
