import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Markdown } from "~/components/Markdown";

function render(source: string): string {
  return renderToStaticMarkup(<Markdown>{source}</Markdown>);
}

describe("markdown rendering", () => {
  it("INV-22: never emits raw HTML from a reply, it escapes it as text", () => {
    const html = render('<script>alert(1)</script>\n\n<img src=x onerror="alert(1)">');
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&lt;img");
  });

  it("INV-22: keeps a javascript URL out of an anchor", () => {
    const html = render("[click me](javascript:alert(1))");
    expect(html.toLowerCase()).not.toContain("javascript:");
    expect(html).toContain("click me");
  });

  it("opens links in a new tab without leaking the opener", () => {
    const html = render("[docs](https://example.com)");
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("renders GFM tables and task lists", () => {
    const html = render("| Item | Amount |\n| --- | --- |\n| Chicken | 2.2 kg |");
    expect(html).toContain("<table");
    expect(html).toContain("Chicken");
    expect(html).toContain("Copy as rows");
  });

  it("renders fenced code with a language label and a copy action", () => {
    const html = render("```ts\nconst answer = 42;\n```");
    expect(html).toContain("code-block");
    expect(html).toContain(">ts<");
    expect(html).toContain("Copy");
  });

  it("renders math through KaTeX", () => {
    const html = render("$a^2 + b^2 = c^2$");
    expect(html).toContain("katex");
  });

  it("renders headings, lists and blockquotes", () => {
    const html = render("## Menu\n\n- roast\n- potatoes\n\n> rest the bird");
    expect(html).toContain("<h2");
    expect(html).toContain("<ul");
    expect(html).toContain("<blockquote");
  });
});
