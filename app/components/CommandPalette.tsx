import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import * as Dialog from "@radix-ui/react-dialog";
import { api } from "~/lib/api";
import type { SearchResultDto } from "~/lib/dto";

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function highlight(text: string, term: string) {
  if (term.length < 2) return text;
  const index = text.toLowerCase().indexOf(term.toLowerCase());
  if (index === -1) return text;
  return (
    <>
      {text.slice(0, index)}
      <mark>{text.slice(index, index + term.length)}</mark>
      {text.slice(index + term.length)}
    </>
  );
}

export function CommandPalette({ open, onOpenChange }: CommandPaletteProps) {
  const [term, setTerm] = useState("");
  const [results, setResults] = useState<SearchResultDto[]>([]);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      setTerm("");
      setResults([]);
      setIndex(0);
    }
  }, [open]);

  useEffect(() => {
    if (term.trim().length < 2) {
      setResults([]);
      return;
    }
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const data = await api<{ results: SearchResultDto[] }>(
          `/api/search?q=${encodeURIComponent(term.trim())}`,
        );
        setResults(data.results);
        setIndex(0);
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [term]);

  const choose = (result: SearchResultDto) => {
    navigate(`/chat/${result.id}`);
    onOpenChange(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content
          className="palette"
          aria-label="Search conversations"
          onKeyDown={(event) => {
            if (results.length === 0) return;
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setIndex((value) => (value + 1) % results.length);
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setIndex((value) => (value - 1 + results.length) % results.length);
            } else if (event.key === "Enter") {
              event.preventDefault();
              const result = results[index];
              if (result) choose(result);
            }
          }}
        >
          <Dialog.Title className="visually-hidden">Search conversations</Dialog.Title>
          <input
            className="palette__input"
            placeholder="Search chats and messages"
            value={term}
            autoFocus
            onChange={(event) => setTerm(event.target.value)}
          />
          <div className="palette__list" ref={listRef}>
            {results.length === 0 ? (
              <p className="palette__empty">
                {term.trim().length < 2
                  ? "Type at least two characters to search."
                  : loading
                    ? "Searching…"
                    : "No matches yet."}
              </p>
            ) : (
              results.map((result, position) => (
                <button
                  key={result.id}
                  type="button"
                  className="palette__item"
                  data-active={position === index ? "true" : "false"}
                  onMouseEnter={() => setIndex(position)}
                  onClick={() => choose(result)}
                >
                  <span>{highlight(result.title, term)}</span>
                  {result.snippet.length > 0 ? (
                    <span className="palette__snippet">{highlight(result.snippet, term)}</span>
                  ) : null}
                </button>
              ))
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
