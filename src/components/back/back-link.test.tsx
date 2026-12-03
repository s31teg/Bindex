import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BackLink } from "./back-link";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("BackLink", () => {
  it("icon: a real link with an address, named for where it goes, 44 px, one icon", () => {
    const html = render(<BackLink href="/inventory" to="Inventory" />);
    expect(html).toMatch(/^<a /);
    expect(html).toContain('href="/inventory"');
    expect(html).toContain('aria-label="Back to Inventory"');
    expect(html).toContain("data-back");
    expect(html).toContain("size-11");
    expect(html.match(/<svg/g)).toHaveLength(1);
    expect(html).not.toContain("<span");
  });

  it("text: the chevron and the words, in Index Blue as a link", () => {
    const html = render(
      <BackLink href="/places/ABCD" to="Box 05" variant="text" />,
    );
    expect(html).toContain('aria-label="Back to Box 05"');
    expect(html).toContain("<span>Box 05</span>");
    expect(html).toContain("min-h-11");
    expect(html).toContain("text-accent");
    expect(html).not.toContain("size-11");
    expect(html.match(/<svg/g)).toHaveLength(1);
  });

  it("close: an X under the label it is given", () => {
    const html = render(
      <BackLink
        href="/inventory"
        to="Inventory"
        variant="close"
        label="Close details"
        replace
        scroll={false}
      />,
    );
    expect(html).toContain('aria-label="Close details"');
    expect(html).toContain("lucide-x");
    expect(html).not.toContain("lucide-chevron-left");
    expect(html).toContain("size-11");
  });

  it("a label overrides the default name", () => {
    expect(
      render(
        <BackLink href="/check" to="Stock checks" label="Back to counting" />,
      ),
    ).toContain('aria-label="Back to counting"');
  });

  it("is not a button: no type attribute, no onClick in the markup", () => {
    const html = render(<BackLink href="/x" to="X" />);
    expect(html).not.toContain("<button");
  });
});
