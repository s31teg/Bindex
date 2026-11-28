import { Printer } from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Button } from "./button";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("Button", () => {
  it("renders a real button of type button by default", () => {
    const html = render(<Button>Cancel</Button>);
    expect(html).toMatch(/^<button type="button"/);
    expect(html).toContain(">Cancel</button>");
  });

  it("passes type=submit through", () => {
    expect(render(<Button type="submit">Save</Button>)).toContain(
      'type="submit"',
    );
  });

  it("is 44 px by default and 52 px at size lg", () => {
    expect(render(<Button>Skip</Button>)).toContain("h-11");
    expect(render(<Button size="lg">Skip</Button>)).toContain("h-13");
  });

  it.each([
    ["primary", "bg-accent", "text-on-accent"],
    ["secondary", "border-wall", "text-ink"],
    ["ghost", "bg-transparent", "text-ink"],
    ["danger", "bg-danger-fill", "text-on-danger-fill"],
    ["danger-ghost", "bg-transparent", "text-danger-text"],
  ] as const)("%s variant uses its tokens", (variant, bg, fg) => {
    const html = render(<Button variant={variant}>Go</Button>);
    expect(html).toContain(bg);
    expect(html).toContain(fg);
  });

  it("renders as a link (an <a>) when given an href", () => {
    const html = render(<Button href="/inventory">Open item</Button>);
    expect(html).toMatch(/^<a /);
    expect(html).toContain('href="/inventory"');
    expect(html).not.toContain("<button");
  });

  it("renders an external href as a plain anchor", () => {
    const html = render(
      <Button href="https://example.com/p" target="_blank" rel="noreferrer">
        Open store page
      </Button>,
    );
    expect(html).toMatch(/^<a href="https:\/\/example.com\/p"/);
  });

  it("sets disabled on a disabled button", () => {
    const html = render(<Button disabled>Save</Button>);
    expect(html).toContain("disabled");
    expect(html).toContain("disabled:bg-surface-2");
  });

  it("a disabled link has no href and says it is disabled", () => {
    const html = render(
      <Button href="/x" disabled>
        Next
      </Button>,
    );
    expect(html).not.toContain("href=");
    expect(html).toContain('aria-disabled="true"');
  });

  it("busy disables, sets aria-busy and shows the progress word", () => {
    const html = render(
      <Button variant="primary" busy busyLabel="Printing…">
        Print label
      </Button>,
    );
    expect(html).toContain("disabled");
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Printing…");
    expect(html).not.toContain("Print label");
  });

  it("draws the leading icon decoratively at 20 px", () => {
    const html = render(<Button icon={Printer}>Print label</Button>);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('width="20"');
    expect(html).toContain("Print label");
  });
});
