import { describe, expect, it } from "vitest";
import { readBarcodes } from "zxing-wasm/reader";
import { partLabel, placeLabel, toolLabel } from "./data";
import { fitLabel } from "./fit";
import { fitLargeLabel, LARGE_TEMPLATES, largePart } from "./large";
import { buildLabelUrl, qrMatrix } from "./qr";
import { renderLabelSvg, textBaselineY } from "./svg";
import { parseSvg, pathRects } from "./svg-parse";
import {
  layoutFor,
  PART_TEMPLATE,
  PLACE_TEMPLATE,
  TOOL_TEMPLATE,
} from "./templates";

const payload = buildLabelUrl("https://bindex.example.com", "7K3M9Q");
const part = fitLabel({
  template: PART_TEMPLATE,
  text: partLabel({
    spec: "M3×5×4",
    name: "Heat-set insert",
    material: "Brass",
  }),
  qrPayload: payload,
});

describe("renderLabelSvg", () => {
  const svg = renderLabelSvg(PART_TEMPLATE, part, { dpmm: 8 });
  const parsed = parseSvg(svg);

  it("has a viewBox in dots and no physical size", () => {
    expect(parsed.viewBox).toBe("0 0 280 120");
    expect(svg).not.toMatch(/\swidth="\d+mm"/);
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(
      true,
    );
  });

  it("draws the QR modules as a single path at the QR origin", () => {
    const paths = parsed.elements.filter((e) => e.field === "qr");
    expect(paths).toHaveLength(1);
    const rects = pathRects(paths[0].d ?? "");
    expect(Math.min(...rects.map((r) => r.x))).toBe(12);
    expect(Math.min(...rects.map((r) => r.y))).toBe(22);
    expect(Math.max(...rects.map((r) => r.x + r.w))).toBe(12 + 75);
    expect(Math.max(...rects.map((r) => r.y + r.h))).toBe(22 + 75);
  });

  it("draws exactly the dark modules of the QR matrix", async () => {
    const rects = pathRects(
      parsed.elements.find((e) => e.field === "qr")?.d ?? "",
    );
    const m = qrMatrix(payload);
    const drawn = m.modules.map((row) => row.map(() => false));
    for (const r of rects) {
      for (let col = (r.x - 12) / 3; col < (r.x - 12 + r.w) / 3; col += 1) {
        drawn[(r.y - 22) / 3][col] = true;
      }
    }
    expect(drawn).toEqual(m.modules);
  });

  it("positions each line at its template x and baseline, sized to its cell", () => {
    const texts = parsed.elements.filter((e) => e.tag.startsWith("<text"));
    expect(texts.map((t) => t.field)).toEqual(["spec", "name", "meta"]);
    expect(texts.map((t) => t.x)).toEqual([100, 100, 100]);
    expect(texts.map((t) => t.y)).toEqual([
      textBaselineY(6, 44),
      textBaselineY(52, 22),
      textBaselineY(84, 22),
    ]);
    expect(texts.map((t) => t.fontSize)).toEqual([44, 22, 22]);
  });

  it("sets textLength to characters x 0.60 x the ^A0N width", () => {
    const texts = parsed.elements.filter((e) => e.tag.startsWith("<text"));
    expect(texts.map((t) => t.textLength)).toEqual([
      Math.round(6 * 0.6 * 40),
      Math.round(15 * 0.6 * 16),
      Math.round(5 * 0.6 * 17),
    ]);
    expect(svg).toContain('lengthAdjust="spacingAndGlyphs"');
    expect(svg).toContain('font-weight="700"');
    expect(svg).toMatch(/font-family="[^"]*Condensed[^"]*sans-serif"/);
  });

  it("honours a calibrated glyph width ratio", () => {
    const calibrated = parseSvg(
      renderLabelSvg(PART_TEMPLATE, part, { dpmm: 8, glyphWidthRatio: 0.5 }),
    );
    expect(
      calibrated.elements.find((e) => e.field === "spec")?.textLength,
    ).toBe(120);
  });

  it("keeps the two spaces of a bagged part's third line, as the ZPL sends them", () => {
    const bagged = fitLabel({
      template: PART_TEMPLATE,
      text: partLabel({
        spec: "M3×5×4",
        name: "Heat-set insert",
        material: "Brass",
        labelQty: 20,
      }),
      qrPayload: payload,
    });
    const out = renderLabelSvg(PART_TEMPLATE, bagged, { dpmm: 8 });
    // SVG collapses runs of spaces unless told not to: "BRASS  20 PCS" is not "BRASS 20 PCS".
    expect(out).toMatch(
      /<text data-field="meta"[^>]*xml:space="preserve"[^>]*>BRASS {2}20 PCS<\/text>/,
    );
    expect(out.match(/xml:space="preserve"/g)).toHaveLength(3);
  });

  it("contains the text, escaped", () => {
    expect(parsed.texts).toEqual(["M3x5x4", "HEAT-SET INSERT", "BRASS"]);
    const tricky = fitLabel({
      template: PLACE_TEMPLATE,
      text: placeLabel({ name: "A&B <1>", pathTail: 'Q"R' }),
      qrPayload: payload,
    });
    const out = renderLabelSvg(PLACE_TEMPLATE, tricky, { dpmm: 8 });
    expect(out).toContain("A&amp;B &lt;1&gt;");
    expect(out).toContain("Q&quot;R");
    expect(out).not.toContain("A&B");
  });

  it("omits empty lines", () => {
    const tool = fitLabel({
      template: TOOL_TEMPLATE,
      text: toolLabel({ name: "Hammer" }),
      qrPayload: payload,
    });
    const out = parseSvg(renderLabelSvg(TOOL_TEMPLATE, tool, { dpmm: 8 }));
    expect(out.texts).toEqual(["HAMMER"]);
  });

  it("draws the mark from its 8 x 8 construction", () => {
    const mark = parsed.elements.find((e) => e.field === "mark");
    expect(pathRects(mark?.d ?? "")).toEqual([
      { x: 248, y: 88, w: 6, h: 24 }, // back wall: 2 units wide, full height
      { x: 248, y: 106, w: 24, h: 6 }, // floor: 2 units high, full width
      { x: 266, y: 97, w: 6, h: 15 }, // front wall from row 3
      { x: 257, y: 97, w: 6, h: 6 }, // 2 x 2 module at column 3, row 3
    ]);
  });

  it("can leave the mark out", () => {
    const out = parseSvg(
      renderLabelSvg(PART_TEMPLATE, part, { dpmm: 8, showMark: false }),
    );
    expect(out.elements.some((e) => e.field === "mark")).toBe(false);
  });

  it("scales to 12 dots/mm", () => {
    const out = renderLabelSvg(PART_TEMPLATE, part, { dpmm: 12 });
    const p = parseSvg(out);
    expect(p.viewBox).toBe("0 0 420 180");
    const rects = pathRects(p.elements.find((e) => e.field === "qr")?.d ?? "");
    expect(Math.max(...rects.map((r) => r.x + r.w))).toBe(18 + 100);
    expect(p.elements.find((e) => e.field === "spec")?.x).toBe(150);
    const mark = pathRects(p.elements.find((e) => e.field === "mark")?.d ?? "");
    expect(mark[0]).toEqual({ x: 372, y: 132, w: 8, h: 32 });
  });

  it("draws a version 3 payload at the smaller module size", () => {
    const long = {
      ...part,
      qrPayload: "HTTPS://BINDEX.EXAMPLE.COM/SOME/LONGER/I/ABC123",
    };
    const p = parseSvg(renderLabelSvg(PART_TEMPLATE, long, { dpmm: 8 }));
    const rects = pathRects(p.elements.find((e) => e.field === "qr")?.d ?? "");
    expect(Math.max(...rects.map((r) => r.x + r.w))).toBe(12 + 29 * 2);
  });

  it("refuses a payload that cannot be a QR code", () => {
    expect(() =>
      renderLabelSvg(
        PART_TEMPLATE,
        { ...part, qrPayload: "lower case" },
        { dpmm: 8 },
      ),
    ).toThrow(RangeError);
    expect(() =>
      renderLabelSvg(
        PART_TEMPLATE,
        { ...part, qrPayload: "A".repeat(70) },
        { dpmm: 8 },
      ),
    ).toThrow(RangeError);
  });

  it("renders a QR that scans", async () => {
    const rects = pathRects(
      parsed.elements.find((e) => e.field === "qr")?.d ?? "",
    );
    const w = 280;
    const h = 120;
    const data = new Uint8ClampedArray(w * h * 4).fill(255);
    for (const r of rects) {
      for (let y = r.y; y < r.y + r.h; y += 1) {
        for (let x = r.x; x < r.x + r.w; x += 1) {
          const i = (y * w + x) * 4;
          data[i] = data[i + 1] = data[i + 2] = 0;
        }
      }
    }
    const [result] = await readBarcodes(
      { data, width: w, height: h, colorSpace: "srgb" } as ImageData,
      {
        formats: ["QRCode"],
      },
    );
    expect(result?.text).toBe(payload);
  });
});

describe("the large preview", () => {
  const largeContent = largePart({
    spec: "M3×5×4",
    name: "Heat-set insert",
    material: "Brass",
    code: "7K3M9Q",
  });
  const large = fitLargeLabel({
    template: LARGE_TEMPLATES.part,
    content: largeContent,
    qrPayload: payload,
  });
  const svg = renderLabelSvg(LARGE_TEMPLATES.part, large, { dpmm: 8 });
  const parsed = parseSvg(svg);

  it("has viewBox 0 0 400 320, the QR at 24,146 at magnification 6 and the mark at 4 per unit", () => {
    expect(parsed.viewBox).toBe("0 0 400 320");
    const qr = pathRects(
      parsed.elements.find((e) => e.field === "qr")?.d ?? "",
    );
    expect(Math.min(...qr.map((r) => r.x))).toBe(24);
    expect(Math.min(...qr.map((r) => r.y))).toBe(146);
    expect(Math.max(...qr.map((r) => r.x + r.w))).toBe(24 + 150);
    expect(Math.max(...qr.map((r) => r.y + r.h))).toBe(146 + 150);
    expect(qr.every((r) => r.h === 6 && r.w % 6 === 0)).toBe(true);
    const mark = pathRects(
      parsed.elements.find((e) => e.field === "mark")?.d ?? "",
    );
    expect(Math.min(...mark.map((r) => r.x))).toBe(352);
    expect(Math.max(...mark.map((r) => r.x + r.w))).toBe(352 + 32);
    expect(Math.max(...mark.map((r) => r.y + r.h))).toBe(272 + 32);
    expect(mark.every((r) => r.w % 4 === 0 && r.h % 4 === 0)).toBe(true);
  });

  it("draws the small preview's mark exactly as it did (3 per unit at 8, 4 at 12)", () => {
    for (const [dpmm, unit] of [
      [8, 3],
      [12, 4],
    ] as const) {
      const mark = pathRects(
        parseSvg(renderLabelSvg(PART_TEMPLATE, part, { dpmm })).elements.find(
          (e) => e.field === "mark",
        )?.d ?? "",
      );
      expect(mark.every((r) => r.w % unit === 0 && r.h % unit === 0)).toBe(
        true,
      );
    }
  });

  it("draws the mark at 6 per unit and the QR at magnification 9 at 12 dots/mm", () => {
    const at12 = parseSvg(
      renderLabelSvg(LARGE_TEMPLATES.part, large, { dpmm: 12 }),
    );
    expect(at12.viewBox).toBe("0 0 600 480");
    const qr = pathRects(at12.elements.find((e) => e.field === "qr")?.d ?? "");
    expect(Math.min(...qr.map((r) => r.x))).toBe(36);
    expect(Math.min(...qr.map((r) => r.y))).toBe(219);
    expect(qr.every((r) => r.h === 9)).toBe(true);
    const mark = pathRects(
      at12.elements.find((e) => e.field === "mark")?.d ?? "",
    );
    expect(Math.min(...mark.map((r) => r.x))).toBe(528);
    expect(mark.every((r) => r.w % 6 === 0 && r.h % 6 === 0)).toBe(true);
    expect(Math.max(...mark.map((r) => r.y + r.h))).toBe(408 + 48);
  });

  it("draws the name first and the code last", () => {
    expect(parsed.texts[0]).toBe("HEAT-SET INSERT");
    expect(parsed.texts.at(-1)).toBe("7K3M9Q");
  });

  it.each([
    ["version 2", payload],
    [
      "version 3",
      buildLabelUrl(
        "https://inventory.workshop-garage.bindex.example.com",
        "7K3M9Q",
      ),
    ],
  ])("draws a QR code that decodes (%s, 8 and 12 dots/mm)", async (_v, qrPayload) => {
    for (const dpmm of [8, 12]) {
      const fitted = fitLargeLabel({
        template: LARGE_TEMPLATES.part,
        content: largeContent,
        qrPayload,
      });
      const layout = layoutFor(LARGE_TEMPLATES.part, { dpmm });
      const out = renderLabelSvg(LARGE_TEMPLATES.part, fitted, { dpmm });
      const rects = pathRects(
        parseSvg(out).elements.find((e) => e.field === "qr")?.d ?? "",
      );
      const w = layout.width;
      const h = layout.height;
      const data = new Uint8ClampedArray(w * h * 4).fill(255);
      for (const r of rects) {
        for (let y = r.y; y < r.y + r.h; y += 1) {
          for (let x = r.x; x < r.x + r.w; x += 1) {
            const i = (y * w + x) * 4;
            data[i] = data[i + 1] = data[i + 2] = 0;
          }
        }
      }
      const [result] = await readBarcodes(
        { data, width: w, height: h, colorSpace: "srgb" } as ImageData,
        { formats: ["QRCode"] },
      );
      expect(result?.text).toBe(qrPayload);
    }
  });
});
