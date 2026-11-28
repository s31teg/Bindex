import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Qty } from "./qty";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("Qty", () => {
  it("renders the number in the quantity role at md", () => {
    const html = render(<Qty value={46} />);
    expect(html).toContain(">46<");
    expect(html).toContain("type-qty");
    expect(html).not.toContain("type-qty-sm");
  });

  it.each([
    ["sm", "type-qty-sm"],
    ["md", "type-qty"],
    ["xl", "type-qty-xl"],
  ] as const)("size %s uses %s", (size, cls) => {
    expect(render(<Qty value={1} size={size} />)).toContain(cls);
  });

  it("shows the unit after the number in the body face", () => {
    const html = render(<Qty value={132} unit="pcs" size="xl" />);
    expect(html).toMatch(/>132<\/span><span[^>]*>pcs</);
  });

  it("can reserve a fixed number of characters", () => {
    const html = render(<Qty value={8} minChars={3} />);
    expect(html).toContain("min-width:3ch");
  });

  it("is never coloured by state: ink only", () => {
    const html = render(<Qty value={0} />);
    expect(html).toContain("text-ink");
    expect(html).not.toContain("danger");
  });
});
