import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { partLabel } from "@/lib/labels/data";
import { fitLabel } from "@/lib/labels/fit";
import { LARGE_TEMPLATES } from "@/lib/labels/large";
import { buildLabelUrl } from "@/lib/labels/qr";
import {
  DEFAULT_GLYPH_WIDTH_RATIO,
  DEFAULT_PRINTER_GLYPH_WIDTH_RATIO,
  PART_TEMPLATE,
} from "@/lib/labels/templates";
import { LabelPreview, labelSizeMm } from "./label-preview";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

const data = fitLabel({
  template: PART_TEMPLATE,
  text: partLabel({
    spec: "M3×5×4",
    name: "Heat-set insert",
    material: "Brass",
  }),
  qrPayload: buildLabelUrl("https://bindex.example.com", "7K2Q9X"),
});

function decode(html: string): string {
  const match = /src="data:image\/svg\+xml;charset=utf-8,([^"]+)"/.exec(html);
  return decodeURIComponent(
    (match?.[1] ?? "").replace(/&#x27;/g, "'").replace(/&amp;/g, "&"),
  );
}

describe("LabelPreview", () => {
  it("shows renderLabelSvg's drawing in a 280 x 120 image", () => {
    const html = render(<LabelPreview template={PART_TEMPLATE} data={data} />);
    expect(html).toContain('width="280"');
    expect(html).toContain('height="120"');
    const svg = decode(html);
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain('viewBox="0 0 280 120"');
    expect(svg).toContain(">M3x5x4</text>");
    expect(svg).toContain("HEAT-SET INSERT");
  });

  it("gives the printed lines as alt text", () => {
    const html = render(<LabelPreview template={PART_TEMPLATE} data={data} />);
    expect(html).toMatch(/alt="Label: M3x5x4, HEAT-SET INSERT, BRASS"/);
  });

  it("captions the true size and the copies", () => {
    expect(
      render(<LabelPreview template={PART_TEMPLATE} data={data} copies={1} />),
    ).toContain("35 × 15 mm · 1 copy");
    expect(
      render(<LabelPreview template={PART_TEMPLATE} data={data} copies={3} />),
    ).toContain("35 × 15 mm · 3 copies");
    expect(labelSizeMm(PART_TEMPLATE, 8)).toEqual({ width: 35, height: 15 });
  });

  it("50 × 40 mm · 1 copy caption and 400 × 320 image", () => {
    const largeData = {
      tier: "B" as const,
      lines: ["HEAT-SET INSERT", "M3x5x4", "BRASS", "", "", "7K2Q9X"],
      truncated: [false, false, false, false, false, false],
      qrPayload: "HTTPS://BINDEX.EXAMPLE.COM/I/7K2Q9X",
    };
    const html = render(
      <LabelPreview
        template={LARGE_TEMPLATES.part}
        data={largeData}
        size="50x40"
        copies={1}
      />,
    );
    expect(html).toContain("50 × 40 mm · 1 copy");
    expect(html).toContain('width="400"');
    expect(html).toContain('height="320"');
    expect(decode(html)).toContain('viewBox="0 0 400 320"');
    // At 300 dpi the caption still names the label's size, not its dot count.
    expect(
      render(
        <LabelPreview
          template={LARGE_TEMPLATES.part}
          data={largeData}
          size="50x40"
          dpmm={12}
          copies={2}
        />,
      ),
    ).toContain("50 × 40 mm · 2 copies");
  });

  it("can replace the caption while printing", () => {
    expect(
      render(
        <LabelPreview
          template={PART_TEMPLATE}
          data={data}
          caption="Sending to ZD420-203dpi…"
        />,
      ),
    ).toContain("Sending to ZD420-203dpi…");
  });

  it("frames the label with a 1 px line border and radius 10, label-paper (always white)", () => {
    const html = render(<LabelPreview template={PART_TEMPLATE} data={data} />);
    expect(html).toContain("border-line");
    expect(html).toContain("rounded-lg");
    expect(html).toContain("bg-label-paper");
  });

  it("draws no location bar and no quantity for a loose part", () => {
    const svg = decode(
      render(<LabelPreview template={PART_TEMPLATE} data={data} />),
    );
    expect(svg).not.toContain("PCS");
    expect(svg).not.toContain("BOX 01");
  });

  it("draws text at the glyph width ratio it is given, not the 0.6 default", () => {
    const lengths = (html: string) =>
      [...decode(html).matchAll(/textLength="(\d+)"/g)].map((m) =>
        Number(m[1]),
      );
    const wide = lengths(
      render(<LabelPreview template={PART_TEMPLATE} data={data} />),
    );
    const narrow = lengths(
      render(
        <LabelPreview
          template={PART_TEMPLATE}
          data={data}
          glyphWidthRatio={DEFAULT_PRINTER_GLYPH_WIDTH_RATIO}
        />,
      ),
    );
    expect(wide.length).toBeGreaterThan(0);
    expect(narrow).toHaveLength(wide.length);
    narrow.forEach((length, i) => {
      expect(length).toBeLessThan(wide[i] ?? 0);
      expect(length / (wide[i] ?? 1)).toBeCloseTo(
        DEFAULT_PRINTER_GLYPH_WIDTH_RATIO / DEFAULT_GLYPH_WIDTH_RATIO,
        1,
      );
    });
  });
});
