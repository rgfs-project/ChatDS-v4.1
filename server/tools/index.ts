import { z } from "zod";
import { CalculatorError, evaluateExpression, formatNumber } from "@server/tools/calculator";
import type { ArtifactStore } from "@server/storage/artifacts";
import type { ChatStore } from "@server/storage/chats";

export interface ToolContext {
  userId: string;
  chatId: string;
  messageId: string;
  timeZone: string;
  chats: ChatStore;
  artifacts: ArtifactStore;
}

export interface ToolOutcome {
  ok: boolean;
  summary: string;
  content: string;
  artifactId?: string;
  suggestion?: string;
}

const calculatorArgs = z.strictObject({ expression: z.string().min(1).max(200) });
const timeArgs = z.strictObject({});
const searchArgs = z.strictObject({ query: z.string().min(2).max(120) });
const fileArgs = z.strictObject({
  filename: z.string().min(1).max(120),
  content: z.string().min(1).max(100_000),
});
const memoryArgs = z.strictObject({ note: z.string().min(3).max(500) });

function parseWith<T>(
  schema: {
    safeParse: (
      value: unknown,
    ) =>
      | { success: true; data: T }
      | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } };
  },
  raw: string,
): T {
  let parsed: unknown;
  try {
    parsed = raw.trim().length === 0 ? {} : JSON.parse(raw);
  } catch {
    throw new CalculatorError("arguments are not valid JSON");
  }
  const result = schema.safeParse(parsed);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new CalculatorError(
      `${issue?.path.join(".") ?? "arguments"}: ${issue?.message ?? "invalid arguments"}`,
    );
  }
  return result.data;
}

export async function executeTool(
  name: string,
  rawArguments: string,
  context: ToolContext,
): Promise<ToolOutcome> {
  try {
    switch (name) {
      case "calculator": {
        const args = parseWith(calculatorArgs, rawArguments);
        const value = evaluateExpression(args.expression);
        const rounded = Number(value.toPrecision(12));
        const formatted = formatNumber(rounded);
        return {
          ok: true,
          summary: `${args.expression.trim()} = ${formatted}`,
          content: JSON.stringify({ result: rounded, formatted }),
        };
      }
      case "current_time": {
        parseWith(timeArgs, rawArguments);
        const now = new Date();
        return {
          ok: true,
          summary: `${now.toISOString()} (${context.timeZone})`,
          content: JSON.stringify({
            iso: now.toISOString(),
            timeZone: context.timeZone,
            local: new Intl.DateTimeFormat("en-CA", {
              timeZone: context.timeZone,
              dateStyle: "full",
              timeStyle: "long",
            }).format(now),
          }),
        };
      }
      case "search_chats": {
        const args = parseWith(searchArgs, rawArguments);
        const needle = args.query.toLowerCase();
        const chats = await context.chats.list(context.userId);
        const matches: { id: string; title: string; snippet: string }[] = [];
        for (const chat of chats) {
          if (matches.length >= 5) break;
          if (chat.title.toLowerCase().includes(needle)) {
            matches.push({ id: chat.id, title: chat.title, snippet: chat.preview });
            continue;
          }
          try {
            const loaded = await context.chats.load(context.userId, chat.id);
            const hit = loaded.file.messages.find((message) =>
              message.body.toLowerCase().includes(needle),
            );
            if (hit) {
              const index = hit.body.toLowerCase().indexOf(needle);
              matches.push({
                id: chat.id,
                title: chat.title,
                snippet: hit.body.slice(Math.max(0, index - 40), index + 120),
              });
            }
          } catch {
            continue;
          }
        }
        return {
          ok: true,
          summary:
            matches.length === 0
              ? `no conversations mention "${args.query}"`
              : `${matches.length} conversation${matches.length === 1 ? "" : "s"} mention "${args.query}"`,
          content: JSON.stringify({ matches }),
        };
      }
      case "create_file": {
        const args = parseWith(fileArgs, rawArguments);
        const meta = await context.artifacts.create({
          ownerId: context.userId,
          chatId: context.chatId,
          messageId: context.messageId,
          filename: args.filename,
          content: args.content,
        });
        return {
          ok: true,
          summary: `created ${meta.filename} (${meta.size} bytes)`,
          content: JSON.stringify({
            artifactId: meta.id,
            filename: meta.filename,
            size: meta.size,
          }),
          artifactId: meta.id,
        };
      }
      case "suggest_memory": {
        const args = parseWith(memoryArgs, rawArguments);
        return {
          ok: true,
          summary: "suggested a note · waiting for the user",
          content: JSON.stringify({
            saved: false,
            note: args.note,
            instruction: "The user must confirm this note before it is stored.",
          }),
          suggestion: args.note,
        };
      }
      default:
        return {
          ok: false,
          summary: `unknown tool "${name}"`,
          content: JSON.stringify({ error: `unknown tool "${name}"` }),
        };
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "the tool failed";
    return {
      ok: false,
      summary: message,
      content: JSON.stringify({ error: message }),
    };
  }
}
