import http from "node:http";
import https from "node:https";
import { ApiError } from "@shared/errors";
import type { ProviderConfig } from "@server/providers/types";
import { resolveProviderTarget, type SsrfPolicy } from "@server/providers/ssrf";

export interface ProviderToolCallPayload {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export interface ProviderMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: ProviderToolCallPayload[];
  tool_call_id?: string;
}

export interface StreamOptions {
  provider: ProviderConfig;
  model: string;
  messages: ProviderMessage[];
  maxTokens: number;
  temperature: number | null;
  topP: number | null;
  think: boolean;
  signal: AbortSignal;
  policy: SsrfPolicy;
  tools?: unknown;
}

export interface ToolCallRequest {
  id: string;
  name: string;
  arguments: string;
}

export interface StreamHandlers {
  onDelta: (text: string) => void;
  onReasoning: (text: string) => void;
}

const MAX_ERROR_BODY = 2048;

class Semaphore {
  private active = 0;
  private readonly queue: (() => void)[] = [];

  constructor(private readonly limit: number) {}

  async run<T>(work: () => Promise<T>): Promise<T> {
    if (this.active >= this.limit) {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    this.active += 1;
    try {
      return await work();
    } finally {
      this.active -= 1;
      const next = this.queue.shift();
      if (next) next();
    }
  }
}

const gates = new Map<string, Semaphore>();

function gateFor(provider: ProviderConfig): Semaphore {
  const existing = gates.get(provider.id);
  if (existing) return existing;
  const created = new Semaphore(provider.concurrency);
  gates.set(provider.id, created);
  return created;
}

function joinPath(base: URL, suffix: string): string {
  return `${base.pathname.replace(/\/+$/, "")}${suffix}`;
}

interface RawResponse {
  status: number;
  stream: NodeJS.ReadableStream;
}

function openRequest(
  target: { url: URL; address: string; family: number },
  method: string,
  path: string,
  headers: Record<string, string>,
  body: string | null,
  timeoutMs: number,
  signal: AbortSignal,
): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const isHttps = target.url.protocol === "https:";
    const options: https.RequestOptions = {
      protocol: target.url.protocol,
      hostname: target.url.hostname.replace(/^\[|\]$/g, ""),
      port: target.url.port === "" ? (isHttps ? 443 : 80) : Number(target.url.port),
      path,
      method,
      headers: { ...headers, host: target.url.host },
      lookup: (_hostname, _options, callback) => {
        (callback as unknown as (err: null | Error, address: string, family: number) => void)(
          null,
          target.address,
          target.family,
        );
      },
      timeout: timeoutMs,
    };
    const request = (isHttps ? https : http).request(options, (response) => {
      resolve({ status: response.statusCode ?? 0, stream: response });
    });
    request.setTimeout(timeoutMs, () => request.destroy(new Error("timeout")));
    const onAbort = () => request.destroy(new Error("aborted"));
    signal.addEventListener("abort", onAbort, { once: true });
    request.on("error", (error: Error) => {
      signal.removeEventListener("abort", onAbort);
      if (error.message === "timeout") {
        reject(new ApiError("PROVIDER_TIMEOUT", "The model server did not respond in time"));
      } else if (error.message === "aborted") {
        reject(new ApiError("PROVIDER_ERROR", "The reply was stopped"));
      } else {
        reject(new ApiError("PROVIDER_UNAVAILABLE", "The model server is unreachable"));
      }
    });
    if (body !== null) request.write(body);
    request.end();
  });
}

function readBody(stream: NodeJS.ReadableStream): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    let buffer = "";
    stream.on("data", (chunk: Buffer) => {
      if (size > MAX_ERROR_BODY) return;
      size += chunk.length;
      buffer += chunk.toString("utf8");
    });
    stream.on("end", () => resolve(buffer.slice(0, MAX_ERROR_BODY)));
    stream.on("error", (error) => reject(error));
  });
}

export async function listProviderModels(
  provider: ProviderConfig,
  policy: SsrfPolicy,
): Promise<string[]> {
  const target = await resolveProviderTarget(provider.baseUrl, policy);
  const headers: Record<string, string> = { accept: "application/json" };
  if (provider.apiKey) headers.authorization = `Bearer ${provider.apiKey}`;
  const response = await openRequest(
    target,
    "GET",
    joinPath(target.url, "/models"),
    headers,
    null,
    Math.min(provider.timeoutMs, 15_000),
    new AbortController().signal,
  );
  const raw = await readBody(response.stream);
  if (response.status !== 200) {
    throw new ApiError("PROVIDER_UNAVAILABLE", "The model server rejected the model listing");
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    const data = (parsed as { data?: unknown }).data;
    if (!Array.isArray(data)) return [];
    return data
      .map((entry) =>
        typeof entry === "object" && entry !== null && "id" in entry
          ? String((entry as { id: unknown }).id)
          : null,
      )
      .filter((entry): entry is string => entry !== null && entry.length > 0);
  } catch {
    return [];
  }
}

export async function probeProvider(
  provider: ProviderConfig,
  policy: SsrfPolicy,
): Promise<{ models: string[]; ok: boolean }> {
  const models = await listProviderModels(provider, policy);
  return { models, ok: true };
}

export async function streamChatCompletion(
  options: StreamOptions,
  handlers: StreamHandlers,
): Promise<{ finishReason: string; toolCalls: ToolCallRequest[] }> {
  return gateFor(options.provider).run(async () => {
    const target = await resolveProviderTarget(options.provider.baseUrl, options.policy);
    const body: Record<string, unknown> = {
      model: options.model,
      messages: options.messages,
      stream: true,
      max_tokens: options.maxTokens,
    };
    if (options.temperature !== null) body.temperature = options.temperature;
    if (options.topP !== null) body.top_p = options.topP;
    if (options.think) body.chat_template_kwargs = { enable_thinking: true };
    if (options.tools !== undefined) {
      body.tools = options.tools;
      body.tool_choice = "auto";
    }

    const headers: Record<string, string> = {
      "content-type": "application/json",
      accept: "text/event-stream",
    };
    if (options.provider.apiKey) {
      headers.authorization = `Bearer ${options.provider.apiKey}`;
    }

    const response = await openRequest(
      target,
      "POST",
      joinPath(target.url, "/chat/completions"),
      headers,
      JSON.stringify(body),
      options.provider.timeoutMs,
      options.signal,
    );

    if (response.status !== 200) {
      await readBody(response.stream);
      throw new ApiError(
        "PROVIDER_ERROR",
        "The model server returned an error and did not finish the reply",
        { status: response.status },
      );
    }

    return new Promise<{ finishReason: string; toolCalls: ToolCallRequest[] }>(
      (resolve, reject) => {
        let buffer = "";
        let finishReason = "stop";
        let settled = false;
        const toolCalls: { id: string; name: string; arguments: string }[] = [];
        const settle = (fn: () => void) => {
          if (settled) return;
          settled = true;
          fn();
        };

        const handleEvent = (payload: string): boolean => {
          if (payload === "[DONE]") return true;
          let parsed: unknown;
          try {
            parsed = JSON.parse(payload);
          } catch {
            return false;
          }
          const choices = (parsed as { choices?: unknown }).choices;
          if (!Array.isArray(choices) || choices.length === 0) return false;
          const choice = choices[0] as {
            delta?: {
              content?: unknown;
              reasoning_content?: unknown;
              tool_calls?: unknown;
            };
            finish_reason?: unknown;
          };
          const delta = choice.delta ?? {};
          if (typeof delta.content === "string" && delta.content.length > 0) {
            handlers.onDelta(delta.content);
          }
          if (typeof delta.reasoning_content === "string" && delta.reasoning_content.length > 0) {
            handlers.onReasoning(delta.reasoning_content);
          }
          const calls = choice.delta?.tool_calls;
          if (Array.isArray(calls)) {
            for (const raw of calls) {
              const call = raw as {
                index?: unknown;
                id?: unknown;
                function?: { name?: unknown; arguments?: unknown };
              };
              const index = typeof call.index === "number" ? call.index : toolCalls.length;
              const slot = (toolCalls[index] ??= { id: "", name: "", arguments: "" });
              if (typeof call.id === "string" && call.id.length > 0) slot.id = call.id;
              if (typeof call.function?.name === "string") slot.name += call.function.name;
              if (typeof call.function?.arguments === "string") {
                slot.arguments += call.function.arguments;
              }
            }
          }
          if (typeof choice.finish_reason === "string") finishReason = choice.finish_reason;
          return false;
        };

        response.stream.on("data", (chunk: Buffer) => {
          buffer += chunk.toString("utf8");
          let separator = buffer.indexOf("\n\n");
          while (separator !== -1) {
            const rawEvent = buffer.slice(0, separator);
            buffer = buffer.slice(separator + 2);
            for (const line of rawEvent.split("\n")) {
              const trimmed = line.trimStart();
              if (!trimmed.startsWith("data:")) continue;
              const payload = trimmed.slice(5).trim();
              if (payload.length === 0) continue;
              if (handleEvent(payload)) {
                settle(() => resolve({ finishReason, toolCalls: settledCalls() }));
                return;
              }
            }
            separator = buffer.indexOf("\n\n");
          }
        });

        const settledCalls = (): ToolCallRequest[] =>
          toolCalls
            .filter((call) => call.name.length > 0)
            .map((call, index) => ({
              id: call.id.length > 0 ? call.id : `call_${index}`,
              name: call.name,
              arguments: call.arguments,
            }));

        response.stream.on("end", () =>
          settle(() => resolve({ finishReason, toolCalls: settledCalls() })),
        );
        response.stream.on("error", (error: Error) => {
          if (options.signal.aborted) {
            settle(() => resolve({ finishReason: "cancelled", toolCalls: settledCalls() }));
            return;
          }
          settle(() =>
            reject(
              error.message === "timeout"
                ? new ApiError("PROVIDER_TIMEOUT", "The model server stopped responding")
                : new ApiError("PROVIDER_ERROR", "The connection to the model server failed"),
            ),
          );
        });
      },
    );
  });
}
