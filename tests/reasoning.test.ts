import { describe, expect, it } from "vitest";
import { THINKING_LABEL, formatDuration, reasoningView, thoughtLabel } from "~/lib/reasoning";

describe("reasoning label", () => {
  it("shows Thinking while reasoning streams and no answer text exists", () => {
    const view = reasoningView({
      hasReasoning: true,
      hasAnswerText: false,
      streaming: true,
      elapsedMs: 4000,
      userExpanded: false,
    });
    expect(view).toEqual({ label: THINKING_LABEL, shimmer: true, expanded: false });
  });

  it("switches to the elapsed label on the first answer token", () => {
    const view = reasoningView({
      hasReasoning: true,
      hasAnswerText: true,
      streaming: true,
      elapsedMs: 12_400,
      userExpanded: false,
    });
    expect(view).toEqual({ label: "Thought for 12s", shimmer: false, expanded: false });
  });

  it("keeps the elapsed label once streaming finishes", () => {
    const view = reasoningView({
      hasReasoning: true,
      hasAnswerText: true,
      streaming: false,
      elapsedMs: 65_000,
      userExpanded: false,
    });
    expect(view?.label).toBe("Thought for 1m 5s");
    expect(view?.shimmer).toBe(false);
  });

  it("never shimmers on a stored conversation", () => {
    const view = reasoningView({
      hasReasoning: true,
      hasAnswerText: true,
      streaming: false,
      elapsedMs: 0,
      userExpanded: true,
    });
    expect(view).toEqual({ label: "Thought for 0s", shimmer: false, expanded: true });
  });

  it("returns nothing when there is no reasoning to show", () => {
    expect(
      reasoningView({
        hasReasoning: false,
        hasAnswerText: true,
        streaming: false,
        elapsedMs: 0,
        userExpanded: false,
      }),
    ).toBeNull();
  });

  it("formats durations", () => {
    expect(formatDuration(0)).toBe("0s");
    expect(formatDuration(9.4)).toBe("9s");
    expect(formatDuration(60)).toBe("1m");
    expect(formatDuration(125)).toBe("2m 5s");
    expect(thoughtLabel(31)).toBe("Thought for 31s");
  });
});
