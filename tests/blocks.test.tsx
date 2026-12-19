import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { parseBlocks, previewDocument, MAX_BLOCKS } from "@shared/blocks";
import { BlocksView, PreviewCard } from "~/components/Blocks";
import { Markdown } from "~/components/Markdown";

const validPayload = JSON.stringify({
  blocks: [
    { kind: "card", title: "Timing", body: "Potatoes in at 12:40.", footer: "One oven" },
    {
      kind: "steps",
      items: [
        { label: "Potatoes", status: "done" },
        { label: "Chicken", status: "doing", detail: "Baste at 13:30" },
        { label: "Puddings" },
      ],
    },
    {
      kind: "tabs",
      tabs: [
        { label: "Oven", content: "200 °C" },
        { label: "Hob", content: "Carrots and greens" },
      ],
    },
    {
      kind: "quiz",
      question: "How long does the bird rest?",
      options: ["5 minutes", "15 minutes", "30 minutes"],
      answerIndex: 1,
      explanation: "Rest for 15 minutes.",
    },
    {
      kind: "chart",
      title: "Oven time",
      unit: "min",
      series: [
        { label: "Potatoes", value: 60 },
        { label: "Chicken", value: 90 },
      ],
    },
  ],
});

describe("block parsing", () => {
  it("accepts every block kind", () => {
    const result = parseBlocks(validPayload);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.blocks.map((block) => block.kind)).toEqual([
      "card",
      "steps",
      "tabs",
      "quiz",
      "chart",
    ]);
  });

  it("BLK-04: rejects invalid JSON instead of rendering something partial", () => {
    const result = parseBlocks('{"blocks": [{"kind": "card"');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toContain("not valid JSON");
  });

  it("BLK-04: rejects unknown fields, kinds and oversized values", () => {
    expect(
      parseBlocks(JSON.stringify({ blocks: [{ kind: "card", title: "t", body: "b", url: "x" }] }))
        .ok,
    ).toBe(false);
    expect(
      parseBlocks(JSON.stringify({ blocks: [{ kind: "iframe", src: "https://evil.example" }] })).ok,
    ).toBe(false);
    expect(
      parseBlocks(JSON.stringify({ blocks: [{ kind: "card", title: "x".repeat(500), body: "b" }] }))
        .ok,
    ).toBe(false);
    expect(
      parseBlocks(
        JSON.stringify({
          blocks: [
            {
              kind: "chart",
              title: "t",
              series: [{ label: "a", value: Number.POSITIVE_INFINITY }],
            },
          ],
        }),
      ).ok,
    ).toBe(false);
    const tooMany = Array.from({ length: MAX_BLOCKS + 1 }, () => ({
      kind: "card",
      title: "t",
      body: "b",
    }));
    expect(parseBlocks(JSON.stringify({ blocks: tooMany })).ok).toBe(false);
  });

  it("rejects a quiz whose answer points at a missing option", () => {
    const result = parseBlocks(
      JSON.stringify({
        blocks: [{ kind: "quiz", question: "q", options: ["a", "b"], answerIndex: 4 }],
      }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toContain("answerIndex");
  });
});

describe("block rendering", () => {
  it("BLK-01: produces no script, no event handler and no javascript: URL", () => {
    const hostile = JSON.stringify({
      blocks: [
        { kind: "card", title: "<script>alert(1)</script>", body: "javascript:alert(1)" },
        {
          kind: "tabs",
          tabs: [
            { label: "<img onerror=x>", content: "b" },
            { label: "c", content: "d" },
          ],
        },
      ],
    });
    const parsed = parseBlocks(hostile);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const html = renderToStaticMarkup(<BlocksView blocks={parsed.blocks} />);
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(html).not.toContain('href="javascript:');
    expect(html).toContain("&lt;img");
  });

  it("falls back to source when a chatui block cannot be parsed", () => {
    const html = renderToStaticMarkup(<Markdown>{"```chatui\n{ not json }\n```"}</Markdown>);
    expect(html).toContain("could not be rendered");
    expect(html).toContain("not valid JSON");
  });

  it("renders a valid chatui block inside a reply", () => {
    const html = renderToStaticMarkup(
      <Markdown>{"```chatui\n" + validPayload + "\n```"}</Markdown>,
    );
    expect(html).toContain("block-card");
    expect(html).toContain("block-chart");
  });

  it("BLK-02: offers a preview behind an explicit action, not auto-run", () => {
    const html = renderToStaticMarkup(<PreviewCard markup="<b>hi</b>" language="html" />);
    expect(html).toContain("Load preview");
    expect(html).not.toContain("<iframe");
    expect(html).toContain("no network");
  });
});

describe("preview documents", () => {
  it("BLK-03: caps the document before any user markup", () => {
    const doc = previewDocument("<b>hi</b>", "html");
    const cspIndex = doc.indexOf("Content-Security-Policy");
    const markupIndex = doc.indexOf("<b>hi</b>");
    expect(cspIndex).toBeGreaterThan(-1);
    expect(cspIndex).toBeLessThan(markupIndex);
    expect(doc).toContain("default-src 'none'");
  });

  it("wraps svg markup in a centred document", () => {
    const doc = previewDocument("<svg viewBox='0 0 10 10'></svg>", "svg");
    expect(doc).toContain("<svg");
    expect(doc).toContain("grid");
  });
});
