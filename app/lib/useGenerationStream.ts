import { useCallback, useEffect, useRef, useState } from "react";
import type { ToolEventDto } from "@shared/tools";
import { api, ApiClientError } from "~/lib/api";
import { EMPTY_STREAM, reduceStream, type StreamState } from "~/lib/streamReducer";

export type { StreamState, StreamStatus } from "~/lib/streamReducer";

interface UseStreamOptions {
  onSettled?: () => void;
}

export function useGenerationStream(chatId: string, options: UseStreamOptions = {}) {
  const [state, setState] = useState<StreamState>(EMPTY_STREAM);
  const sourceRef = useRef<EventSource | null>(null);
  const startedAtRef = useRef<number | null>(null);
  const settledRef = useRef(options.onSettled);
  settledRef.current = options.onSettled;

  const close = useCallback(() => {
    sourceRef.current?.close();
    sourceRef.current = null;
  }, []);

  useEffect(() => () => close(), [close]);

  useEffect(() => {
    if (state.status !== "running") return;
    const timer = setInterval(() => {
      if (startedAtRef.current === null) return;
      const elapsedSeconds = (Date.now() - startedAtRef.current) / 1000;
      setState((previous) => reduceStream(previous, { type: "tick", elapsedSeconds }));
    }, 500);
    return () => clearInterval(timer);
  }, [state.status]);

  const attach = useCallback(
    (generationId: string, lastEventId?: number) => {
      close();
      startedAtRef.current = Date.now();
      setState((previous) => reduceStream(previous, { type: "attach", generationId }));
      const query = lastEventId !== undefined ? `?lastEventId=${lastEventId}` : "";
      const source = new EventSource(`/api/generations/${generationId}/stream${query}`);
      sourceRef.current = source;

      const read = (event: Event): Record<string, unknown> => {
        try {
          return JSON.parse((event as MessageEvent<string>).data) as Record<string, unknown>;
        } catch {
          return {};
        }
      };

      source.addEventListener("delta", (event) => {
        const text = typeof read(event).text === "string" ? String(read(event).text) : "";
        setState((previous) => reduceStream(previous, { type: "delta", generationId, text }));
      });
      source.addEventListener("reasoning", (event) => {
        const text = typeof read(event).text === "string" ? String(read(event).text) : "";
        setState((previous) => reduceStream(previous, { type: "reasoning", generationId, text }));
      });
      source.addEventListener("tool", (event) => {
        const data = read(event);
        const callId = typeof data.callId === "string" ? data.callId : "";
        if (callId.length === 0) return;
        const status = data.status === "done" || data.status === "error" ? data.status : "running";
        setState((previous) =>
          reduceStream(previous, {
            type: "tool",
            generationId,
            tool: {
              callId,
              name: typeof data.name === "string" ? data.name : "tool",
              status,
              summary: typeof data.summary === "string" ? data.summary : "",
              ...(typeof data.artifactId === "string" ? { artifactId: data.artifactId } : {}),
              ...(typeof data.suggestion === "string" ? { suggestion: data.suggestion } : {}),
              ...(typeof data.error === "object" && data.error !== null
                ? { error: data.error as ToolEventDto["error"] }
                : {}),
            },
          }),
        );
      });
      source.addEventListener("notice", (event) => {
        const data = read(event);
        const message = typeof data.message === "string" ? data.message : "";
        if (message.length === 0) return;
        setState((previous) => reduceStream(previous, { type: "notice", generationId, message }));
      });
      source.addEventListener("done", (event) => {
        const data = read(event);
        close();
        setState((previous) =>
          reduceStream(previous, {
            type: "done",
            generationId,
            status: typeof data.status === "string" ? data.status : "complete",
            messageId: typeof data.messageId === "string" ? data.messageId : null,
          }),
        );
        settledRef.current?.();
      });
      source.addEventListener("error", (event) => {
        const payload = (event as MessageEvent<string>).data;
        if (typeof payload !== "string" || payload.length === 0) return;
        const data = read(event);
        close();
        setState((previous) =>
          reduceStream(previous, {
            type: "error",
            generationId,
            code: typeof data.code === "string" ? data.code : "PROVIDER_ERROR",
            message:
              typeof data.message === "string" ? data.message : "The reply could not be generated",
          }),
        );
        settledRef.current?.();
      });
      source.addEventListener("resync", () => {
        close();
        setState((previous) => reduceStream(previous, { type: "resync", generationId }));
        settledRef.current?.();
      });
    },
    [close],
  );

  const send = useCallback(
    async (input: { content: string; model: string | null; think: boolean }) => {
      try {
        const result = await api<{ generation: { id: string } }>("/api/generations", {
          method: "POST",
          body: {
            conversationId: chatId,
            content: input.content,
            ...(input.model !== null ? { model: input.model } : {}),
            think: input.think,
          },
        });
        attach(result.generation.id);
        return result.generation.id;
      } catch (error) {
        const message =
          error instanceof ApiClientError ? error.message : "The message could not be sent";
        const code = error instanceof ApiClientError ? error.code : "INTERNAL";
        setState((previous) => ({
          ...previous,
          status: "error",
          errorMessage: message,
          errorCode: code,
        }));
        return null;
      }
    },
    [attach, chatId],
  );

  const regenerate = useCallback(
    async (messageId: string, model: string | null, think: boolean) => {
      try {
        const result = await api<{ generation: { id: string } }>("/api/generations", {
          method: "POST",
          body: {
            conversationId: chatId,
            regenerateMessageId: messageId,
            ...(model !== null ? { model } : {}),
            think,
          },
        });
        attach(result.generation.id);
        return result.generation.id;
      } catch (error) {
        const message =
          error instanceof ApiClientError ? error.message : "The reply could not be regenerated";
        setState((previous) => ({
          ...previous,
          status: "error",
          errorMessage: message,
          errorCode: error instanceof ApiClientError ? error.code : "INTERNAL",
        }));
        return null;
      }
    },
    [attach, chatId],
  );

  const stop = useCallback(async () => {
    const generationId = state.generationId;
    if (!generationId) return;
    try {
      await api(`/api/generations/${generationId}/stop`, { method: "POST", body: {} });
    } catch {
      return;
    }
  }, [state.generationId]);

  const reset = useCallback(() => {
    close();
    startedAtRef.current = null;
    setState((previous) => reduceStream(previous, { type: "reset" }));
  }, [close]);

  return { state, attach, send, regenerate, stop, reset };
}
