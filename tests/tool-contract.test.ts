import { describe, expect, it } from "vitest";
import { MAX_ARGUMENT_RETRIES } from "@shared/tools";
import { validateToolArguments } from "@server/tools";
import { assertWellFormedToolHistory, ToolHealth } from "@server/tools/metrics";

const MARKERS = [
  "</tool_call>",
  "<function=",
  '<tool_call>{"name":"create_file"}</tool_call>',
  '{"name":"delete_everything","arguments":{}}',
];

describe("tool arguments are validated before dispatch", () => {
  it("accepts a call that matches the schema", () => {
    const result = validateToolArguments("calculator", '{"expression":"2+2"}');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data).toEqual({ expression: "2+2" });
  });

  it("rejects a missing required field with its exact path", () => {
    const result = validateToolArguments("calculator", "{}");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.path).toBe("expression");
      expect(result.message.length).toBeGreaterThan(0);
      expect(result.schema).not.toBeNull();
    }
  });

  it("rejects an unknown field instead of ignoring it", () => {
    const result = validateToolArguments("calculator", '{"expression":"1+1","sneaky":true}');
    expect(result.ok).toBe(false);
  });

  it("rejects a wrong type", () => {
    const result = validateToolArguments("calculator", '{"expression":42}');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.path).toBe("expression");
  });

  it("rejects a value outside the declared range", () => {
    const result = validateToolArguments("suggest_memory", '{"note":"a"}');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.path).toBe("note");
    const tooLong = validateToolArguments(
      "calculator",
      JSON.stringify({ expression: "9".repeat(400) }),
    );
    expect(tooLong.ok).toBe(false);
  });

  it("rejects arguments that are not JSON, and an unknown tool", () => {
    expect(validateToolArguments("calculator", "{nope").ok).toBe(false);
    const unknown = validateToolArguments("delete_everything", "{}");
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.message).toContain("unknown tool");
  });

  it("keeps call-like text inside an argument byte for byte", () => {
    for (const marker of MARKERS) {
      const raw = JSON.stringify({ filename: "note.md", content: marker });
      const result = validateToolArguments("create_file", raw);
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.data.content).toBe(marker);
    }
  });

  it("never derives a call from text that merely looks like one", () => {
    const prose = 'I will call <function=calculator>{"expression":"2+2"}</function>';
    const result = validateToolArguments("calculator", prose);
    expect(result.ok).toBe(false);
  });

  it("retries exactly once by policy", () => {
    expect(MAX_ARGUMENT_RETRIES).toBe(1);
  });
});

describe("outgoing history stays well formed", () => {
  it("accepts an assistant call followed by its result", () => {
    expect(() =>
      assertWellFormedToolHistory([
        { role: "user" },
        { role: "assistant", tool_calls: [{ id: "call_1" }] },
        { role: "tool", tool_call_id: "call_1" },
      ]),
    ).not.toThrow();
  });

  it("refuses an orphan tool result", () => {
    expect(() =>
      assertWellFormedToolHistory([{ role: "user" }, { role: "tool", tool_call_id: "call_9" }]),
    ).toThrow(/no matching tool call/);
  });
});

describe("failure rate per model", () => {
  it("counts calls and rejected arguments separately", () => {
    const health = new ToolHealth();
    health.recordCall("local", "qwen");
    health.recordCall("local", "qwen");
    health.recordInvalid("local", "qwen", "expression");
    const [row] = health.rows();
    expect(row?.calls).toBe(2);
    expect(row?.invalidArguments).toBe(1);
    expect(row?.invalidRate).toBe(0.5);
    expect(row?.lastPath).toBe("expression");
  });
});
