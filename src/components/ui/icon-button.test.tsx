import { Plus } from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { IconButton } from "./icon-button";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("IconButton", () => {
  it("is a 44 x 44 button named by its label, with a decorative icon", () => {
    const html = render(<IconButton icon={Plus} label="Add part" />);
    expect(html).toMatch(/^<button type="button"/);
    expect(html).toContain('aria-label="Add part"');
    expect(html).toContain("size-11");
    expect(html).toContain('aria-hidden="true"');
  });

  it("renders as a named link when given an href", () => {
    const html = render(<IconButton icon={Plus} label="Back" href="/x" />);
    expect(html).toMatch(/^<a /);
    expect(html).toContain('aria-label="Back"');
  });

  it("requires a label at the type level", () => {
    // @ts-expect-error label is required
    render(<IconButton icon={Plus} />);
  });
});
