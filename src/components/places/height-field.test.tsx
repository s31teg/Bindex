import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HeightField } from "./height-field";

const render = (value: number | null, label = "Height of the new bin") =>
  renderToStaticMarkup(
    <HeightField label={label} value={value} onChange={() => {}} />,
  );

describe("the height field", () => {
  it("is a native select with the label above it", () => {
    const html = render(6, "Height of Bin 4");
    expect(html).toContain("<select");
    expect(html).toMatch(/<label[^>]*>Height of Bin 4<\/label>/);
  });

  it("lists Not recorded first, then 1U to 30U with the stacking lip", () => {
    const html = render(null);
    const options = [...html.matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map(
      (m) => m[1],
    );
    expect(options).toHaveLength(31);
    expect(options[0]).toBe("Not recorded");
    expect(options[1]).toBe("1U · 7 mm, 11 with lip");
    expect(options[6]).toBe("6U · 42 mm, 46 with lip");
    expect(options[30]).toBe("30U · 210 mm, 214 with lip");
  });

  it("selects the height it is given, and Not recorded for none", () => {
    expect(render(6)).toMatch(/<option value="6" selected="">6U/);
    expect(render(null)).toMatch(/<option value="" selected="">Not recorded/);
  });

  it("is a 48 px control with the project's input text", () => {
    expect(render(null)).toMatch(/class="[^"]*h-12[^"]*"/);
    expect(render(null)).toContain("type-body");
  });
});
