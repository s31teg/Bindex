import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StockGlyph } from "./stock-glyph";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("StockGlyph", () => {
  it.each([
    ["ok", "In stock"],
    ["low", "Low stock"],
    ["out", "Out of stock"],
  ] as const)("%s has the text alternative %s", (state, text) => {
    const html = render(<StockGlyph state={state} />);
    expect(html).toContain('role="img"');
    expect(html).toContain(`aria-label="${text}"`);
  });

  it("draws a solid green module when in stock", () => {
    const html = render(<StockGlyph state="ok" />);
    expect(html).toContain("fill-ok-glyph");
    expect(html).not.toContain("evenodd");
  });

  it("draws an outlined module when low", () => {
    const html = render(<StockGlyph state="low" />);
    expect(html).toContain('fill-rule="evenodd"');
    expect(html).not.toContain("fill-ok-glyph");
  });

  it("draws the empty bin in the danger text colour when out", () => {
    const html = render(<StockGlyph state="out" />);
    expect(html).toContain("fill-danger-text");
    expect(html).not.toContain("<rect");
    expect(html).not.toContain("evenodd");
  });

  it("lands on whole pixels at 20 and 24 px", () => {
    const small = render(<StockGlyph state="low" size={20} />);
    expect(small).toContain('width="20"');
    expect(small).toContain('viewBox="-30 -30 300 300"');
    // 1 px outline = 15 units at 15 units per px
    expect(small).toContain("M105 105V135H135V105Z");
    const large = render(<StockGlyph state="low" size={24} />);
    expect(large).toContain('width="24"');
    expect(large).toContain('viewBox="0 0 240 240"');
    // 1 px outline = 10 units at 30 units per 3 px
    expect(large).toContain("M100 100V140H140V100Z");
  });

  it("can override the label and recolour to the current colour", () => {
    const html = render(
      <StockGlyph state="ok" label="B2, 8 left" tone="current" />,
    );
    expect(html).toContain('aria-label="B2, 8 left"');
    expect(html).toContain("fill-current");
    expect(html).not.toContain("fill-ok-glyph");
  });
});
