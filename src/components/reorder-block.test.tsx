import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReorderBlock } from "./reorder-block";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

const base = {
  supplier: "Bambu Lab",
  productName: "Round Threaded Brass Heat-Insert Nut",
  code: "AB012",
  packSize: 20,
  minimum: 20,
  storeUrl: "https://store.example.com/products/heat-insert",
} as const;

describe("ReorderBlock", () => {
  it("lists supplier, product, code, pack size and minimum", () => {
    const html = render(<ReorderBlock {...base} />);
    for (const text of [
      "Reorder",
      "Bambu Lab",
      "Round Threaded Brass Heat-Insert Nut",
      "AB012",
      "Pack of 20",
      "Minimum",
    ]) {
      expect(html).toContain(text);
    }
  });

  it("opens the store page as an external link that cannot reach the opener", () => {
    const html = render(<ReorderBlock {...base} />);
    expect(html).toMatch(/<a [^>]*href="https:\/\/store\.example\.com\/[^"]*"/);
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain("Open store page");
    expect(html).toContain("h-11");
  });

  it("is a secondary button unless it is the primary", () => {
    expect(render(<ReorderBlock {...base} />)).toContain(
      "border-wall bg-surface",
    );
    expect(render(<ReorderBlock {...base} primary />)).toContain("bg-accent");
  });

  it("refuses a link that is not http or https", () => {
    const html = render(
      <ReorderBlock
        {...base}
        storeUrl="javascript:alert(1)"
        addLinkHref="/inventory/7K2Q9X/edit"
      />,
    );
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("Open store page");
    expect(html).toContain("Add store link");
  });

  it("without a link or an add-link target shows no button", () => {
    const html = render(<ReorderBlock {...base} storeUrl={null} />);
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("<button");
  });
});
