import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  buildLabelUrl,
  checkQrPayload,
  fitLabel,
  getTemplate,
  LAYOUT_VERSION,
  layoutFor,
  partLabel,
  placeLabel,
  renderLabelSvg,
  toolLabel,
} from "@/lib/labels";
import {
  buildGlyphTestLabel,
  buildInlineJob,
  buildMediaSetup,
  buildRecallJob,
  buildTestLabel,
  listFormats,
  type PrinterProfile,
} from "./zpl";

/**
 * The 35 x 15 mm labels do not change by a dot. This test records every output
 * the 35 x 15 mm code produces for 36 labels (the fit, the preview, the inline
 * and recall jobs) at 8 and 12 dots/mm, on a plain and a tuned printer, at two
 * glyph ratios, with ASCII folding on and off and for two QR payloads, plus the
 * stored formats and their hashes, the media set-up, the test label and the
 * glyph test. The fixture holds the first 16 hex digits of each output's
 * sha256 and the sha256 of the whole record. Write it again, deliberately, with
 * BINDEX_WRITE_PIN=1; a change that is not meant to touch these labels must
 * leave it as it is.
 */

const FIXTURE = fileURLToPath(
  new URL("../../../test/fixtures/labels-35x15.sha256.json", import.meta.url),
);

/**
 * The whole record, as recorded from the code before the 50 x 40 mm label was
 * added. Two example texts in the list below were made up again (no maker's
 * name in the project), so the hash is not the one the design first recorded;
 * it was written from the untouched code with these texts.
 */
const RECORD_SHA256 =
  "065843bbd338e896070b767fd89932f0db6b1a624aaf60254e7ec4a8605fd17f";

const sha256 = (text: string) =>
  createHash("sha256").update(text).digest("hex");

const texts = [
  partLabel({ spec: "M3×5×4", name: "Heat-set insert", material: "Brass" }),
  partLabel({
    spec: "M3×5×4",
    name: "Heat-set insert",
    material: "Brass",
    labelQty: 20,
  }),
  partLabel({ spec: "M3×8", name: "Socket Head Cap Screw" }),
  partLabel({ spec: "608-2RS", name: "Ball bearing", material: "Steel" }),
  partLabel({
    spec: "M4×6×5",
    name: "Round Threaded Brass Heat-Insert Nut",
    material: "Brass",
  }),
  partLabel({
    spec: "M4×6×5",
    name: "Round Threaded Brass Heat-Insert Nut",
    material: "Brass",
    labelQty: 1500,
  }),
  partLabel({
    spec: "M3×0.5×12 DIN 912 A2-70",
    name: "Socket cap screw",
    material: "Steel",
  }),
  partLabel({ name: "Isopropyl alcohol 99.9 %" }),
  partLabel({
    name: "Extraordinarily-long-unbreakable-part-name-without-spaces",
  }),
  partLabel({
    spec: "Ø8 mm",
    name: "Rod end µ-bearing",
    material: "Edelstahl ß",
  }),
  partLabel({
    spec: "10 µF",
    name: "Capacitor 25 V °C rated",
    material: "Électrolytique",
  }),
  partLabel({ spec: "⌀3", name: "Dowel pin", material: "", labelQty: 50 }),
  partLabel({ spec: "M2", name: "Nut", material: "Nylon", labelQty: 0 }),
  partLabel({
    spec: "WWWWWWWWWWWWW",
    name: "MMMMMMMMMMMMMMMMMMMMMM",
    material: "WWWWWWWWWWWWWW",
  }),
  partLabel({ spec: "", name: "", material: "" }),
  partLabel({ spec: "日本", name: "ネジ", material: "鉄" }),
  partLabel({
    spec: "M3_^~",
    name: "Under_score ^caret ~tilde",
    material: "x",
  }),
  placeLabel({
    name: "Box 01",
    pathTail: "Office / Shelf A",
    kindText: "ORGANISER 6×4",
  }),
  placeLabel({
    name: "Drawer 2",
    pathTail: "Garage / Tool cabinet",
    kindText: "DRAWER",
  }),
  placeLabel({
    name: "Under-bench left cupboard",
    pathTail: "Workshop / North wall / Bench",
    kindText: "CABINET",
  }),
  placeLabel({ name: "Shelf", pathTail: "", kindText: "SHELF" }),
  placeLabel({ name: "Ø Bin", pathTail: "Größe / Ünter", kindText: "BOX" }),
  placeLabel({
    name: "Compartment A1",
    pathTail: "Box 01",
    kindText: "COMPARTMENT",
  }),
  placeLabel({ name: "Room", pathTail: "", kindText: "ROOM" }),
  toolLabel({ name: "2.5 mm hex driver", meta: "Hex drivers" }),
  toolLabel({ name: "Digital calipers 150 mm" }),
  toolLabel({
    name: "Cordless drill driver 18 V brushless combi",
    meta: "Brand X",
  }),
  toolLabel({ name: "Soldering iron", meta: "350 °C" }),
  toolLabel({ name: "Supercalifragilisticexpialidocious" }),
  toolLabel({ name: "Ø 10 mm drill", meta: "HSS-Co ×5" }),
  toolLabel({ name: "A", meta: "" }),
  partLabel({
    spec: "1/4-20",
    name: "UNC set screw",
    material: "Black oxide",
    labelQty: 100,
  }),
  partLabel({
    spec: "M5",
    name: "Washer",
    material: "Zinc plated steel washer",
    labelQty: 200,
  }),
  placeLabel({
    name: "Drawer 12 of the very tall cabinet",
    pathTail: "X",
    kindText: "ORGANISER 10×12",
  }),
  toolLabel({ name: "Pliers", meta: "Brand X long-nose 125 mm" }),
  partLabel({ spec: "M3x5x4", name: "heat-set insert", material: "brass" }),
];

const printer = (dpmm: number, tuned: boolean): PrinterProfile => ({
  name: "ZD420-203dpi",
  dpmm,
  labelWidthMm: "35",
  labelHeightMm: "15",
  mediaTracking: "gap",
  offsetX: tuned ? 6 : 0,
  offsetY: tuned ? 3 : 0,
  qrYNudge: tuned ? -4 : 0,
  qrMagnification: tuned ? 2 : null,
  darkness: tuned ? 22 : null,
  speed: tuned ? 3 : null,
});

const payloads = [
  buildLabelUrl("https://bindex.example.com", "7K2Q9X"),
  buildLabelUrl(
    "https://inventory.workshop-garage.bindex.example.com",
    "7K2Q9X",
  ),
];

function record(): Record<string, string> {
  const rec: Record<string, string> = {};
  for (const dpmm of [8, 12]) {
    for (const tuned of [false, true]) {
      const p = printer(dpmm, tuned);
      const k0 = `${dpmm}/${tuned ? "tuned" : "plain"}`;
      for (const f of listFormats(p)) {
        rec[`${k0} fmt ${f.name}`] = f.zpl;
        rec[`${k0} hash ${f.name}`] = f.hash;
      }
      for (const f of listFormats(p, { showMark: false })) {
        rec[`${k0} fmt-nomark ${f.name}`] = f.zpl;
      }
      rec[`${k0} media`] = buildMediaSetup(p, { persist: true });
      rec[`${k0} test`] = buildTestLabel({
        printer: p,
        baseUrl: "https://bindex.example.com",
      });
      rec[`${k0} glyph`] = buildGlyphTestLabel({ printer: p });
      texts.forEach((text, i) => {
        for (const ratio of [0.56, 0.6]) {
          for (const fold of [true, false]) {
            payloads.forEach((payload, pi) => {
              const template = getTemplate(text.kind);
              const fitted = fitLabel({
                template,
                text,
                qrPayload: payload,
                options: { glyphWidthRatio: ratio, asciiFold: fold },
              });
              const k = `${k0} r${ratio} f${fold} p${pi} #${i}`;
              rec[`${k} fit`] = JSON.stringify(fitted);
              rec[`${k} svg`] = renderLabelSvg(template, fitted, {
                dpmm,
                glyphWidthRatio: ratio,
                qrMagnification: p.qrMagnification,
              });
              try {
                rec[`${k} inline`] = buildInlineJob({
                  template,
                  tier: fitted.tier,
                  data: fitted,
                  printer: p,
                  copies: 3,
                });
              } catch (e) {
                rec[`${k} inline`] = `ERR ${(e as Error).message}`;
              }
              const layout = layoutFor(template, {
                dpmm,
                qrMagnification: p.qrMagnification,
              });
              if (checkQrPayload(payload, layout).fit === "v2") {
                try {
                  rec[`${k} recall`] = buildRecallJob({
                    template,
                    tier: fitted.tier,
                    data: fitted,
                    printer: p,
                    copies: 1,
                  });
                } catch (e) {
                  rec[`${k} recall`] = `ERR ${(e as Error).message}`;
                }
              }
            });
          }
        }
      });
    }
  }
  return rec;
}

interface Pin {
  recordSha256: string;
  count: number;
  entries: Record<string, string>;
}

describe("35 x 15 mm labels", () => {
  it("outputs are byte-identical to the pinned record", () => {
    const rec = record();
    const entries: Record<string, string> = {};
    for (const [key, value] of Object.entries(rec)) {
      entries[key] = sha256(value).slice(0, 16);
    }
    const pin: Pin = {
      recordSha256: sha256(JSON.stringify(rec, null, 1)),
      count: Object.keys(rec).length,
      entries,
    };
    if (process.env.BINDEX_WRITE_PIN === "1") {
      writeFileSync(FIXTURE, `${JSON.stringify(pin, null, 2)}\n`);
    }
    const fixture = JSON.parse(readFileSync(FIXTURE, "utf8")) as Pin;
    const firstDifferent = Object.keys({ ...fixture.entries, ...entries }).find(
      (key) => fixture.entries[key] !== entries[key],
    );
    expect(firstDifferent, "first output that differs").toBeUndefined();
    expect(pin.count).toBe(fixture.count);
    expect(pin.recordSha256).toBe(fixture.recordSha256);
    expect(fixture.recordSha256).toBe(RECORD_SHA256);
  });

  it("keeps the layout version and the seven stored formats", () => {
    expect(LAYOUT_VERSION).toBe(1);
    const names = [
      "BXP1A",
      "BXP1B",
      "BXP1C",
      "BXL1A",
      "BXL1B",
      "BXL1C",
      "BXT1A",
    ];
    const hashes: Record<number, string[]> = {
      8: [
        "e8aab36c",
        "76360b69",
        "f688a634",
        "6e5fb91f",
        "fc484f0e",
        "8cf22a93",
        "4122b10a",
      ],
      12: [
        "409055d2",
        "22e85d93",
        "d1accc0b",
        "fe757597",
        "ce1c858d",
        "c0775db7",
        "9adfcda6",
      ],
    };
    for (const dpmm of [8, 12]) {
      const formats = listFormats(printer(dpmm, false));
      expect(formats.map((f) => f.name)).toEqual(names);
      expect(formats.map((f) => f.hash)).toEqual(hashes[dpmm]);
    }
  });
});
