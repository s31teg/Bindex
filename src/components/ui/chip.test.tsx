import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Chip } from "./chip";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("Chip", () => {
  it("low shows LOW with the minimum, on the warn fill", () => {
    const html = render(<Chip kind="low" min={50} />);
    expect(html).toContain("Low · min 50");
    expect(html).toContain("bg-warn-fill");
    expect(html).toContain("text-on-warn-fill");
  });

  it("low without a minimum says just Low", () => {
    expect(render(<Chip kind="low" />)).toContain(">Low<");
  });

  it("out says Out on the danger fill", () => {
    const html = render(<Chip kind="out" />);
    expect(html).toContain(">Out<");
    expect(html).toContain("bg-danger-fill");
  });

  it("counted and printed are both neutral with a check icon and their word", () => {
    for (const kind of ["counted", "printed"] as const) {
      const html = render(<Chip kind={kind} />);
      expect(html).toContain("bg-surface-2");
      expect(html).not.toContain("bg-inverse");
      expect(html).toContain("<svg");
      expect(html).toContain(kind === "counted" ? "Counted" : "Printed");
    }
  });

  it("location carries the canonical code, range included", () => {
    const html = render(<Chip kind="location">03 / A3-C4</Chip>);
    expect(html).toContain("03 / A3-C4");
    expect(html).toContain("bg-surface-2");
  });

  it.each([
    ["photo", "from photo"],
    ["store", "from store"],
    ["edited", "edited"],
  ] as const)("source %s reads %s", (source, text) => {
    expect(render(<Chip kind="source" source={source} />)).toContain(
      `>${text}<`,
    );
  });

  it("is 24 px tall, a static span, never a button", () => {
    const html = render(<Chip kind="out" />);
    expect(html).toMatch(/^<span /);
    expect(html).toContain("h-6");
    expect(html).not.toContain("<button");
  });

  it("every chip carries words, not only colour", () => {
    const chips = [
      <Chip key="a" kind="low" min={5} />,
      <Chip key="b" kind="out" />,
      <Chip key="c" kind="counted" />,
      <Chip key="d" kind="printed" />,
    ];
    for (const chip of chips) {
      const text = render(chip)
        .replace(/<[^>]+>/g, "")
        .trim();
      expect(text.length).toBeGreaterThan(2);
    }
  });
});
