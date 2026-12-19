import { useState } from "react";
import { BarChart3, CheckCircle2, Circle, CircleDot, Eye } from "lucide-react";
import type { Block } from "@shared/blocks";
import { previewDocument } from "@shared/blocks";

function CardView({ block }: { block: Extract<Block, { kind: "card" }> }) {
  return (
    <div className="block-card">
      <h4 className="block-card__title">{block.title}</h4>
      <p className="block-card__body">{block.body}</p>
      {block.footer ? <p className="block-card__footer">{block.footer}</p> : null}
    </div>
  );
}

function StepsView({ block }: { block: Extract<Block, { kind: "steps" }> }) {
  return (
    <ol className="block-steps">
      {block.items.map((item, index) => (
        <li key={`${item.label}-${index}`} className="block-steps__item" data-status={item.status}>
          <span className="block-steps__icon" aria-hidden="true">
            {item.status === "done" ? (
              <CheckCircle2 size={14} />
            ) : item.status === "doing" ? (
              <CircleDot size={14} />
            ) : (
              <Circle size={14} />
            )}
          </span>
          <span>
            <span className="block-steps__label">{item.label}</span>
            {item.detail ? <span className="block-steps__detail">{item.detail}</span> : null}
          </span>
          <span className="visually-hidden">
            {item.status === "done" ? "done" : item.status === "doing" ? "in progress" : "to do"}
          </span>
        </li>
      ))}
    </ol>
  );
}

function TabsView({ block }: { block: Extract<Block, { kind: "tabs" }> }) {
  const [active, setActive] = useState(0);
  const current = block.tabs[active] ?? block.tabs[0];
  return (
    <div className="block-tabs">
      <div className="block-tabs__list" role="tablist" aria-label="Reply sections">
        {block.tabs.map((tab, index) => (
          <button
            key={`${tab.label}-${index}`}
            type="button"
            role="tab"
            aria-selected={index === active}
            className="block-tabs__tab"
            onClick={() => setActive(index)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div className="block-tabs__panel" role="tabpanel">
        {current?.content}
      </div>
    </div>
  );
}

function QuizView({ block }: { block: Extract<Block, { kind: "quiz" }> }) {
  const [chosen, setChosen] = useState<number | null>(null);
  const answered = chosen !== null;
  return (
    <div className="block-quiz">
      <p className="block-quiz__question">{block.question}</p>
      <div className="block-quiz__options">
        {block.options.map((option, index) => (
          <button
            key={`${option}-${index}`}
            type="button"
            className="block-quiz__option"
            data-state={
              answered
                ? index === block.answerIndex
                  ? "correct"
                  : chosen === index
                    ? "wrong"
                    : "idle"
                : "idle"
            }
            onClick={() => setChosen(index)}
            disabled={answered}
          >
            {option}
          </button>
        ))}
      </div>
      {answered ? (
        <p className="block-quiz__result" role="status">
          {chosen === block.answerIndex ? "Correct." : "Not quite."}
          {block.explanation ? ` ${block.explanation}` : ""}
        </p>
      ) : null}
    </div>
  );
}

function ChartView({ block }: { block: Extract<Block, { kind: "chart" }> }) {
  const max = Math.max(...block.series.map((point) => Math.abs(point.value)), 1);
  return (
    <div className="block-chart">
      <p className="block-chart__title">
        <BarChart3 size={14} aria-hidden="true" /> {block.title}
      </p>
      <ul className="block-chart__series">
        {block.series.map((point, index) => (
          <li key={`${point.label}-${index}`} className="block-chart__row">
            <span className="block-chart__label">{point.label}</span>
            <span className="block-chart__track">
              <span
                className="block-chart__bar"
                style={{ width: `${Math.round((Math.abs(point.value) / max) * 100)}%` }}
              />
            </span>
            <span className="block-chart__value">
              {point.value}
              {block.unit ? ` ${block.unit}` : ""}
            </span>
          </li>
        ))}
      </ul>
      <table className="visually-hidden">
        <caption>{block.title}</caption>
        <tbody>
          {block.series.map((point, index) => (
            <tr key={`sr-${point.label}-${index}`}>
              <th scope="row">{point.label}</th>
              <td>
                {point.value}
                {block.unit ? ` ${block.unit}` : ""}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function BlocksView({ blocks }: { blocks: Block[] }) {
  return (
    <div className="blocks">
      {blocks.map((block, index) => {
        switch (block.kind) {
          case "card":
            return <CardView key={index} block={block} />;
          case "steps":
            return <StepsView key={index} block={block} />;
          case "tabs":
            return <TabsView key={index} block={block} />;
          case "quiz":
            return <QuizView key={index} block={block} />;
          case "chart":
            return <ChartView key={index} block={block} />;
          default:
            return null;
        }
      })}
    </div>
  );
}

export function PreviewCard({ markup, language }: { markup: string; language: string }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <figure className="block-preview">
      <figcaption className="block-preview__head">
        <span className="block-preview__label">Preview · {language.toUpperCase()}</span>
        {loaded ? null : (
          <button type="button" className="turn__action" onClick={() => setLoaded(true)}>
            <Eye size={13} /> Load preview
          </button>
        )}
      </figcaption>
      {loaded ? (
        <iframe
          className="block-preview__frame"
          title="Sandboxed preview"
          sandbox=""
          referrerPolicy="no-referrer"
          srcDoc={previewDocument(markup, language)}
        />
      ) : (
        <p className="block-preview__hint">
          Runs in an isolated frame with no network, no cookies and no access to this page.
        </p>
      )}
    </figure>
  );
}
