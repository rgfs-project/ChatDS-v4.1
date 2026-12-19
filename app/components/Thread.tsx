import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ChevronDown,
  Copy,
  Pencil,
  RefreshCw,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Volume2,
} from "lucide-react";
import type { ArtifactDto, MessageDto } from "~/lib/dto";
import { FileCards } from "~/components/FileCards";
import { ToolChips } from "~/components/ToolChips";
import { Markdown } from "~/components/Markdown";
import { Thinking } from "~/components/Thinking";
import { reasoningView } from "~/lib/reasoning";
import { isAtLatest, pushUpTarget, spacerHeight } from "~/lib/scroll";
import type { StreamState } from "~/lib/useGenerationStream";
import { useToast } from "~/components/Toasts";

const SUGGESTIONS = [
  "Plan a Sunday roast for six people",
  "Summarise these meeting notes into actions",
  "Explain this stack trace and where to look",
];

interface ThreadProps {
  messages: MessageDto[];
  artifacts: ArtifactDto[];
  stream: StreamState;
  pendingUserText: string | null;
  onRegenerate: (messageId: string) => void;
  onEditAndResend: (messageId: string, text: string) => void;
  onDeleteFrom: (messageId: string) => void;
  onRetry: () => void;
  reducedMotion: boolean;
}

function readAloud(text: string): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.rate = 1;
  window.speechSynthesis.speak(utterance);
}

export function Thread({
  messages,
  artifacts,
  stream,
  pendingUserText,
  onRegenerate,
  onEditAndResend,
  onDeleteFrom,
  onRetry,
  reducedMotion,
}: ThreadProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const lastTurnRef = useRef<HTMLDivElement>(null);
  const [spacer, setSpacer] = useState(0);
  const [showJump, setShowJump] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState<Record<string, "good" | "bad">>({});
  const [announcement, setAnnouncement] = useState("");
  const toast = useToast();

  const streaming = stream.status === "running";
  const lastUserIndex = (() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index]?.role === "user") return index;
    }
    return -1;
  })();

  const measure = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const userHeight = anchorRef.current?.getBoundingClientRect().height ?? 0;
    const replyHeight = lastTurnRef.current?.getBoundingClientRect().height ?? 0;
    setSpacer(
      spacerHeight({
        viewportHeight: scroller.clientHeight,
        userMessageHeight: userHeight,
        replyHeight,
      }),
    );
  }, []);

  useLayoutEffect(() => {
    measure();
    const scroller = scrollerRef.current;
    if (!scroller || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(scroller);
    if (anchorRef.current) observer.observe(anchorRef.current);
    if (lastTurnRef.current) observer.observe(lastTurnRef.current);
    return () => observer.disconnect();
  }, [measure, messages.length, streaming]);

  useLayoutEffect(() => {
    if (!streaming) return;
    const scroller = scrollerRef.current;
    const anchor = anchorRef.current;
    if (!scroller || !anchor) return;
    const target = pushUpTarget({
      scrollerTop: scroller.getBoundingClientRect().top,
      messageTop: anchor.getBoundingClientRect().top,
      scrollTop: scroller.scrollTop,
      paddingTop: 24,
    });
    scroller.scrollTo({ top: target, behavior: reducedMotion ? "auto" : "smooth" });
  }, [streaming, reducedMotion]);

  useEffect(() => {
    if (stream.status !== "running") {
      if (stream.status === "done") setAnnouncement("Reply finished.");
      return;
    }
    const timer = setTimeout(() => {
      const tail = stream.text.slice(-180).replace(/\s+/g, " ").trim();
      if (tail.length > 0) setAnnouncement(tail);
    }, 700);
    return () => clearTimeout(timer);
  }, [stream.text, stream.status]);

  useEffect(() => {
    if (stream.status === "done") {
      setShowJump(false);
    }
  }, [stream.status]);

  const onScroll = () => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const atLatest = isAtLatest({
      scrollTop: scroller.scrollTop,
      clientHeight: scroller.clientHeight,
      scrollHeight: scroller.scrollHeight,
    });
    setShowJump(!atLatest && streaming);
  };

  const toggleReasoning = (id: string) => {
    const scroller = scrollerRef.current;
    const before = scroller?.scrollHeight ?? 0;
    setExpanded((previous) => ({ ...previous, [id]: !previous[id] }));
    if (!scroller) return;
    requestAnimationFrame(() => {
      const after = scroller.scrollHeight;
      const delta = after - before;
      if (delta !== 0) {
        scroller.scrollTop = Math.max(0, scroller.scrollTop + delta);
      }
    });
  };

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast("Copied to clipboard");
    } catch {
      toast("Copying is not available in this browser");
    }
  };

  const jumpToLatest = () => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    scroller.scrollTo({
      top: scroller.scrollHeight,
      behavior: reducedMotion ? "auto" : "smooth",
    });
  };

  const isEmpty = messages.length === 0 && pendingUserText === null;

  return (
    <div className="thread">
      <div className="thread__scroll" ref={scrollerRef} onScroll={onScroll}>
        <div className="thread__inner" ref={anchorRef}>
          {isEmpty ? (
            <div className="empty-thread">
              <h1>What can ChatUI help with?</h1>
              <p>
                Every conversation is a Markdown file on this server. Nothing leaves your machine.
              </p>
              <div className="suggestions">
                {SUGGESTIONS.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    className="suggestion"
                    onClick={() => onEditAndResend("", suggestion)}
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {messages.map((message, index) => {
            const isAnchor = index === lastUserIndex;
            const isLast = index === messages.length - 1;
            return (
              <div
                key={message.id}
                className={`turn ${message.role === "user" ? "turn--user" : ""}`}
                ref={(node) => {
                  if (isAnchor) anchorRef.current = node;
                  if (isLast) lastTurnRef.current = node;
                }}
              >
                {message.role === "assistant" ? (
                  <>
                    {message.reasoning ? (
                      <Thinking
                        text={message.reasoning.text}
                        view={
                          reasoningView({
                            hasReasoning: true,
                            hasAnswerText: message.text.trim().length > 0,
                            streaming: false,
                            elapsedMs: 0,
                            userExpanded: expanded[message.id] ?? false,
                          }) ?? { label: "Thinking", shimmer: false, expanded: false }
                        }
                        onToggle={() => toggleReasoning(message.id)}
                      />
                    ) : null}
                    <div className="turn__body">
                      <Markdown>{message.text}</Markdown>
                    </div>
                    <FileCards
                      artifacts={artifacts.filter((artifact) => artifact.messageId === message.id)}
                    />
                    <div className="turn__actions">
                      <button
                        type="button"
                        className="turn__action"
                        onClick={() => void copyText(message.text)}
                      >
                        <Copy size={13} /> Copy
                      </button>
                      <button
                        type="button"
                        className="turn__action"
                        onClick={() => readAloud(message.text)}
                      >
                        <Volume2 size={13} /> Read aloud
                      </button>
                      <button
                        type="button"
                        className="turn__action"
                        onClick={() => onRegenerate(message.id)}
                      >
                        <RefreshCw size={13} /> Regenerate
                      </button>
                      <button
                        type="button"
                        className="turn__action"
                        aria-pressed={feedback[message.id] === "good"}
                        aria-label="Good reply"
                        onClick={() => setFeedback((p) => ({ ...p, [message.id]: "good" }))}
                      >
                        <ThumbsUp size={13} />
                      </button>
                      <button
                        type="button"
                        className="turn__action"
                        aria-pressed={feedback[message.id] === "bad"}
                        aria-label="Bad reply"
                        onClick={() => setFeedback((p) => ({ ...p, [message.id]: "bad" }))}
                      >
                        <ThumbsDown size={13} />
                      </button>
                      <button
                        type="button"
                        className="turn__action"
                        onClick={() => onDeleteFrom(message.id)}
                      >
                        <Trash2 size={13} /> Delete
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="turn__body">{message.text}</div>
                    <div className="turn__actions">
                      <button
                        type="button"
                        className="turn__action"
                        onClick={() => void copyText(message.text)}
                      >
                        <Copy size={13} /> Copy
                      </button>
                      <button
                        type="button"
                        className="turn__action"
                        onClick={() => onEditAndResend(message.id, message.text)}
                      >
                        <Pencil size={13} /> Edit and resend
                      </button>
                      <button
                        type="button"
                        className="turn__action"
                        onClick={() => onDeleteFrom(message.id)}
                      >
                        <Trash2 size={13} /> Delete from here
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })}

          {pendingUserText !== null ? (
            <div
              className="turn turn--user"
              ref={(node) => {
                anchorRef.current = node;
              }}
            >
              <div className="turn__body">{pendingUserText}</div>
            </div>
          ) : null}

          {streaming || stream.status === "error" ? (
            <div
              className="turn"
              ref={(node) => {
                lastTurnRef.current = node;
              }}
            >
              {stream.reasoning.length > 0 ? (
                <Thinking
                  text={stream.reasoning}
                  view={
                    reasoningView({
                      hasReasoning: true,
                      hasAnswerText: stream.text.trim().length > 0,
                      streaming,
                      elapsedMs: stream.elapsedSeconds * 1000,
                      userExpanded: expanded.stream ?? true,
                    }) ?? { label: "Thinking", shimmer: false, expanded: false }
                  }
                  onToggle={() => toggleReasoning("stream")}
                />
              ) : null}
              <ToolChips tools={stream.tools} />
              {stream.text.length > 0 ? (
                <div className="turn__body">
                  <Markdown>{stream.text}</Markdown>
                  {streaming ? <span className="streaming-cursor" aria-hidden="true" /> : null}
                </div>
              ) : null}
              {stream.notice !== null ? (
                <p className="turn__notice" role="note">
                  {stream.notice}
                </p>
              ) : null}
              {stream.status === "error" ? (
                <div className="error-turn">
                  <span>{stream.errorMessage ?? "The reply failed."}</span>
                  <button type="button" className="turn__action" onClick={onRetry}>
                    Retry
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="thread__spacer" style={{ height: `${spacer}px` }} aria-hidden="true" />
        </div>
      </div>

      {showJump ? (
        <button type="button" className="jump-latest" onClick={jumpToLatest}>
          <ChevronDown size={14} /> Jump to latest
        </button>
      ) : null}

      <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </p>
    </div>
  );
}
