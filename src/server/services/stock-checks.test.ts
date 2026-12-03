import { and, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { archivedWords } from "@/lib/archived-words";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import {
  makeItem,
  makeLocation,
  makeMovement,
} from "../../../test/helpers/factories";
import { stock, stockChecks, stockMovements } from "../db/schema";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { archiveItem } from "./items";
import { archiveLocation, unarchiveLocation } from "./locations";
import { getLooseContents, saveLooseLines } from "./loose-contents";
import { adjustStock } from "./stock";
import {
  abandonCheck,
  addFoundItem,
  clearCount,
  commitCheck,
  countLine,
  getCheck,
  getCheckChanges,
  getOpenCheckFor,
  listChecks,
  markMatches,
  startCheck,
} from "./stock-checks";

const t = setupTestDb();
const actor = "user:test";

beforeEach(async () => {
  await resetData(t.db);
});

/** A pause longer than the clock's resolution (PGlite's is a millisecond), so a later write has a later timestamp. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 15));

async function qtyAt(itemId: string, locationId: string) {
  const [row] = await t.db
    .select()
    .from(stock)
    .where(and(eq(stock.itemId, itemId), eq(stock.locationId, locationId)));
  return row?.qty;
}

async function checkMovements(checkId: string) {
  return t.db
    .select()
    .from(stockMovements)
    .where(eq(stockMovements.stockCheckId, checkId));
}

async function totalMovements() {
  return (await t.db.select().from(stockMovements)).length;
}

/**
 * Cabinet > Drawer 1 > Box 01 (2 x 2) with compartments A1 and B2, plus a
 * separate Shelf outside the cabinet.
 */
async function setup() {
  const cabinet = await makeLocation(t.db, {
    name: "Cabinet",
    kind: "cabinet",
  });
  const drawer = await makeLocation(t.db, {
    name: "Drawer 1",
    kind: "drawer",
    parentId: cabinet.id,
  });
  const box = await makeLocation(t.db, {
    name: "Box 01",
    kind: "box",
    parentId: drawer.id,
    gridRows: 2,
    gridCols: 2,
  });
  const a1 = await makeLocation(t.db, {
    name: "A1",
    kind: "compartment",
    parentId: box.id,
    rowIdx: 0,
    colIdx: 0,
  });
  const b2 = await makeLocation(t.db, {
    name: "B2",
    kind: "compartment",
    parentId: box.id,
    rowIdx: 1,
    colIdx: 1,
  });
  const shelf = await makeLocation(t.db, { name: "Shelf", kind: "shelf" });
  const nut = await makeItem(t.db, { name: "Heat-Insert Nut", spec: "M3×5×4" });
  const screw = await makeItem(t.db, { name: "Screw", spec: "M4×10" });
  const drill = await makeItem(t.db, { name: "Drill", kind: "tool" });
  const elsewhere = await makeItem(t.db, { name: "Elsewhere" });
  await makeMovement(t.db, nut.id, a1.id, 10, { reason: "initial" });
  await makeMovement(t.db, screw.id, b2.id, 5, { reason: "initial" });
  await makeMovement(t.db, screw.id, a1.id, 3, { reason: "initial" });
  await makeMovement(t.db, drill.id, drawer.id, 1, { reason: "initial" });
  await makeMovement(t.db, elsewhere.id, shelf.id, 7, { reason: "initial" });
  return { cabinet, drawer, box, a1, b2, shelf, nut, screw, drill, elsewhere };
}

describe("startCheck", () => {
  it("snapshots every stock row in a nested scope and nothing outside", async () => {
    const s = await setup();
    const started = await startCheck(
      t.db,
      { scopeLocationId: s.cabinet.id, note: " spring tidy " },
      actor,
    );
    expect(started.lineCount).toBe(4);
    expect(started.status).toBe("open");
    expect(started.note).toBe("spring tidy");
    expect(started.scopePath).toBe("Cabinet");

    const check = await getCheck(t.db, started.id);
    const lines = check.groups.flatMap((g) => g.lines);
    expect(
      lines.map((l) => [l.itemName, l.locationId, l.expectedQty]).sort(),
    ).toEqual(
      [
        ["Heat-Insert Nut", s.a1.id, 10],
        ["Screw", s.a1.id, 3],
        ["Screw", s.b2.id, 5],
        ["Drill", s.drawer.id, 1],
      ].sort(),
    );
    expect(lines.every((l) => l.countedQty === null)).toBe(true);
    expect(lines.some((l) => l.itemId === s.elsewhere.id)).toBe(false);
  });

  it("has no line for an empty home in an archived bin: a drawer with two bins, a tool in each", async () => {
    const drawer = await makeLocation(t.db, {
      name: "Drawer 2",
      kind: "drawer",
    });
    const bin1 = await makeLocation(t.db, {
      name: "Bin 1",
      kind: "box",
      parentId: drawer.id,
    });
    const bin2 = await makeLocation(t.db, {
      name: "Bin 2",
      kind: "box",
      parentId: drawer.id,
    });
    const rule = await makeItem(t.db, { name: "Rule", kind: "tool" });
    const saw = await makeItem(t.db, { name: "Saw", kind: "tool" });
    await makeMovement(t.db, rule.id, bin1.id, 1, { reason: "initial" });
    await makeMovement(t.db, saw.id, bin2.id, 1, { reason: "initial" });
    // Bin 1's tool is taken out: the row stays at 0 ("lives here, empty").
    await makeMovement(t.db, rule.id, bin1.id, -1);
    expect(await qtyAt(rule.id, bin1.id)).toBe(0);
    await archiveLocation(t.db, bin1.id);

    const started = await startCheck(
      t.db,
      { scopeLocationId: drawer.id },
      actor,
    );
    expect(started.lineCount).toBe(1);
    const lines = (await getCheck(t.db, started.id)).groups.flatMap(
      (g) => g.lines,
    );
    expect(lines.map((l) => [l.itemName, l.locationId])).toEqual([
      ["Saw", bin2.id],
    ]);
  });

  it("has exactly the counted tool's line for a drawer with loose contents in two bins", async () => {
    const drawer = await makeLocation(t.db, {
      name: "Drawer 2",
      kind: "drawer",
    });
    const bin3 = await makeLocation(t.db, {
      name: "Bin 3",
      kind: "box",
      parentId: drawer.id,
    });
    const bin4 = await makeLocation(t.db, {
      name: "Bin 4",
      kind: "box",
      parentId: drawer.id,
    });
    const saw = await makeItem(t.db, { name: "Saw", kind: "tool" });
    await makeMovement(t.db, saw.id, bin3.id, 1, { reason: "initial" });
    await saveLooseLines(t.db, bin3.id, {
      rev: 0,
      lines: ["Power bank", "USB sticks"],
    });
    await saveLooseLines(t.db, bin4.id, {
      rev: 0,
      lines: ["Card reader", "Wallet", "Hand cream"],
    });

    const started = await startCheck(
      t.db,
      { scopeLocationId: drawer.id },
      actor,
    );
    expect(started.lineCount).toBe(1);
    const lines = (await getCheck(t.db, started.id)).groups.flatMap(
      (g) => g.lines,
    );
    expect(lines.map((l) => [l.itemName, l.locationId, l.expectedQty])).toEqual(
      [["Saw", bin3.id, 1]],
    );
    // Nothing a check does touches the lists.
    expect((await getLooseContents(t.db, bin4.id)).lines).toEqual([
      "Card reader",
      "Wallet",
      "Hand cream",
    ]);
  });

  it("has no line for anything under an archived drawer, and has the other drawer's: a cabinet with two drawers", async () => {
    const cabinet = await makeLocation(t.db, {
      name: "Cabinet",
      kind: "cabinet",
    });
    const kept = await makeLocation(t.db, {
      name: "Drawer 1",
      kind: "drawer",
      parentId: cabinet.id,
    });
    const gone = await makeLocation(t.db, {
      name: "Drawer 2",
      kind: "drawer",
      parentId: cabinet.id,
    });
    const keptBox = await makeLocation(t.db, {
      name: "Box K",
      kind: "box",
      parentId: kept.id,
    });
    const goneBox = await makeLocation(t.db, {
      name: "Box G",
      kind: "box",
      parentId: gone.id,
    });
    const a = await makeItem(t.db, { name: "Nut A" });
    const b = await makeItem(t.db, { name: "Nut B" });
    for (const [item, place] of [
      [a, keptBox],
      [b, goneBox],
    ] as const) {
      await makeMovement(t.db, item.id, place.id, 2, { reason: "initial" });
      await makeMovement(t.db, item.id, place.id, -2);
    }
    // Everything in the drawer is at 0, so it can be archived, and the box in it with it.
    await archiveLocation(t.db, gone.id);

    const started = await startCheck(
      t.db,
      { scopeLocationId: cabinet.id },
      actor,
    );
    const lines = (await getCheck(t.db, started.id)).groups.flatMap(
      (g) => g.lines,
    );
    expect(started.lineCount).toBe(1);
    expect(lines.map((l) => [l.itemName, l.locationId, l.expectedQty])).toEqual(
      [["Nut A", keptBox.id, 0]],
    );
  });

  it("leaves the lines of a check with nothing archived as they were: an empty home counts", async () => {
    const drawer = await makeLocation(t.db, {
      name: "Drawer 2",
      kind: "drawer",
    });
    const bin1 = await makeLocation(t.db, {
      name: "Bin 1",
      kind: "box",
      parentId: drawer.id,
    });
    const bin2 = await makeLocation(t.db, {
      name: "Bin 2",
      kind: "box",
      parentId: drawer.id,
    });
    const rule = await makeItem(t.db, { name: "Rule", kind: "tool" });
    const saw = await makeItem(t.db, { name: "Saw", kind: "tool" });
    await makeMovement(t.db, rule.id, bin1.id, 1, { reason: "initial" });
    await makeMovement(t.db, rule.id, bin1.id, -1);
    await makeMovement(t.db, saw.id, bin2.id, 1, { reason: "initial" });
    const started = await startCheck(
      t.db,
      { scopeLocationId: drawer.id },
      actor,
    );
    expect(started.lineCount).toBe(2);
    const lines = (await getCheck(t.db, started.id)).groups.flatMap(
      (g) => g.lines,
    );
    expect(
      lines.map((l) => [l.itemName, l.locationId, l.expectedQty]).sort(),
    ).toEqual(
      [
        ["Rule", bin1.id, 0],
        ["Saw", bin2.id, 1],
      ].sort(),
    );
  });

  it("includes rows at quantity 0 and starts empty for an empty scope", async () => {
    const box = await makeLocation(t.db, { name: "Empty box" });
    const other = await makeLocation(t.db, { name: "Lonely" });
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, box.id, 2);
    await makeMovement(t.db, item.id, box.id, -2);
    const started = await startCheck(t.db, { scopeLocationId: box.id }, actor);
    expect(started.lineCount).toBe(1);
    expect(
      (await getCheck(t.db, started.id)).groups[0]?.lines[0],
    ).toMatchObject({ expectedQty: 0, currentQty: 0 });

    const none = await startCheck(t.db, { scopeLocationId: other.id }, actor);
    expect(none.lineCount).toBe(0);
    expect((await getCheck(t.db, none.id)).progress.total).toBe(0);
  });

  it("leaves archived items out of the lines", async () => {
    const s = await setup();
    await archiveItem(t.db, s.screw.id);
    const { id, lineCount } = await startCheck(
      t.db,
      { scopeLocationId: s.box.id },
      actor,
    );
    expect(lineCount).toBe(1);
    const lines = (await getCheck(t.db, id)).groups.flatMap((g) => g.lines);
    expect(lines.map((l) => l.itemId)).toEqual([s.nut.id]);
  });

  it("allows one open check per scope and tells the caller which", async () => {
    const s = await setup();
    const first = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    const err = await startCheck(
      t.db,
      { scopeLocationId: s.box.id },
      actor,
    ).catch((e) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect(err.details).toMatchObject({ checkId: first.id });

    // A different scope is fine, and so is a new check once the first is closed.
    await startCheck(t.db, { scopeLocationId: s.shelf.id }, actor);
    await abandonCheck(t.db, first.id);
    const again = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    expect(again.id).not.toBe(first.id);
  });

  it("refuses a scope that contains or sits inside an open check's scope", async () => {
    const s = await setup();
    const box = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    for (const scope of [s.cabinet, s.drawer, s.a1]) {
      const err = await startCheck(
        t.db,
        { scopeLocationId: scope.id },
        actor,
      ).catch((e) => e);
      expect(err).toBeInstanceOf(ConflictError);
      expect(err.details).toMatchObject({
        checkId: box.id,
        scopeLocationId: s.box.id,
      });
    }
    // Once closed the parent can be checked.
    await abandonCheck(t.db, box.id);
    await startCheck(t.db, { scopeLocationId: s.cabinet.id }, actor);
  });

  it("reports the winner when two starts race", async () => {
    const s = await setup();
    const results = await Promise.allSettled([
      startCheck(t.db, { scopeLocationId: s.shelf.id }, actor),
      startCheck(t.db, { scopeLocationId: s.shelf.id }, actor),
    ]);
    const ok = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r) => r.status === "rejected");
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(1);
    const reason = (failed[0] as PromiseRejectedResult).reason;
    expect(reason).toBeInstanceOf(ConflictError);
    expect(reason.details.checkId).toBe(
      (ok[0] as PromiseFulfilledResult<{ id: string }>).value.id,
    );
  });

  it("rejects unknown places and a missing actor", async () => {
    await expect(
      startCheck(
        t.db,
        { scopeLocationId: "00000000-0000-4000-8000-000000000000" },
        actor,
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      startCheck(t.db, { scopeLocationId: "nope" }, actor),
    ).rejects.toBeInstanceOf(NotFoundError);
    const place = await makeLocation(t.db);
    await expect(
      startCheck(t.db, { scopeLocationId: place.id }, " "),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("startCheck and the tree lock", () => {
  it("waits for a change that holds the exclusive tree lock, then starts (the shared lock is taken before stock_check_start)", async (ctx) => {
    if (t.kind !== "postgres") return ctx.skip();
    const place = await makeLocation(t.db, { kind: "shelf" });
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => {};
    const isLocked = new Promise<void>((resolve) => {
      locked = resolve;
    });
    // A merge, split or move in the middle of its work: it holds the lock.
    const change = t.db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext('bindex.locations.tree'))`,
      );
      locked();
      await held;
    });
    await isLocked;
    let started = false;
    const start = startCheck(t.db, { scopeLocationId: place.id }, actor).then(
      (check) => {
        started = true;
        return check;
      },
    );
    start.catch(() => {});
    try {
      await new Promise((resolve) => setTimeout(resolve, 400));
      expect(started).toBe(false);
    } finally {
      // Whatever the assertion said, the held transaction ends, so a broken
      // lock fails this test instead of hanging the run.
      release();
      await change;
    }
    const check = await start;
    expect(check.status).toBe("open");
  });

  it("does not wait for another check starting: the shared sides of the lock do not block each other", async (ctx) => {
    if (t.kind !== "postgres") return ctx.skip();
    const first = await makeLocation(t.db, { kind: "shelf" });
    const second = await makeLocation(t.db, { kind: "shelf" });
    const results = await Promise.all([
      startCheck(t.db, { scopeLocationId: first.id }, actor),
      startCheck(t.db, { scopeLocationId: second.id }, actor),
    ]);
    expect(results.map((r) => r.status)).toEqual(["open", "open"]);
  });
});

describe("getCheck", () => {
  it("groups lines by place with paths, grid positions, current stock and progress", async () => {
    const s = await setup();
    const { id } = await startCheck(
      t.db,
      { scopeLocationId: s.cabinet.id },
      actor,
    );
    await markMatches(t.db, id, { itemId: s.nut.id, locationId: s.a1.id });
    await countLine(t.db, id, {
      itemId: s.screw.id,
      locationId: s.b2.id,
      countedQty: 4,
    });
    // Stock moves after the snapshot.
    await adjustStock(
      t.db,
      { itemId: s.screw.id, locationId: s.a1.id, delta: 2, reason: "receive" },
      actor,
    );

    const check = await getCheck(t.db, id);
    expect(check.groups.map((g) => g.path)).toEqual([
      "Cabinet / Drawer 1",
      "Cabinet / Drawer 1 / Box 01 / A1",
      "Cabinet / Drawer 1 / Box 01 / B2",
    ]);
    const a1 = check.groups[1];
    const b2 = check.groups[2];
    expect(check.groups[0]?.grid).toBeNull();
    expect(a1?.grid).toMatchObject({ name: "A1", rowIdx: 0, colIdx: 0 });
    expect(b2?.grid).toMatchObject({ name: "B2", rowIdx: 1, colIdx: 1 });
    expect(a1?.lines.map((l) => l.itemName)).toEqual([
      "Heat-Insert Nut",
      "Screw",
    ]);
    expect(a1?.lines[0]).toMatchObject({
      itemSpec: "M3×5×4",
      unit: "pcs",
      expectedQty: 10,
      countedQty: 10,
      currentQty: 10,
      changedSinceSnapshot: false,
    });
    expect(a1?.lines[1]).toMatchObject({
      expectedQty: 3,
      countedQty: null,
      currentQty: 5,
      changedSinceSnapshot: true,
    });
    expect(b2?.lines[0]).toMatchObject({ expectedQty: 5, countedQty: 4 });
    expect(check.progress).toEqual({
      total: 4,
      counted: 2,
      uncounted: 2,
      differences: 1,
      changedSinceSnapshot: 1,
    });
  });

  it("gives a box standing on a bin grid its position, and a box in a plain place none", async () => {
    const drawer = await makeLocation(t.db, {
      kind: "drawer",
      name: "Drawer 2",
      gridRows: 12,
      gridCols: 18,
    });
    const bin = await makeLocation(t.db, {
      kind: "box",
      name: "Bin 1",
      parentId: drawer.id,
      rowIdx: 0,
      colIdx: 4,
      rowSpan: 10,
      colSpan: 2,
    });
    const loose = await makeLocation(t.db, {
      kind: "box",
      name: "Loose",
      parentId: drawer.id,
    });
    const shelf = await makeLocation(t.db, { kind: "shelf", name: "Shelf" });
    const plain = await makeLocation(t.db, {
      kind: "box",
      name: "Plain",
      parentId: shelf.id,
      rowIdx: 1,
      colIdx: 1,
    });
    for (const place of [bin, loose, plain]) {
      const item = await makeItem(t.db);
      await makeMovement(t.db, item.id, place.id, 2);
    }
    const root = await startCheck(t.db, { scopeLocationId: drawer.id }, actor);
    const drawerCheck = await getCheck(t.db, root.id);
    const grid = (name: string) =>
      drawerCheck.groups.find((g) => g.path.endsWith(`/ ${name}`))?.grid;
    expect(grid("Bin 1")).toMatchObject({
      rowIdx: 0,
      colIdx: 4,
      rowSpan: 10,
      colSpan: 2,
    });
    // a bin is named by its own name: its spans count cells of 21 mm, not compartments
    expect(grid("Bin 1")?.name).toBe("Bin 1");
    expect(grid("Loose")).toBeNull();
    await abandonCheck(t.db, root.id);
    const other = await startCheck(t.db, { scopeLocationId: shelf.id }, actor);
    const shelfCheck = await getCheck(t.db, other.id);
    expect(
      shelfCheck.groups.find((g) => g.path.endsWith("/ Plain"))?.grid,
    ).toBeNull();
  });

  it("orders compartments in grid order, not by name", async () => {
    const box = await makeLocation(t.db, {
      name: "Box",
      gridRows: 3,
      gridCols: 3,
    });
    const item = await makeItem(t.db);
    // Row-major grid order (B1, C1, then A2) differs from alphabetical order.
    const c3 = await makeLocation(t.db, {
      name: "C1",
      kind: "compartment",
      parentId: box.id,
      rowIdx: 0,
      colIdx: 2,
    });
    const a2 = await makeLocation(t.db, {
      name: "A2",
      kind: "compartment",
      parentId: box.id,
      rowIdx: 1,
      colIdx: 0,
    });
    const b1 = await makeLocation(t.db, {
      name: "B1",
      kind: "compartment",
      parentId: box.id,
      rowIdx: 0,
      colIdx: 1,
    });
    for (const c of [c3, a2, b1]) await makeMovement(t.db, item.id, c.id, 1);
    const { id } = await startCheck(t.db, { scopeLocationId: box.id }, actor);
    const check = await getCheck(t.db, id);
    expect(check.groups.map((g) => g.grid?.name)).toEqual(["B1", "C1", "A2"]);
  });

  it("is not found for an unknown id", async () => {
    await expect(
      getCheck(t.db, "00000000-0000-4000-8000-000000000000"),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(getCheck(t.db, "x")).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("counting", () => {
  it("records, overwrites, matches and clears a count without touching stock", async () => {
    const s = await setup();
    const { id } = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    const ref = { itemId: s.nut.id, locationId: s.a1.id };

    const first = await countLine(t.db, id, { ...ref, countedQty: 8 });
    expect(first).toMatchObject({ expectedQty: 10, countedQty: 8 });
    expect(first.countedAt).toBeInstanceOf(Date);

    // Idempotent: the same call twice is the same state; a new value overwrites.
    await countLine(t.db, id, { ...ref, countedQty: 8 });
    const second = await countLine(t.db, id, { ...ref, countedQty: 12 });
    expect(second.countedQty).toBe(12);

    const matched = await markMatches(t.db, id, ref);
    expect(matched.countedQty).toBe(10);

    const cleared = await clearCount(t.db, id, ref);
    expect(cleared).toMatchObject({ countedQty: null, countedAt: null });
    expect((await getCheck(t.db, id)).progress.counted).toBe(0);

    // Zero is a real count.
    expect(
      (await countLine(t.db, id, { ...ref, countedQty: 0 })).countedQty,
    ).toBe(0);

    expect(await qtyAt(s.nut.id, s.a1.id)).toBe(10);
    expect(await checkMovements(id)).toHaveLength(0);
  });

  it("validates the quantity and the line", async () => {
    const s = await setup();
    const { id } = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    const ref = { itemId: s.nut.id, locationId: s.a1.id };
    for (const bad of [-1, 1.5, Number.NaN, 2_000_000_000]) {
      await expect(
        countLine(t.db, id, { ...ref, countedQty: bad }),
      ).rejects.toBeInstanceOf(ValidationError);
    }
    // Not a line of this check: must be added as a found item.
    await expect(
      countLine(t.db, id, {
        itemId: s.elsewhere.id,
        locationId: s.a1.id,
        countedQty: 1,
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      markMatches(t.db, id, { itemId: s.elsewhere.id, locationId: s.a1.id }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      countLine(t.db, "00000000-0000-4000-8000-000000000000", {
        ...ref,
        countedQty: 1,
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("addFoundItem", () => {
  it("adds an unexpected item with expected 0 inside the scope", async () => {
    const s = await setup();
    const { id } = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    const line = await addFoundItem(t.db, id, {
      itemId: s.elsewhere.id,
      locationId: s.b2.id,
      countedQty: 6,
    });
    expect(line).toMatchObject({ expectedQty: 0, countedQty: 6 });

    const check = await getCheck(t.db, id);
    const found = check.groups
      .flatMap((g) => g.lines)
      .find((l) => l.itemId === s.elsewhere.id);
    expect(found).toMatchObject({
      locationId: s.b2.id,
      expectedQty: 0,
      countedQty: 6,
      currentQty: 0,
    });
    expect(check.progress.total).toBe(4);

    // Found twice: the count is overwritten, not duplicated.
    await addFoundItem(t.db, id, {
      itemId: s.elsewhere.id,
      locationId: s.b2.id,
      countedQty: 2,
    });
    expect((await getCheck(t.db, id)).progress.total).toBe(4);

    // Adding an item that is already a line keeps the snapshot.
    const existing = await addFoundItem(t.db, id, {
      itemId: s.nut.id,
      locationId: s.a1.id,
      countedQty: 11,
    });
    expect(existing).toMatchObject({ expectedQty: 10, countedQty: 11 });

    expect(await qtyAt(s.elsewhere.id, s.b2.id)).toBeUndefined();
  });

  it("refuses a place outside the scope, an unknown item and an archived place", async () => {
    const s = await setup();
    const { id } = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    const outside = await addFoundItem(t.db, id, {
      itemId: s.nut.id,
      locationId: s.shelf.id,
      countedQty: 1,
    }).catch((e) => e);
    expect(outside).toBeInstanceOf(ValidationError);
    // The drawer is the box's parent, not inside it.
    await expect(
      addFoundItem(t.db, id, {
        itemId: s.nut.id,
        locationId: s.drawer.id,
        countedQty: 1,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      addFoundItem(t.db, id, {
        itemId: "00000000-0000-4000-8000-000000000000",
        locationId: s.b2.id,
        countedQty: 1,
      }),
    ).rejects.toBeInstanceOf(NotFoundError);

    const empty = await makeLocation(t.db, {
      name: "Spare",
      parentId: s.box.id,
    });
    await archiveLocation(t.db, empty.id);
    await expect(
      addFoundItem(t.db, id, {
        itemId: s.nut.id,
        locationId: empty.id,
        countedQty: 1,
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("refuses an archived place, or one under an archived place, whatever the count", async () => {
    const drawer = await makeLocation(t.db, {
      name: "Drawer 3",
      kind: "drawer",
    });
    const bin = await makeLocation(t.db, {
      name: "Bin 9",
      kind: "box",
      parentId: drawer.id,
    });
    const cell = await makeLocation(t.db, {
      name: "Under the bin",
      parentId: bin.id,
    });
    const rule = await makeItem(t.db, { name: "Rule 3", kind: "tool" });
    await archiveLocation(t.db, bin.id);
    const { id } = await startCheck(
      t.db,
      { scopeLocationId: drawer.id },
      actor,
    );
    for (const place of [bin, cell]) {
      for (const countedQty of [0, 1]) {
        await expect(
          addFoundItem(t.db, id, {
            itemId: rule.id,
            locationId: place.id,
            countedQty,
          }),
        ).rejects.toBeInstanceOf(ConflictError);
      }
    }
    expect((await getCheck(t.db, id)).progress.total).toBe(0);
    // The drawer itself still takes a found item counted 0.
    const line = await addFoundItem(t.db, id, {
      itemId: rule.id,
      locationId: drawer.id,
      countedQty: 0,
    });
    expect(line).toMatchObject({ expectedQty: 0, countedQty: 0 });
  });

  it("lets the scope itself hold a found item", async () => {
    const s = await setup();
    const { id } = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    const line = await addFoundItem(t.db, id, {
      itemId: s.drill.id,
      locationId: s.box.id,
      countedQty: 1,
    });
    expect(line.expectedQty).toBe(0);
  });
});

describe("commitCheck", () => {
  it("writes count movements for matches, shortages and surpluses", async () => {
    const s = await setup();
    const { id } = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    // nut@A1: 10 -> match. screw@B2: 5 -> 3 (short). screw@A1: 3 -> 9 (surplus).
    await markMatches(t.db, id, { itemId: s.nut.id, locationId: s.a1.id });
    await countLine(t.db, id, {
      itemId: s.screw.id,
      locationId: s.b2.id,
      countedQty: 3,
    });
    await countLine(t.db, id, {
      itemId: s.screw.id,
      locationId: s.a1.id,
      countedQty: 9,
    });
    await addFoundItem(t.db, id, {
      itemId: s.elsewhere.id,
      locationId: s.b2.id,
      countedQty: 4,
    });

    const summary = await commitCheck(t.db, id, {}, actor);
    expect(summary).toMatchObject({
      linesCounted: 4,
      adjusted: 3,
      unchanged: 1,
      totalAdded: 10,
      totalRemoved: 2,
      changedSinceSnapshot: [],
    });
    expect(await qtyAt(s.nut.id, s.a1.id)).toBe(10);
    expect(await qtyAt(s.screw.id, s.b2.id)).toBe(3);
    expect(await qtyAt(s.screw.id, s.a1.id)).toBe(9);
    expect(await qtyAt(s.elsewhere.id, s.b2.id)).toBe(4);

    const moves = await checkMovements(id);
    expect(moves).toHaveLength(3);
    expect(moves.every((m) => m.reason === "count" && m.actor === actor)).toBe(
      true,
    );
    expect(moves.map((m) => m.delta).sort((a, b) => a - b)).toEqual([-2, 4, 6]);

    const check = await getCheck(t.db, id);
    expect(check.status).toBe("committed");
    expect(check.committedAt).toBeInstanceOf(Date);
    expect(check.result).toEqual({
      adjusted: 3,
      totalAdded: 10,
      totalRemoved: 2,
    });
    expect(await getOpenCheckFor(t.db, s.box.id)).toBeNull();
  });

  it("leaves uncounted lines alone by default", async () => {
    const s = await setup();
    const { id } = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    await countLine(t.db, id, {
      itemId: s.nut.id,
      locationId: s.a1.id,
      countedQty: 7,
    });
    const summary = await commitCheck(t.db, id, {}, actor);
    expect(summary).toMatchObject({
      linesCounted: 1,
      adjusted: 1,
      totalRemoved: 3,
    });
    expect(await qtyAt(s.screw.id, s.b2.id)).toBe(5);
    expect(await qtyAt(s.screw.id, s.a1.id)).toBe(3);
  });

  it("treats uncounted lines as zero when asked", async () => {
    const s = await setup();
    const { id } = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    await markMatches(t.db, id, { itemId: s.nut.id, locationId: s.a1.id });
    const summary = await commitCheck(
      t.db,
      id,
      { treatUncountedAsZero: true },
      actor,
    );
    expect(summary).toMatchObject({
      linesCounted: 3,
      adjusted: 2,
      unchanged: 1,
      totalAdded: 0,
      totalRemoved: 8,
    });
    expect(await qtyAt(s.nut.id, s.a1.id)).toBe(10);
    // The rows stay, empty: "lives here, empty".
    expect(await qtyAt(s.screw.id, s.b2.id)).toBe(0);
    expect(await qtyAt(s.screw.id, s.a1.id)).toBe(0);
    const lines = (await getCheck(t.db, id)).groups.flatMap((g) => g.lines);
    expect(lines.every((l) => l.countedQty !== null)).toBe(true);
  });

  it("keeps take-outs recorded after a line was counted", async () => {
    const s = await setup();
    const { id } = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    await markMatches(t.db, id, { itemId: s.nut.id, locationId: s.a1.id });
    for (let i = 0; i < 3; i++) {
      await tick();
      await adjustStock(
        t.db,
        { itemId: s.nut.id, locationId: s.a1.id, delta: -1, reason: "consume" },
        actor,
      );
    }
    const summary = await commitCheck(t.db, id, {}, actor);
    expect(await qtyAt(s.nut.id, s.a1.id)).toBe(7);
    expect(summary).toMatchObject({
      linesCounted: 1,
      adjusted: 0,
      unchanged: 1,
    });
    expect(await checkMovements(id)).toHaveLength(0);
  });

  it("applies the count as of the moment it was made", async () => {
    const s = await setup();
    const { id } = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    // Counted 12 while the system said 10, then 2 were used: 10 remain.
    await countLine(t.db, id, {
      itemId: s.nut.id,
      locationId: s.a1.id,
      countedQty: 12,
    });
    await tick();
    await adjustStock(
      t.db,
      { itemId: s.nut.id, locationId: s.a1.id, delta: -2, reason: "consume" },
      actor,
    );
    await commitCheck(t.db, id, {}, actor);
    expect(await qtyAt(s.nut.id, s.a1.id)).toBe(10);
  });

  it("lets the count win over stock that moved during the check", async () => {
    const s = await setup();
    const { id } = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    // nut@A1 snapshot 10; someone uses 4 while the check is open.
    await adjustStock(
      t.db,
      { itemId: s.nut.id, locationId: s.a1.id, delta: -4, reason: "consume" },
      actor,
    );
    // screw@B2 snapshot 5; 2 are received while the check is open.
    await adjustStock(
      t.db,
      { itemId: s.screw.id, locationId: s.b2.id, delta: 2, reason: "receive" },
      actor,
    );
    // screw@A1 moved too but is never counted.
    await adjustStock(
      t.db,
      { itemId: s.screw.id, locationId: s.a1.id, delta: 1, reason: "receive" },
      actor,
    );
    await countLine(t.db, id, {
      itemId: s.nut.id,
      locationId: s.a1.id,
      countedQty: 10,
    });
    await countLine(t.db, id, {
      itemId: s.screw.id,
      locationId: s.b2.id,
      countedQty: 7,
    });

    const summary = await commitCheck(t.db, id, {}, actor);
    // nut: stock was 6, counted 10 -> +4. screw@B2: stock 7 = counted -> no movement.
    expect(summary).toMatchObject({
      linesCounted: 2,
      adjusted: 1,
      unchanged: 1,
      totalAdded: 4,
      totalRemoved: 0,
    });
    expect(await qtyAt(s.nut.id, s.a1.id)).toBe(10);
    expect(await qtyAt(s.screw.id, s.b2.id)).toBe(7);
    expect(await qtyAt(s.screw.id, s.a1.id)).toBe(4);

    expect(summary.changedSinceSnapshot).toHaveLength(3);
    expect(summary.changedSinceSnapshot).toEqual(
      expect.arrayContaining([
        {
          itemId: s.nut.id,
          locationId: s.a1.id,
          expectedQty: 10,
          countedQty: 10,
          stockAtCommit: 6,
        },
        {
          itemId: s.screw.id,
          locationId: s.b2.id,
          expectedQty: 5,
          countedQty: 7,
          stockAtCommit: 7,
        },
        {
          itemId: s.screw.id,
          locationId: s.a1.id,
          expectedQty: 3,
          countedQty: null,
          stockAtCommit: 4,
        },
      ]),
    );
  });

  it("is all-or-nothing when one line would fail", async () => {
    const s = await setup();
    const spare = await makeLocation(t.db, {
      name: "Spare",
      parentId: s.box.id,
    });
    await makeMovement(t.db, s.nut.id, spare.id, 1);
    await makeMovement(t.db, s.nut.id, spare.id, -1);
    const { id } = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    // Counting up in a place archived after the check started fails at commit.
    await archiveLocation(t.db, spare.id);
    const before = await totalMovements();
    await countLine(t.db, id, {
      itemId: s.nut.id,
      locationId: s.a1.id,
      countedQty: 1,
    });
    await countLine(t.db, id, {
      itemId: s.screw.id,
      locationId: s.b2.id,
      countedQty: 50,
    });
    await countLine(t.db, id, {
      itemId: s.nut.id,
      locationId: spare.id,
      countedQty: 5,
    });

    await expect(commitCheck(t.db, id, {}, actor)).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect(await totalMovements()).toBe(before);
    expect(await qtyAt(s.nut.id, s.a1.id)).toBe(10);
    expect(await qtyAt(s.screw.id, s.b2.id)).toBe(5);
    const check = await getCheck(t.db, id);
    expect(check.status).toBe("open");
    expect(check.committedAt).toBeNull();
    expect(check.progress.counted).toBe(3);

    // The check is still usable: fix the count and commit.
    await clearCount(t.db, id, { itemId: s.nut.id, locationId: spare.id });
    const summary = await commitCheck(t.db, id, {}, actor);
    expect(summary.adjusted).toBe(2);
    expect(await qtyAt(s.nut.id, s.a1.id)).toBe(1);
  });

  it("requires an actor", async () => {
    const s = await setup();
    const { id } = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    await expect(commitCheck(t.db, id, {}, "")).rejects.toBeInstanceOf(
      ValidationError,
    );
  });
});

describe("closed checks", () => {
  it("cannot be changed once committed", async () => {
    const s = await setup();
    const { id } = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    await countLine(t.db, id, {
      itemId: s.nut.id,
      locationId: s.a1.id,
      countedQty: 9,
    });
    await commitCheck(t.db, id, {}, actor);
    const ref = { itemId: s.nut.id, locationId: s.a1.id };
    const movements = await totalMovements();
    for (const attempt of [
      () => countLine(t.db, id, { ...ref, countedQty: 1 }),
      () => markMatches(t.db, id, ref),
      () => clearCount(t.db, id, ref),
      () =>
        addFoundItem(t.db, id, {
          itemId: s.screw.id,
          locationId: s.a1.id,
          countedQty: 1,
        }),
      () => commitCheck(t.db, id, {}, actor),
      () => abandonCheck(t.db, id),
    ]) {
      const err = await attempt().catch((e) => e);
      expect(err).toBeInstanceOf(ConflictError);
      expect(err.details).toMatchObject({ status: "committed" });
    }
    expect(await totalMovements()).toBe(movements);
    expect(await qtyAt(s.nut.id, s.a1.id)).toBe(9);
  });

  it("cannot be changed once abandoned, and abandoning changes no stock", async () => {
    const s = await setup();
    const { id } = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    await countLine(t.db, id, {
      itemId: s.nut.id,
      locationId: s.a1.id,
      countedQty: 1,
    });
    const header = await abandonCheck(t.db, id);
    expect(header).toMatchObject({
      id,
      status: "abandoned",
      scopePath: "Cabinet / Drawer 1 / Box 01",
    });
    expect(await qtyAt(s.nut.id, s.a1.id)).toBe(10);
    expect(await checkMovements(id)).toHaveLength(0);

    const ref = { itemId: s.nut.id, locationId: s.a1.id };
    for (const attempt of [
      () => countLine(t.db, id, { ...ref, countedQty: 2 }),
      () => commitCheck(t.db, id, {}, actor),
      () => abandonCheck(t.db, id),
    ]) {
      const err = await attempt().catch((e) => e);
      expect(err).toBeInstanceOf(ConflictError);
      expect(err.details).toMatchObject({ status: "abandoned" });
    }
    // Its lines are kept for the record.
    expect((await getCheck(t.db, id)).progress.counted).toBe(1);
  });

  it("abandon of an unknown check is not found", async () => {
    await expect(
      abandonCheck(t.db, "00000000-0000-4000-8000-000000000000"),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("history", () => {
  it("lists checks newest first with scope path and summary, and filters by status", async () => {
    const s = await setup();
    const one = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    await countLine(t.db, one.id, {
      itemId: s.nut.id,
      locationId: s.a1.id,
      countedQty: 6,
    });
    await commitCheck(t.db, one.id, {}, actor);
    const two = await startCheck(t.db, { scopeLocationId: s.shelf.id }, actor);
    await abandonCheck(t.db, two.id);
    const three = await startCheck(
      t.db,
      { scopeLocationId: s.cabinet.id },
      actor,
    );
    await markMatches(t.db, three.id, {
      itemId: s.drill.id,
      locationId: s.drawer.id,
    });

    const all = await listChecks(t.db, { limit: 10 });
    expect(all.nextCursor).toBeNull();
    expect(all.checks.map((c) => c.id)).toEqual([three.id, two.id, one.id]);
    expect(all.checks[2]).toMatchObject({
      status: "committed",
      scopePath: "Cabinet / Drawer 1 / Box 01",
      summary: {
        total: 3,
        counted: 1,
        uncounted: 2,
        differences: 1,
        adjusted: 1,
        totalAdded: 0,
        totalRemoved: 4,
      },
    });
    expect(all.checks[1]).toMatchObject({
      status: "abandoned",
      scopePath: "Shelf",
      summary: { total: 1, counted: 0, adjusted: 0 },
    });
    expect(all.checks[0]?.summary).toMatchObject({
      total: 4,
      counted: 1,
      differences: 0,
    });

    expect(
      (await listChecks(t.db, { status: "open" })).checks.map((c) => c.id),
    ).toEqual([three.id]);
    expect(
      (await listChecks(t.db, { status: "committed" })).checks.map((c) => c.id),
    ).toEqual([one.id]);
  });

  it("pages with a cursor", async () => {
    const places = [];
    for (let i = 0; i < 5; i++) places.push(await makeLocation(t.db));
    const ids: string[] = [];
    for (const p of places) {
      ids.push((await startCheck(t.db, { scopeLocationId: p.id }, actor)).id);
    }
    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = await listChecks(t.db, { limit: 2, cursor });
      seen.push(...page.checks.map((c) => c.id));
      cursor = page.nextCursor ?? undefined;
      pages += 1;
    } while (cursor);
    expect(pages).toBe(3);
    expect(new Set(seen)).toEqual(new Set(ids));
    expect(seen).toHaveLength(5);

    await expect(
      listChecks(t.db, { cursor: "garbage" }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(listChecks(t.db, { limit: 0 })).rejects.toBeInstanceOf(
      ValidationError,
    );
  });

  it("pages correctly under a session DateStyle other than ISO", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) {
      const place = await makeLocation(t.db);
      ids.push(
        (await startCheck(t.db, { scopeLocationId: place.id }, actor)).id,
      );
    }
    const seen: string[] = [];
    await t.db.transaction(async (tx) => {
      await tx.execute(sql`set local datestyle to 'SQL, DMY'`);
      let cursor: string | undefined;
      do {
        const page = await listChecks(tx, { limit: 1, cursor });
        seen.push(...page.checks.map((c) => c.id));
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
    });
    expect(seen).toHaveLength(4);
    expect(new Set(seen)).toEqual(new Set(ids));
  });

  it("issues a cursor in a fixed UTC layout that keeps the microseconds", async () => {
    const a = await makeLocation(t.db);
    const b = await makeLocation(t.db);
    await startCheck(t.db, { scopeLocationId: a.id }, actor);
    await startCheck(t.db, { scopeLocationId: b.id }, actor);
    const page = await listChecks(t.db, { limit: 1 });
    const [startedAt] = JSON.parse(
      Buffer.from(page.nextCursor ?? "", "base64url").toString("utf8"),
    );
    expect(startedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
  });

  it("still accepts the ISO cursors earlier versions issued", async () => {
    const a = await makeLocation(t.db);
    await startCheck(t.db, { scopeLocationId: a.id }, actor);
    const legacy = Buffer.from(
      JSON.stringify([
        "2999-01-01 00:00:00+00",
        "00000000-0000-4000-8000-000000000000",
      ]),
    ).toString("base64url");
    expect((await listChecks(t.db, { cursor: legacy })).checks).toHaveLength(1);
  });

  it("reports changedSinceSnapshot only for an open check, in the list as in getCheck", async () => {
    const s = await setup();
    const open = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    await adjustStock(
      t.db,
      { itemId: s.nut.id, locationId: s.a1.id, delta: -2, reason: "adjust" },
      actor,
    );
    const listed = async (id: string) =>
      (await listChecks(t.db, { limit: 50 })).checks.find((c) => c.id === id)
        ?.summary.changedSinceSnapshot;
    expect(await listed(open.id)).toBe(1);
    expect((await getOpenCheckFor(t.db, s.box.id))?.summary).toMatchObject({
      changedSinceSnapshot: 1,
    });

    // Count the changed line against what is on the shelf now and commit:
    // the adjusted line differs from its snapshot, but the check is finished.
    await countLine(t.db, open.id, {
      itemId: s.nut.id,
      locationId: s.a1.id,
      countedQty: 6,
    });
    await commitCheck(t.db, open.id, {}, actor);
    const committed = await getCheck(t.db, open.id);
    expect(committed.progress.changedSinceSnapshot).toBe(0);
    expect(await listed(open.id)).toBe(0);
    expect(committed.progress).toMatchObject({
      total: (await listChecks(t.db, { status: "committed" })).checks[0]
        ?.summary.total,
    });

    const other = await startCheck(
      t.db,
      { scopeLocationId: s.shelf.id },
      actor,
    );
    await adjustStock(
      t.db,
      {
        itemId: s.elsewhere.id,
        locationId: s.shelf.id,
        delta: -1,
        reason: "adjust",
      },
      actor,
    );
    expect(await listed(other.id)).toBe(1);
    await abandonCheck(t.db, other.id);
    expect(await listed(other.id)).toBe(0);
    expect((await getCheck(t.db, other.id)).progress.changedSinceSnapshot).toBe(
      0,
    );
  });

  it("finds the open check for a scope", async () => {
    const s = await setup();
    expect(await getOpenCheckFor(t.db, s.box.id)).toBeNull();
    const { id } = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    const open = await getOpenCheckFor(t.db, s.box.id);
    expect(open).toMatchObject({
      id,
      status: "open",
      scopePath: "Cabinet / Drawer 1 / Box 01",
      summary: { total: 3, counted: 0 },
    });
    // Only an exact scope match: a check on the box is not "open for" its cell.
    expect(await getOpenCheckFor(t.db, s.a1.id)).toBeNull();
    expect(await getOpenCheckFor(t.db, "nope")).toBeNull();
    await abandonCheck(t.db, id);
    expect(await getOpenCheckFor(t.db, s.box.id)).toBeNull();
  });
});

describe("what Finish will do: movedSinceCount and commitQty", () => {
  async function lineOf(checkId: string, itemId: string, locationId: string) {
    const check = await getCheck(t.db, checkId);
    const found = check.groups
      .flatMap((g) => g.lines)
      .find((l) => l.itemId === itemId && l.locationId === locationId);
    if (!found) throw new Error("line not found");
    return { check, line: found };
  }

  it("counts 125 of 129, then 2 taken out: 127 now, Finish sets 123", async () => {
    const s = await setup();
    const washer = await makeItem(t.db, { name: "Washer" });
    await makeMovement(t.db, washer.id, s.a1.id, 129, { reason: "initial" });
    const { id } = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    const ref = { itemId: washer.id, locationId: s.a1.id };

    // Before a count: nothing moved since, nothing to commit.
    let { line, check } = await lineOf(id, washer.id, s.a1.id);
    expect(line).toMatchObject({ movedSinceCount: 0, commitQty: null });
    expect(check.progress.differences).toBe(0);

    await countLine(t.db, id, { ...ref, countedQty: 125 });
    ({ line, check } = await lineOf(id, washer.id, s.a1.id));
    expect(line).toMatchObject({
      currentQty: 129,
      movedSinceCount: 0,
      commitQty: 125,
    });
    expect(check.progress.differences).toBe(1);

    await tick();
    await adjustStock(t.db, { ...ref, delta: -2, reason: "consume" }, actor);
    ({ line, check } = await lineOf(id, washer.id, s.a1.id));
    expect(line).toMatchObject({
      currentQty: 127,
      movedSinceCount: -2,
      commitQty: 123,
    });
    expect(check.progress.differences).toBe(1);
    const listed = (await listChecks(t.db, { status: "open" })).checks[0];
    expect(listed?.summary.differences).toBe(1);

    const summary = await commitCheck(t.db, id, {}, actor);
    // Finish wrote exactly what commitQty said: 127 -> 123.
    expect(await qtyAt(washer.id, s.a1.id)).toBe(123);
    expect(summary).toMatchObject({ adjusted: 1, totalRemoved: 4 });
    const written = await checkMovements(id);
    expect(written.map((m) => m.delta)).toEqual([-4]);

    // Once committed the fields are 0 and null, and differences is what was written.
    ({ line, check } = await lineOf(id, washer.id, s.a1.id));
    expect(line).toMatchObject({ movedSinceCount: 0, commitQty: null });
    expect(check.progress.differences).toBe(check.result.adjusted);
    expect(check.result.adjusted).toBe(1);
  });

  it("marks a line as matching at 132, then 3 take-outs: not a difference, Finish writes nothing", async () => {
    const s = await setup();
    const washer = await makeItem(t.db, { name: "Washer" });
    await makeMovement(t.db, washer.id, s.a1.id, 132, { reason: "initial" });
    const { id } = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    const ref = { itemId: washer.id, locationId: s.a1.id };
    await markMatches(t.db, id, ref);
    for (let i = 0; i < 3; i++) {
      await tick();
      await adjustStock(t.db, { ...ref, delta: -1, reason: "consume" }, actor);
    }
    const { line, check } = await lineOf(id, washer.id, s.a1.id);
    expect(line).toMatchObject({
      countedQty: 132,
      currentQty: 129,
      movedSinceCount: -3,
      commitQty: 129,
    });
    expect(check.progress.differences).toBe(0);
    expect(
      (await listChecks(t.db, { status: "open" })).checks[0]?.summary
        .differences,
    ).toBe(0);

    const summary = await commitCheck(t.db, id, {}, actor);
    expect(summary).toMatchObject({ adjusted: 0, unchanged: 1 });
    expect(await qtyAt(washer.id, s.a1.id)).toBe(129);
    expect(await checkMovements(id)).toHaveLength(0);
    expect((await getCheck(t.db, id)).progress.differences).toBe(0);
  });

  it("'matches' counts the stock now, not the snapshot: 50, check, 5 out, matches, commit leaves 45 and writes nothing", async () => {
    const s = await setup();
    const washer = await makeItem(t.db, { name: "Washer" });
    await makeMovement(t.db, washer.id, s.a1.id, 50, { reason: "initial" });
    const { id } = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    const ref = { itemId: washer.id, locationId: s.a1.id };
    await tick();
    await adjustStock(t.db, { ...ref, delta: -5, reason: "consume" }, actor);
    await tick();

    const matched = await markMatches(t.db, id, ref);
    expect(matched).toMatchObject({ expectedQty: 50, countedQty: 45 });
    expect(matched.countedAt).toBeInstanceOf(Date);
    const { line, check } = await lineOf(id, washer.id, s.a1.id);
    expect(line).toMatchObject({
      countedQty: 45,
      currentQty: 45,
      movedSinceCount: 0,
      commitQty: 45,
    });
    expect(check.progress.differences).toBe(0);

    const summary = await commitCheck(t.db, id, {}, actor);
    expect(summary).toMatchObject({ adjusted: 0, unchanged: 1 });
    expect(await qtyAt(washer.id, s.a1.id)).toBe(45);
    expect(await checkMovements(id)).toHaveLength(0);
  });

  it("'matches' counts 0 when the place no longer holds the item", async () => {
    const s = await setup();
    const { id } = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    const ref = { itemId: s.nut.id, locationId: s.a1.id };
    await adjustStock(t.db, { ...ref, delta: -10, reason: "consume" }, actor);
    await t.db
      .delete(stock)
      .where(and(eq(stock.itemId, s.nut.id), eq(stock.locationId, s.a1.id)));
    expect(await qtyAt(s.nut.id, s.a1.id)).toBeUndefined();

    const matched = await markMatches(t.db, id, ref);
    expect(matched).toMatchObject({ expectedQty: 10, countedQty: 0 });
    const summary = await commitCheck(t.db, id, {}, actor);
    expect(summary).toMatchObject({ adjusted: 0 });
    expect(await checkMovements(id)).toHaveLength(0);
  });

  it("never lets commitQty go below 0, and matches the commit for an add after the count", async () => {
    const s = await setup();
    const { id } = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    const ref = { itemId: s.nut.id, locationId: s.a1.id };
    await countLine(t.db, id, { ...ref, countedQty: 1 });
    await tick();
    await adjustStock(t.db, { ...ref, delta: 5, reason: "receive" }, actor);
    const { line } = await lineOf(id, s.nut.id, s.a1.id);
    expect(line).toMatchObject({
      currentQty: 15,
      movedSinceCount: 5,
      commitQty: 6,
    });
    await commitCheck(t.db, id, {}, actor);
    expect(await qtyAt(s.nut.id, s.a1.id)).toBe(6);
  });

  it("gives an abandoned check zero and null, and no differences", async () => {
    const s = await setup();
    const { id } = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    await countLine(t.db, id, {
      itemId: s.nut.id,
      locationId: s.a1.id,
      countedQty: 2,
    });
    await abandonCheck(t.db, id);
    const { line, check } = await lineOf(id, s.nut.id, s.a1.id);
    expect(line).toMatchObject({ movedSinceCount: 0, commitQty: null });
    expect(check.progress.differences).toBe(0);
    expect(
      (await listChecks(t.db, { status: "abandoned" })).checks[0]?.summary
        .differences,
    ).toBe(0);
  });
});

describe("getCheckChanges", () => {
  it("lists every movement the check wrote, with the quantity right after it", async () => {
    const s = await setup();
    const { id } = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    await countLine(t.db, id, {
      itemId: s.nut.id,
      locationId: s.a1.id,
      countedQty: 12,
    });
    await countLine(t.db, id, {
      itemId: s.screw.id,
      locationId: s.b2.id,
      countedQty: 1,
    });
    await markMatches(t.db, id, { itemId: s.screw.id, locationId: s.a1.id });
    await commitCheck(t.db, id, {}, actor);

    const changes = await getCheckChanges(t.db, id);
    expect(changes).toHaveLength(2);
    expect(changes).toEqual(
      expect.arrayContaining([
        { itemId: s.nut.id, locationId: s.a1.id, delta: 2, after: 12 },
        { itemId: s.screw.id, locationId: s.b2.id, delta: -4, after: 1 },
      ]),
    );
    expect(await getCheckChanges(t.db, crypto.randomUUID())).toEqual([]);
    await expect(getCheckChanges(t.db, "nope")).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("still lists a line when more than 100 later movements crowd its place", async () => {
    const s = await setup();
    const { id } = await startCheck(t.db, { scopeLocationId: s.box.id }, actor);
    await countLine(t.db, id, {
      itemId: s.nut.id,
      locationId: s.a1.id,
      countedQty: 12,
    });
    await commitCheck(t.db, id, {}, actor);
    // 120 later movements of other items in the same place, and of the same item.
    const noise = await makeItem(t.db, { name: "Noise" });
    for (let i = 0; i < 110; i++) {
      await makeMovement(t.db, noise.id, s.a1.id, 1);
    }
    for (let i = 0; i < 3; i++) await makeMovement(t.db, s.nut.id, s.a1.id, 1);

    const changes = await getCheckChanges(t.db, id);
    // "after" is the quantity right after the check's movement (12), not the stock now (15).
    expect(changes).toEqual([
      { itemId: s.nut.id, locationId: s.a1.id, delta: 2, after: 12 },
    ]);
    expect(await qtyAt(s.nut.id, s.a1.id)).toBe(15);
  });
});

describe("startCheck of an archived place", () => {
  /** A drawer holding a box, both at 0 so they can be archived. */
  async function archivedBox() {
    const drawer = await makeLocation(t.db, {
      name: "Old drawer",
      kind: "drawer",
    });
    const box = await makeLocation(t.db, {
      name: "Spare box",
      kind: "box",
      parentId: drawer.id,
    });
    return { drawer, box };
  }
  const checkCount = async () => (await t.db.select().from(stockChecks)).length;

  it("refuses an archived place, in the words, with the reason and the place", async () => {
    const { box } = await archivedBox();
    await archiveLocation(t.db, box.id);
    const before = await checkCount();
    const refusal = await startCheck(
      t.db,
      { scopeLocationId: box.id },
      actor,
    ).catch((error) => error);
    expect(refusal).toBeInstanceOf(ConflictError);
    expect(refusal.message).toBe(archivedWords("Spare box", "count"));
    expect(refusal.message).toBe(
      "Spare box is archived, so its stock cannot be checked. Unarchive it first.",
    );
    expect(refusal.details).toMatchObject({
      reason: "archived",
      id: box.id,
      scopeLocationId: box.id,
    });
    expect(await checkCount()).toBe(before);
  });

  it("refuses a place inside an archived place and names the archived one", async () => {
    const { drawer, box } = await archivedBox();
    await archiveLocation(t.db, drawer.id);
    const before = await checkCount();
    const refusal = await startCheck(
      t.db,
      { scopeLocationId: box.id },
      actor,
    ).catch((error) => error);
    expect(refusal).toBeInstanceOf(ConflictError);
    expect(refusal.message).toBe(archivedWords("Old drawer", "count"));
    expect(refusal.details).toMatchObject({
      reason: "archived",
      id: drawer.id,
      scopeLocationId: box.id,
    });
    expect(await checkCount()).toBe(before);
    expect(await totalMovements()).toBe(0);
  });

  it("names the nearest archived place when two are archived", async () => {
    const { drawer, box } = await archivedBox();
    await archiveLocation(t.db, box.id);
    await archiveLocation(t.db, drawer.id);
    const cell = await makeLocation(t.db, {
      name: "Under the box",
      parentId: box.id,
    });
    await expect(
      startCheck(t.db, { scopeLocationId: cell.id }, actor),
    ).rejects.toMatchObject({
      message: archivedWords("Spare box", "count"),
      details: { id: box.id },
    });
  });

  it("starts again once the place is unarchived, and a place next to it was never refused", async () => {
    const { drawer, box } = await archivedBox();
    const sibling = await makeLocation(t.db, {
      name: "Other box",
      kind: "box",
      parentId: drawer.id,
    });
    await archiveLocation(t.db, box.id);
    expect(
      (await startCheck(t.db, { scopeLocationId: sibling.id }, actor)).id,
    ).toBeTruthy();
    await unarchiveLocation(t.db, box.id);
    expect(
      (await startCheck(t.db, { scopeLocationId: box.id }, actor)).id,
    ).toBeTruthy();
  });
});
