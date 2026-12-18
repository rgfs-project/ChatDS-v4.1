import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { streamChatCompletion, type ProviderMessage } from "@server/providers/client";
import type { ProviderConfig } from "@server/providers/types";
import { TOOL_DEFINITIONS } from "@shared/tools";

interface Captured {
  body: Record<string, unknown> | null;
}

let server: http.Server | null = null;

async function startServer(chunks: string[]): Promise<{ url: string; captured: Captured }> {
  const captured: Captured = { body: null };
  server = http.createServer((request, response) => {
    let raw = "";
    request.on("data", (part: Buffer) => {
      raw += part.toString("utf8");
    });
    request.on("end", () => {
      captured.body = JSON.parse(raw) as Record<string, unknown>;
      response.writeHead(200, { "content-type": "text/event-stream" });
      for (const chunk of chunks) response.write(chunk);
      response.end();
    });
  });
  await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${address.port}/v1`, captured };
}

function providerAt(baseUrl: string): ProviderConfig {
  return {
    id: "local",
    name: "Local",
    kind: "openai-compatible",
    baseUrl,
    apiKey: null,
    inputModalities: ["text"],
    reasoning: false,
    tools: true,
    contextLength: 8192,
    timeoutMs: 5000,
    concurrency: 1,
  };
}

function sse(payload: unknown): string {
  return `data: ${JSON.stringify(payload)}\n\n`;
}

afterEach(async () => {
  if (server) {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    server = null;
  }
});

describe("provider tool-call streaming", () => {
  it("accumulates tool_calls split across deltas and returns them", async () => {
    const chunks = [
      sse({
        choices: [
          {
            delta: {
              tool_calls: [{ index: 0, id: "call_abc", function: { name: "calculator" } }],
            },
          },
        ],
      }),
      sse({
        choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '{"expre' } }] } }],
      }),
      sse({
        choices: [
          { delta: { tool_calls: [{ index: 0, function: { arguments: 'ssion":"6*7"}' } }] } },
        ],
      }),
      sse({ choices: [{ delta: {}, finish_reason: "tool_calls" }] }),
      "data: [DONE]\n\n",
    ];
    const { url, captured } = await startServer(chunks);
    const messages: ProviderMessage[] = [{ role: "user", content: "Six times seven?" }];
    const deltas: string[] = [];
    const result = await streamChatCompletion(
      {
        provider: providerAt(url),
        model: "local-model",
        messages,
        maxTokens: 64,
        temperature: null,
        topP: null,
        think: false,
        signal: new AbortController().signal,
        policy: { allowedHosts: null },
        tools: TOOL_DEFINITIONS,
      },
      { onDelta: (text) => deltas.push(text), onReasoning: () => undefined },
    );

    expect(result.finishReason).toBe("tool_calls");
    expect(result.toolCalls).toHaveLength(1);
    expect(result.toolCalls[0]?.id).toBe("call_abc");
    expect(result.toolCalls[0]?.name).toBe("calculator");
    expect(JSON.parse(result.toolCalls[0]?.arguments ?? "{}")).toEqual({ expression: "6*7" });
    expect(deltas).toEqual([]);
    expect(Array.isArray(captured.body?.tools)).toBe(true);
    expect(captured.body?.tool_choice).toBe("auto");
  });

  it("sends no tools when none are offered and still streams text", async () => {
    const chunks = [
      sse({ choices: [{ delta: { content: "Hello" } }] }),
      sse({ choices: [{ delta: { content: " there" }, finish_reason: "stop" }] }),
      "data: [DONE]\n\n",
    ];
    const { url, captured } = await startServer(chunks);
    const deltas: string[] = [];
    const result = await streamChatCompletion(
      {
        provider: providerAt(url),
        model: "local-model",
        messages: [{ role: "user", content: "Hi" }],
        maxTokens: 64,
        temperature: null,
        topP: null,
        think: false,
        signal: new AbortController().signal,
        policy: { allowedHosts: null },
      },
      { onDelta: (text) => deltas.push(text), onReasoning: () => undefined },
    );
    expect(result.toolCalls).toEqual([]);
    expect(deltas.join("")).toBe("Hello there");
    expect(captured.body?.tools).toBeUndefined();
  });

  it("ignores a tool delta without a name instead of inventing a call", async () => {
    const chunks = [
      sse({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: "{}" } }] } }] }),
      "data: [DONE]\n\n",
    ];
    const { url } = await startServer(chunks);
    const result = await streamChatCompletion(
      {
        provider: providerAt(url),
        model: "local-model",
        messages: [{ role: "user", content: "Hi" }],
        maxTokens: 64,
        temperature: null,
        topP: null,
        think: false,
        signal: new AbortController().signal,
        policy: { allowedHosts: null },
        tools: TOOL_DEFINITIONS,
      },
      { onDelta: () => undefined, onReasoning: () => undefined },
    );
    expect(result.toolCalls).toEqual([]);
  });
});
