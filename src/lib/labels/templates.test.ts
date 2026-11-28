import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { maxMagnification, qrModules } from "./qr";
import {
  getTemplate,
  hasTier,
  layoutFor,
  markDotsPerUnit,
  PART_TEMPLATE,
  PLACE_TEMPLATE,
  resolveFields,
  SUPPORTED_DPMM,
  scaleTemplate,
  TEMPLATES,
  TOOL_TEMPLATE,
  withQrMagnification,
} from "./templates";

interface SpecSize {
  tier?: string;
  y?: number;
  h?: number;
  w?: number;
  maxChars?: number;
}
interface SpecField extends SpecSize {
  id: string;
  fn: number;
  x: number;
  tiers?: SpecSize[];
  example?: string;
}

const spec = JSON.parse(
  readFileSync(
    fileURLToPath(new URL("../../../design/label-spec.json", import.meta.url)),
    "utf8",
  ),
);

describe("templates match design/label-spec.json", () => {
  it("has the label, QR, mark and text column geometry", () => {
    for (const template of Object.values(TEMPLATES)) {
      expect(template.dpmm).toBe(spec.dpmm);
      expect(template.width).toBe(spec.width);
      expect(template.height).toBe(spec.height);
      expect(template.safeMargin).toBe(spec.safeMargin);
      expect(template.textColumn).toEqual(spec.textColumn);
      expect(template.qr).toMatchObject({
        x: spec.qr.x,
        y: spec.qr.y,
        version: spec.qr.version,
        modules: spec.qr.modules,
        magnification: spec.qr.magnification,
        sizeDots: spec.qr.sizeDots,
        quietZoneModules: spec.qr.quietZoneModules,
      });
      expect(template.mark).toEqual({
        x: spec.mark.x,
        y: spec.mark.y,
        sizeDots: spec.mark.sizeDots,
        dotsPerUnit: spec.mark.dotsPerUnit,
      });
    }
  });

  it.each([
    "part",
    "place",
    "tool",
  ] as const)("has the %s fields and sizes", (kind) => {
    const template = getTemplate(kind);
    const fields: SpecField[] = spec.templates[kind].fields;
    expect(template.fields).toHaveLength(fields.length);
    fields.forEach((specField, index) => {
      const field = template.fields[index];
      expect(field.id).toBe(specField.id);
      expect(field.fn).toBe(specField.fn);
      expect(field.x).toBe(specField.x);
      expect(field.example).toBe(specField.example);
      const sizes: SpecSize[] = specField.tiers ?? [
        {
          tier: "A",
          y: specField.y,
          h: specField.h,
          w: specField.w,
          maxChars: specField.maxChars,
        },
      ];
      expect(field.sizes).toEqual(sizes);
    });
  });

  it("gives each kind its stored-format letter and tiers", () => {
    expect(PART_TEMPLATE.code).toBe("P");
    expect(PLACE_TEMPLATE.code).toBe("L");
    expect(TOOL_TEMPLATE.code).toBe("T");
    expect(PART_TEMPLATE.tiers).toEqual(["A", "B", "C"]);
    expect(TOOL_TEMPLATE.tiers).toEqual(["A"]);
  });
});

describe("scaleTemplate to 12 dots/mm", () => {
  const scaled = scaleTemplate(PART_TEMPLATE, 12);

  it("scales the label, margins and text column by 1.5", () => {
    expect(scaled.dpmm).toBe(12);
    expect(scaled.width).toBe(420);
    expect(scaled.height).toBe(180);
    expect(scaled.safeMargin).toBe(12);
    expect(scaled.textColumn).toEqual({ x: 150, right: 408, width: 258 });
  });

  it("uses magnification 4 for the QR and keeps it square", () => {
    expect(scaled.qr).toMatchObject({
      x: 18,
      y: 33,
      magnification: 4,
      sizeDots: 100,
      modules: 25,
    });
  });

  it("makes the mark 32 dots, 4 per unit", () => {
    expect(scaled.mark).toEqual({
      x: 372,
      y: 132,
      sizeDots: 32,
      dotsPerUnit: 4,
    });
    expect(markDotsPerUnit(12)).toBe(4);
    expect(markDotsPerUnit(8)).toBe(3);
  });

  it("multiplies every text position and size, rounding to whole dots", () => {
    const [spec1, name, meta] = scaled.fields;
    expect(spec1.x).toBe(150);
    expect(spec1.sizes).toEqual([
      { tier: "A", y: 9, h: 66, w: 60, maxChars: 7 },
      { tier: "B", y: 9, h: 66, w: 42, maxChars: 10 },
      { tier: "C", y: 18, h: 51, w: 33, maxChars: 13 },
    ]);
    // 17 x 1.5 = 25.5 rounds up
    expect(meta.sizes[0]).toEqual({
      tier: "A",
      y: 126,
      h: 33,
      w: 26,
      maxChars: 13,
    });
    expect(name.sizes[0]).toEqual({
      tier: "A",
      y: 78,
      h: 33,
      w: 24,
      maxChars: 17,
    });
    const tool = scaleTemplate(TOOL_TEMPLATE, 12);
    expect(tool.fields[0].sizes[0]).toEqual({
      tier: "A",
      y: 12,
      h: 48,
      w: 36,
      maxChars: 11,
    });
    expect(tool.fields[1].sizes[0].y).toBe(63);
  });

  it("keeps every element inside the scaled label", () => {
    for (const template of Object.values(TEMPLATES)) {
      const t = scaleTemplate(template, 12);
      expect(t.qr.x + t.qr.sizeDots).toBeLessThanOrEqual(t.width);
      expect(t.qr.y + t.qr.sizeDots).toBeLessThanOrEqual(t.height);
      expect(t.mark.x + t.mark.sizeDots).toBeLessThanOrEqual(
        t.width - t.safeMargin,
      );
      expect(t.mark.y + t.mark.sizeDots).toBeLessThanOrEqual(
        t.height - t.safeMargin,
      );
      for (const tier of t.tiers) {
        for (const f of resolveFields(t, tier)) {
          expect(f.y + f.h).toBeLessThanOrEqual(t.height);
        }
      }
    }
  });

  it("returns the template unchanged at its own resolution and rejects others", () => {
    expect(scaleTemplate(PART_TEMPLATE, 8)).toBe(PART_TEMPLATE);
    expect(() => scaleTemplate(PART_TEMPLATE, 6)).toThrow(RangeError);
    expect(() => scaleTemplate(scaled, 8)).toThrow(RangeError);
  });
});

describe("resolveFields", () => {
  it("applies the tier to the hero field and leaves fixed fields alone", () => {
    const c = resolveFields(PART_TEMPLATE, "C");
    expect(c[0]).toMatchObject({
      id: "spec",
      y: 12,
      h: 34,
      w: 22,
      maxChars: 13,
    });
    expect(c[1]).toMatchObject({ id: "name", y: 52, h: 22, w: 16 });
    expect(c[2]).toMatchObject({ id: "meta", y: 84, w: 17 });
  });

  it("rejects a tier the template does not offer", () => {
    expect(hasTier(TOOL_TEMPLATE, "B")).toBe(false);
    expect(() => resolveFields(TOOL_TEMPLATE, "B")).toThrow(RangeError);
  });
});

describe("QR magnification override", () => {
  it("changes the module size and the QR's extent", () => {
    const t = withQrMagnification(PART_TEMPLATE, 2);
    expect(t.qr.magnification).toBe(2);
    expect(t.qr.sizeDots).toBe(50);
    expect(PART_TEMPLATE.qr.magnification).toBe(3);
  });

  it("is applied after scaling by layoutFor, and ignored when null", () => {
    expect(layoutFor(PART_TEMPLATE, { dpmm: 12 }).qr.magnification).toBe(4);
    expect(
      layoutFor(PART_TEMPLATE, { dpmm: 12, qrMagnification: 3 }).qr
        .magnification,
    ).toBe(3);
    expect(layoutFor(PART_TEMPLATE, { dpmm: 8, qrMagnification: null })).toBe(
      PART_TEMPLATE,
    );
    expect(() => withQrMagnification(PART_TEMPLATE, 0)).toThrow(RangeError);
  });
});

describe("the QR's quiet zone", () => {
  for (const dpmm of SUPPORTED_DPMM) {
    for (const template of Object.values(TEMPLATES)) {
      it(`keeps four modules clear on both sides at ${dpmm} dots/mm (${template.kind})`, () => {
        const layout = layoutFor(template, { dpmm });
        const { qr, textColumn } = layout;
        const mag = qr.magnification;
        const quiet = qr.quietZoneModules * mag;
        // Version 2, and version 3 at the module size the layout allows for it.
        expect(qr.x).toBeGreaterThanOrEqual(quiet);
        expect(textColumn.x - qr.x - qr.modules * mag).toBeGreaterThanOrEqual(
          quiet,
        );
        const v3 = Math.min(mag, maxMagnification(layout, qrModules(3)));
        expect(textColumn.x - qr.x - qrModules(3) * v3).toBeGreaterThanOrEqual(
          qr.quietZoneModules * v3,
        );
        expect(mag).toBeLessThanOrEqual(maxMagnification(layout, qr.modules));
      });
    }
  }
});
