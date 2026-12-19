import { describe, expect, it } from "vitest";
import {
  EMPTY_STREAM,
  reduceStream,
  type StreamAction,
  type StreamState,
} from "~/lib/streamReducer";

function play(actions: StreamAction[], start: StreamState = EMPTY_STREAM): StreamState {
  return actions.reduce(reduceStream, start);
}

describe("stream state ordering", () => {
  it("INV-23: ignores events from a generation that is no longer attached", () => {
    const state = play([
      { type: "attach", generationId: "gen-old" },
      { type: "delta", generationId: "gen-old", text: "old text" },
      { type: "attach", generationId: "gen-new" },
      { type: "delta", generationId: "gen-old", text: "late arrival" },
      { type: "done", generationId: "gen-old", status: "complete", messageId: "m-old" },
    ]);
    expect(state.generationId).toBe("gen-new");
    expect(state.text).toBe("");
    expect(state.status).toBe("running");
    expect(state.messageId).toBeNull();
  });

  it("accumulates deltas for the attached generation", () => {
    const state = play([
      { type: "attach", generationId: "gen-1" },
      { type: "delta", generationId: "gen-1", text: "Hello " },
      { type: "delta", generationId: "gen-1", text: "world" },
      { type: "reasoning", generationId: "gen-1", text: "thinking" },
    ]);
    expect(state.text).toBe("Hello world");
    expect(state.reasoning).toBe("thinking");
    expect(state.status).toBe("running");
  });

  it("keeps the terminal state once a reply is done", () => {
    const state = play([
      { type: "attach", generationId: "gen-1" },
      { type: "delta", generationId: "gen-1", text: "done text" },
      { type: "done", generationId: "gen-1", status: "complete", messageId: "msg-1" },
      { type: "error", generationId: "gen-1", code: "PROVIDER_ERROR", message: "late error" },
      { type: "delta", generationId: "gen-1", text: " trailing" },
    ]);
    expect(state.status).toBe("done");
    expect(state.text).toBe("done text");
    expect(state.errorMessage).toBeNull();
    expect(state.messageId).toBe("msg-1");
  });

  it("reports a failed terminal status as an error with actionable copy", () => {
    const state = play([
      { type: "attach", generationId: "gen-1" },
      { type: "done", generationId: "gen-1", status: "failed", messageId: "msg-2" },
    ]);
    expect(state.status).toBe("error");
    expect(state.errorMessage).toContain("Regenerate");
  });

  it("reports a timeout distinctly", () => {
    const state = play([
      { type: "attach", generationId: "gen-1" },
      { type: "done", generationId: "gen-1", status: "timed_out", messageId: "msg-3" },
    ]);
    expect(state.status).toBe("error");
    expect(state.errorMessage).toContain("stopped responding");
  });

  it("treats a resync as a completed stream so the client refetches", () => {
    const state = play([
      { type: "attach", generationId: "gen-1" },
      { type: "resync", generationId: "gen-1" },
    ]);
    expect(state.status).toBe("done");
  });

  it("only advances the clock while running, and clears on reset", () => {
    const running = play([
      { type: "attach", generationId: "gen-1" },
      { type: "tick", elapsedSeconds: 3 },
    ]);
    expect(running.elapsedSeconds).toBe(3);
    const done = reduceStream(running, {
      type: "done",
      generationId: "gen-1",
      status: "complete",
      messageId: "m",
    });
    expect(reduceStream(done, { type: "tick", elapsedSeconds: 9 }).elapsedSeconds).toBe(3);
    expect(reduceStream(done, { type: "reset" })).toEqual(EMPTY_STREAM);
  });

  it("ignores a delta that arrives before any stream is attached", () => {
    const state = reduceStream(EMPTY_STREAM, {
      type: "delta",
      generationId: "gen-x",
      text: "orphan",
    });
    expect(state).toEqual(EMPTY_STREAM);
  });

  it("keeps one chip per tool call and replaces it as the call advances", () => {
    const running = play([
      { type: "attach", generationId: "gen-1" },
      {
        type: "tool",
        generationId: "gen-1",
        tool: { callId: "call_1", name: "calculator", status: "running", summary: "" },
      },
      {
        type: "tool",
        generationId: "gen-1",
        tool: {
          callId: "call_1",
          name: "calculator",
          status: "done",
          summary: "2+2 = 4",
        },
      },
    ]);
    expect(running.tools).toHaveLength(1);
    expect(running.tools[0]?.status).toBe("done");
    expect(running.tools[0]?.summary).toBe("2+2 = 4");
  });

  it("never shows a tool chip from another generation or after the reply ended", () => {
    const stale = play([
      { type: "attach", generationId: "gen-1" },
      {
        type: "tool",
        generationId: "gen-2",
        tool: { callId: "call_9", name: "calculator", status: "running", summary: "" },
      },
    ]);
    expect(stale.tools).toEqual([]);

    const finished = play([
      { type: "attach", generationId: "gen-1" },
      { type: "done", generationId: "gen-1", status: "complete", messageId: "m" },
      {
        type: "tool",
        generationId: "gen-1",
        tool: { callId: "call_1", name: "calculator", status: "running", summary: "" },
      },
    ]);
    expect(finished.tools).toEqual([]);
  });

  it("keeps a notice without ending the reply", () => {
    const state = play([
      { type: "attach", generationId: "gen-1" },
      { type: "notice", generationId: "gen-1", message: "No further tools were run" },
    ]);
    expect(state.notice).toBe("No further tools were run");
    expect(state.status).toBe("running");
    const done = reduceStream(state, {
      type: "done",
      generationId: "gen-1",
      status: "complete",
      messageId: "m",
    });
    expect(done.status).toBe("done");
    expect(done.notice).toBe("No further tools were run");
  });
});
