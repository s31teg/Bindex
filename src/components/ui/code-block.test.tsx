import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CodeBlock } from "./code-block";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("CodeBlock", () => {
  const code =
    "claude mcp add --transport http bindex \\\n  http://bindex.example.com/mcp";

  it("renders a scrollable, non-wrapping pre with the code", () => {
    const html = render(
      <CodeBlock code={code} title="Claude Code · terminal" />,
    );
    expect(html).toContain("<pre");
    expect(html).toContain("<code>");
    expect(html).toContain("whitespace-pre");
    expect(html).toContain("overflow-auto");
    expect(html).toContain("claude mcp add");
    expect(html).toContain("Claude Code · terminal");
  });

  it("wraps a long command so all of it is on screen, and copies it unchanged", () => {
    const command =
      'claude mcp add --transport http bindex https://bindex.example.com/mcp --header "Authorization: Bearer <token>"';
    const html = render(<CodeBlock code={command} wrap />);
    expect(html).toContain("whitespace-pre-wrap");
    expect(html).toContain("[overflow-wrap:anywhere]");
    expect(html).not.toContain("overflow-auto");
    // Nothing scrolls, so nothing needs a tab stop; the Copy button is still there.
    expect(html).not.toContain('tabindex="0"');
    expect(html).toContain("Copy</button>");
    // The text is the command itself, with no breaks added.
    expect(html).toContain("Authorization: Bearer &lt;token&gt;&quot;");
  });

  it("makes the scroll region keyboard reachable", () => {
    expect(render(<CodeBlock code="x" />)).toContain('tabindex="0"');
  });

  it("has a 44 px Copy button", () => {
    const html = render(<CodeBlock code="x" />);
    expect(html).toMatch(
      /<button type="button"[^>]*h-11[^>]*>.*Copy<\/button>/,
    );
  });

  it("can give the copy button a more specific accessible name", () => {
    expect(
      render(<CodeBlock code="x" copyLabel="Copy connection snippet" />),
    ).toContain('aria-label="Copy connection snippet"');
  });

  it("has a live region for the copied announcement", () => {
    expect(render(<CodeBlock code="x" />)).toContain("<output");
  });
});
