import { eq } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import type { ScanLookup } from "@/components/scan/types";
import { formatLooseDate } from "@/lib/loose";
import {
  itemBarcodes,
  labelPrintJobs,
  photos,
  stockMovements,
} from "@/server/db/schema";
import { ConflictError, NotFoundError, ValidationError } from "@/server/errors";
import { setLargeLabels, setRoll } from "@/server/printing/rolls";
import { setZebraTimeouts } from "@/server/printing/zebra-client";
import { listBarcodes, rememberBarcode } from "@/server/services/barcodes";
import { createItem, getItem } from "@/server/services/items";
import {
  archiveLocation,
  createBox,
  createLocation,
} from "@/server/services/locations";
import { setSetting } from "@/server/services/settings";
import {
  adjustStock,
  listMovements,
  undoMovement,
} from "@/server/services/stock";
import { addSupplierLink } from "@/server/services/suppliers";
import { resetData, setupTestDb, warmPool } from "../../../../test/helpers/db";
import { makePrinter } from "../../../../test/helpers/factories";
import {
  type FakeZebra,
  startFakeZebra,
} from "../../../../test/helpers/fake-zebra";
import { putAwayWorld } from "../../../../test/helpers/put-away-world";
import { printLabelHandler } from "../labels/handlers";
import { printLabelSchema } from "../labels/schemas";
import {
  findToPairHandler,
  forgetPairingHandler,
  lookupHandler,
  pairByLabelHandler,
  pairHandler,
  putAwayHandler,
  putPlacesHandler,
  putViewHandler,
  undoHandler,
} from "./handlers";
import {
  findToPairSchema,
  forgetPairingSchema,
  lookupSchema,
  pairByLabelSchema,
  pairSchema,
  putPlacesSchema,
  putStockSchema,
  putViewSchema,
  undoSchema,
} from "./schemas";

/** Put away's server side (design-spec amendment 45): the view, Add, pairing, undo and the lookup's answers. */

const t = setupTestDb();
const actor = "user:test";
const ctx = () => ({ db: t.db, actor });
const BASE = "https://bindex.example.com";

type World = Awaited<ReturnType<typeof putAwayWorld>>;
let w: World;

let restoreTimeouts: () => void;
beforeAll(() => {
  restoreTimeouts = setZebraTimeouts({
    connectMs: 500,
    idleMs: 200,
    hardMs: 600,
    sendMs: 1000,
    lingerMs: 60,
  });
});
afterAll(() => restoreTimeouts());

const fakes: FakeZebra[] = [];
afterEach(async () => {
  await Promise.all(fakes.splice(0).map((zebra) => zebra.close()));
});
async function workshopPrinter(options?: Parameters<typeof startFakeZebra>[0]) {
  const zebra = await startFakeZebra(options);
  fakes.push(zebra);
  const printer = await makePrinter(t.db, {
    name: "Workshop Zebra",
    port: zebra.port,
  });
  return { zebra, printer };
}

beforeEach(async () => {
  await resetData(t.db);
  await setSetting(t.db, "publicBaseUrl", BASE);
  w = await putAwayWorld(t.db, actor);
});

const view = (input: Record<string, unknown>) =>
  putViewHandler(putViewSchema.parse(input), ctx());
const look = (text: string) =>
  lookupHandler(lookupSchema.parse({ text, mode: "put" }), ctx());
const add = (input: Record<string, unknown>) =>
  putAwayHandler(putStockSchema.parse(input), ctx());
const pair = (itemId: string, text: string) =>
  pairHandler(pairSchema.parse({ itemId, text }), ctx());
const pairByLabel = (text: string, label: string) =>
  pairByLabelHandler(pairByLabelSchema.parse({ text, label }), ctx());

const jobs = () => t.db.select().from(labelPrintJobs);
const movementsOf = async (itemId: string) =>
  (await listMovements(t.db, { itemId })).movements;

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected a rejection");
}

// --- The view --------------------------------------------------------------------

describe("putViewHandler", () => {
  it("shows the item with the place it goes in, the target being the place holding the most", async () => {
    // The Heat-set insert also lives, with fewer, in Box 03 / B1.
    const { compartments } = await createBox(t.db, {
      name: "Box 09",
      rows: 1,
      cols: 2,
      parentId: w.shelf.id,
    });
    const spare = compartments[1];
    if (!spare) throw new Error("no compartment");
    await adjustStock(
      t.db,
      {
        itemId: w.insert.id,
        locationId: spare.id,
        delta: 40,
        reason: "receive",
      },
      actor,
    );
    const { view: v } = await view({ itemId: w.insert.id });
    expect(v.item).toMatchObject({
      id: w.insert.id,
      name: "Heat-set insert",
      code: w.insert.code,
      archived: false,
    });
    expect(v.places.map((p) => [p.short, p.quantity])).toEqual([
      ["Box 01 / B2", 132],
      ["Box 09 / B1", 40],
    ]);
    expect(v.target).toEqual(v.places[0]);
    expect(v.target).toMatchObject({
      name: "B2",
      parent: "Box 01",
      path: "Office / Shelf A / Box 01 / B2",
      short: "Box 01 / B2",
      quantity: 132,
      kind: "compartment",
      link: "map",
      first: false,
      href: `/places/${w.b2.code}`,
    });
    expect(v.closed).toEqual([]);
    expect(v.foundBy).toBeNull();
  });

  it("an asked place is the target: a place it lives in, or a new one the item has no stock row in", async () => {
    const other = (await createBox(t.db, { name: "Box 09", rows: 1, cols: 2 }))
      .compartments[0];
    if (!other) throw new Error("no compartment");
    const { view: here } = await view({
      itemId: w.insert.id,
      locationId: w.b2.id,
    });
    expect(here.target).toMatchObject({ locationId: w.b2.id, first: false });
    const { view: fresh } = await view({
      itemId: w.insert.id,
      locationId: other.id,
    });
    expect(fresh.target).toMatchObject({
      locationId: other.id,
      name: "A1",
      parent: "Box 09",
      path: "Box 09 / A1",
      quantity: 0,
      first: true,
    });
    // It is not one of its places until stock arrives there.
    expect(fresh.places.map((p) => p.locationId)).toEqual([w.b2.id]);
  });

  it("keeps each of the four forms of foundBy, and an item found by its Bindex label keeps label", async () => {
    const forms = [
      { by: "label", text: w.insert.code ?? "" },
      { by: "barcode", text: "5012345678900" },
      { by: "store-code", text: "AB012" },
      { by: "name" },
    ] as const;
    for (const foundBy of forms) {
      const { view: v } = await view({ itemId: w.insert.id, foundBy });
      expect(v.foundBy).toEqual(foundBy);
    }
  });

  it("refuses an asked place that is archived or inside an archived place, with the sentence", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Attic" });
    const archivedBox = await createBox(t.db, {
      name: "Box 77",
      rows: 1,
      cols: 1,
      parentId: room.id,
    });
    await archiveLocation(t.db, room.id);
    const cell = archivedBox.compartments[0];
    if (!cell) throw new Error("no compartment");
    for (const locationId of [room.id, cell.id]) {
      const error = await rejection(view({ itemId: w.insert.id, locationId }));
      expect(error).toBeInstanceOf(ValidationError);
      expect((error as Error).message).toBe(
        "That place cannot take stock: it is archived or inside an archived place. Choose another.",
      );
    }
  });

  it("names the places it lives in that cannot take stock, and never chooses one", async () => {
    const attic = await createLocation(t.db, { kind: "room", name: "Garage" });
    const old = await createBox(t.db, {
      name: "Box 09",
      rows: 1,
      cols: 1,
      parentId: attic.id,
    });
    const oldCell = old.compartments[0];
    if (!oldCell) throw new Error("no compartment");
    const item = await createItem(
      t.db,
      {
        kind: "part",
        name: "Washer",
        spec: "M3",
        placement: { locationId: oldCell.id, quantity: 0 },
      },
      actor,
    );
    await archiveLocation(t.db, attic.id);
    const { view: v } = await view({ itemId: item.id });
    expect(v.places).toEqual([]);
    expect(v.target).toBeNull();
    expect(v.closed).toEqual(["Box 09 / A1"]);
  });

  it("has no place yet for an item with no stock row", async () => {
    const { view: v } = await view({ itemId: w.wing.id });
    expect(v).toMatchObject({ places: [], target: null, closed: [] });
  });

  it("says a place's kind: a bag of a storage box is a bag, and a place at the top has no parent", async () => {
    const storage = await createLocation(t.db, {
      kind: "storage_box",
      name: "Box 07",
    });
    const bag = await createLocation(t.db, {
      kind: "bag",
      name: "Bag 2",
      parentId: storage.id,
    });
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf B",
    });
    await adjustStock(
      t.db,
      { itemId: w.wing.id, locationId: bag.id, delta: 5, reason: "receive" },
      actor,
    );
    await adjustStock(
      t.db,
      { itemId: w.wing.id, locationId: shelf.id, delta: 2, reason: "receive" },
      actor,
    );
    const { view: v } = await view({ itemId: w.wing.id });
    expect(v.places.map((p) => [p.name, p.parent, p.kind, p.link])).toEqual([
      ["Bag 2", "Box 07", "bag", "page"],
      ["Shelf B", null, "shelf", "page"],
    ]);
  });

  it("starts from the pack size, else the bag size, else one, and a tool is always one", async () => {
    const { view: pack } = await view({ itemId: w.insert.id });
    expect(pack.start).toEqual({ amount: 20, step: 20, from: "pack" });
    expect(pack.label.bagSize).toBe(20);
    const bagged = await createItem(
      t.db,
      { kind: "part", name: "Rivet", labelQty: 50 },
      actor,
    );
    const { view: bag } = await view({ itemId: bagged.id });
    expect(bag.start).toEqual({ amount: 50, step: 50, from: "bag" });
    const { view: one } = await view({ itemId: w.socket.id });
    expect(one.start).toEqual({ amount: 1, step: 1, from: "one" });
    const tool = await createItem(
      t.db,
      { kind: "tool", name: "Flush cutters" },
      actor,
    );
    await addSupplierLink(t.db, tool.id, {
      supplier: "Example Store",
      productCode: "ZX100",
      url: "https://store.example.com/products/cutters",
      packQty: 10,
    } as never);
    const { view: toolView } = await view({ itemId: tool.id });
    expect(toolView.start).toEqual({ amount: 1, step: 1, from: "one" });
  });

  it("an archived item still gets a view that says so", async () => {
    const { archiveItem } = await import("@/server/services/items");
    await archiveItem(t.db, w.socket.id);
    const { view: v } = await view({ itemId: w.socket.id });
    expect(v.item.archived).toBe(true);
  });

  it("an unknown item is not found", async () => {
    const error = await rejection(
      view({ itemId: "00000000-0000-4000-8000-000000000000" }),
    );
    expect(error).toBeInstanceOf(NotFoundError);
  });

  it("writes no label job and no movement, and sends nothing", async () => {
    const { zebra } = await workshopPrinter();
    const before = {
      movements: (await t.db.select().from(stockMovements)).length,
    };
    await view({ itemId: w.insert.id });
    await view({ itemId: w.insert.id, locationId: w.b2.id });
    expect(await jobs()).toEqual([]);
    expect(zebra.jobs).toEqual([]);
    expect((await t.db.select().from(stockMovements)).length).toBe(
      before.movements,
    );
  });
});

describe("the label of the view", () => {
  it("a bagged part never sent has no last sent and none waiting", async () => {
    const { view: v } = await view({ itemId: w.insert.id });
    expect(v.label).toMatchObject({
      bagSize: 20,
      lastSent: null,
      waiting: 0,
      afterPrint: "close",
    });
  });

  it("writes the date of a sent label on the server with formatLooseDate, and says how", async () => {
    const sentAt = new Date(2026, 10, 12, 9, 30, 0);
    await t.db.insert(labelPrintJobs).values({
      itemId: w.socket.id,
      status: "sent",
      template: "part",
      copies: 1,
      sentAt,
    });
    const { view: sent } = await view({ itemId: w.socket.id });
    expect(sent.label.lastSent).toEqual({
      on: formatLooseDate(sentAt),
      how: "sent",
    });
    expect(sent.label.lastSent?.on).toBe("12 Nov 2026");
    await t.db.insert(labelPrintJobs).values({
      itemId: w.nutM3.id,
      status: "browser",
      template: "part",
      copies: 1,
      createdAt: new Date(2026, 9, 3, 9, 0, 0),
    });
    const { view: browser } = await view({ itemId: w.nutM3.id });
    expect(browser.label.lastSent).toEqual({
      on: "3 Oct 2026",
      how: "browser",
    });
  });

  it("counts the labels waiting in Labels", async () => {
    await t.db.insert(labelPrintJobs).values([
      { itemId: w.socket.id, status: "failed", template: "part", copies: 1 },
      { itemId: w.socket.id, status: "pending", template: "part", copies: 1 },
    ]);
    const { view: v } = await view({ itemId: w.socket.id });
    expect(v.label.waiting).toBe(2);
    expect(v.label.lastSent).toBeNull();
  });

  it("with a printer: print goes to the default printer at 35 x 15 mm while the large size is off", async () => {
    await workshopPrinter();
    const { view: v } = await view({ itemId: w.insert.id });
    expect(v.label.print).toEqual({
      kind: "printer",
      size: "35x15",
      printer: "Workshop Zebra",
    });
  });

  it("with the large size on: the roll the default printer holds", async () => {
    const { printer } = await workshopPrinter();
    await setLargeLabels(t.db, true);
    expect((await view({ itemId: w.insert.id })).view.label.print).toEqual({
      kind: "printer",
      size: "35x15",
      printer: "Workshop Zebra",
    });
    await setRoll(t.db, printer.id, "50x40");
    expect((await view({ itemId: w.insert.id })).view.label.print).toEqual({
      kind: "printer",
      size: "50x40",
      printer: "Workshop Zebra",
    });
  });

  it("with no printer: the browser print page of the item at 35 x 15 mm", async () => {
    const { view: v } = await view({ itemId: w.insert.id });
    expect(v.label.print).toEqual({
      kind: "browser",
      href: `/labels/print?item=${w.insert.code}&size=35x15&from=%2Fscan`,
    });
  });

  it("with no public address: no-address", async () => {
    await t.db.execute("delete from app_settings" as never);
    await workshopPrinter();
    const { view: v } = await view({ itemId: w.insert.id });
    expect(v.label.print).toEqual({ kind: "no-address" });
  });

  it("with an address too long for the QR code: unmakeable, with the warnings", async () => {
    const host = Array.from({ length: 6 }, () => "a".repeat(50)).join(".");
    await setSetting(t.db, "publicBaseUrl", `https://${host}.example.com`);
    const { view: v } = await view({ itemId: w.insert.id });
    expect(v.label.print.kind).toBe("unmakeable");
    if (v.label.print.kind !== "unmakeable") return;
    expect(v.label.print.warnings.join(" ")).toMatch(/address in the QR code/);
  });

  it("reads the After printing setting", async () => {
    await setSetting(t.db, "labelSheetAfterPrint", "stay");
    const { view: v } = await view({ itemId: w.insert.id });
    expect(v.label.afterPrint).toBe("stay");
  });

  it("an item with no short code is given its code by the preview, as its page does, and nothing is printed", async () => {
    const { makeItem } = await import("../../../../test/helpers/factories");
    const bare = await makeItem(t.db, { name: "Bare item" });
    const { view: v } = await view({ itemId: bare.id });
    expect(v.item.code).toMatch(/^[A-Z0-9]{6}$/);
    expect(v.label.print.kind).toBe("browser");
    expect(await jobs()).toEqual([]);
  });

  it("a label waiting in the queue is left as it is: no retry, no cancel, no new row", async () => {
    const { zebra } = await workshopPrinter({ mode: "refuse" });
    const note = await printLabelHandler(
      printLabelSchema.parse({
        target: { itemId: w.socket.id },
        copies: 1,
        size: "35x15",
      }),
      ctx(),
    );
    expect(note.tone).toBe("fail");
    const before = await jobs();
    expect(before).toHaveLength(1);
    expect(before[0]).toMatchObject({ status: "failed", attempts: 1 });
    const { view: v } = await view({ itemId: w.socket.id });
    expect(v.label).toMatchObject({ waiting: 1, lastSent: null });
    await look("012345678905");
    await add({
      itemId: w.socket.id,
      locationId: w.a1.id,
      amount: 5,
      key: "queue-untouched-1",
    });
    expect(await jobs()).toEqual(before);
    expect(zebra.jobs).toEqual([]);
  });

  it("a sent label is read as sent, so a first label is no longer wanted", async () => {
    const { zebra } = await workshopPrinter();
    const note = await printLabelHandler(
      printLabelSchema.parse({
        target: { itemId: w.socket.id },
        copies: 1,
        size: "35x15",
      }),
      ctx(),
    );
    expect(note.tone).toBe("ok");
    expect(zebra.jobs.length).toBeGreaterThan(0);
    const { view: v } = await view({ itemId: w.socket.id });
    expect(v.label.lastSent?.how).toBe("sent");
    expect(v.label.waiting).toBe(0);
  });
});

// --- Add ---------------------------------------------------------------------------

describe("putAwayHandler", () => {
  it("writes one receive at the place with the key scan-put.<key>, and answers with the view", async () => {
    const result = await add({
      itemId: w.insert.id,
      locationId: w.b2.id,
      amount: 20,
      key: "put-key-0001",
    });
    expect(result).toMatchObject({
      added: 20,
      there: 152,
      place: "Box 01 / B2",
    });
    expect(result.view.item.quantity).toBe(152);
    expect(result.view.target).toMatchObject({ quantity: 152 });
    const moves = await movementsOf(w.insert.id);
    const received = moves.filter(
      (m) => m.reason === "receive" && m.delta === 20,
    );
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      id: result.movementId,
      locationId: w.b2.id,
    });
    const [row] = await t.db
      .select({ key: stockMovements.idempotencyKey })
      .from(stockMovements)
      .where(eq(stockMovements.id, result.movementId));
    expect(row?.key).toBe("scan-put.put-key-0001");
  });

  it("a replay with the same key writes nothing and answers as the first time", async () => {
    const input = {
      itemId: w.insert.id,
      locationId: w.b2.id,
      amount: 20,
      key: "put-key-0002",
    };
    const first = await add(input);
    const count = (await t.db.select().from(stockMovements)).length;
    const second = await add(input);
    expect((await t.db.select().from(stockMovements)).length).toBe(count);
    expect(second.movementId).toBe(first.movementId);
    expect(second.added).toBe(20);
    expect(second.there).toBe(152);
    expect((await getItem(t.db, w.insert.id)).quantity).toBe(152);
  });

  it("refuses a repeated key whose add was taken back since, with the sentence, and writes nothing", async () => {
    const input = {
      itemId: w.insert.id,
      locationId: w.b2.id,
      amount: 20,
      key: "put-key-0007",
    };
    const first = await add(input);
    await undoMovement(t.db, first.movementId, actor);
    const count = (await t.db.select().from(stockMovements)).length;
    const error = await rejection(add(input));
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as Error).message).toBe(
      "Those were taken back since. Press Add again to add them.",
    );
    expect((await t.db.select().from(stockMovements)).length).toBe(count);
    expect((await getItem(t.db, w.insert.id)).quantity).toBe(132);
    // The press after it is a new add.
    const next = await add({ ...input, key: "put-key-0008" });
    expect(next.there).toBe(152);
    expect(next.movementId).not.toBe(first.movementId);
  });

  it("answers a repeated key as the first press when its add was not undone, even when another movement was", async () => {
    const input = {
      itemId: w.insert.id,
      locationId: w.b2.id,
      amount: 20,
      key: "put-key-0009",
    };
    const first = await add(input);
    const other = await adjustStock(
      t.db,
      {
        itemId: w.insert.id,
        locationId: w.b2.id,
        delta: 1,
        reason: "receive",
      },
      actor,
    );
    await undoMovement(t.db, other.movement.id, actor);
    const count = (await t.db.select().from(stockMovements)).length;
    const again = await add(input);
    expect(again.movementId).toBe(first.movementId);
    expect((await t.db.select().from(stockMovements)).length).toBe(count);
  });

  it("one press writes one movement however many times its answer is asked for at once, at a place with stock and at a new place", async () => {
    const { compartments } = await createBox(t.db, {
      name: "Box 09",
      rows: 1,
      cols: 1,
      parentId: w.shelf.id,
    });
    const fresh = compartments[0];
    if (!fresh) throw new Error("no compartment");
    // The pool's connections are open first, so on a server the retries really run together.
    await warmPool(t.db);
    for (const [place, key, there] of [
      [w.b2.id, "put-key-race-1", 152],
      [fresh.id, "put-key-race-2", 20],
    ] as const) {
      const before = (await movementsOf(w.insert.id)).length;
      const answers = await Promise.all(
        [1, 2, 3].map(() =>
          add({ itemId: w.insert.id, locationId: place, amount: 20, key }),
        ),
      );
      expect((await movementsOf(w.insert.id)).length).toBe(before + 1);
      expect(new Set(answers.map((answer) => answer.movementId)).size).toBe(1);
      for (const answer of answers) {
        expect(answer).toMatchObject({ added: 20, there });
      }
    }
    expect((await getItem(t.db, w.insert.id)).quantity).toBe(172);
  });

  it("refuses a key reused for another amount or another place", async () => {
    await add({
      itemId: w.insert.id,
      locationId: w.b2.id,
      amount: 20,
      key: "put-key-0003",
    });
    const amount = await rejection(
      add({
        itemId: w.insert.id,
        locationId: w.b2.id,
        amount: 30,
        key: "put-key-0003",
      }),
    );
    expect(amount).toBeInstanceOf(ConflictError);
    const place = await rejection(
      add({
        itemId: w.insert.id,
        locationId: w.d1.id,
        amount: 20,
        key: "put-key-0003",
      }),
    );
    expect(place).toBeInstanceOf(ConflictError);
    expect((await getItem(t.db, w.insert.id)).quantity).toBe(152);
  });

  it("refuses an archived item with the sentence, and writes nothing", async () => {
    const { archiveItem } = await import("@/server/services/items");
    await archiveItem(t.db, w.insert.id);
    const error = await rejection(
      add({
        itemId: w.insert.id,
        locationId: w.b2.id,
        amount: 20,
        key: "put-key-0004",
      }),
    );
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as Error).message).toBe(
      "Heat-set insert M3×5×4 is archived. Restore it from its page to put stock away.",
    );
    expect((await getItem(t.db, w.insert.id)).quantity).toBe(132);
  });

  it("answers a press whose first answer was lost as the first time did, even if the item was archived after it", async () => {
    const { archiveItem } = await import("@/server/services/items");
    const input = {
      itemId: w.insert.id,
      locationId: w.b2.id,
      amount: 20,
      key: "put-key-0004b",
    };
    const first = await add(input);
    await archiveItem(t.db, w.insert.id);
    const again = await add(input);
    expect(again.movementId).toBe(first.movementId);
    expect(again.there).toBe(152);
    expect(
      (await movementsOf(w.insert.id)).filter((m) => m.reason === "receive"),
    ).toHaveLength(1);
    // A new key for the archived item is still refused.
    const refused = await rejection(add({ ...input, key: "put-key-0004c" }));
    expect(refused).toBeInstanceOf(ConflictError);
  });

  it("says a place that is gone is gone, in a sentence the owner can act on, and writes nothing", async () => {
    const { deleteLocation } = await import("@/server/services/locations");
    const { compartments } = await createBox(t.db, {
      name: "Box 66",
      rows: 1,
      cols: 1,
      parentId: w.shelf.id,
    });
    const cell = compartments[0];
    if (!cell) throw new Error("no compartment");
    const chosen = await view({ itemId: w.insert.id, locationId: cell.id });
    expect(chosen.view.target?.locationId).toBe(cell.id);
    const box = chosen.view.target;
    await deleteLocation(t.db, cell.id);
    const before = (await t.db.select().from(stockMovements)).length;
    const error = await rejection(
      add({
        itemId: w.insert.id,
        locationId: box?.locationId,
        amount: 20,
        key: "put-key-gone",
      }),
    );
    expect(error).toBeInstanceOf(NotFoundError);
    expect((error as Error).message).toBe(
      "That place is gone. Choose another.",
    );
    expect((await t.db.select().from(stockMovements)).length).toBe(before);
    expect((await getItem(t.db, w.insert.id)).quantity).toBe(132);
  });

  it("refuses an archived place with the service's sentence", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Attic" });
    const { compartments } = await createBox(t.db, {
      name: "Box 77",
      rows: 1,
      cols: 1,
      parentId: room.id,
    });
    await archiveLocation(t.db, room.id);
    const cell = compartments[0];
    if (!cell) throw new Error("no compartment");
    const error = await rejection(
      add({
        itemId: w.insert.id,
        locationId: cell.id,
        amount: 20,
        key: "put-key-0005",
      }),
    );
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as Error).message).toMatch(/archived/);
    expect((await getItem(t.db, w.insert.id)).quantity).toBe(132);
  });

  it("a new place gets its stock row from the ledger", async () => {
    const { compartments } = await createBox(t.db, {
      name: "Box 09",
      rows: 1,
      cols: 1,
    });
    const cell = compartments[0];
    if (!cell) throw new Error("no compartment");
    const result = await add({
      itemId: w.insert.id,
      locationId: cell.id,
      amount: 20,
      key: "put-key-0006",
    });
    expect(result).toMatchObject({ there: 20, place: "Box 09 / A1" });
    const detail = await getItem(t.db, w.insert.id);
    expect(detail.stock.map((s) => [s.locationId, s.quantity]).sort()).toEqual(
      [
        [w.b2.id, 132],
        [cell.id, 20],
      ].sort(),
    );
    expect(result.view.places).toHaveLength(2);
  });

  it("refuses 0 and 100,001, a fraction and a bad key, in the schema", () => {
    const base = {
      itemId: w.insert.id,
      locationId: w.b2.id,
      amount: 20,
      key: "put-key-0007",
    };
    expect(putStockSchema.safeParse({ ...base, amount: 0 }).success).toBe(
      false,
    );
    expect(putStockSchema.safeParse({ ...base, amount: 100_001 }).success).toBe(
      false,
    );
    expect(putStockSchema.safeParse({ ...base, amount: 1.5 }).success).toBe(
      false,
    );
    expect(putStockSchema.safeParse({ ...base, key: "short" }).success).toBe(
      false,
    );
    expect(putStockSchema.safeParse({ ...base, amount: 100_000 }).success).toBe(
      true,
    );
    const zero = putStockSchema.safeParse({ ...base, amount: 0 });
    expect(zero.error?.issues[0]?.message).toBe(
      "Enter an amount from 1 to 100,000.",
    );
  });

  it("a scan, a view and a lookup never write a movement", async () => {
    const before = (await t.db.select().from(stockMovements)).length;
    await look("5012345678900");
    await view({ itemId: w.insert.id });
    await look("5012345678924");
    expect((await t.db.select().from(stockMovements)).length).toBe(before);
  });

  it("is undone by the existing undo, and the item is back where it was", async () => {
    const result = await add({
      itemId: w.insert.id,
      locationId: w.b2.id,
      amount: 20,
      key: "put-key-0008",
    });
    const undone = await undoHandler(
      undoSchema.parse({ movementId: result.movementId, itemId: w.insert.id }),
      ctx(),
    );
    expect(undone.item.quantity).toBe(132);
    const { view: v } = await view({
      itemId: w.insert.id,
      locationId: w.b2.id,
    });
    expect(v.target?.quantity).toBe(132);
  });
});

// --- Pairing ---------------------------------------------------------------------------

describe("pairHandler", () => {
  it("remembers with source scan and answers the view with the stored text", async () => {
    const result = await pair(w.magnet.id, " 5 012345 678924 ");
    expect(result.remembered).toMatchObject({
      text: "5012345678924",
      added: true,
    });
    expect(result.view.foundBy).toEqual({
      by: "barcode",
      text: "5 012345 678924",
    });
    expect(result.view.item.id).toBe(w.magnet.id);
    const [row] = await listBarcodes(t.db, w.magnet.id);
    expect(row).toMatchObject({ text: "5012345678924", source: "scan" });
    expect(row?.id).toBe(result.remembered.id);
  });

  it("a scan of that barcode then finds the item", async () => {
    await pair(w.magnet.id, "5012345678924");
    expect(await look("5012345678924")).toMatchObject({
      kind: "put-item",
      view: { item: { id: w.magnet.id } },
    });
  });

  it("says added: false for a barcode the item already carries, in another written form too", async () => {
    const result = await pair(w.insert.id, "05012345678900");
    expect(result.remembered).toMatchObject({
      added: false,
      text: "5012345678900",
    });
    expect(await listBarcodes(t.db, w.insert.id)).toHaveLength(1);
  });

  it("refuses what cannot be a barcode, an archived item and a 21st barcode, with the sentences", async () => {
    const label = await rejection(pair(w.magnet.id, "7K2Q9X"));
    expect(label).toBeInstanceOf(ValidationError);
    expect((label as Error).message).toBe(
      "That reads as a Bindex code, so a scan would take it for a label. Bindex cannot remember it as a barcode.",
    );
    const { archiveItem } = await import("@/server/services/items");
    await archiveItem(t.db, w.socket.id);
    const archived = await rejection(pair(w.socket.id, "5012345678924"));
    expect((archived as Error).message).toBe(
      "Socket cap screw M3×8 is archived. Restore it before adding a barcode.",
    );
    for (let i = 0; i < 20; i += 1) {
      await rememberBarcode(t.db, {
        itemId: w.magnet.id,
        text: `MAG-${1000 + i}`,
        source: "typed",
      });
    }
    const full = await rejection(pair(w.magnet.id, "5012345678924"));
    expect((full as Error).message).toBe(
      "Disc magnet 6×3 already has 20 barcodes. Remove one before adding another.",
    );
  });
});

describe("forgetPairingHandler", () => {
  it("forgets the barcode and answers the view with no foundBy", async () => {
    const result = await pair(w.magnet.id, "5012345678924");
    const forgotten = await forgetPairingHandler(
      forgetPairingSchema.parse({
        itemId: w.magnet.id,
        barcodeId: result.remembered.id,
      }),
      ctx(),
    );
    expect(forgotten.view.foundBy).toBeNull();
    expect(forgotten.view.item.id).toBe(w.magnet.id);
    expect(await listBarcodes(t.db, w.magnet.id)).toEqual([]);
  });

  it("says the barcode is gone when it is", async () => {
    const error = await rejection(
      forgetPairingHandler(
        forgetPairingSchema.parse({
          itemId: w.magnet.id,
          barcodeId: "00000000-0000-4000-8000-000000000000",
        }),
        ctx(),
      ),
    );
    expect((error as Error).message).toBe(
      "That barcode is no longer on this item.",
    );
  });

  it("an Undo of a new pairing never removes an older one: added false carries nothing to undo", async () => {
    const [older] = await listBarcodes(t.db, w.insert.id);
    const again = await pair(w.insert.id, "5012345678900");
    expect(again.remembered.added).toBe(false);
    expect(again.remembered.id).toBe(older?.id);
    // The screen offers no Undo for added: false. Were the older row forgotten it would be gone.
    expect(await listBarcodes(t.db, w.insert.id)).toHaveLength(1);
  });
});

describe("pairByLabelHandler", () => {
  const barcode = "5012345678924";

  it("an item's own label pairs it", async () => {
    const result = await pairByLabel(barcode, `${BASE}/I/${w.magnet.code}`);
    expect(result).toMatchObject({
      kind: "paired",
      remembered: { text: barcode, added: true },
      view: { item: { id: w.magnet.id } },
    });
    expect(await listBarcodes(t.db, w.magnet.id)).toHaveLength(1);
  });

  it("a place's label lists the items kept there, one included, and remembers nothing", async () => {
    const { getCodeFor } = await import("@/server/services/codes");
    const code = (await getCodeFor(t.db, {
      locationId: w.magnetCell.id,
    })) as string;
    const result = await pairByLabel(barcode, `${BASE}/I/${code}`);
    expect(result).toMatchObject({
      kind: "choose",
      place: { name: "A1", short: "Box 03 / A1" },
    });
    if (result.kind !== "choose") return;
    expect(result.items.map((item) => item.id)).toEqual([w.magnet.id]);
    expect(await t.db.select().from(itemBarcodes)).toHaveLength(4);
  });

  it("a place with two items lists both, by name", async () => {
    const { getCodeFor } = await import("@/server/services/codes");
    const result = await (async () => {
      await adjustStock(
        t.db,
        {
          itemId: w.wing.id,
          locationId: w.magnetCell.id,
          delta: 3,
          reason: "receive",
        },
        actor,
      );
      const code = (await getCodeFor(t.db, {
        locationId: w.magnetCell.id,
      })) as string;
      return pairByLabel(barcode, code);
    })();
    expect(result.kind).toBe("choose");
    if (result.kind !== "choose") return;
    expect(result.items.map((item) => item.name)).toEqual([
      "Disc magnet",
      "Wing nut",
    ]);
  });

  it("an empty place says so", async () => {
    const { getCodeFor } = await import("@/server/services/codes");
    const { compartments } = await createBox(t.db, {
      name: "Box 09",
      rows: 1,
      cols: 1,
    });
    const cell = compartments[0];
    if (!cell) throw new Error("no compartment");
    const code = (await getCodeFor(t.db, { locationId: cell.id })) as string;
    expect(await pairByLabel(barcode, code)).toEqual({
      kind: "empty-place",
      place: { short: "Box 09 / A1" },
    });
  });

  it("a place that keeps an archived item and a live one lists only the live one, and a place with only an archived one is empty", async () => {
    const { archiveItem } = await import("@/server/services/items");
    const { getCodeFor } = await import("@/server/services/codes");
    const { compartments } = await createBox(t.db, {
      name: "Box 09",
      rows: 1,
      cols: 2,
    });
    const [first, second] = compartments;
    if (!first || !second) throw new Error("no compartment");
    const gone = await createItem(
      t.db,
      {
        kind: "part",
        name: "Retired washer",
        placement: { locationId: first.id, quantity: 0 },
      },
      actor,
    );
    const live = await createItem(
      t.db,
      {
        kind: "part",
        name: "Live washer",
        placement: { locationId: first.id, quantity: 5 },
      },
      actor,
    );
    await archiveItem(t.db, gone.id);
    const code = (await getCodeFor(t.db, { locationId: first.id })) as string;
    const result = await pairByLabel(barcode, code);
    expect(result.kind).toBe("choose");
    if (result.kind !== "choose") return;
    expect(result.items.map((item) => item.id)).toEqual([live.id]);

    // A place with nothing but the archived item is an empty place.
    const other = await createItem(
      t.db,
      {
        kind: "part",
        name: "Retired spacer",
        placement: { locationId: second.id, quantity: 0 },
      },
      actor,
    );
    await archiveItem(t.db, other.id);
    const otherCode = (await getCodeFor(t.db, {
      locationId: second.id,
    })) as string;
    expect(await pairByLabel(barcode, otherCode)).toEqual({
      kind: "empty-place",
      place: { short: "Box 09 / B1" },
    });
  });

  it("a code nothing carries and a text that is no label", async () => {
    expect(await pairByLabel(barcode, `${BASE}/I/ZZZZ22`)).toEqual({
      kind: "unknown-label",
      code: "ZZZZ22",
    });
    expect(await pairByLabel(barcode, "5012345678900")).toEqual({
      kind: "not-a-label",
    });
    expect(await pairByLabel(barcode, "heat insert")).toEqual({
      kind: "not-a-label",
    });
    expect(await t.db.select().from(itemBarcodes)).toHaveLength(4);
  });

  it("a refusal of the pairing is the pairing's own error", async () => {
    const error = await rejection(
      pairByLabel("7K2Q9X", `${BASE}/I/${w.magnet.code}`),
    );
    expect(error).toBeInstanceOf(ValidationError);
  });
});

describe("findToPairHandler and putPlacesHandler", () => {
  it("finds at most 8 items by words, and none for an empty query", async () => {
    const found = await findToPairHandler(
      findToPairSchema.parse({ query: "hex nut" }),
      ctx(),
    );
    expect(found.items.map((item) => item.spec)).toEqual(
      expect.arrayContaining(["M3", "M4"]),
    );
    expect(
      await findToPairHandler(findToPairSchema.parse({ query: "  " }), ctx()),
    ).toEqual({ items: [] });
    for (let i = 0; i < 10; i += 1) {
      await createItem(t.db, { kind: "part", name: `Spacer ${i}` }, actor);
    }
    const many = await findToPairHandler(
      findToPairSchema.parse({ query: "spacer" }),
      ctx(),
    );
    expect(many.items).toHaveLength(8);
  });

  it("lists the places an item can be put in, as the item page does", async () => {
    const { places } = await putPlacesHandler(putPlacesSchema.parse({}), ctx());
    const paths = places.map((place) => place.path);
    expect(paths).toContain("Office / Shelf A / Box 01 / B2");
    expect(paths).toContain("Office");
  });
});

// --- The lookup's answers ----------------------------------------------------------------

async function photoShowing(itemId: string, text: string, n: number) {
  await t.db.insert(photos).values({
    sha256: `put-photo-${n}-${Math.random()}`,
    storageKey: `x/${n}/full.jpg`,
    thumbKey: `x/${n}/thumb.webp`,
    mime: "image/jpeg",
    width: 10,
    height: 10,
    bytes: 1,
    kind: "item",
    itemId,
    decoded: [{ format: "EAN13", text }],
  });
}

type Unknown = Extract<ScanLookup, { kind: "put-unknown" }>;

describe("Put away's answers", () => {
  it("a barcode nothing carries lists the items whose photos show it first, and at most 5 together", async () => {
    const text = "5012345678924";
    await photoShowing(w.magnet.id, text, 1);
    const found = (await look(text)) as Unknown;
    expect(found.kind).toBe("put-unknown");
    expect(found.rememberable).toBe(true);
    expect(found.inPhotos.map((item) => item.id)).toEqual([w.magnet.id]);
    expect(found.mightBe).toEqual([]);
  });

  it("an item whose photo shows the camera's form of a printed UPC-A is offered for the printed number", async () => {
    // A made-up UPC-A (a correct check digit, carried by nothing in the world) and the 13-digit form a camera reads.
    await photoShowing(w.magnet.id, "0012345678929", 2);
    const found = (await look("012345678929")) as Unknown;
    expect(found.inPhotos.map((item) => item.id)).toEqual([w.magnet.id]);
  });

  it("a single loose hit of a barcode-shaped text is offered under Might be, not chosen", async () => {
    const found = (await look("M3x8")) as Unknown;
    expect(found.kind).toBe("put-unknown");
    expect(found.rememberable).toBe(true);
    expect(found.mightBe.map((item) => item.id)).toEqual([w.socket.id]);
    expect(found.inPhotos).toEqual([]);
  });

  it("photo suggestions and loose hits hold at most 5 together, photos first", async () => {
    const spacers = [];
    for (const letter of "ABCDEFG") {
      spacers.push(
        await createItem(
          t.db,
          { kind: "part", name: `Spacer1000${letter}` },
          actor,
        ),
      );
    }
    const first = spacers[5];
    const second = spacers[6];
    if (!first || !second) throw new Error("no items");
    await photoShowing(first.id, "SPACER1000", 40);
    await photoShowing(second.id, "SPACER1000", 41);
    const found = (await look("Spacer1000")) as Unknown;
    expect(found.kind).toBe("put-unknown");
    expect(found.inPhotos.map((item) => item.id).sort()).toEqual(
      [first.id, second.id].sort(),
    );
    expect(found.mightBe).toHaveLength(3);
    expect(found.inPhotos.length + found.mightBe.length).toBe(5);
    const shown = [...found.inPhotos, ...found.mightBe].map((item) => item.id);
    expect(new Set(shown).size).toBe(shown.length);
  });

  it("words with several hits are a list to choose from, not carried, and a single hit of words is the sheet found by name", async () => {
    expect(await look("insert")).toMatchObject({
      kind: "put-choose",
      text: "insert",
      carried: false,
      total: 2,
    });
    const single = await look("flangeless wing");
    expect(single).toMatchObject({ kind: "matches", total: 0 });
    const one = await look("socket cap");
    expect(one).toMatchObject({
      kind: "put-item",
      view: { item: { id: w.socket.id }, foundBy: { by: "name" } },
    });
  });

  it("a label link nothing carries is Label not found, a place's label is the place", async () => {
    expect(await look(`${BASE}/I/ZZZZ22`)).toEqual({
      kind: "unknown-label",
      code: "ZZZZ22",
    });
    const { getCodeFor } = await import("@/server/services/codes");
    const code = (await getCodeFor(t.db, { locationId: w.b2.id })) as string;
    expect(await look(`${BASE}/I/${code}`)).toMatchObject({
      kind: "place",
      place: { id: w.b2.id },
    });
  });

  it("a bare code nothing carries is the cannot-remember sheet, with no suggestion even when a photo shows it", async () => {
    await photoShowing(w.magnet.id, "123456", 30);
    expect(await look("123456")).toEqual({
      kind: "put-unknown",
      text: "123456",
      inPhotos: [],
      mightBe: [],
      rememberable: false,
    });
  });

  it("Put away's lookup of a barcode remembers nothing", async () => {
    await look("5012345678924");
    await look("M3x8");
    expect(await t.db.select().from(itemBarcodes)).toHaveLength(4);
  });

  it("a mode other than put answers exactly as before", async () => {
    const found = await lookupHandler(
      lookupSchema.parse({ text: "5012345678924", mode: "look" }),
      ctx(),
    );
    expect(found.kind).toBe("matches");
  });
});
