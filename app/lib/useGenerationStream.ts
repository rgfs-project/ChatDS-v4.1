import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiClientError } from "~/lib/api";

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
}

const EMPTY: StreamState = {
  status: "idle",
  text: "",
  reasoning: "",
  generationId: null,
  messageId: null,
  elapsedSeconds: 0,
  errorMessage: null,
  errorCode: null,
};

interface UseStreamOptions {
  onSettled?: () => void;
}

export function useGenerationStream(chatId: string, options: UseStreamOptions = {}) {
  const [state, setState] = useState<StreamState>(EMPTY);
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
      setState((previous) =>
        previous.status === "running"
          ? { ...previous, elapsedSeconds: (Date.now() - startedAtRef.current!) / 1000 }
          : previous,
      );
    }, 500);
    return () => clearInterval(timer);
  }, [state.status]);

  const attach = useCallback(
    (generationId: string, lastEventId?: number) => {
      close();
      startedAtRef.current = Date.now();
      setState({
        ...EMPTY,
        status: "running",
        generationId,
      });
      const query = lastEventId !== undefined ? `?lastEventId=${lastEventId}` : "";
      const source = new EventSource(`/api/generations/${generationId}/stream${query}`);
      sourceRef.current = source;

      source.addEventListener("delta", (event) => {
        const data = JSON.parse((event as MessageEvent<string>).data) as { text: string };
        setState((previous) => ({ ...previous, text: previous.text + data.text }));
      });
      source.addEventListener("reasoning", (event) => {
        const data = JSON.parse((event as MessageEvent<string>).data) as { text: string };
        setState((previous) => ({ ...previous, reasoning: previous.reasoning + data.text }));
      });
      source.addEventListener("done", (event) => {
        const data = JSON.parse((event as MessageEvent<string>).data) as {
          status: string;
          messageId: string;
        };
        close();
        setState((previous) => ({
          ...previous,
          status: data.status === "failed" || data.status === "timed_out" ? "error" : "done",
          messageId: data.messageId,
          errorMessage:
            data.status === "failed"
              ? "The model did not finish this reply. Regenerate to try again."
              : data.status === "timed_out"
                ? "The model server stopped responding."
                : previous.errorMessage,
        }));
        settledRef.current?.();
      });
      source.addEventListener("error", (event) => {
        const payload = (event as MessageEvent<string>).data;
        if (typeof payload === "string" && payload.length > 0) {
          const data = JSON.parse(payload) as { code: string; message: string };
          close();
          setState((previous) => ({
            ...previous,
            status: "error",
            errorCode: data.code,
            errorMessage: data.message,
          }));
          settledRef.current?.();
        }
      });
      source.addEventListener("resync", () => {
        close();
        setState((previous) => ({ ...previous, status: "done" }));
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
      await api(`/api/generations/${generationId}/stop`, {
        method: "POST",
        body: {},
      });
    } catch {
      return;
    }
  }, [state.generationId]);

  const reset = useCallback(() => {
    close();
    startedAtRef.current = null;
    setState(EMPTY);
  }, [close]);

  return { state, attach, send, regenerate, stop, reset };
}
