import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  buildLabelUrl,
  charBudget,
  fitLabel,
  fitLargeLabel,
  getTemplate,
  LARGE_TEMPLATES,
  largePart,
  PART_TEMPLATE,
  PLACE_TEMPLATE,
  partLabel,
  placeLabel,
  renderLabelSvg,
  resolveFields,
  scaleTemplate,
  TEMPLATE_KINDS,
  TOOL_TEMPLATE,
  textBaselineY,
  toolLabel,
} from "@/lib/labels";
import { parseSvg, pathRects } from "@/lib/labels/svg-parse";
import { ValidationError } from "@/server/errors";
import {
  assertQrOverrides,
  buildGlyphTestLabel,
  buildInlineJob,
  buildLargeGlyphTestLabel,
  buildLargeTestLabel,
  buildMediaSetup,
  buildRecallJob,
  buildStoredFormat,
  buildTestLabel,
  escapeFieldData,
  formatHash,
  formatName,
  formatPath,
  listFormats,
  listLargeFormats,
  MAX_COPIES,
  MAX_FIELD_BYTES,
  markGraphic,
  type PrinterProfile,
  profileForTemplate,
} from "./zpl";

const printer: PrinterProfile = {
  name: "Workshop ZD420",
  dpmm: 8,
  labelWidthMm: "35",
  labelHeightMm: "15",
  mediaTracking: "gap",
  darkness: null,
  speed: null,
  offsetX: 0,
  offsetY: 0,
  qrYNudge: 0,
  qrMagnification: null,
};
const printer12: PrinterProfile = { ...printer, dpmm: 12 };

const BASE_URL = "https://bindex.example.com";
const payload = buildLabelUrl(BASE_URL, "7K3M9Q");

/** The standard part label of the brief: M3x5x4, heat-set insert, brass, loose. */
const standard = fitLabel({
  template: PART_TEMPLATE,
  text: partLabel({
    spec: "M3×5×4",
    name: "Heat-set insert",
    material: "Brass",
  }),
  qrPayload: payload,
});

const MARK_3 =
  "FC0000".repeat(9) +
  "FC7E3F".repeat(6) +
  "FC003F".repeat(3) +
  "FFFFFF".repeat(6);

const lines = (zpl: string) => zpl.trimEnd().split("\n");

describe("standard part label at 8 dots/mm: golden strings", () => {
  it("inline job", () => {
    expect(
      buildInlineJob({
        template: PART_TEMPLATE,
        tier: standard.tier,
        data: standard,
        printer,
        copies: 1,
      }),
    ).toBe(
      [
        "^XA",
        "^CI28",
        "^PW280",
        "^LL120",
        "^LH0,0",
        "^BY2,3,1",
        "^FO12,22^BQN,2,3^FH^FDMM,AHTTPS://BINDEX.EXAMPLE.COM/I/7K3M9Q^FS",
        "^FO100,6^A0N,44,40^FH^FDM3x5x4^FS",
        "^FO100,52^A0N,22,16^FH^FDHEAT-SET INSERT^FS",
        "^FO100,84^A0N,22,17^FH^FDBRASS^FS",
        `^FO248,88^GFA,72,72,3,${MARK_3}^FS`,
        "^PQ1",
        "^XZ",
        "",
      ].join("\n"),
    );
  });

  it("stored format", () => {
    expect(
      buildStoredFormat({
        template: PART_TEMPLATE,
        tier: standard.tier,
        printer,
      }),
    ).toBe(
      [
        "^XA",
        "^DFE:BXP1A.ZPL^FS",
        "^CI28",
        "^LH0,0",
        "^BY2,3,1",
        "^FO12,22^BQN,2,3^FH^FN1^FS",
        "^FO100,6^A0N,44,40^FH^FN2^FS",
        "^FO100,52^A0N,22,16^FH^FN3^FS",
        "^FO100,84^A0N,22,17^FH^FN4^FS",
        `^FO248,88^GFA,72,72,3,${MARK_3}^FS`,
        "^XZ",
        "",
      ].join("\n"),
    );
  });

  it("recall job", () => {
    expect(
      buildRecallJob({
        template: PART_TEMPLATE,
        tier: standard.tier,
        data: standard,
        printer,
        copies: 3,
      }),
    ).toBe(
      [
        "^XA",
        "^CI28",
        "^PW280",
        "^LL120",
        "^XFE:BXP1A.ZPL^FS",
        "^FN1^FH^FDMM,AHTTPS://BINDEX.EXAMPLE.COM/I/7K3M9Q^FS",
        "^FN2^FH^FDM3x5x4^FS",
        "^FN3^FH^FDHEAT-SET INSERT^FS",
        "^FN4^FH^FDBRASS^FS",
        "^PQ3",
        "^XZ",
        "",
      ].join("\n"),
    );
  });

  it("states the quantity only for a bagged part", () => {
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
    const job = buildInlineJob({
      template: PART_TEMPLATE,
      tier: bagged.tier,
      data: bagged,
      printer,
      copies: 1,
    });
    expect(job).toContain("^FO100,84^A0N,22,17^FH^FDBRASS  20 PCS^FS");
    expect(
      buildInlineJob({
        template: PART_TEMPLATE,
        tier: standard.tier,
        data: standard,
        printer,
        copies: 1,
      }),
    ).not.toContain("PCS");
  });
});

describe("escapeFieldData", () => {
  it.each([
    ["PLAIN 123 /:.-+%$*", "PLAIN 123 /:.-+%$*"],
    ["_", "_5F"],
    ["^", "_5E"],
    ["~", "_7E"],
    ["A_B^C~D", "A_5FB_5EC_7ED"],
    ["é", "_C3_A9"],
    ["×", "_C3_97"],
    ["°", "_C2_B0"],
    ["Ø", "_C3_98"],
    ["µ", "_C2_B5"],
    ["·", "_C2_B7"],
    ["⌀", "_E2_8C_80"],
    ["😀", "_F0_9F_98_80"],
    ["a\nb", "a_0Ab"],
    ["\u007f", "_7F"],
    ["", ""],
  ])("escapes %j as %j", (input, expected) => {
    expect(escapeFieldData(input)).toBe(expected);
  });

  it("allows exactly 200 bytes and refuses 201", () => {
    expect(MAX_FIELD_BYTES).toBe(200);
    expect(escapeFieldData("A".repeat(200))).toBe("A".repeat(200));
    expect(() => escapeFieldData("A".repeat(201))).toThrow(ValidationError);
  });

  it("counts UTF-8 bytes, not characters", () => {
    expect(() => escapeFieldData("é".repeat(100))).not.toThrow();
    expect(() => escapeFieldData("é".repeat(101))).toThrow(ValidationError);
  });

  it("escapes field data inside jobs", () => {
    const odd = { ...standard, lines: ["A_B", "X^Y~Z", "É"] };
    const job = buildInlineJob({
      template: PART_TEMPLATE,
      tier: "A",
      data: odd,
      printer,
      copies: 1,
    });
    expect(job).toContain("^FH^FDA_5FB^FS");
    expect(job).toContain("^FH^FDX_5EY_7EZ^FS");
    expect(job).toContain("^FH^FD_C3_89^FS");
    const recall = buildRecallJob({
      template: PART_TEMPLATE,
      tier: "A",
      data: odd,
      printer,
      copies: 1,
    });
    expect(recall).toContain("^FN3^FH^FDX_5EY_7EZ^FS");
  });

  it("keeps stray ^ and ~ out of every command", () => {
    const odd = { ...standard, lines: ["^XZ", "~JA", "^FS"] };
    const job = buildInlineJob({
      template: PART_TEMPLATE,
      tier: "A",
      data: odd,
      printer,
      copies: 1,
    });
    expect(job.match(/\^XZ/g)).toHaveLength(1);
    expect(job).not.toContain("~JA");
  });
});

describe("the mark as ^GFA", () => {
  it("is 24 x 24 dots, 72 bytes at 3 dots per unit", () => {
    const g = markGraphic(3);
    expect([g.width, g.height, g.bytesPerRow, g.totalBytes]).toEqual([
      24, 24, 3, 72,
    ]);
    expect(g.hex).toBe(MARK_3);
    expect(g.command).toBe(`^GFA,72,72,3,${MARK_3}`);
  });

  it("is 32 x 32 dots, 128 bytes at 4 dots per unit", () => {
    const g = markGraphic(4);
    expect([g.width, g.height, g.bytesPerRow, g.totalBytes]).toEqual([
      32, 32, 4, 128,
    ]);
    const rows = g.hex.match(/.{8}/g) ?? [];
    expect(rows).toHaveLength(32);
    // One hex digit per unit: rows 0-2 back wall only, rows 3-4 wall, module, wall,
    // row 5 the two walls, rows 6-7 the floor.
    expect(rows.slice(0, 12)).toEqual(Array(12).fill("FF000000"));
    expect(rows.slice(12, 20)).toEqual(Array(8).fill("FF0FF0FF"));
    expect(rows.slice(20, 24)).toEqual(Array(4).fill("FF0000FF"));
    expect(rows.slice(24)).toEqual(Array(8).fill("FFFFFFFF"));
  });

  it("is a valid hex string of the declared length", () => {
    for (const dpu of [3, 4]) {
      const g = markGraphic(dpu);
      expect(g.hex).toMatch(/^[0-9A-F]+$/);
      expect(g.hex).toHaveLength(g.totalBytes * 2);
    }
  });

  it("is not drawn at other scales", () => {
    expect(() => markGraphic(5)).toThrow(ValidationError);
    expect(() => markGraphic(5)).toThrow(
      "The mark is drawn at 3, 4 or 6 dots per unit, not 5",
    );
  });

  it("draws 6 dots per unit: 48 x 48 dots, 288 bytes", () => {
    const g = markGraphic(6);
    expect([g.width, g.height, g.bytesPerRow, g.totalBytes]).toEqual([
      48, 48, 6, 288,
    ]);
    expect(g.hex).toMatch(/^[0-9A-F]+$/);
    expect(g.hex).toHaveLength(576);
    expect(g.command).toBe(`^GFA,288,288,6,${g.hex}`);
    // The same construction as at 4 per unit: one hex digit per unit, 6 dots each.
    const rows = g.hex.match(/.{12}/g) ?? [];
    expect(rows).toHaveLength(48);
    expect(rows.slice(0, 18)).toEqual(Array(18).fill("FFF000000000"));
    expect(rows.slice(36)).toEqual(Array(12).fill("FFFFFFFFFFFF"));
  });

  it("is left out when showMark is false", () => {
    const job = buildInlineJob({
      template: PART_TEMPLATE,
      tier: "A",
      data: standard,
      printer,
      copies: 1,
      showMark: false,
    });
    expect(job).not.toContain("^GFA");
    expect(
      buildStoredFormat({
        template: PART_TEMPLATE,
        tier: "A",
        printer,
        showMark: false,
      }),
    ).not.toContain("^GFA");
  });
});

type ZplField =
  | { kind: "text"; x: number; y: number; h: number; w: number; line: string }
  | { kind: "qr"; x: number; y: number; mag: number; line: string }
  | { kind: "mark"; x: number; y: number; w: number; h: number; line: string };

/** Every ^FO and the size of what follows it. */
function fields(zpl: string): ZplField[] {
  const found: ZplField[] = [];
  for (const line of lines(zpl)) {
    const fo = /^\^FO(\d+),(\d+)/.exec(line);
    if (!fo) continue;
    const x = Number(fo[1]);
    const y = Number(fo[2]);
    const text = /\^A0N,(\d+),(\d+)/.exec(line);
    const gf = /\^GFA,\d+,\d+,(\d+),([0-9A-F]+)/.exec(line);
    if (text) {
      found.push({
        kind: "text",
        x,
        y,
        h: Number(text[1]),
        w: Number(text[2]),
        line,
      });
    } else if (line.includes("^BQN")) {
      found.push({
        kind: "qr",
        x,
        y,
        mag: Number(/\^BQN,2,(\d+)/.exec(line)?.[1]),
        line,
      });
    } else if (gf) {
      const bytesPerRow = Number(gf[1]);
      found.push({
        kind: "mark",
        x,
        y,
        w: bytesPerRow * 8,
        h: gf[2].length / 2 / bytesPerRow,
        line,
      });
    }
  }
  return found;
}

const only = <K extends ZplField["kind"]>(found: ZplField[], kind: K) =>
  found.filter((f): f is Extract<ZplField, { kind: K }> => f.kind === kind);

describe("coordinates", () => {
  const cases = TEMPLATE_KINDS.flatMap((kind) =>
    getTemplate(kind).tiers.flatMap((tier) => [
      { kind, tier, p: printer, W: 280, H: 120 },
      { kind, tier, p: printer12, W: 420, H: 180 },
    ]),
  );

  it.each(cases)("keeps every $kind $tier field inside the $W x $H label", ({
    kind,
    tier,
    p,
    W,
    H,
  }) => {
    const template = getTemplate(kind);
    const data = {
      qrPayload: payload,
      lines: template.fields.map((f) => "X".repeat(f.sizes[0].maxChars)),
    };
    const zpl = buildInlineJob({ template, tier, data, printer: p, copies: 1 });
    const found = fields(zpl);
    expect(only(found, "text")).toHaveLength(3);
    expect(found.some((f) => f.kind === "qr")).toBe(true);
    expect(found.some((f) => f.kind === "mark")).toBe(true);
    for (const f of found) {
      expect(f.x).toBeGreaterThanOrEqual(0);
      expect(f.y).toBeGreaterThanOrEqual(0);
      if (f.kind === "text") {
        expect(f.x).toBeLessThan(W);
        expect(f.y + f.h).toBeLessThanOrEqual(H);
      }
      if (f.kind === "mark") {
        expect(f.x + f.w).toBeLessThanOrEqual(W);
        expect(f.y + f.h).toBeLessThanOrEqual(H);
      }
      if (f.kind === "qr") {
        const size = 25 * f.mag;
        expect(f.x + size).toBeLessThanOrEqual(W);
        expect(f.y + size).toBeLessThanOrEqual(H);
      }
    }
  });

  it("keeps full-width text inside the text column", () => {
    for (const kind of TEMPLATE_KINDS) {
      const template = getTemplate(kind);
      for (const tier of template.tiers) {
        for (const f of resolveFields(template, tier)) {
          expect(f.x + f.maxChars * 0.6 * f.w).toBeLessThanOrEqual(
            template.textColumn.right,
          );
        }
      }
    }
  });

  it("uses no ^FB anywhere", () => {
    for (const kind of TEMPLATE_KINDS) {
      const template = getTemplate(kind);
      const data = { qrPayload: payload, lines: ["A", "B", "C"] };
      const all = [
        buildInlineJob({ template, tier: "A", data, printer, copies: 1 }),
        buildStoredFormat({ template, tier: "A", printer }),
        buildRecallJob({ template, tier: "A", data, printer, copies: 1 }),
        buildTestLabel({ printer, baseUrl: BASE_URL }),
        buildGlyphTestLabel({ printer }),
        buildLargeTestLabel({
          printer,
          glyphWidthRatio: 0.56,
          baseUrl: BASE_URL,
        }),
        buildLargeGlyphTestLabel({ printer }),
        ...listFormats(printer).map((f) => f.zpl),
      ].join("\n");
      expect(all).not.toContain("^FB");
    }
  });

  it("lays out the 12 dots/mm standard label", () => {
    const zpl = buildInlineJob({
      template: PART_TEMPLATE,
      tier: "A",
      data: standard,
      printer: printer12,
      copies: 1,
    });
    expect(lines(zpl).slice(0, 7)).toEqual([
      "^XA",
      "^CI28",
      "^PW420",
      "^LL180",
      "^LH0,0",
      "^BY2,3,1",
      "^FO18,33^BQN,2,4^FH^FDMM,AHTTPS://BINDEX.EXAMPLE.COM/I/7K3M9Q^FS",
    ]);
    expect(lines(zpl).slice(7, 10)).toEqual([
      "^FO150,9^A0N,66,60^FH^FDM3x5x4^FS",
      "^FO150,78^A0N,33,24^FH^FDHEAT-SET INSERT^FS",
      "^FO150,126^A0N,33,26^FH^FDBRASS^FS",
    ]);
    expect(zpl).toContain("^FO372,132^GFA,128,128,4,");
  });
});

describe("printer settings", () => {
  it("applies the QR y nudge to the QR only, in inline jobs and stored formats", () => {
    const nudged = { ...printer, qrYNudge: -4 };
    const inline = buildInlineJob({
      template: PART_TEMPLATE,
      tier: "A",
      data: standard,
      printer: nudged,
      copies: 1,
    });
    expect(inline).toContain("^FO12,18^BQN,2,3");
    expect(inline).toContain("^FO100,6^A0N,44,40");
    const stored = buildStoredFormat({
      template: PART_TEMPLATE,
      tier: "A",
      printer: { ...printer, qrYNudge: 5 },
    });
    expect(stored).toContain("^FO12,27^BQN,2,3^FH^FN1^FS");
  });

  it("sets ^LH from the offsets", () => {
    const off = { ...printer, offsetX: 6, offsetY: 3 };
    expect(
      buildInlineJob({
        template: PART_TEMPLATE,
        tier: "A",
        data: standard,
        printer: off,
        copies: 1,
      }),
    ).toContain("\n^LH6,3\n");
    expect(
      buildStoredFormat({ template: PART_TEMPLATE, tier: "A", printer: off }),
    ).toContain("\n^LH6,3\n");
  });

  it("takes ^PW and ^LL from the label size, accepting numeric strings", () => {
    const big = { ...printer, labelWidthMm: "40.5", labelHeightMm: 20 };
    const job = buildInlineJob({
      template: PART_TEMPLATE,
      tier: "A",
      data: standard,
      printer: big,
      copies: 1,
    });
    expect(job).toContain("^PW324\n^LL160\n");
  });

  it("uses a module size override", () => {
    const job = buildInlineJob({
      template: PART_TEMPLATE,
      tier: "A",
      data: standard,
      printer: { ...printer, qrMagnification: 2 },
      copies: 1,
    });
    expect(job).toContain("^BQN,2,2");
  });

  it("a recall job states ^PW and ^LL, after ^XA and before ^XF, at both resolutions", () => {
    for (const [p, w, h] of [
      [printer, 280, 120],
      [printer12, 420, 180],
      [{ ...printer, labelWidthMm: "40.5", labelHeightMm: 20 }, 324, 160],
    ] as const) {
      const job = buildRecallJob({
        template: PART_TEMPLATE,
        tier: "A",
        data: standard,
        printer: p,
        copies: 1,
      });
      const lines = job.split("\n");
      expect(lines.indexOf(`^PW${w}`)).toBeGreaterThan(lines.indexOf("^XA"));
      expect(lines.indexOf(`^LL${h}`)).toBeGreaterThan(lines.indexOf("^XA"));
      expect(lines.indexOf(`^LL${h}`)).toBeLessThan(
        lines.findIndex((line) => line.startsWith("^XF")),
      );
    }
  });

  it("the width and length are not part of the stored format or its hash", () => {
    const wide = { ...printer, labelWidthMm: "40" };
    const a = buildStoredFormat({
      template: PART_TEMPLATE,
      tier: "A",
      printer,
    });
    const b = buildStoredFormat({
      template: PART_TEMPLATE,
      tier: "A",
      printer: wide,
    });
    expect(a).not.toContain("^PW");
    expect(a).not.toContain("^LL");
    expect(b).toBe(a);
  });

  it("refuses a QR y nudge that moves the code off the label", () => {
    const run = (qrYNudge: number) => () =>
      buildInlineJob({
        template: PART_TEMPLATE,
        tier: "A",
        data: standard,
        printer: { ...printer, qrYNudge },
        copies: 1,
      });
    expect(run(-23)).toThrow(ValidationError);
    expect(run(24)).toThrow(ValidationError);
    expect(run(-22)()).toContain("^FO12,0^BQN,2,3");
    expect(run(23)()).toContain("^FO12,45^BQN,2,3");
    for (const template of [PART_TEMPLATE, PLACE_TEMPLATE, TOOL_TEMPLATE]) {
      expect(() =>
        buildStoredFormat({
          template,
          tier: "A",
          printer: { ...printer, qrYNudge: -58 },
        }),
      ).toThrow(ValidationError);
    }
  });

  it("refuses a module size above what leaves a quiet zone before the text", () => {
    const attempt = (p: PrinterProfile, magnification: number) =>
      buildInlineJob({
        template: PART_TEMPLATE,
        tier: "A",
        data: standard,
        printer: { ...p, qrMagnification: magnification },
        copies: 1,
      });
    expect(() => attempt(printer, 4)).toThrow(ValidationError);
    expect(() => attempt(printer, 10)).toThrow(ValidationError);
    expect(() => attempt(printer12, 5)).toThrow(ValidationError);
    expect(attempt(printer, 3)).toContain("^BQN,2,3");
    expect(attempt(printer12, 4)).toContain("^BQN,2,4");
    expect(() => assertQrOverrides({ ...printer, qrMagnification: 4 })).toThrow(
      ValidationError,
    );
  });

  it("rejects unusable settings", () => {
    const run = (p: Partial<PrinterProfile>) => () =>
      buildStoredFormat({
        template: PART_TEMPLATE,
        tier: "A",
        printer: { ...printer, ...p },
      });
    expect(run({ dpmm: 6 })).toThrow(ValidationError);
    expect(run({ offsetX: -1 })).toThrow(ValidationError);
    expect(run({ offsetY: 1.5 })).toThrow(ValidationError);
    expect(run({ qrYNudge: 0.5 })).toThrow(ValidationError);
    expect(run({ labelWidthMm: "0" })).toThrow(ValidationError);
  });

  it("rejects a tier the template does not have", () => {
    expect(() =>
      buildStoredFormat({ template: TOOL_TEMPLATE, tier: "B", printer }),
    ).toThrow(ValidationError);
  });
});

describe("inline job rules", () => {
  it("leaves out empty lines", () => {
    const tool = fitLabel({
      template: TOOL_TEMPLATE,
      text: toolLabel({ name: "Hammer" }),
      qrPayload: payload,
    });
    const job = buildInlineJob({
      template: TOOL_TEMPLATE,
      tier: tool.tier,
      data: tool,
      printer,
      copies: 1,
    });
    expect(only(fields(job), "text").map((f) => f.y)).toEqual([8]);
  });

  it("repeats with ^PQ and validates the copies", () => {
    const make = (copies: number) =>
      buildInlineJob({
        template: PART_TEMPLATE,
        tier: "A",
        data: standard,
        printer,
        copies,
      });
    expect(make(MAX_COPIES)).toContain(`^PQ${MAX_COPIES}\n^XZ`);
    for (const bad of [0, -1, 1.5, MAX_COPIES + 1, Number.NaN]) {
      expect(() => make(bad)).toThrow(ValidationError);
    }
  });

  it("prints a version 3 payload at the smaller module size", () => {
    const long = {
      ...standard,
      qrPayload: "HTTPS://BINDEX.EXAMPLE.COM/WORKSHOP/I/ABC123",
    };
    const job = buildInlineJob({
      template: PART_TEMPLATE,
      tier: "A",
      data: long,
      printer,
      copies: 1,
    });
    expect(job).toContain(
      "^FO12,22^BQN,2,2^FH^FDMM,AHTTPS://BINDEX.EXAMPLE.COM/WORKSHOP/I/ABC123^FS",
    );
  });

  it("refuses a payload QR cannot carry", () => {
    const run = (qrPayload: string) => () =>
      buildInlineJob({
        template: PART_TEMPLATE,
        tier: "A",
        data: { ...standard, qrPayload },
        printer,
        copies: 1,
      });
    expect(run("https://lower.example.com/I/ABC123")).toThrow(ValidationError);
    expect(run("A".repeat(62))).toThrow(ValidationError);
  });

  it("refuses the wrong number of lines", () => {
    expect(() =>
      buildInlineJob({
        template: PART_TEMPLATE,
        tier: "A",
        data: { qrPayload: payload, lines: ["A"] },
        printer,
        copies: 1,
      }),
    ).toThrow(ValidationError);
  });
});

describe("stored formats", () => {
  it("names them BX, kind letter, layout version, tier letter, at most 8 characters", () => {
    expect(formatName(PART_TEMPLATE, "A")).toBe("BXP1A");
    expect(formatName(PART_TEMPLATE, "C")).toBe("BXP1C");
    expect(formatName(PLACE_TEMPLATE, "B")).toBe("BXL1B");
    expect(formatName(TOOL_TEMPLATE, "A")).toBe("BXT1A");
    expect(formatPath("BXP1A")).toBe("E:BXP1A.ZPL");
  });

  it("always stores on drive E:", () => {
    for (const f of listFormats(printer)) {
      expect(f.zpl).toContain(`^DFE:${f.name}.ZPL^FS`);
      expect(f.zpl).not.toMatch(/\^DF[RBA]:/);
    }
  });

  it("starts with ^XA and ^DF, and carries ^FN1 for the QR and ^FN2..^FN4 for the text", () => {
    for (const f of listFormats(printer)) {
      const l = lines(f.zpl);
      expect(l[0]).toBe("^XA");
      expect(l[1]).toMatch(/^\^DFE:BX[PLT]1[ABC]\.ZPL\^FS$/);
      expect(l.at(-1)).toBe("^XZ");
      expect(f.zpl).toContain("^BQN,2,3^FH^FN1^FS");
      for (const n of [2, 3, 4]) expect(f.zpl).toContain(`^FH^FN${n}^FS`);
    }
  });

  it("emits ^CI28 and ^FH in both the stored format and the recall", () => {
    const stored = buildStoredFormat({
      template: PART_TEMPLATE,
      tier: "A",
      printer,
    });
    const recall = buildRecallJob({
      template: PART_TEMPLATE,
      tier: "A",
      data: standard,
      printer,
      copies: 1,
    });
    for (const zpl of [stored, recall]) {
      expect(zpl).toContain("^CI28");
      expect(zpl).toContain("^FH");
    }
    expect(lines(recall)[1]).toBe("^CI28");
  });

  it("recalls with the same field numbers the format stores", () => {
    const stored = buildStoredFormat({
      template: PART_TEMPLATE,
      tier: "B",
      printer,
    });
    const recall = buildRecallJob({
      template: PART_TEMPLATE,
      tier: "B",
      data: standard,
      printer,
      copies: 1,
    });
    const fn = (zpl: string) =>
      [...zpl.matchAll(/\^FN(\d+)/g)].map((m) => m[1]);
    expect(fn(stored)).toEqual(["1", "2", "3", "4"]);
    expect(fn(recall)).toEqual(["1", "2", "3", "4"]);
    expect(recall).toContain("^XFE:BXP1B.ZPL^FS");
  });

  it("recalls an empty line as a space", () => {
    const tool = fitLabel({
      template: TOOL_TEMPLATE,
      text: toolLabel({ name: "Hammer" }),
      qrPayload: payload,
    });
    const recall = buildRecallJob({
      template: TOOL_TEMPLATE,
      tier: "A",
      data: tool,
      printer,
      copies: 1,
    });
    expect(recall).toContain(
      "^FN2^FH^FDHAMMER^FS\n^FN3^FH^FD ^FS\n^FN4^FH^FD ^FS",
    );
  });

  it("refuses to recall a payload that needs more than version 2", () => {
    const long = {
      ...standard,
      qrPayload: "HTTPS://BINDEX.EXAMPLE.COM/WORKSHOP/I/ABC123",
    };
    expect(() =>
      buildRecallJob({
        template: PART_TEMPLATE,
        tier: "A",
        data: long,
        printer,
        copies: 1,
      }),
    ).toThrow(ValidationError);
  });

  it("lists every format a printer needs", () => {
    const names8 = listFormats(printer).map((f) => f.name);
    expect(names8).toEqual([
      "BXP1A",
      "BXP1B",
      "BXP1C",
      "BXL1A",
      "BXL1B",
      "BXL1C",
      "BXT1A",
    ]);
    expect(names8.every((n) => n.length <= 8)).toBe(true);
    expect(listFormats(printer12).map((f) => f.name)).toEqual(names8);
  });

  it("generates the 12 dots/mm formats at the scaled coordinates", () => {
    const f8 = listFormats(printer);
    const f12 = listFormats(printer12);
    expect(f12[0].zpl).toContain("^FO18,33^BQN,2,4^FH^FN1^FS");
    expect(f12[0].zpl).toContain("^FO150,9^A0N,66,60^FH^FN2^FS");
    expect(f12[0].hash).not.toBe(f8[0].hash);
  });

  it("hashes the format text so a stale copy shows", () => {
    const [a, b] = listFormats(printer);
    expect(a.hash).toMatch(/^[0-9a-f]{8}$/);
    expect(a.hash).toBe(formatHash(a.zpl));
    expect(a.hash).not.toBe(b.hash);
    expect(listFormats(printer)[0].hash).toBe(a.hash);
    expect(listFormats({ ...printer, qrYNudge: 2 })[0].hash).not.toBe(a.hash);
    expect(listFormats({ ...printer, offsetX: 1 })[0].hash).not.toBe(a.hash);
    expect(listFormats(printer, { showMark: false })[0].hash).not.toBe(a.hash);
    // The printer's own name and darkness do not change the layout.
    expect(
      listFormats({ ...printer, name: "Other", darkness: 20 })[0].hash,
    ).toBe(a.hash);
  });
});

describe("buildMediaSetup", () => {
  it("sets width, length, tracking, direct thermal and tear-off", () => {
    expect(buildMediaSetup(printer, { persist: false })).toBe(
      ["^XA", "^PW280", "^LL120", "^MNY", "^MTD", "^MMT", "^XZ", ""].join("\n"),
    );
  });

  it("adds speed and darkness when the printer has them, and ^JUS only when persisting", () => {
    const tuned = { ...printer, speed: 4, darkness: 8 };
    expect(buildMediaSetup(tuned, { persist: true })).toBe(
      [
        "~SD08",
        "^XA",
        "^PW280",
        "^LL120",
        "^MNY",
        "^MTD",
        "^MMT",
        "^PR4",
        "^JUS",
        "^XZ",
        "",
      ].join("\n"),
    );
    expect(buildMediaSetup(tuned, { persist: false })).not.toContain("^JUS");
  });

  it("maps the media tracking", () => {
    expect(
      buildMediaSetup(
        { ...printer, mediaTracking: "mark" },
        { persist: false },
      ),
    ).toContain("^MNM");
    expect(
      buildMediaSetup(
        { ...printer, mediaTracking: "continuous" },
        { persist: false },
      ),
    ).toContain("^MNN");
    expect(
      buildMediaSetup({ ...printer, mediaTracking: "gap" }, { persist: false }),
    ).toContain("^MNY");
  });

  it("uses the printer's resolution", () => {
    expect(buildMediaSetup(printer12, { persist: false })).toContain(
      "^PW420\n^LL180\n",
    );
  });

  it("rejects out of range values", () => {
    expect(() =>
      buildMediaSetup({ ...printer, darkness: 31 }, { persist: false }),
    ).toThrow(ValidationError);
    expect(() =>
      buildMediaSetup({ ...printer, speed: 0 }, { persist: false }),
    ).toThrow(ValidationError);
  });
});

describe("test labels", () => {
  const test = buildTestLabel({ printer, baseUrl: BASE_URL });

  it("has a 1 dot border at the label edges", () => {
    expect(lines(test)).toContain("^FO0,0^GB280,120,1^FS");
  });

  it("has a tick every 5 mm along each edge, longer at 10 mm", () => {
    const l = lines(test);
    for (const mm of [5, 10, 15, 20, 25, 30]) {
      const len = mm % 10 === 0 ? 10 : 6;
      expect(l).toContain(`^FO${mm * 8},0^GB1,${len},1^FS`);
      expect(l).toContain(`^FO${mm * 8},${120 - len}^GB1,${len},1^FS`);
    }
    for (const mm of [5, 10]) {
      const len = mm % 10 === 0 ? 10 : 6;
      expect(l).toContain(`^FO0,${mm * 8}^GB${len},1,1^FS`);
      expect(l).toContain(`^FO${280 - len},${mm * 8}^GB${len},1,1^FS`);
    }
    expect(
      l.filter((x) => x.startsWith("^FO") && x.includes("^GB1,")),
    ).toHaveLength(12);
    expect(l.filter((x) => /\^GB\d+,1,1/.test(x))).toHaveLength(4);
  });

  it("carries the real QR for the configured base URL", () => {
    expect(test).toContain(
      "^FO12,22^BQN,2,3^FH^FDMM,AHTTPS://BINDEX.EXAMPLE.COM/I/TEST00^FS",
    );
  });

  it("has a three size text ladder and the printer name", () => {
    const text = only(fields(test), "text");
    expect(text.map((f) => [f.y, f.h, f.w])).toEqual([
      [6, 22, 12],
      [32, 22, 16],
      [58, 22, 20],
      [88, 18, 12],
    ]);
    expect(test).toContain("^FH^FDABCDEFGHIJ^FS");
    expect(test).toContain("^FH^FDWORKSHOP ZD420^FS");
    expect(test.startsWith("^XA\n^CI28\n^PW280\n^LL120\n")).toBe(true);
    expect(test.trimEnd().endsWith("^PQ1\n^XZ")).toBe(true);
  });

  it("scales to 12 dots/mm", () => {
    const t = buildTestLabel({
      printer: printer12,
      baseUrl: BASE_URL,
      copies: 2,
    });
    expect(lines(t)).toContain("^FO0,0^GB420,180,1^FS");
    expect(t).toContain("^FO18,33^BQN,2,4");
    expect(t).toContain("^PQ2");
  });

  it("refuses a base URL that cannot be a label QR code", () => {
    expect(() =>
      buildTestLabel({ printer, baseUrl: "https://bindex.example.com/?a=b" }),
    ).toThrow(ValidationError);
  });

  it("prints a glyph test with the real characters as UTF-8 under ^CI28", () => {
    const glyph = buildGlyphTestLabel({ printer });
    expect(glyph).toContain("^CI28");
    expect(glyph).toContain(
      "^FH^FD_C3_97 _C2_B0 _C3_98 _C2_B5 _C2_B7 _C3_A9 _E2_8C_80^FS",
    );
    expect(glyph).toContain("^FH^FDX DEG DIA U  E DIA^FS");
  });
});

describe("the SVG preview and the ZPL put things in the same places", () => {
  const cases = [
    {
      name: "part",
      template: PART_TEMPLATE,
      text: partLabel({
        spec: "M3×5×4",
        name: "Heat-set insert",
        material: "Brass",
        labelQty: 20,
      }),
    },
    {
      name: "part, tier B",
      template: PART_TEMPLATE,
      text: partLabel({
        spec: "Ø6×40 mm",
        name: "Dowel pin",
        material: "Steel",
      }),
    },
    {
      name: "part, tier C",
      template: PART_TEMPLATE,
      text: partLabel({
        spec: "M10 × 1.5 × 40",
        name: "Hex bolt",
        material: "Zinc",
      }),
    },
    {
      name: "place",
      template: PLACE_TEMPLATE,
      text: placeLabel({
        name: "Box 03",
        pathTail: "Office / Shelf A",
        kindText: "Organiser 6×4",
      }),
    },
    {
      name: "tool",
      template: TOOL_TEMPLATE,
      text: toolLabel({ name: "2.5 mm hex driver", meta: "Hex drivers" }),
    },
  ];

  it.each(
    cases.flatMap((c) => [8, 12].map((dpmm) => ({ ...c, dpmm }))),
  )("$name at $dpmm dots/mm", ({ template, text, dpmm }) => {
    const data = fitLabel({ template, text, qrPayload: payload });
    const p = dpmm === 8 ? printer : printer12;
    const zpl = buildInlineJob({
      template,
      tier: data.tier,
      data,
      printer: p,
      copies: 1,
    });
    const svg = parseSvg(renderLabelSvg(template, data, { dpmm }));
    const zplFields = fields(zpl);
    const layout = scaleTemplate(template, dpmm);

    // QR: the path starts at the ^FO of ^BQ and spans modules x magnification.
    const zplQr = only(zplFields, "qr")[0];
    const qrRects = pathRects(
      svg.elements.find((e) => e.field === "qr")?.d ?? "",
    );
    expect(Math.min(...qrRects.map((r) => r.x))).toBe(zplQr?.x);
    expect(Math.min(...qrRects.map((r) => r.y))).toBe(zplQr?.y);
    expect(Math.max(...qrRects.map((r) => r.x + r.w))).toBe(
      (zplQr?.x ?? 0) + 25 * (zplQr?.mag ?? 0),
    );

    // Text: same x, a baseline derived from the ^FO y, font size = ^A0N height.
    const zplText = only(zplFields, "text");
    const svgText = svg.elements.filter((e) => e.tag.startsWith("<text"));
    expect(svgText).toHaveLength(zplText.length);
    zplText.forEach((z, i) => {
      expect(svgText[i].x).toBe(z.x);
      expect(svgText[i].y).toBe(textBaselineY(z.y, z.h));
      expect(svgText[i].fontSize).toBe(z.h);
    });
    expect(svg.texts).toEqual(data.lines.filter((l) => l !== ""));

    // Mark: the first rectangle is the back wall, whose corner is the ^FO.
    const zplMark = only(zplFields, "mark")[0];
    const markRects = pathRects(
      svg.elements.find((e) => e.field === "mark")?.d ?? "",
    );
    expect(Math.min(...markRects.map((r) => r.x))).toBe(zplMark?.x);
    expect(Math.min(...markRects.map((r) => r.y))).toBe(zplMark?.y);
    expect(Math.max(...markRects.map((r) => r.x + r.w))).toBe(
      (zplMark?.x ?? 0) + (zplMark?.w ?? 0),
    );
    expect(Math.max(...markRects.map((r) => r.y + r.h))).toBe(
      (zplMark?.y ?? 0) + (zplMark?.h ?? 0),
    );

    expect(svg.viewBox).toBe(`0 0 ${layout.width} ${layout.height}`);
  });

  it("draws the same mark bits as the ^GFA graphic", () => {
    for (const dpmm of [8, 12] as const) {
      const dpu = dpmm === 8 ? 3 : 4;
      const g = markGraphic(dpu);
      const data = fitLabel({
        template: PART_TEMPLATE,
        text: partLabel({ name: "X" }),
        qrPayload: payload,
      });
      const svg = parseSvg(renderLabelSvg(PART_TEMPLATE, data, { dpmm }));
      const rects = pathRects(
        svg.elements.find((e) => e.field === "mark")?.d ?? "",
      );
      const ox = Math.min(...rects.map((r) => r.x));
      const oy = Math.min(...rects.map((r) => r.y));
      const rows =
        g.hex.match(new RegExp(`.{${g.bytesPerRow * 2}}`, "g")) ?? [];
      for (let y = 0; y < g.height; y += 1) {
        for (let x = 0; x < g.width; x += 1) {
          const bit =
            (Number.parseInt(
              rows[y].slice(Math.floor(x / 8) * 2, Math.floor(x / 8) * 2 + 2),
              16,
            ) >>
              (7 - (x % 8))) &
            1;
          const filled = rects.some(
            (r) =>
              ox + x >= r.x &&
              ox + x < r.x + r.w &&
              oy + y >= r.y &&
              oy + y < r.y + r.h,
          );
          expect(filled).toBe(bit === 1);
        }
      }
    }
  });
});

describe("the 50 x 40 mm label", () => {
  const largePartTemplate = LARGE_TEMPLATES.part;
  const largeInsert = fitLargeLabel({
    template: largePartTemplate,
    content: largePart({
      spec: "M3×5×4",
      name: "Heat-set insert",
      material: "Brass",
      code: "7K2Q9X",
    }),
    qrPayload: buildLabelUrl(BASE_URL, "7K2Q9X"),
  });
  const tuned = (dpmm: number): PrinterProfile => ({
    ...printer,
    dpmm,
    labelWidthMm: "35.5",
    labelHeightMm: "14.5",
    offsetX: 6,
    offsetY: 3,
    qrYNudge: -4,
    qrMagnification: 2,
    darkness: 22,
    speed: 3,
  });
  const plain = (dpmm: number): PrinterProfile => ({ ...printer, dpmm });
  const mark4 = markGraphic(4).command;

  it("inline job at 8 dots/mm", () => {
    expect(
      buildInlineJob({
        template: largePartTemplate,
        tier: largeInsert.tier,
        data: largeInsert,
        printer,
        copies: 1,
      }),
    ).toBe(
      [
        "^XA",
        "^CI28",
        "^PW400",
        "^LL320",
        "^LH0,0",
        "^BY2,3,1",
        "^FO24,146^BQN,2,6^FH^FDMM,AHTTPS://BINDEX.EXAMPLE.COM/I/7K2Q9X^FS",
        "^FO16,12^A0N,72,40^FH^FDHEAT-SET INSERT^FS",
        "^FO16,88^A0N,32,22^FH^FDM3x5x4^FS",
        "^FO198,130^A0N,32,22^FH^FDBRASS^FS",
        "^FO198,268^A0N,28,20^FH^FD7K2Q9X^FS",
        `^FO352,272${mark4}^FS`,
        "^PQ1",
        "^XZ",
        "",
      ].join("\n"),
    );
  });

  it("recall job at 8 dots/mm, with an empty line sent as a space", () => {
    expect(
      buildRecallJob({
        template: largePartTemplate,
        tier: largeInsert.tier,
        data: largeInsert,
        printer,
        copies: 2,
      }),
    ).toBe(
      [
        "^XA",
        "^CI28",
        "^PW400",
        "^LL320",
        "^XFE:BXW1B.ZPL^FS",
        "^FN1^FH^FDMM,AHTTPS://BINDEX.EXAMPLE.COM/I/7K2Q9X^FS",
        "^FN2^FH^FDHEAT-SET INSERT^FS",
        "^FN3^FH^FDM3x5x4^FS",
        "^FN4^FH^FDBRASS^FS",
        "^FN5^FH^FD ^FS",
        "^FN6^FH^FD ^FS",
        "^FN7^FH^FD7K2Q9X^FS",
        "^PQ2",
        "^XZ",
        "",
      ].join("\n"),
    );
  });

  it("stored format BXW1A at 8 dots/mm", () => {
    expect(
      buildStoredFormat({ template: largePartTemplate, tier: "A", printer }),
    ).toBe(
      [
        "^XA",
        "^DFE:BXW1A.ZPL^FS",
        "^CI28",
        "^LH0,0",
        "^BY2,3,1",
        "^FO24,146^BQN,2,6^FH^FN1^FS",
        "^FO16,12^A0N,72,56^FH^FN2^FS",
        "^FO16,88^A0N,32,22^FH^FN3^FS",
        "^FO198,130^A0N,32,22^FH^FN4^FS",
        "^FO198,170^A0N,32,22^FH^FN5^FS",
        "^FO198,210^A0N,32,22^FH^FN6^FS",
        "^FO198,268^A0N,28,20^FH^FN7^FS",
        `^FO352,272${mark4}^FS`,
        "^XZ",
        "",
      ].join("\n"),
    );
  });

  it("stored format BXW1A at 12 dots/mm: QR magnification 9, the mark 48 dots", () => {
    const zpl = buildStoredFormat({
      template: largePartTemplate,
      tier: "A",
      printer: plain(12),
    });
    expect(lines(zpl).slice(0, 7)).toEqual([
      "^XA",
      "^DFE:BXW1A.ZPL^FS",
      "^CI28",
      "^LH0,0",
      "^BY2,3,1",
      "^FO36,219^BQN,2,9^FH^FN1^FS",
      "^FO24,18^A0N,108,84^FH^FN2^FS",
    ]);
    expect(zpl).toContain(`^FO528,408${markGraphic(6).command}^FS`);
  });

  it("names the formats BXW1A to BXW1C, apart from the seven small ones", () => {
    expect(listLargeFormats(plain(8)).map((f) => f.name)).toEqual([
      "BXW1A",
      "BXW1B",
      "BXW1C",
    ]);
    expect(listLargeFormats(plain(8)).map((f) => [f.kind, f.tier])).toEqual([
      ["part", "A"],
      ["part", "B"],
      ["part", "C"],
    ]);
    const small = new Set(listFormats(plain(8)).map((f) => f.name));
    for (const f of listLargeFormats(plain(8)))
      expect(small.has(f.name)).toBe(false);
    for (const kind of TEMPLATE_KINDS) {
      expect(formatName(LARGE_TEMPLATES[kind], "B")).toBe("BXW1B");
    }
    expect(formatPath(formatName(largePartTemplate, "C"))).toBe("E:BXW1C.ZPL");
  });

  it("hashes: the same for every kind, any printer and either resolution's own set", () => {
    expect(listLargeFormats(plain(8)).map((f) => f.hash)).toEqual([
      "d64a61ce",
      "512a69e8",
      "6d0fcb1e",
    ]);
    expect(listLargeFormats(plain(12)).map((f) => f.hash)).toEqual([
      "e80c052b",
      "2d1aa677",
      "84fad46f",
    ]);
    for (const dpmm of [8, 12]) {
      const expected = listLargeFormats(plain(dpmm)).map((f) => f.hash);
      expect(listLargeFormats(tuned(dpmm)).map((f) => f.hash)).toEqual(
        expected,
      );
      for (const kind of TEMPLATE_KINDS) {
        for (const [i, tier] of (["A", "B", "C"] as const).entries()) {
          expect(
            formatHash(
              buildStoredFormat({
                template: LARGE_TEMPLATES[kind],
                tier,
                printer: tuned(dpmm),
              }),
            ),
          ).toBe(expected[i]);
        }
      }
    }
  });

  it("a tuned printer's offsets, nudge and module size do not reach a large label", () => {
    for (const dpmm of [8, 12]) {
      const job = (p: PrinterProfile) => ({
        template: largePartTemplate,
        tier: largeInsert.tier,
        data: largeInsert,
        printer: p,
        copies: 1,
      });
      expect(buildInlineJob(job(tuned(dpmm)))).toBe(
        buildInlineJob(job(plain(dpmm))),
      );
      expect(buildRecallJob(job(tuned(dpmm)))).toBe(
        buildRecallJob(job(plain(dpmm))),
      );
      expect(buildInlineJob(job(tuned(dpmm)))).toContain(
        dpmm === 8 ? "^PW400\n^LL320\n^LH0,0" : "^PW600\n^LL480\n^LH0,0",
      );
    }
  });

  it("a large job never meets the QR-nudge refusal", () => {
    const nudged: PrinterProfile = { ...tuned(8), qrYNudge: 40, offsetY: 90 };
    expect(() =>
      buildInlineJob({
        template: largePartTemplate,
        tier: largeInsert.tier,
        data: largeInsert,
        printer: nudged,
        copies: 1,
      }),
    ).not.toThrow();
  });

  it("v3 prints inline at magnification 5 (8 dots/mm) and 7 (12 dots/mm), at the same origin", () => {
    const longPayload = buildLabelUrl(
      "https://inventory.workshop-garage.bindex.example.com",
      "7K2Q9X",
    );
    const v3 = fitLargeLabel({
      template: largePartTemplate,
      content: largePart({ name: "Heat-set insert", code: "7K2Q9X" }),
      qrPayload: longPayload,
    });
    const at = (dpmm: number) =>
      buildInlineJob({
        template: largePartTemplate,
        tier: v3.tier,
        data: v3,
        printer: tuned(dpmm),
        copies: 1,
      });
    expect(at(8)).toContain("^FO24,146^BQN,2,5^FH^FDMM,A");
    expect(at(12)).toContain("^FO36,219^BQN,2,7^FH^FDMM,A");
    // 29 modules x 5 = 145 dots: it ends at y 291, inside the 320 dots.
    expect(146 + 29 * 5).toBe(291);
  });

  it("markGraphic is chosen by the layout: 4 per unit at 8 dots/mm, 6 at 12", () => {
    const job = (dpmm: number) =>
      buildInlineJob({
        template: largePartTemplate,
        tier: largeInsert.tier,
        data: largeInsert,
        printer: plain(dpmm),
        copies: 1,
      });
    expect(job(8)).toContain(`^FO352,272${mark4}^FS`);
    expect(job(12)).toContain(`^FO528,408${markGraphic(6).command}^FS`);
  });

  it("profileForTemplate leaves a small template's printer as it is", () => {
    const p = tuned(8);
    expect(profileForTemplate(PART_TEMPLATE, p)).toBe(p);
    expect(profileForTemplate(PLACE_TEMPLATE, p)).toBe(p);
  });

  it("profileForTemplate gives a large template its own size and none of the tuning", () => {
    expect(profileForTemplate(largePartTemplate, tuned(8))).toMatchObject({
      dpmm: 8,
      labelWidthMm: 50,
      labelHeightMm: 40,
      offsetX: 0,
      offsetY: 0,
      qrYNudge: 0,
      qrMagnification: null,
      darkness: 22,
      speed: 3,
    });
  });

  it("listFormats still returns exactly the seven small formats", () => {
    for (const dpmm of [8, 12]) {
      expect(listFormats(plain(dpmm)).map((f) => f.name)).toEqual([
        "BXP1A",
        "BXP1B",
        "BXP1C",
        "BXL1A",
        "BXL1B",
        "BXL1C",
        "BXT1A",
      ]);
    }
  });
});

describe("the 50 x 40 mm test label and character test", () => {
  const large = (
    over: Partial<PrinterProfile> = {},
    ratio = 0.56,
    baseUrl = BASE_URL,
    copies?: number,
  ) =>
    buildLargeTestLabel({
      printer: { ...printer, name: "Workshop Zebra", ...over },
      glyphWidthRatio: ratio,
      baseUrl,
      copies,
    });
  const glyph = (over: Partial<PrinterProfile> = {}, copies?: number) =>
    buildLargeGlyphTestLabel({
      printer: { ...printer, name: "Workshop Zebra", ...over },
      copies,
    });
  /** The text of each ^A0N line, in order: hero, line 2, line 3, size words, name, code. */
  const texts = (zpl: string) =>
    lines(zpl)
      .filter((line) => line.includes("^A0N"))
      .map((line) => line.replace(/^.*\^FD/, "").replace(/\^FS$/, ""));

  const LARGE_TEST_8 = [
    "^XA",
    "^CI28",
    "^PW400",
    "^LL320",
    "^LH0,0",
    "^BY2,3,1",
    "^FO0,0^GB400,320,1^FS",
    "^FO40,0^GB1,6,1^FS",
    "^FO80,0^GB1,10,1^FS",
    "^FO120,0^GB1,6,1^FS",
    "^FO160,0^GB1,10,1^FS",
    "^FO200,0^GB1,6,1^FS",
    "^FO200,314^GB1,6,1^FS",
    "^FO240,0^GB1,10,1^FS",
    "^FO240,310^GB1,10,1^FS",
    "^FO280,0^GB1,6,1^FS",
    "^FO280,314^GB1,6,1^FS",
    "^FO320,0^GB1,10,1^FS",
    "^FO320,310^GB1,10,1^FS",
    "^FO360,0^GB1,6,1^FS",
    "^FO360,314^GB1,6,1^FS",
    "^FO0,40^GB6,1,1^FS",
    "^FO394,40^GB6,1,1^FS",
    "^FO0,80^GB10,1,1^FS",
    "^FO390,80^GB10,1,1^FS",
    "^FO0,120^GB6,1,1^FS",
    "^FO394,120^GB6,1,1^FS",
    "^FO390,160^GB10,1,1^FS",
    "^FO394,200^GB6,1,1^FS",
    "^FO390,240^GB10,1,1^FS",
    "^FO394,280^GB6,1,1^FS",
    "^FO24,146^BQN,2,6^FH^FDMM,AHTTPS://BINDEX.EXAMPLE.COM/I/TEST00^FS",
    "^FO16,12^A0N,72,56^FH^FDABCDEFGHIJ^FS",
    "^FO16,88^A0N,32,22^FH^FDABCDEFGHIJKLMNOPQRSTUVWXYZ01^FS",
    "^FO198,130^A0N,32,22^FH^FDABCDEFGHIJKLMNO^FS",
    "^FO198,170^A0N,32,22^FH^FD50 X 40^FS",
    "^FO198,210^A0N,32,22^FH^FDWORKSHOP ZEBRA^FS",
    "^FO198,268^A0N,28,20^FH^FDTEST00^FS",
    `^FO352,272${markGraphic(4).command}^FS`,
    "^PQ1",
    "^XZ",
  ];
  const LARGE_TEST_12 = [
    "^XA",
    "^CI28",
    "^PW600",
    "^LL480",
    "^LH0,0",
    "^BY2,3,1",
    "^FO0,0^GB600,480,1^FS",
    "^FO60,0^GB1,9,1^FS",
    "^FO120,0^GB1,15,1^FS",
    "^FO180,0^GB1,9,1^FS",
    "^FO240,0^GB1,15,1^FS",
    "^FO300,0^GB1,9,1^FS",
    "^FO300,471^GB1,9,1^FS",
    "^FO360,0^GB1,15,1^FS",
    "^FO360,465^GB1,15,1^FS",
    "^FO420,0^GB1,9,1^FS",
    "^FO420,471^GB1,9,1^FS",
    "^FO480,0^GB1,15,1^FS",
    "^FO480,465^GB1,15,1^FS",
    "^FO540,0^GB1,9,1^FS",
    "^FO540,471^GB1,9,1^FS",
    "^FO0,60^GB9,1,1^FS",
    "^FO591,60^GB9,1,1^FS",
    "^FO0,120^GB15,1,1^FS",
    "^FO585,120^GB15,1,1^FS",
    "^FO0,180^GB9,1,1^FS",
    "^FO591,180^GB9,1,1^FS",
    "^FO585,240^GB15,1,1^FS",
    "^FO591,300^GB9,1,1^FS",
    "^FO585,360^GB15,1,1^FS",
    "^FO591,420^GB9,1,1^FS",
    "^FO36,219^BQN,2,9^FH^FDMM,AHTTPS://BINDEX.EXAMPLE.COM/I/TEST00^FS",
    "^FO24,18^A0N,108,84^FH^FDABCDEFGHIJ^FS",
    "^FO24,132^A0N,48,33^FH^FDABCDEFGHIJKLMNOPQRSTUVWXYZ01^FS",
    "^FO297,195^A0N,48,33^FH^FDABCDEFGHIJKLMNO^FS",
    "^FO297,255^A0N,48,33^FH^FD50 X 40^FS",
    "^FO297,315^A0N,48,33^FH^FDWORKSHOP ZEBRA^FS",
    "^FO297,402^A0N,42,30^FH^FDTEST00^FS",
    `^FO528,408${markGraphic(6).command}^FS`,
    "^PQ1",
    "^XZ",
  ];
  const LARGE_GLYPH_8 = [
    "^XA",
    "^CI28",
    "^PW400",
    "^LL320",
    "^LH0,0",
    "^FO16,20^A0N,56,30^FH^FD_C3_97 _C2_B0 _C3_98 _C2_B5 _C2_B7 _C3_A9 _E2_8C_80^FS",
    "^FO16,88^A0N,32,22^FH^FDX DEG DIA U  E DIA^FS",
    "^FO16,130^A0N,32,22^FH^FD50 X 40 MM^FS",
    "^PQ1",
    "^XZ",
  ];
  const LARGE_GLYPH_12 = [
    "^XA",
    "^CI28",
    "^PW600",
    "^LL480",
    "^LH0,0",
    "^FO24,30^A0N,84,45^FH^FD_C3_97 _C2_B0 _C3_98 _C2_B5 _C2_B7 _C3_A9 _E2_8C_80^FS",
    "^FO24,132^A0N,48,33^FH^FDX DEG DIA U  E DIA^FS",
    "^FO24,195^A0N,48,33^FH^FD50 X 40 MM^FS",
    "^PQ1",
    "^XZ",
  ];

  it("is the contract's bytes at 8 dots/mm, line by line", () => {
    expect(lines(large())).toEqual(LARGE_TEST_8);
    expect(large()).toBe(`${LARGE_TEST_8.join("\n")}\n`);
  });

  it("is the contract's bytes at 12 dots/mm, line by line", () => {
    expect(lines(large({ dpmm: 12 }))).toEqual(LARGE_TEST_12);
  });

  it("the character test is the contract's bytes at both resolutions", () => {
    expect(lines(glyph())).toEqual(LARGE_GLYPH_8);
    expect(lines(glyph({ dpmm: 12 }))).toEqual(LARGE_GLYPH_12);
    expect(glyph()).toBe(`${LARGE_GLYPH_8.join("\n")}\n`);
  });

  it("takes nothing of the 35 x 15 mm tuning: a tuned printer gives the bytes of a plain one", () => {
    const tuned = {
      offsetX: 6,
      offsetY: 3,
      qrYNudge: -4,
      qrMagnification: 2,
      labelWidthMm: "50",
      labelHeightMm: "40",
    };
    expect(large(tuned)).toBe(large());
    expect(large({ ...tuned, dpmm: 12 })).toBe(large({ dpmm: 12 }));
    expect(glyph(tuned)).toBe(glyph());
    expect(glyph({ ...tuned, dpmm: 12 })).toBe(glyph({ dpmm: 12 }));
    expect(lines(large(tuned))).toContain("^LH0,0");
  });

  /** What a line of the part template may hold at a glyph ratio: its tier A size's budget. */
  const budgetOf = (index: number, ratio: number) => {
    const size = LARGE_TEMPLATES.part.fields[index]?.sizes[0];
    if (!size) throw new RangeError(`The part template has no line ${index}`);
    return charBudget(size, ratio);
  };
  /** The ruler, written out: the letters A to Z, then the digits 0 to 9, twice. */
  const RULER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789".repeat(2);

  it("makes each ruler as long as a real line may be at the printer's glyph ratio", () => {
    // The contract's table (section 5.3): budgets of hero, line 2, line 3, line 4, line 5, code.
    const table: [number, number[], string][] = [
      [0.56, [10, 28, 15, 15, 15, 12], "WORKSHOP ZEBRA"],
      [0.6, [10, 27, 14, 14, 14, 12], "WORKSHOP ZEBRA"],
      [1.2, [5, 13, 7, 7, 7, 6], "WORKS.."],
    ];
    for (const [ratio, expected, name] of table) {
      const budgets = [0, 1, 2, 3, 4, 5].map((i) => budgetOf(i, ratio));
      expect(budgets, `budgets at ratio ${ratio}`).toEqual(expected);
      const printed = texts(large({}, ratio));
      expect(printed, `six lines at ratio ${ratio}`).toHaveLength(6);
      // The three rulers are exactly as long as their lines' budgets.
      for (const i of [0, 1, 2]) {
        expect(printed[i], `ruler ${i} at ratio ${ratio}`).toBe(
          RULER.slice(0, budgets[i]),
        );
      }
      // No text is longer than its budget.
      for (const [i, text] of printed.entries()) {
        expect(text.length, `line ${i} at ratio ${ratio}`).toBeLessThanOrEqual(
          budgets[i] ?? 0,
        );
      }
      // The fixed texts are printed whole (the name is cut to its budget only when it does not fit).
      expect(printed[3], `size words at ratio ${ratio}`).toBe("50 X 40");
      expect(printed[4], `name at ratio ${ratio}`).toBe(name);
      expect(printed[5], `code at ratio ${ratio}`).toBe("TEST00");
    }
    // The text lengths the label shows at each ratio.
    const lengths = (ratio: number) =>
      texts(large({}, ratio)).map((text) => text.length);
    expect(lengths(0.56)).toEqual([10, 28, 15, 7, 14, 6]);
    expect(lengths(0.6)).toEqual([10, 27, 14, 7, 14, 6]);
    expect(lengths(1.2)).toEqual([5, 13, 7, 7, 7, 6]);
    expect(texts(large({}, 0.56))[3]).toBe("50 X 40");
    // The longest ruler any ratio asks for is shorter than the ruler is.
    expect(budgetOf(1, 0.3)).toBe(54);
    expect(texts(large({}, 0.3))[1]).toHaveLength(54);
    expect(texts(large({}, 0.3))[1]).toBe(RULER.slice(0, 54));
  });

  it("never cuts the size words, and shortens the name when the ratio is high", () => {
    const zpl = large({}, 1.2);
    expect(lines(zpl)).toContain("^FO198,170^A0N,32,22^FH^FD50 X 40^FS");
    expect(texts(zpl)[4]).toBe("WORKS..");
  });

  it("a version 3 address prints at the module the job chooses and no tick enters the QR's quiet zone", () => {
    const base = "https://bindex-workshop-inventory.example.com";
    const at8 = lines(large({}, 0.56, base));
    expect(at8.some((line) => line.includes("^BQN,2,5^"))).toBe(true);
    const at12 = lines(large({ dpmm: 12 }, 0.56, base));
    expect(at12.some((line) => line.includes("^BQN,2,7^"))).toBe(true);
    for (const [zpl, dpmm, mag] of [
      [at8, 8, 5],
      [at12, 12, 7],
    ] as const) {
      const layout = LARGE_TEMPLATES.part;
      const scale = dpmm / 8;
      const qx = Math.round(layout.qr.x * scale);
      const qy = Math.round(layout.qr.y * scale);
      const quiet = 4 * mag;
      const side = 29 * mag;
      const [w, h] = [
        Math.round(layout.width * scale),
        Math.round(layout.height * scale),
      ];
      let ticks = 0;
      for (const line of zpl) {
        const m = /^\^FO(\d+),(\d+)\^GB(\d+),(\d+),1\^FS$/.exec(line);
        if (!m) continue;
        const [x, y, bw, bh] = m.slice(1).map(Number) as [
          number,
          number,
          number,
          number,
        ];
        if (x === 0 && y === 0 && bw === w && bh === h) continue;
        ticks += 1;
        const overlapsX = x < qx + side + quiet && qx - quiet < x + bw;
        const overlapsY = y < qy + side + quiet && qy - quiet < y + bh;
        expect(overlapsX && overlapsY, line).toBe(false);
      }
      expect(ticks).toBeGreaterThan(0);
    }
    // The frame, exactly (contract 5.2): the border, then every tick left standing, in the builder's order.
    const frame = (zpl: readonly string[]) =>
      zpl.filter((line) => /^\^FO\d+,\d+\^GB/.test(line));
    // At 8 dots/mm the bottom edge keeps the 5 mm ticks at 5 and 15 mm (x 40 and 120, 6 dots long)
    // and drops the 10 and 20 mm ones (x 80 and 160, 10 dots long); the left edge drops its ticks from y 160 down.
    const bottom8 = at8.filter((line) => /^\^FO\d+,31\d\^GB/.test(line));
    expect(bottom8).toEqual([
      "^FO40,314^GB1,6,1^FS",
      "^FO120,314^GB1,6,1^FS",
      "^FO200,314^GB1,6,1^FS",
      "^FO240,310^GB1,10,1^FS",
      "^FO280,314^GB1,6,1^FS",
      "^FO320,310^GB1,10,1^FS",
      "^FO360,314^GB1,6,1^FS",
    ]);
    expect(at8).toContain("^FO40,314^GB1,6,1^FS");
    expect(at8).toContain("^FO120,314^GB1,6,1^FS");
    expect(at8).not.toContain("^FO80,310^GB1,10,1^FS");
    expect(at8).not.toContain("^FO160,310^GB1,10,1^FS");
    expect(frame(at8)).toEqual([
      "^FO0,0^GB400,320,1^FS",
      "^FO40,0^GB1,6,1^FS",
      "^FO40,314^GB1,6,1^FS",
      "^FO80,0^GB1,10,1^FS",
      "^FO120,0^GB1,6,1^FS",
      "^FO120,314^GB1,6,1^FS",
      "^FO160,0^GB1,10,1^FS",
      "^FO200,0^GB1,6,1^FS",
      "^FO200,314^GB1,6,1^FS",
      "^FO240,0^GB1,10,1^FS",
      "^FO240,310^GB1,10,1^FS",
      "^FO280,0^GB1,6,1^FS",
      "^FO280,314^GB1,6,1^FS",
      "^FO320,0^GB1,10,1^FS",
      "^FO320,310^GB1,10,1^FS",
      "^FO360,0^GB1,6,1^FS",
      "^FO360,314^GB1,6,1^FS",
      "^FO0,40^GB6,1,1^FS",
      "^FO394,40^GB6,1,1^FS",
      "^FO0,80^GB10,1,1^FS",
      "^FO390,80^GB10,1,1^FS",
      "^FO0,120^GB6,1,1^FS",
      "^FO394,120^GB6,1,1^FS",
      "^FO390,160^GB10,1,1^FS",
      "^FO394,200^GB6,1,1^FS",
      "^FO390,240^GB10,1,1^FS",
      "^FO394,280^GB6,1,1^FS",
    ]);
    // At 12 dots/mm (module 7, a quiet zone of 28 dots) the zone reaches no bottom tick (they start at y 465),
    // so all nine stay; the left edge keeps y 60, 120 and 180 and drops 240 and below.
    expect(frame(at12)).toEqual([
      "^FO0,0^GB600,480,1^FS",
      "^FO60,0^GB1,9,1^FS",
      "^FO60,471^GB1,9,1^FS",
      "^FO120,0^GB1,15,1^FS",
      "^FO120,465^GB1,15,1^FS",
      "^FO180,0^GB1,9,1^FS",
      "^FO180,471^GB1,9,1^FS",
      "^FO240,0^GB1,15,1^FS",
      "^FO240,465^GB1,15,1^FS",
      "^FO300,0^GB1,9,1^FS",
      "^FO300,471^GB1,9,1^FS",
      "^FO360,0^GB1,15,1^FS",
      "^FO360,465^GB1,15,1^FS",
      "^FO420,0^GB1,9,1^FS",
      "^FO420,471^GB1,9,1^FS",
      "^FO480,0^GB1,15,1^FS",
      "^FO480,465^GB1,15,1^FS",
      "^FO540,0^GB1,9,1^FS",
      "^FO540,471^GB1,9,1^FS",
      "^FO0,60^GB9,1,1^FS",
      "^FO591,60^GB9,1,1^FS",
      "^FO0,120^GB15,1,1^FS",
      "^FO585,120^GB15,1,1^FS",
      "^FO0,180^GB9,1,1^FS",
      "^FO591,180^GB9,1,1^FS",
      "^FO585,240^GB15,1,1^FS",
      "^FO591,300^GB9,1,1^FS",
      "^FO585,360^GB15,1,1^FS",
      "^FO591,420^GB9,1,1^FS",
    ]);
  });

  it("is the same job as a real 50 x 40 mm label with the frame lines added", () => {
    const payload = buildLabelUrl(BASE_URL, "TEST00");
    for (const [ratio, name] of [
      [0.56, "WORKSHOP ZEBRA"],
      [1.2, "WORKS.."],
    ] as const) {
      const zpl = large({}, ratio, BASE_URL, 3);
      const rest = lines(zpl).filter((line) => !/^\^FO\d+,\d+\^GB/.test(line));
      // The six lines, made here from the written-out ruler, the budgets and the fixed texts
      // (contract 5.1), not read back from the label.
      const expected = [
        RULER.slice(0, budgetOf(0, ratio)),
        RULER.slice(0, budgetOf(1, ratio)),
        RULER.slice(0, budgetOf(2, ratio)),
        "50 X 40",
        name,
        "TEST00",
      ];
      const job = buildInlineJob({
        template: LARGE_TEMPLATES.part,
        tier: "A",
        data: { qrPayload: payload, lines: expected },
        printer: { ...printer, name: "Workshop Zebra" },
        copies: 3,
      });
      expect(rest, `ratio ${ratio}`).toEqual(lines(job));
      // The frame is placed directly after ^BY, where the 35 x 15 mm test label has its border.
      const all = lines(zpl);
      expect(all[all.indexOf("^BY2,3,1") + 1]).toBe("^FO0,0^GB400,320,1^FS");
    }
  });

  it("refuses a base URL whose address cannot be a QR code, with today's sentence", () => {
    expect(() => large({}, 0.56, "https://bindex.example.com/?a=b")).toThrow(
      ValidationError,
    );
    expect(() => large({}, 0.56, "https://bindex.example.com/?a=b")).toThrow(
      /^The base URL cannot be encoded in a label QR code \(invalid-characters\)$/,
    );
    expect(() =>
      buildTestLabel({ printer, baseUrl: "https://bindex.example.com/?a=b" }),
    ).toThrow(
      /^The base URL cannot be encoded in a label QR code \(invalid-characters\)$/,
    );
  });

  it("asks for as many copies as it is told, within the limit", () => {
    expect(lines(large({}, 0.56, BASE_URL, 2)).at(-2)).toBe("^PQ2");
    expect(lines(glyph({}, 2)).at(-2)).toBe("^PQ2");
    expect(() => large({}, 0.56, BASE_URL, MAX_COPIES + 1)).toThrow(
      ValidationError,
    );
    expect(() => glyph({}, 0)).toThrow(ValidationError);
  });

  it("states a resolution it does not support the way the other labels do", () => {
    expect(() => large({ dpmm: 6 })).toThrow(ValidationError);
    expect(() => glyph({ dpmm: 6 })).toThrow(ValidationError);
  });

  it("is what design/label-spec.json large.testLabel says", () => {
    const spec = JSON.parse(
      readFileSync(
        fileURLToPath(
          new URL("../../../design/label-spec.json", import.meta.url),
        ),
        "utf8",
      ),
    ) as {
      large: {
        testLabel: {
          template: string;
          tier: string;
          ruler: string;
          lines: Record<string, string>;
          border: { thickness: number };
          ticks: {
            everyMm: number;
            lengthMm: Record<string, number>;
            notInQrQuietZone: boolean;
          };
        };
        characterTest: {
          glyphs: { field: string; tier: string };
          folded: { field: string };
          sizeWords: { x: string; y: string; text: string };
        };
      };
    };
    const { testLabel, characterTest } = spec.large;
    expect(testLabel.template).toBe("part");
    expect(testLabel.tier).toBe("A");
    expect(testLabel.border.thickness).toBe(1);
    expect(testLabel.ticks).toEqual({
      everyMm: 5,
      lengthMm: { "5": 0.75, "10": 1.25 },
      notInQrQuietZone: true,
    });
    // The ruler, the lines' words and the tier are the builder's.
    const text = texts(large({}, 0.3));
    const ruler = testLabel.ruler.repeat(2);
    expect(text[0]).toBe(ruler.slice(0, text[0]?.length));
    expect(text[1]).toBe(ruler.slice(0, text[1]?.length));
    expect(text[2]).toBe(ruler.slice(0, text[2]?.length));
    expect(testLabel.lines).toEqual({
      hero: "ruler",
      line2: "ruler",
      line3: "ruler",
      line4: "50 X 40",
      line5: "printer name, upper case, folded",
      code: "TEST00",
    });
    expect(text[3]).toBe(testLabel.lines.line4);
    expect(text[5]).toBe(testLabel.lines.code);
    // Tier A's hero size is the one the rulers are fitted to.
    expect(resolveFields(LARGE_TEMPLATES.part, "A")[0]?.h).toBe(72);
    expect(lines(large())).toContain("^FO16,12^A0N,72,56^FH^FDABCDEFGHIJ^FS");
    expect(characterTest.glyphs).toEqual({ field: "hero", tier: "C" });
    expect(characterTest.folded).toEqual({ field: "line2" });
    expect(characterTest.sizeWords).toEqual({
      x: "line2",
      y: "line3",
      text: "50 X 40 MM",
    });
    expect(texts(glyph())[2]).toBe(characterTest.sizeWords.text);
  });
});
