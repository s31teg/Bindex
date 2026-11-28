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
import { loadLabelBlock } from "./block";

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

  it("lets an unexpected error through", async () => {
    const item = await makeItem(t.db);
    request.failPrinter = new Error("boom");
    await expect(loadLabelBlock(t.db, { itemId: item.id })).rejects.toThrow(
      "boom",
    );
  });
});
