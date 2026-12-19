import { useRef } from "react";
import ReactMarkdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { isValidElement, type ReactNode } from "react";
import { isPreviewLanguage, parseBlocks } from "@shared/blocks";
import { BlocksView, PreviewCard } from "~/components/Blocks";

interface CodeElementProps {
  className?: string;
  children?: ReactNode;
}

function textOf(node: ReactNode): string {
  if (typeof node === "string") return node;
  if (typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

function languageOf(className: string | undefined): string {
  if (!className) return "text";
  const match = /language-([a-z0-9+#-]+)/i.exec(className);
  return match?.[1] ?? "text";
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const [copied, setCopied] = useState(false);
  const child = Array.isArray(children) ? children[0] : children;
  const props = isValidElement<CodeElementProps>(child) ? child.props : undefined;
  const language = languageOf(props?.className);
  const source = textOf(props?.children ?? children).replace(/\n$/, "");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(source);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  if (language === "chatui") {
    const result = parseBlocks(source);
    if (result.ok) return <BlocksView blocks={result.blocks} />;
    return (
      <div>
        <div className="code-block">
          <div className="code-block__head">
            <span className="code-block__lang">chatui</span>
          </div>
          <pre>
            <code>{source}</code>
          </pre>
        </div>
        <p className="block-error">
          This block could not be rendered ({result.reason}), so the source is shown instead.
        </p>
      </div>
    );
  }

  if (isPreviewLanguage(language)) {
    return <PreviewCard markup={source} language={language} />;
  }

  return (
    <div className="code-block">
      <div className="code-block__head">
        <span className="code-block__lang">{language}</span>
        <button type="button" className="turn__action" onClick={() => void copy()}>
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre>
        <code className={props?.className}>{props?.children ?? children}</code>
      </pre>
    </div>
  );
}

function TableBlock({ children }: { children?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);

  const copyRows = async () => {
    const table = ref.current?.querySelector("table");
    if (!table) return;
    const rows = Array.from(table.querySelectorAll("tr")).map((row) =>
      Array.from(row.querySelectorAll("th,td"))
        .map((cell) => (cell.textContent ?? "").trim().replace(/\s+/g, " "))
        .join("\t"),
    );
    try {
      await navigator.clipboard.writeText(rows.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="table-wrap" ref={ref}>
      <div className="table-wrap__head">
        <button type="button" className="turn__action" onClick={() => void copyRows()}>
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? "Copied rows" : "Copy as rows"}
        </button>
      </div>
      <div className="table-scroll">
        <table>{children}</table>
      </div>
    </div>
  );
}

export function Markdown({ children }: { children: string }) {
  return (
    <div className="prose">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex, [rehypeHighlight, { detect: false, ignoreMissing: true }]]}
        components={{
          pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
          table: ({ children }) => <TableBlock>{children}</TableBlock>,
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
