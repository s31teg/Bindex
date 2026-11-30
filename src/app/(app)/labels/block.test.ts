import { beforeEach, describe, expect, it, vi } from "vitest";
import { setSetting } from "@/server/services/settings";
import { addSupplierLink } from "@/server/services/suppliers";
import { resetData, setupTestDb } from "../../../../test/helpers/db";
import {
  makeItem,
  makeLocation,
  makePrinter,
} from "../../../../test/helpers/factories";

const request = vi.hoisted(() => ({
  copies: undefined as string | undefined,
  failPrinter: null as Error | null,
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "bindex_label_copies" && request.copies !== undefined
        ? { name, value: request.copies }
        : undefined,
  }),
}));

// A refusal from a service, to see what the block says for it.
vi.mock("@/server/printing/printers", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/server/printing/printers")>();
  return {
    ...original,
    getDefaultPrinter: async (
      ...args: Parameters<typeof original.getDefaultPrinter>
    ) => {
      if (request.failPrinter) throw request.failPrinter;
      return original.getDefaultPrinter(...args);
    },
  };
});

import { ConflictError } from "@/server/errors";
import { setLargeLabels, setRoll } from "@/server/printing/rolls";
import { addGrid, arrangeBins } from "@/server/services/bins";
import { createLocation } from "@/server/services/locations";
import { loadLabelBlock, rollLine } from "./block";

const t = setupTestDb();

beforeEach(async () => {
  await resetData(t.db);
  await setSetting(t.db, "publicBaseUrl", "https://bindex.example.com");
  request.copies = undefined;
  request.failPrinter = null;
});

async function ready(target: Parameters<typeof loadLabelBlock>[1]) {
  const block = await loadLabelBlock(t.db, target);
  if (block.status !== "ready") {
    throw new Error(`expected a ready block, got ${block.status}`);
  }
  return block.controls;
}

describe("loadLabelBlock", () => {
  it("is everything LabelControls needs for a part: its label, its code, the printer and the copies", async () => {
    const printer = await makePrinter(t.db, { name: "Workshop Zebra" });
    const item = await makeItem(t.db, {
      name: "Heat-set insert",
      spec: "M3×5×4",
      material: "Brass",
    });
    request.copies = "3";
    const controls = await ready({ itemId: item.id });
    expect(controls.target).toEqual({ itemId: item.id });
    expect(controls.code).toMatch(/^[0-9A-Z]{6}$/);
    expect(controls.template.kind).toBe("part");
    expect(controls.data.lines.join(" ")).toContain("HEAT-SET INSERT");
    expect(controls.data.qrPayload).toBe(
      `HTTPS://BINDEX.EXAMPLE.COM/I/${controls.code}`,
    );
    expect(controls.printerName).toBe(printer.name);
    expect(controls.defaultCopies).toBe(3);
    expect(controls.dpmm).toBe(8);
    expect(controls.bag).toEqual({ on: false, qty: null });
    // Plain data: it crosses to the browser as it is.
    expect(JSON.parse(JSON.stringify(controls))).toEqual(controls);
  });

  it("without a printer: no name, and one copy when the cookie says nothing", async () => {
    const item = await makeItem(t.db);
    const controls = await ready({ itemId: item.id });
    expect(controls.printerName).toBeNull();
    expect(controls.defaultCopies).toBe(1);
  });

  it("a bagged part states its quantity on the label, and the bag is on", async () => {
    const item = await makeItem(t.db, {
      name: "Heat-set insert",
      spec: "M3×5×4",
      material: "Brass",
      labelQty: 20,
    });
    const controls = await ready({ itemId: item.id });
    expect(controls.bag).toEqual({ on: true, qty: 20 });
    expect(controls.data.lines.join(" ")).toContain("20 PCS");
  });

  it("starts the bag from the pack size when the part has one and no bag quantity", async () => {
    const item = await makeItem(t.db, { name: "Heat-set insert" });
    await addSupplierLink(t.db, item.id, {
      url: "https://shop.example.net/p/1",
      packQty: 20,
    });
    const controls = await ready({ itemId: item.id });
    expect(controls.bag).toEqual({ on: false, qty: 20 });
    expect(controls.data.lines.join(" ")).not.toContain("PCS");
  });

  it("a tool has no bag, and its label is the tool label", async () => {
    const item = await makeItem(t.db, { kind: "tool", name: "Flush cutters" });
    const controls = await ready({ itemId: item.id });
    expect(controls.bag).toBeNull();
    expect(controls.template.kind).toBe("tool");
  });

  it("a place has no bag, and its label is the place label", async () => {
    const box = await makeLocation(t.db, { kind: "box", name: "Box 02" });
    const controls = await ready({ locationId: box.id });
    expect(controls.target).toEqual({ locationId: box.id });
    expect(controls.bag).toBeNull();
    expect(controls.template.kind).toBe("place");
    expect(controls.data.lines.join(" ")).toContain("BOX 02");
  });

  it("says when no label address is set", async () => {
    const item = await makeItem(t.db);
    await t.db.execute("delete from app_settings" as never);
    expect(await loadLabelBlock(t.db, { itemId: item.id })).toEqual({
      status: "no-address",
    });
  });

  it("says why a label cannot be made when the address does not fit the QR code", async () => {
    const item = await makeItem(t.db);
    const host = Array.from({ length: 6 }, () => "a".repeat(50)).join(".");
    await setSetting(t.db, "publicBaseUrl", `https://${host}.example.com`);
    const block = await loadLabelBlock(t.db, { itemId: item.id });
    expect(block.status).toBe("unmakeable");
    if (block.status !== "unmakeable") return;
    expect(block.warnings.join(" ")).toMatch(/address in the QR code/);
  });

  it("is not-found for an item or a place that does not exist", async () => {
    expect(
      await loadLabelBlock(t.db, {
        itemId: "f08df3a1-99de-41a2-a818-c66d0f259c4e",
      }),
    ).toEqual({ status: "not-found" });
    expect(
      await loadLabelBlock(t.db, {
        locationId: "f08df3a1-99de-41a2-a818-c66d0f259c4e",
      }),
    ).toEqual({ status: "not-found" });
  });

  it("carries a service's refusal as its message", async () => {
    const item = await makeItem(t.db);
    request.failPrinter = new ConflictError("The printer is being changed");
    expect(await loadLabelBlock(t.db, { itemId: item.id })).toEqual({
      status: "error",
      message: "The printer is being changed",
    });
  });

  it("carries a bin's advice, and no other block has the key", async () => {
    await makePrinter(t.db, { name: "Workshop Zebra" });
    const place = await createLocation(t.db, {
      kind: "drawer",
      name: "Drawer 2",
    });
    await addGrid(t.db, place.id, 12, 18);
    const made = await arrangeBins(t.db, place.id, [
      { op: "add", rect: { rowIdx: 0, colIdx: 0, rowSpan: 10, colSpan: 2 } },
      { op: "add", rect: { rowIdx: 0, colIdx: 2, rowSpan: 2, colSpan: 1 } },
    ]);
    const [whole, half] = made.bins;
    const wide = await ready({ locationId: whole?.id as string });
    expect(wide.advice).toBe(
      "Stick it on the bin's label tab, where you see it from above, or on the front wall of a bin 3U or taller.",
    );
    expect(wide.data.lines.at(-1)).toBe("BIN 1x5");
    const narrow = await ready({ locationId: half?.id as string });
    expect(narrow.advice).toBe(
      "Stick it on the side wall or on top of a lid: it is wider than this bin's front.",
    );
    const plain = await ready({ locationId: place.id });
    expect("advice" in plain).toBe(false);
  });

  it("lets an unexpected error through", async () => {
    const item = await makeItem(t.db);
    request.failPrinter = new Error("boom");
    await expect(loadLabelBlock(t.db, { itemId: item.id })).rejects.toThrow(
      "boom",
    );
  });
});

describe("the label block with two sizes", () => {
  const insert = () =>
    makeItem(t.db, {
      name: "Digital calipers",
      kind: "tool",
      spec: "150 mm",
      brand: "Brand X",
    });

  it("setting off: the block is exactly today's, large and roll null, afterPrint close", async () => {
    await makePrinter(t.db, { name: "ZD420-203dpi" });
    const controls = await ready({ itemId: (await insert()).id });
    expect(controls.large).toBeNull();
    expect(controls.roll).toBeNull();
    expect(controls.afterPrint).toBe("close");
    expect(Object.keys(controls).sort()).toEqual(
      [
        "afterPrint",
        "bag",
        "code",
        "data",
        "defaultCopies",
        "dpmm",
        "glyphWidthRatio",
        "large",
        "printerName",
        "roll",
        "target",
        "template",
        "warnings",
      ].sort(),
    );
  });

  it("setting on: both fittings, the roll line for one printer, and the primary is the roll's size", async () => {
    await setLargeLabels(t.db, true);
    const printer = await makePrinter(t.db, { name: "ZD420-203dpi" });
    const item = await insert();
    let controls = await ready({ itemId: item.id });
    expect(controls.large?.data.lines[0]).toBe("DIGITAL CALIPERS");
    expect(controls.large?.data.lines[1]).toBe("150 MM");
    expect(controls.large?.data.lines.at(-1)).toBe(controls.code);
    expect(controls.large?.data.tier).toBe("B");
    expect(controls.large?.data.qrPayload).toBe(controls.data.qrPayload);
    expect(controls.large?.warnings).toEqual([]);
    // The small label is as it was.
    expect(controls.template.kind).toBe("tool");
    expect(controls.roll).toEqual({
      line: "ZD420-203dpi has the 35 × 15 mm roll in.",
      primary: "35x15",
    });
    await setRoll(t.db, printer.id, "50x40");
    controls = await ready({ itemId: item.id });
    expect(controls.roll).toEqual({
      line: "ZD420-203dpi has the 50 × 40 mm roll in.",
      primary: "50x40",
    });
    expect(JSON.parse(JSON.stringify(controls))).toEqual(controls);
  });

  it("setting on, two printers: each size names the printer it goes to, or that none has the roll", async () => {
    await setLargeLabels(t.db, true);
    const first = await makePrinter(t.db, { name: "Small one" });
    const second = await makePrinter(t.db, { name: "Large one" });
    const item = await insert();
    let controls = await ready({ itemId: item.id });
    expect(controls.roll).toEqual({
      line: "35 × 15 mm prints on Small one. No printer has the 50 × 40 mm roll in.",
      primary: "35x15",
    });
    await setRoll(t.db, second.id, "50x40");
    controls = await ready({ itemId: item.id });
    expect(controls.roll?.line).toBe(
      "35 × 15 mm prints on Small one. 50 × 40 mm prints on Large one.",
    );
    // The primary follows the roll in the default printer.
    await setRoll(t.db, first.id, "50x40");
    controls = await ready({ itemId: item.id });
    expect(controls.roll).toEqual({
      line: "No printer has the 35 × 15 mm roll in. 50 × 40 mm prints on Small one.",
      primary: "50x40",
    });
  });

  it("setting on, no printer: both previews, no roll line", async () => {
    await setLargeLabels(t.db, true);
    const controls = await ready({ itemId: (await insert()).id });
    expect(controls.printerName).toBeNull();
    expect(controls.roll).toBeNull();
    expect(controls.large?.data.lines[0]).toBe("DIGITAL CALIPERS");
  });

  it("a place has a large label too: its name is the hero", async () => {
    await setLargeLabels(t.db, true);
    const box = await makeLocation(t.db, { kind: "box", name: "Box 02" });
    const controls = await ready({ locationId: box.id });
    expect(controls.large?.data.lines[0]).toBe("BOX 02");
    expect(controls.large?.data.lines.at(-1)).toBe(controls.code);
  });

  it("afterPrint follows the setting: close unless stay is chosen", async () => {
    const item = await insert();
    expect((await ready({ itemId: item.id })).afterPrint).toBe("close");
    await setSetting(t.db, "labelSheetAfterPrint", "stay");
    expect((await ready({ itemId: item.id })).afterPrint).toBe("stay");
    await setSetting(t.db, "labelSheetAfterPrint", "close");
    expect((await ready({ itemId: item.id })).afterPrint).toBe("close");
  });
});

describe("rollLine", () => {
  const a = { id: "a", name: "Alpha" };
  const b = { id: "b", name: "Beta" };
  const on = (rolls: Record<string, "35x15" | "50x40">) => ({
    enabled: true,
    rolls,
  });

  it("is null with no printer", () => {
    expect(rollLine(on({}), [])).toBeNull();
  });

  it("one printer: its roll in words; the primary is that size", () => {
    expect(rollLine(on({}), [a])).toEqual({
      line: "Alpha has the 35 × 15 mm roll in.",
      primary: "35x15",
    });
    expect(rollLine(on({ a: "50x40" }), [a])).toEqual({
      line: "Alpha has the 50 × 40 mm roll in.",
      primary: "50x40",
    });
  });

  it("several printers: one sentence per size, 35 × 15 mm first, the default printer decides the primary", () => {
    expect(rollLine(on({ b: "50x40" }), [a, b])).toEqual({
      line: "35 × 15 mm prints on Alpha. 50 × 40 mm prints on Beta.",
      primary: "35x15",
    });
    expect(rollLine(on({ a: "50x40", b: "50x40" }), [a, b])).toEqual({
      line: "No printer has the 35 × 15 mm roll in. 50 × 40 mm prints on Alpha.",
      primary: "50x40",
    });
  });
});
