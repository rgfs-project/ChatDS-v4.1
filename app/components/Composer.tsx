import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, Mic, Paperclip, Square, X } from "lucide-react";
import type { AttachmentDto, ModelDto } from "~/lib/dto";
import { uploadFile } from "~/lib/api";
import { useToast } from "~/components/Toasts";

interface SlashCommand {
  id: string;
  label: string;
  run: () => void;
}

interface ComposerProps {
  chatId: string;
  models: ModelDto[];
  model: string | null;
  onModelChange: (resource: string) => void;
  think: boolean;
  onThinkChange: (value: boolean) => void;
  onSend: (input: { text: string; attachments: AttachmentDto[] }) => void;
  onStop: () => void;
  streaming: boolean;
  providerDown: boolean;
  supportsThinking: boolean;
  supportsImages: boolean;
  initialText: string;
  seedNonce: number;
  onRename: () => void;
  onMoveToProject: () => void;
  onNewChat: () => void;
  onReadLastAloud: () => void;
  onInterruptSelection?: () => void;
}

interface SpeechRecognitionResultLike {
  transcript: string;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<ArrayLike<SpeechRecognitionResultLike>>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

export function Composer({
  chatId,
  models,
  model,
  onModelChange,
  think,
  onThinkChange,
  onSend,
  onStop,
  streaming,
  providerDown,
  supportsThinking,
  supportsImages,
  initialText,
  seedNonce,
  onRename,
  onMoveToProject,
  onNewChat,
  onReadLastAloud,
  onInterruptSelection,
}: ComposerProps) {
  const [text, setText] = useState(initialText);
  const [attachments, setAttachments] = useState<AttachmentDto[]>([]);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [slashOpen, setSlashOpen] = useState(false);
  const [slashIndex, setSlashIndex] = useState(0);
  const [dictating, setDictating] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const composingRef = useRef(false);
  const toast = useToast();

  const draftKey = `chatui.draft.${chatId}`;

  useEffect(() => {
    if (initialText.length === 0) return;
    setText(initialText);
    textareaRef.current?.focus();
  }, [initialText, seedNonce]);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(draftKey);
      if (stored !== null && initialText.length === 0) setText(stored);
    } catch {
      return;
    }
  }, [draftKey, initialText]);

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        if (text.trim().length === 0) localStorage.removeItem(draftKey);
        else localStorage.setItem(draftKey, text);
      } catch {
        return;
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [text, draftKey]);

  const grow = useCallback(() => {
    const node = textareaRef.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(node.scrollHeight, 192)}px`;
  }, []);

  useEffect(() => {
    grow();
  }, [text, grow]);

  const speechSupported = useMemo(() => {
    if (typeof window === "undefined") return false;
    const globalWindow = window as unknown as {
      SpeechRecognition?: SpeechRecognitionConstructor;
      webkitSpeechRecognition?: SpeechRecognitionConstructor;
    };
    return Boolean(globalWindow.SpeechRecognition ?? globalWindow.webkitSpeechRecognition);
  }, []);

  const commands: SlashCommand[] = useMemo(
    () => [
      { id: "new", label: "New chat", run: onNewChat },
      { id: "rename", label: "Rename this chat", run: onRename },
      { id: "project", label: "Move to a project", run: onMoveToProject },
      { id: "aloud", label: "Read the last reply aloud", run: onReadLastAloud },
    ],
    [onNewChat, onRename, onMoveToProject, onReadLastAloud],
  );

  const submit = () => {
    const trimmed = text.trim();
    if (trimmed.length === 0 || streaming) return;
    onSend({ text: trimmed, attachments });
    setText("");
    setAttachments([]);
    setSlashOpen(false);
    try {
      localStorage.removeItem(draftKey);
    } catch {
      return;
    }
  };

  const handleFiles = async (files: FileList | File[]) => {
    const list = Array.from(files).slice(0, 4);
    setUploading(true);
    for (const file of list) {
      try {
        const uploaded = await uploadFile(file);
        setAttachments((previous) => [
          ...previous,
          {
            id: uploaded.id,
            filename: uploaded.filename,
            size: uploaded.size,
            kind: uploaded.kind as AttachmentDto["kind"],
            mediaType: uploaded.mediaType,
          },
        ]);
      } catch (error) {
        toast(error instanceof Error ? error.message : "That file could not be attached", "error");
      }
    }
    setUploading(false);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (slashOpen) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setSlashIndex((index) => (index + 1) % commands.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setSlashIndex((index) => (index - 1 + commands.length) % commands.length);
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        commands[slashIndex]?.run();
        setSlashOpen(false);
        setText("");
        return;
      }
      if (event.key === "Escape") {
        setSlashOpen(false);
        return;
      }
    }
    if (event.key === "Enter" && !event.shiftKey && !composingRef.current) {
      event.preventDefault();
      submit();
    }
  };

  const dictation = () => {
    if (dictating) {
      recognitionRef.current?.stop();
      setDictating(false);
      return;
    }
    const globalWindow = window as unknown as {
      SpeechRecognition?: SpeechRecognitionConstructor;
      webkitSpeechRecognition?: SpeechRecognitionConstructor;
    };
    const Constructor = globalWindow.SpeechRecognition ?? globalWindow.webkitSpeechRecognition;
    if (!Constructor) return;
    const recognition = new Constructor();
    recognition.lang = navigator.language;
    recognition.interimResults = false;
    recognition.continuous = false;
    recognition.onresult = (event) => {
      const result = event.results[0]?.[0]?.transcript ?? "";
      if (result.length > 0) {
        setText((previous) => (previous.length > 0 ? `${previous} ${result}` : result));
      }
    };
    recognition.onend = () => setDictating(false);
    recognition.onerror = () => setDictating(false);
    recognitionRef.current = recognition;
    recognition.start();
    setDictating(true);
  };

  const placeholder =
    attachments.length > 0
      ? "Add a note about these files"
      : supportsImages
        ? "Ask anything, or attach an image"
        : "Ask anything";

  const disabled = streaming || providerDown || text.trim().length === 0;

  return (
    <div className="composer-area">
      <div className="composer-wrap">
        {attachments.length > 0 ? (
          <div className="attachment-row">
            {attachments.map((attachment) => (
              <span key={attachment.id} className="attachment-chip">
                <Paperclip size={12} />
                <span className="attachment-chip__name">{attachment.filename}</span>
                <button
                  type="button"
                  aria-label={`Remove ${attachment.filename}`}
                  onClick={() =>
                    setAttachments((previous) =>
                      previous.filter((entry) => entry.id !== attachment.id),
                    )
                  }
                >
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        ) : null}

        <div
          className="composer"
          data-dragging={dragging ? "true" : "false"}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            if (event.dataTransfer.files.length > 0) void handleFiles(event.dataTransfer.files);
          }}
        >
          <label className="visually-hidden" htmlFor={`composer-${chatId}`}>
            Message
          </label>
          <textarea
            id={`composer-${chatId}`}
            ref={textareaRef}
            className="composer__textarea"
            rows={1}
            value={text}
            placeholder={placeholder}
            aria-describedby={`composer-hint-${chatId}`}
            onChange={(event) => {
              const value = event.target.value;
              setText(value);
              setSlashOpen(value === "/");
              setSlashIndex(0);
              if (value.length === 0) onInterruptSelection?.();
            }}
            onKeyDown={onKeyDown}
            onCompositionStart={() => {
              composingRef.current = true;
            }}
            onCompositionEnd={() => {
              composingRef.current = false;
            }}
            onPaste={(event) => {
              const files = Array.from(event.clipboardData.files);
              if (files.length > 0) {
                event.preventDefault();
                void handleFiles(files);
              }
            }}
          />

          {slashOpen ? (
            <div className="popover" role="listbox" aria-label="Composer commands">
              {commands.map((command, index) => (
                <button
                  key={command.id}
                  type="button"
                  role="option"
                  aria-selected={index === slashIndex}
                  className="menu-item"
                  data-highlighted={index === slashIndex ? "" : undefined}
                  onMouseEnter={() => setSlashIndex(index)}
                  onClick={() => {
                    command.run();
                    setSlashOpen(false);
                    setText("");
                  }}
                >
                  {command.label}
                </button>
              ))}
            </div>
          ) : null}

          <div className="composer__bar">
            <div className="composer__tools">
              <button
                type="button"
                className="icon-button"
                aria-label="Attach a file"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
              >
                <Paperclip size={16} />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                aria-label="Choose files to attach"
                tabIndex={-1}
                className="visually-hidden"
                accept="image/png,image/jpeg,image/gif,image/webp,text/plain,text/markdown,text/csv,application/json,audio/mpeg,audio/ogg"
                multiple
                onChange={(event) => {
                  if (event.target.files) void handleFiles(event.target.files);
                  event.target.value = "";
                }}
              />
              {speechSupported ? (
                <button
                  type="button"
                  className="icon-button"
                  aria-label={dictating ? "Stop dictation" : "Dictate a message"}
                  aria-pressed={dictating}
                  onClick={dictation}
                >
                  <Mic size={16} />
                </button>
              ) : null}
              <label className="model-picker" title="Model for this conversation">
                <span className="visually-hidden">Model</span>
                <select
                  value={model ?? ""}
                  onChange={(event) => onModelChange(event.target.value)}
                  style={{ border: 0, background: "none", maxWidth: "12rem" }}
                >
                  {models.length === 0 ? <option value="">No models available</option> : null}
                  {models.map((entry) => (
                    <option key={entry.resource} value={entry.resource}>
                      {entry.label}
                    </option>
                  ))}
                </select>
              </label>
              {supportsThinking ? (
                <button
                  type="button"
                  className="turn__action"
                  aria-pressed={think}
                  onClick={() => onThinkChange(!think)}
                >
                  Think
                </button>
              ) : null}
            </div>

            {streaming ? (
              <button
                type="button"
                className="composer__send composer__send--stop"
                onClick={onStop}
                aria-label="Stop generating"
              >
                <Square size={12} fill="currentColor" />
              </button>
            ) : (
              <button
                type="button"
                className="composer__send"
                onClick={submit}
                disabled={disabled}
                aria-label="Send message"
              >
                <ArrowUp size={16} />
              </button>
            )}
          </div>
        </div>

        <p className="disclaimer" id={`composer-hint-${chatId}`}>
          {providerDown
            ? "The model server is offline. Your message stays in the box until it is back."
            : "ChatUI can make mistakes. Check important info."}
        </p>
      </div>
    </div>
  );
}
