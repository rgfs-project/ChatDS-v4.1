import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newId } from "@shared/ids";
import { TOOL_DEFINITIONS, TOOL_NAMES } from "@shared/tools";
import { DataPaths } from "@server/paths";
import { ArtifactStore } from "@server/storage/artifacts";
import { ChatStore } from "@server/storage/chats";
import { CalculatorError, evaluateExpression, formatNumber } from "@server/tools/calculator";
import { executeTool, type ToolContext } from "@server/tools";

const USER_ID = "5d0c2b7e-1a44-4f3b-8f1a-2b6c9d0e3f21";
let dir: string;
let paths: DataPaths;
let context: ToolContext;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "chatui-tools-"));
  paths = new DataPaths(dir);
  const chats = new ChatStore(paths);
  const created = await chats.create(USER_ID, {
    title: "Roast maths",
    temporary: false,
    projectId: null,
    modelId: "local/model",
  });
  context = {
    userId: USER_ID,
    chatId: created.id,
    messageId: newId(),
    timeZone: "Europe/Paris",
    chats,
    artifacts: new ArtifactStore(paths),
  };
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 });
});

describe("calculator", () => {
  it("honours precedence, unary minus and parentheses", () => {
    expect(evaluateExpression("2+3*4")).toBe(14);
    expect(evaluateExpression("(2+3)*4")).toBe(20);
    expect(evaluateExpression("-3+10")).toBe(7);
    expect(evaluateExpression("2^3^2")).toBe(512);
    expect(evaluateExpression("10%4")).toBe(2);
    expect(evaluateExpression(" 1.5 * 4 ")).toBe(6);
    expect(evaluateExpression("2*-3")).toBe(-6);
    expect(evaluateExpression("2^-3")).toBe(0.125);
    expect(evaluateExpression("-(2+3)")).toBe(-5);
  });

  it("rejects anything that is not arithmetic", () => {
    expect(() => evaluateExpression("process.exit(1)")).toThrow(CalculatorError);
    expect(() => evaluateExpression("1+")).toThrow(CalculatorError);
    expect(() => evaluateExpression("(1+2")).toThrow(CalculatorError);
    expect(() => evaluateExpression("1/0")).toThrow(CalculatorError);
    expect(() => evaluateExpression("")).toThrow(CalculatorError);
    expect(() => evaluateExpression("9".repeat(400))).toThrow(CalculatorError);
  });

  it("formats numbers for display", () => {
    expect(formatNumber(6)).toBe("6");
    expect(formatNumber(1 / 3)).toContain("0.333");
    expect(formatNumber(1234567)).toMatch(/1[\s,.]?234[\s,.]?567/);
  });
});

describe("tool registry", () => {
  it("exposes every implemented tool to the model", () => {
    const names = TOOL_DEFINITIONS.map((definition) => definition.function.name);
    expect(names.sort()).toEqual([...TOOL_NAMES].sort());
    for (const definition of TOOL_DEFINITIONS) {
      expect(definition.type).toBe("function");
      expect(definition.function.description.length).toBeGreaterThan(10);
    }
  });

  it("runs the calculator and reports the exact result", async () => {
    const outcome = await executeTool("calculator", '{"expression":"2.2*6"}', context);
    expect(outcome.ok).toBe(true);
    expect(outcome.summary).toBe("2.2*6 = 13.2");
    expect(JSON.parse(outcome.content)).toEqual({ result: 13.2, formatted: "13.2" });
  });

  it("returns an error outcome instead of throwing on bad arguments", async () => {
    const outcome = await executeTool("calculator", '{"expression":"2+"}', context);
    expect(outcome.ok).toBe(false);
    expect(outcome.summary.length).toBeGreaterThan(0);
    const malformed = await executeTool("calculator", "{not json", context);
    expect(malformed.ok).toBe(false);
    const extra = await executeTool("calculator", '{"expression":"1+1","evil":true}', context);
    expect(extra.ok).toBe(false);
  });

  it("reports the current time in the configured zone", async () => {
    const outcome = await executeTool("current_time", "", context);
    expect(outcome.ok).toBe(true);
    const payload = JSON.parse(outcome.content) as { iso: string; timeZone: string };
    expect(payload.timeZone).toBe("Europe/Paris");
    expect(Number.isNaN(Date.parse(payload.iso))).toBe(false);
  });

  it("searches earlier conversations by title and by text", async () => {
    await context.chats.appendMessage(
      USER_ID,
      context.chatId,
      { type: "user", id: newId(), body: "How long does a chicken take?", attachments: [] },
      { autoTitle: false },
    );
    const byText = await executeTool("search_chats", '{"query":"chicken"}', context);
    expect(byText.ok).toBe(true);
    expect(byText.content).toContain("Roast maths");

    const byTitle = await executeTool("search_chats", '{"query":"roast"}', context);
    expect(byTitle.ok).toBe(true);
    expect(byTitle.summary).toContain("1 conversation");

    const miss = await executeTool("search_chats", '{"query":"zebra"}', context);
    expect(miss.summary).toContain("no conversations");
  });

  it("creates a file the chat can list and read back as text", async () => {
    const outcome = await executeTool(
      "create_file",
      JSON.stringify({ filename: "../../etc/passwd", content: "hello" }),
      context,
    );
    expect(outcome.ok).toBe(true);
    expect(outcome.artifactId).toBeDefined();
    const meta = await context.artifacts.meta(context.userId, outcome.artifactId ?? "");
    expect(meta.filename).toBe("passwd.txt");
    expect(meta.mediaType).toBe("text/plain");
    expect(meta.size).toBe(5);
    const { content } = await context.artifacts.read(context.userId, meta.id);
    expect(content).toBe("hello");
    const listed = await context.artifacts.listForChat(context.userId, context.chatId);
    expect(listed.map((entry) => entry.id)).toEqual([meta.id]);
  });

  it("only suggests a memory note and never stores it", async () => {
    const outcome = await executeTool(
      "suggest_memory",
      '{"note":"Prefers short answers"}',
      context,
    );
    expect(outcome.ok).toBe(true);
    expect(outcome.suggestion).toBe("Prefers short answers");
    expect(JSON.parse(outcome.content).saved).toBe(false);
  });

  it("answers an unknown tool honestly", async () => {
    const outcome = await executeTool("delete_everything", "{}", context);
    expect(outcome.ok).toBe(false);
    expect(outcome.summary).toContain("unknown tool");
  });
});
