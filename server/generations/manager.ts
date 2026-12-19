import { promises as fs } from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { ChatMessage, MessageStatus } from "@shared/chat-format";
import { ApiError } from "@shared/errors";
import { newId } from "@shared/ids";
import type { DataPaths } from "@server/paths";
import type { Logger } from "@server/logger";
import type { ChatStore } from "@server/storage/chats";
import type { ModelCatalog } from "@server/providers/models";
import type { SettingsStore } from "@server/providers/store";
import type { SsrfPolicy } from "@server/providers/ssrf";
import {
  streamChatCompletion,
  type ProviderMessage,
  type ProviderToolCallPayload,
  type StreamHandlers,
  type StreamOptions,
  type ToolCallRequest,
} from "@server/providers/client";
import { MAX_ARGUMENT_RETRIES, TOOL_DEFINITIONS, type ToolEventDto } from "@shared/tools";
import type { ArtifactStore } from "@server/storage/artifacts";
import {
  executeTool,
  validateToolArguments,
  type ToolContext,
  type ToolOutcome,
} from "@server/tools";
import { assertWellFormedToolHistory, type ToolHealth } from "@server/tools/metrics";
import { listFilesWithExtension, readJson, writeJson } from "@server/storage/fsutil";

export type GenerationStatus =
  "running" | "complete" | "cancelled" | "failed" | "timed_out" | "interrupted";

export interface GenerationEvent {
  seq: number;
  type: "status" | "delta" | "reasoning" | "done" | "error" | "resync" | "tool" | "notice";
  data: Record<string, unknown>;
}

type Subscriber = (event: GenerationEvent) => void;

interface Generation {
  id: string;
  userId: string;
  chatId: string;
  messageId: string;
  modelResource: string;
  status: GenerationStatus;
  seq: number;
  text: string;
  reasoning: string;
  events: GenerationEvent[];
  subscribers: Set<Subscriber>;
  controller: AbortController;
  persisted: boolean;
  startedAt: string;
  argumentRetries?: number;
}

const snapshotSchema = z.strictObject({
  id: z.string(),
  userId: z.string(),
  chatId: z.string(),
  messageId: z.string(),
  modelResource: z.string(),
  status: z.enum(["running", "complete", "cancelled", "failed", "timed_out", "interrupted"]),
  seq: z.number().int(),
  text: z.string(),
  reasoning: z.string(),
  startedAt: z.string(),
});

const MAX_BUFFERED_EVENTS = 8000;
const MAX_TOOL_ROUNDS = 4;

export interface StartGenerationInput {
  userId: string;
  chatId: string;
  content: string;
  modelResource: string;
  think: boolean;
  mode: "append" | "regenerate";
  regenerateMessageId?: string;
  username: string;
  timeZone: string;
}

export interface StartedGeneration {
  id: string;
  seq: number;
  userMessageId: string;
}

export interface GenerationManagerDeps {
  paths: DataPaths;
  logger: Logger;
  chats: ChatStore;
  catalog: Pick<ModelCatalog, "resolve">;
  settings: Pick<SettingsStore, "read">;
  streamChat: (
    options: StreamOptions,
    handlers: StreamHandlers,
  ) => Promise<{ finishReason: string; toolCalls: ToolCallRequest[] }>;
  runTool?: (name: string, arguments_: string, context: ToolContext) => Promise<ToolOutcome>;
  health?: ToolHealth;
  artifacts: ArtifactStore;
  policy: SsrfPolicy;
  memories: (userId: string) => Promise<string[]>;
}

function toMessageStatus(status: GenerationStatus): MessageStatus {
  return status === "running" ? "interrupted" : status;
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(new TextEncoder().encode(text).length / 3));
}

export class GenerationManager {
  private readonly active = new Map<string, Generation>();
  private readonly byId = new Map<string, Generation>();

  constructor(private readonly deps: GenerationManagerDeps) {}

  static withDefaults(
    deps: Omit<GenerationManagerDeps, "streamChat" | "runTool">,
  ): GenerationManager {
    return new GenerationManager({
      ...deps,
      streamChat: streamChatCompletion,
      runTool: executeTool,
    });
  }

  private chatKey(userId: string, chatId: string): string {
    return `${userId}:${chatId}`;
  }

  activeFor(userId: string, chatId: string): string | null {
    return this.active.get(this.chatKey(userId, chatId))?.id ?? null;
  }

  status(userId: string, generationId: string): { status: GenerationStatus; seq: number } | null {
    const generation = this.byId.get(generationId);
    if (!generation || generation.userId !== userId) return null;
    return { status: generation.status, seq: generation.seq };
  }

  async start(input: StartGenerationInput): Promise<StartedGeneration> {
    if (this.active.has(this.chatKey(input.userId, input.chatId))) {
      throw new ApiError(
        "GENERATION_IN_PROGRESS",
        "A reply is already being generated in this conversation",
      );
    }
    await this.deps.catalog.resolve(input.modelResource);

    let userMessageId: string;
    if (input.mode === "regenerate" && input.regenerateMessageId !== undefined) {
      const messageId = input.regenerateMessageId;
      await this.deps.chats.mutate(input.userId, input.chatId, (file) => {
        const index = file.messages.findIndex((message) => message.id === messageId);
        if (index === -1) throw new ApiError("NOT_FOUND", "Message not found");
        file.messages.splice(index);
      });
      const loaded = await this.deps.chats.load(input.userId, input.chatId);
      const lastUser = [...loaded.file.messages]
        .reverse()
        .find((message) => message.type === "user");
      if (!lastUser) throw new ApiError("CONFLICT", "There is nothing to regenerate");
      userMessageId = lastUser.id;
    } else {
      userMessageId = newId();
      const message: ChatMessage = {
        type: "user",
        id: userMessageId,
        body: input.content,
        attachments: [],
      };
      await this.deps.chats.appendMessage(input.userId, input.chatId, message, {
        autoTitle: true,
      });
    }

    const generation: Generation = {
      id: newId(),
      userId: input.userId,
      chatId: input.chatId,
      messageId: newId(),
      modelResource: input.modelResource,
      status: "running",
      seq: 0,
      text: "",
      reasoning: "",
      events: [],
      subscribers: new Set(),
      controller: new AbortController(),
      persisted: false,
      startedAt: new Date().toISOString(),
    };
    this.active.set(this.chatKey(input.userId, input.chatId), generation);
    this.byId.set(generation.id, generation);
    await this.writeSnapshot(generation);

    void this.run(generation, input);

    return { id: generation.id, seq: generation.seq, userMessageId };
  }

  private emit(
    generation: Generation,
    type: GenerationEvent["type"],
    data: Record<string, unknown>,
  ): void {
    generation.seq += 1;
    const event: GenerationEvent = { seq: generation.seq, type, data };
    generation.events.push(event);
    if (generation.events.length > MAX_BUFFERED_EVENTS) generation.events.shift();
    for (const subscriber of generation.subscribers) {
      try {
        subscriber(event);
      } catch {
        generation.subscribers.delete(subscriber);
      }
    }
  }

  private async run(generation: Generation, input: StartGenerationInput): Promise<void> {
    let providerId = "";
    let modelId = "";
    try {
      const { provider, entry } = await this.deps.catalog.resolve(input.modelResource);
      providerId = entry.providerId;
      modelId = entry.id;
      const settings = await this.deps.settings.read();
      const override = settings.models[input.modelResource];
      const messages = await this.assemblePrompt(
        generation,
        input,
        entry.contextLength,
        settings.outputTokenCap,
        settings.timeZone,
      );
      this.emit(generation, "status", { status: "running", generationId: generation.id });

      const supportsTools = entry.capabilities.tools || provider.tools;
      const conversation: ProviderMessage[] = [...messages];
      const handlers: StreamHandlers = {
        onDelta: (text) => {
          generation.text += text;
          this.emit(generation, "delta", { text });
        },
        onReasoning: (text) => {
          generation.reasoning += text;
          this.emit(generation, "reasoning", { text });
        },
      };

      for (let round = 0; ; round += 1) {
        assertWellFormedToolHistory(conversation);
        const result = await this.deps.streamChat(
          {
            provider,
            model: modelId,
            messages: conversation,
            maxTokens: Math.min(
              override?.maxTokens ?? settings.outputTokenCap,
              settings.outputTokenCap,
            ),
            temperature: override?.temperature ?? null,
            topP: override?.topP ?? null,
            think: input.think && (entry.capabilities.reasoning || provider.reasoning),
            signal: generation.controller.signal,
            policy: this.deps.policy,
            ...(supportsTools ? { tools: TOOL_DEFINITIONS } : {}),
          },
          handlers,
        );
        if (!supportsTools || result.toolCalls.length === 0) break;
        if (round >= MAX_TOOL_ROUNDS) {
          this.emit(generation, "notice", {
            code: "TOOL_LIMIT",
            message: "The model kept calling tools, so no further tools were run",
          });
          break;
        }
        const calls: ProviderToolCallPayload[] = result.toolCalls.map((call) => ({
          id: call.id,
          type: "function",
          function: { name: call.name, arguments: call.arguments },
        }));
        conversation.push({ role: "assistant", content: "", tool_calls: calls });
        for (const call of result.toolCalls) {
          this.emit(generation, "tool", {
            callId: call.id,
            name: call.name,
            status: "running",
            summary: "",
          });

          const validation = validateToolArguments(call.name, call.arguments);
          if (!validation.ok) {
            this.deps.health?.recordInvalid(providerId, modelId, validation.path);
            this.deps.logger.warn(
              { generationId: generation.id, tool: call.name, path: validation.path },
              "tool arguments rejected",
            );
            const retries = (generation.argumentRetries ?? 0) + 1;
            generation.argumentRetries = retries;
            const error: ToolEventDto["error"] = {
              code: "INVALID_ARGUMENTS",
              path: validation.path,
              message: validation.message,
              raw: call.arguments,
              ...(validation.schema === null ? {} : { schema: validation.schema }),
            };
            this.emit(generation, "tool", {
              callId: call.id,
              name: call.name,
              status: "error",
              summary: `${validation.path}: ${validation.message}`,
              error,
            });
            if (retries > MAX_ARGUMENT_RETRIES) {
              throw new ApiError(
                "TOOL_ARGUMENTS_INVALID",
                "The model sent invalid tool arguments twice, so the reply was stopped",
                {
                  tool: call.name,
                  path: validation.path,
                  raw: call.arguments,
                  detail: `The model sent arguments that do not match ${call.name}, twice. The call was not run.`,
                },
              );
            }
            conversation.push({
              role: "tool",
              tool_call_id: call.id,
              content: JSON.stringify({
                error: "invalid_arguments",
                path: validation.path,
                message: validation.message,
                schema: validation.schema,
                instruction: "Call the tool again with arguments that match the schema exactly.",
              }),
            });
            continue;
          }

          this.deps.health?.recordCall(providerId, modelId);
          const outcome = await this.runTool(call, generation, input, settings.timeZone);
          this.emit(generation, "tool", {
            callId: call.id,
            name: call.name,
            status: outcome.ok ? "done" : "error",
            summary: outcome.summary,
            ...(outcome.artifactId === undefined ? {} : { artifactId: outcome.artifactId }),
            ...(outcome.suggestion === undefined ? {} : { suggestion: outcome.suggestion }),
            ...(outcome.error === undefined
              ? {}
              : {
                  error: {
                    code: outcome.error.code,
                    path: outcome.error.path,
                    message: outcome.error.message,
                    raw: call.arguments,
                  },
                }),
          });
          conversation.push({ role: "tool", tool_call_id: call.id, content: outcome.content });
        }
        if (generation.controller.signal.aborted) break;
      }
      const status: GenerationStatus = generation.controller.signal.aborted
        ? "cancelled"
        : "complete";
      await this.finish(generation, status, providerId, modelId);
    } catch (error) {
      const code = error instanceof ApiError ? error.code : "PROVIDER_ERROR";
      const status: GenerationStatus =
        code === "PROVIDER_TIMEOUT"
          ? "timed_out"
          : generation.controller.signal.aborted
            ? "cancelled"
            : "failed";
      this.deps.logger.warn({ generationId: generation.id, code }, "generation failed");
      this.emit(generation, "error", {
        code,
        message: error instanceof ApiError ? error.message : "The reply could not be generated",
        ...(error instanceof ApiError ? (error.details ?? {}) : {}),
      });
      await this.finish(generation, status, providerId, modelId);
    }
  }

  private async runTool(
    call: ToolCallRequest,
    generation: Generation,
    input: StartGenerationInput,
    timeZone: string,
  ): Promise<ToolOutcome> {
    const run = this.deps.runTool ?? executeTool;
    try {
      return await run(call.name, call.arguments, {
        userId: input.userId,
        chatId: input.chatId,
        messageId: generation.messageId,
        timeZone,
        chats: this.deps.chats,
        artifacts: this.deps.artifacts,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "the tool failed";
      this.deps.logger.warn(
        { generationId: generation.id, tool: call.name, error: message },
        "tool failed",
      );
      return {
        ok: false,
        kind: "failed",
        summary: message,
        content: JSON.stringify({ error: message }),
        error: { code: "TOOL_FAILED", path: "(tool)", message },
      };
    }
  }

  private async assemblePrompt(
    generation: Generation,
    input: StartGenerationInput,
    contextLength: number,
    outputCap: number,
    timeZone: string,
  ): Promise<ProviderMessage[]> {
    const settings = await this.deps.settings.read();
    const override = settings.models[input.modelResource];
    const loaded = await this.deps.chats.load(input.userId, input.chatId);

    const system: ProviderMessage[] = [];
    for (const message of loaded.file.messages) {
      if (message.type === "system") system.push({ role: "system", content: message.body });
    }
    const notes = await this.deps.memories(input.userId);
    if (notes.length > 0) {
      system.push({
        role: "system",
        content: `Notes the user asked you to remember:\n${notes.join("\n")}`,
      });
    }
    if (override?.systemPrompt) {
      const now = new Date();
      system.push({
        role: "system",
        content: override.systemPrompt
          .replaceAll("{username}", input.username)
          .replaceAll("{date}", now.toISOString().slice(0, 10))
          .replaceAll("{time}", now.toISOString().slice(11, 19))
          .replaceAll("{timeZone}", timeZone),
      });
    }

    const history: ProviderMessage[] = [];
    for (const message of loaded.file.messages) {
      if (message.type === "user" && message.body.trim().length > 0) {
        history.push({ role: "user", content: message.body });
      } else if (
        message.type === "assistant" &&
        message.id !== generation.messageId &&
        message.body.trim().length > 0
      ) {
        history.push({ role: "assistant", content: message.body });
      }
    }

    const budget = Math.max(512, contextLength - outputCap);
    let used = system.reduce((total, message) => total + estimateTokens(message.content), 0);
    for (const message of history) used += estimateTokens(message.content);
    while (used > budget && history.length > 1) {
      const removed = history.shift();
      if (removed) used -= estimateTokens(removed.content);
    }
    if (used > budget) {
      throw new ApiError(
        "CONTEXT_TOO_LARGE",
        "This conversation no longer fits the model's context window",
      );
    }
    return [...system, ...history];
  }

  private async finish(
    generation: Generation,
    status: GenerationStatus,
    providerId: string,
    modelId: string,
  ): Promise<void> {
    generation.status = status;
    if (!generation.persisted) {
      generation.persisted = true;
      this.active.delete(this.chatKey(generation.userId, generation.chatId));
      try {
        await this.persistAssistant(generation, status, providerId, modelId);
      } catch (error) {
        this.deps.logger.error(
          { generationId: generation.id, error: String(error) },
          "failed to persist assistant message",
        );
      }
    }
    this.emit(generation, "done", {
      status,
      messageId: generation.messageId,
      modelResource: generation.modelResource,
    });
    await this.writeSnapshot(generation);
    setTimeout(
      () => {
        this.byId.delete(generation.id);
      },
      10 * 60 * 1000,
    ).unref?.();
  }

  private async persistAssistant(
    generation: Generation,
    status: GenerationStatus,
    providerId: string,
    modelId: string,
  ): Promise<void> {
    const messageStatus: MessageStatus = toMessageStatus(status);
    const message: ChatMessage = {
      type: "assistant",
      id: generation.messageId,
      body: generation.text,
      status: messageStatus,
      ...(providerId.length > 0 ? { provider: providerId } : {}),
      ...(modelId.length > 0 ? { model: modelId } : {}),
      ...(generation.reasoning.length > 0 ? { reasoning: { text: generation.reasoning } } : {}),
    };
    await this.deps.chats.mutate(generation.userId, generation.chatId, (file) => {
      if (file.messages.some((entry) => entry.id === generation.messageId)) return;
      file.messages.push(message);
    });
  }

  async stop(userId: string, generationId: string): Promise<void> {
    const generation = this.byId.get(generationId);
    if (!generation || generation.userId !== userId) {
      throw new ApiError("GENERATION_NOT_FOUND", "Generation not found");
    }
    if (generation.status !== "running") return;
    generation.controller.abort();
  }

  subscribe(
    userId: string,
    generationId: string,
    lastEventId: number | null,
  ): ReadableStream<Uint8Array> {
    const generation = this.byId.get(generationId);
    if (!generation || generation.userId !== userId) {
      throw new ApiError("GENERATION_NOT_FOUND", "Generation not found");
    }
    const encoder = new TextEncoder();
    let heartbeat: ReturnType<typeof setInterval> | null = null;
    let subscriber: Subscriber | null = null;
    return new ReadableStream<Uint8Array>({
      start: (controller) => {
        const write = (chunk: string) => {
          try {
            controller.enqueue(encoder.encode(chunk));
          } catch {
            if (subscriber) generation.subscribers.delete(subscriber);
          }
        };
        const send = (event: GenerationEvent) => {
          write(`id: ${event.seq}\nevent: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`);
          if (event.type === "done" || event.type === "error") {
            setTimeout(() => {
              try {
                controller.close();
              } catch {
                return;
              }
            }, 10);
          }
        };

        const oldest = generation.events[0]?.seq ?? generation.seq + 1;
        if (lastEventId !== null && lastEventId < oldest - 1) {
          write(
            `id: ${generation.seq}\nevent: resync\ndata: ${JSON.stringify({
              status: generation.status,
            })}\n\n`,
          );
        } else {
          const from = lastEventId ?? 0;
          for (const event of generation.events) {
            if (event.seq > from) send(event);
          }
        }

        if (generation.status === "running") {
          subscriber = (event) => send(event);
          generation.subscribers.add(subscriber);
        } else {
          setTimeout(() => {
            try {
              controller.close();
            } catch {
              return;
            }
          }, 10);
        }

        heartbeat = setInterval(() => write(": ping\n\n"), 15_000);
      },
      cancel: () => {
        if (heartbeat) clearInterval(heartbeat);
        if (subscriber) generation.subscribers.delete(subscriber);
      },
    });
  }

  private async writeSnapshot(generation: Generation): Promise<void> {
    await writeJson(this.deps.paths.generationFile(generation.id), {
      id: generation.id,
      userId: generation.userId,
      chatId: generation.chatId,
      messageId: generation.messageId,
      modelResource: generation.modelResource,
      status: generation.status,
      seq: generation.seq,
      text: generation.text,
      reasoning: generation.reasoning,
      startedAt: generation.startedAt,
    });
  }

  async recoverAtStartup(): Promise<number> {
    const files = await listFilesWithExtension(this.deps.paths.generationsDir(), ".json");
    let recovered = 0;
    for (const file of files) {
      const full = path.join(this.deps.paths.generationsDir(), file);
      const raw = await readJson<unknown>(full, null);
      const parsed = snapshotSchema.safeParse(raw);
      if (!parsed.success) {
        await fs.rm(full, { force: true });
        continue;
      }
      const snapshot = parsed.data;
      if (snapshot.status !== "running") {
        await fs.rm(full, { force: true });
        continue;
      }
      try {
        await this.deps.chats.mutate(snapshot.userId, snapshot.chatId, (chat) => {
          if (chat.messages.some((message) => message.id === snapshot.messageId)) return;
          chat.messages.push({
            type: "assistant",
            id: snapshot.messageId,
            body: snapshot.text,
            status: "interrupted",
            ...(snapshot.reasoning.length > 0 ? { reasoning: { text: snapshot.reasoning } } : {}),
          });
        });
        recovered += 1;
        this.deps.logger.info(
          { generationId: snapshot.id, chatId: snapshot.chatId },
          "recovered interrupted generation",
        );
      } catch (error) {
        this.deps.logger.warn(
          { generationId: snapshot.id, error: String(error) },
          "could not recover interrupted generation",
        );
      }
      await fs.rm(full, { force: true });
    }
    return recovered;
  }
}
