import { eq, sql } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { rectToCells } from "@/lib/bin-grid";
import { lowCountWith } from "@/lib/default-minimum";
import { minimumInForce, stockState } from "@/lib/stock-state";
import { rowsOf, setupTestDb } from "../../../test/helpers/db";
import { makeItem, makeMovement } from "../../../test/helpers/factories";
import { appSettings, stock } from "../db/schema";
import { addGrid, arrangeBins, getBinGrid } from "./bins";
import {
  categoryFacts,
  countsBySize,
  countsByState,
  findItem,
  searchItems,
} from "./items";
import {
  createBox,
  createLocation,
  getBoxGrid,
  getContents,
  getTree,
  type TreeNode,
} from "./locations";
import {
  defaultMinQtySql,
  getDefaultMinQty,
  lowStockPreview,
  setDefaultMinQty,
} from "./minimum";
import { clearSetting } from "./settings";
import { lowStock, packsToBuy, reorderList } from "./stock";
import { addSupplierLink } from "./suppliers";

const t = setupTestDb();

afterEach(async () => {
  await clearSetting(t.db, "defaultMinQty");
});

type Fixture = {
  id: string;
  name: string;
  kind: "part" | "tool";
  minQty: number | null;
  total: number;
  archived: boolean;
  /** Where its stock rows are: "box" (the box and its compartments) or "bin". */
  at: "box" | "bin" | "nowhere";
  pack: number | null;
};

const fixture: Fixture[] = [];
let boxId = "";
let shelfId = "";
let drawerId = "";

/** The numbers the tests judge on: unset, 10 and 1. */
const DEFAULTS = [null, 10, 1] as const;

async function setDefault(value: number | null) {
  await setDefaultMinQty(t.db, value);
}

/** What every reader must say about an item, worked out here with the one TypeScript rule. */
function expected(item: Fixture, d: number | null) {
  const inForce = minimumInForce(item, d);
  return { minQtyInForce: inForce, state: stockState(item.total, inForce) };
}

const active = () => fixture.filter((f) => !f.archived);
const byId = (id: string) => fixture.find((f) => f.id === id);
const mine = <T extends { id?: string; itemId?: string }>(rows: T[]): T[] =>
  rows.filter((r) => byId((r.id ?? r.itemId) as string));

beforeAll(async () => {
  const room = await createLocation(t.db, { kind: "room", name: "Workshop" });
  const shelf = await createLocation(t.db, {
    parentId: room.id,
    kind: "shelf",
    name: "Shelf A",
  });
  shelfId = shelf.id;
  const { box, compartments } = await createBox(t.db, {
    parentId: shelf.id,
    name: "Box 05",
    rows: 1,
    cols: 2,
  });
  boxId = box.id;
  const [c1, c2] = compartments;
  if (!c1 || !c2) throw new Error("no compartments");

  const drawer = await createLocation(t.db, {
    kind: "drawer",
    name: "Drawer 2",
  });
  drawerId = drawer.id;
  await addGrid(t.db, drawer.id, 12, 18);
  const answer = await arrangeBins(t.db, drawer.id, [
    {
      op: "add",
      rect: rectToCells({ col: 0, row: 0, across: 2, deep: 2 }),
    },
  ]);
  const bin = answer.bins[0];
  if (!bin) throw new Error("no bin");

  async function make(
    name: string,
    o: {
      kind?: "part" | "tool";
      min: number | null;
      qty: number;
      at?: "box" | "bin" | "nowhere";
      archived?: boolean;
      split?: boolean;
      pack?: number;
    },
  ) {
    const kind = o.kind ?? "part";
    const item = await makeItem(t.db, {
      kind,
      name,
      spec: kind === "part" ? "M3×8" : null,
      minQty: o.min,
      archivedAt: o.archived ? new Date() : null,
    });
    const at = o.at ?? "box";
    if (at !== "nowhere") {
      const place = at === "bin" ? bin?.id : c1?.id;
      if (!place) throw new Error("no place");
      if (o.split) {
        await makeMovement(t.db, item.id, c1?.id as string, o.qty / 2);
        await makeMovement(t.db, item.id, c2?.id as string, o.qty / 2);
      } else if (o.qty > 0) {
        await makeMovement(t.db, item.id, place, o.qty);
      } else {
        await t.db.insert(stock).values({ itemId: item.id, locationId: place });
      }
    }
    if (o.pack) {
      await addSupplierLink(t.db, item.id, {
        url: `https://bindex.example.com/p/${item.id}`,
        packQty: o.pack,
        isPrimary: true,
      });
    }
    fixture.push({
      id: item.id,
      name,
      kind,
      minQty: o.min,
      total: o.qty,
      archived: o.archived === true,
      at,
      pack: o.pack ?? null,
    });
  }

  await make("Part A", { min: 5, qty: 3 });
  await make("Part B", { min: 5, qty: 6 });
  await make("Part C", { min: 0, qty: 1 });
  await make("Part D", { min: 0, qty: 0 });
  await make("Part E", { min: null, qty: 0 });
  await make("Part F", { min: null, qty: 1, pack: 4 });
  await make("Part G", { min: null, qty: 10 });
  await make("Part H", { min: null, qty: 11 });
  await make("Part I", { min: null, qty: 0, at: "nowhere" });
  await make("Tool J", { kind: "tool", min: null, qty: 1 });
  await make("Tool K", { kind: "tool", min: 5, qty: 2 });
  await make("Part L", { min: null, qty: 1, archived: true });
  await make("Part M", { min: null, qty: 4, split: true, pack: 3 });
  await make("Part N", { min: null, qty: 1, at: "bin" });
}, 120_000);

describe("the minimum in force, in every reader", () => {
  it("getItem says what the TypeScript rule says, with and without a default", async () => {
    for (const d of DEFAULTS) {
      await setDefault(d);
      for (const f of fixture) {
        const item = await findItem(t.db, f.id);
        expect(item, f.name).toMatchObject({
          minQty: f.minQty,
          ...expected(f, d),
        });
      }
    }
  });

  it("searchItems rows and its state filters agree", async () => {
    for (const d of DEFAULTS) {
      await setDefault(d);
      const result = await searchItems(t.db, { limit: 100 });
      const rows = mine(result.items);
      expect(rows.map((r) => r.id).sort()).toEqual(
        active()
          .map((f) => f.id)
          .sort(),
      );
      for (const row of rows) {
        const f = byId(row.id) as Fixture;
        expect(row, f.name).toMatchObject({
          minQty: f.minQty,
          ...expected(f, d),
        });
      }
      for (const state of ["low", "out", "ok"] as const) {
        const found = await searchItems(t.db, { state, limit: 100 });
        expect(
          mine(found.items)
            .map((r) => r.id)
            .sort(),
          `state ${state}, default ${d}`,
        ).toEqual(
          active()
            .filter((f) => expected(f, d).state === state)
            .map((f) => f.id)
            .sort(),
        );
        // The total counts the same items the page lists.
        expect(found.total).toBe(found.items.length);
      }
    }
  });

  it("categoryFacts takes its state from the same rule", async () => {
    for (const d of DEFAULTS) {
      await setDefault(d);
      const facts = mine(await categoryFacts(t.db));
      expect(facts).toHaveLength(active().length);
      for (const fact of facts) {
        const f = byId(fact.id) as Fixture;
        expect(fact, f.name).toMatchObject({
          minQty: f.minQty,
          state: expected(f, d).state,
        });
      }
    }
  });

  it("countsByState, and the size counts under the low filter, agree", async () => {
    const before = await countsByState(t.db);
    for (const d of DEFAULTS) {
      await setDefault(d);
      const counts = await countsByState(t.db);
      const states = active().map((f) => expected(f, d).state);
      // Other items of this file's database are none: every item is the fixture's.
      expect(counts.low).toBe(states.filter((s) => s === "low").length);
      expect(counts.out).toBe(states.filter((s) => s === "out").length);
      expect(counts.all).toBe(before.all);
      const lowParts = active().filter(
        (f) => f.kind === "part" && expected(f, d).state === "low",
      ).length;
      const sizes = await countsBySize(t.db, { state: "low" });
      expect(sizes).toEqual(
        lowParts === 0 ? [] : [{ size: "M3", count: lowParts }],
      );
    }
  });

  it("getTree counts each item once, on its total", async () => {
    const find = (nodes: TreeNode[], id: string): TreeNode | undefined => {
      for (const n of nodes) {
        if (n.id === id) return n;
        const inner = find(n.children, id);
        if (inner) return inner;
      }
      return undefined;
    };
    for (const d of DEFAULTS) {
      await setDefault(d);
      const roots = await getTree(t.db);
      const inBox = active().filter((f) => f.at === "box");
      const states = inBox.map((f) => expected(f, d).state);
      for (const id of [boxId, shelfId]) {
        const node = find(roots, id);
        expect(node?.itemCount, `items under ${id}`).toBe(inBox.length);
        expect(
          node?.lowOrOutCount,
          `low or out under ${id}, default ${d}`,
        ).toBe(states.filter((s) => s !== "ok").length);
        expect(node?.outCount).toBe(states.filter((s) => s === "out").length);
      }
    }
  });

  it("getBoxGrid, getContents and getBinGrid give each row the same minimum and state", async () => {
    for (const d of DEFAULTS) {
      await setDefault(d);
      const grid = await getBoxGrid(t.db, boxId);
      const cells = [
        ...grid.items,
        ...grid.compartments.flatMap((c) => c.items),
      ];
      const inBox = active().filter((f) => f.at === "box");
      expect(new Set(cells.map((c) => c.itemId))).toEqual(
        new Set(inBox.map((f) => f.id)),
      );
      for (const cell of cells) {
        const f = byId(cell.itemId) as Fixture;
        expect(cell, f.name).toMatchObject({
          minQty: f.minQty,
          totalQty: f.total,
          ...expected(f, d),
        });
      }

      const contents = await getContents(t.db, boxId, { recursive: true });
      expect(new Set(contents.map((c) => c.itemId))).toEqual(
        new Set(inBox.map((f) => f.id)),
      );
      for (const row of contents) {
        const f = byId(row.itemId) as Fixture;
        expect(row, f.name).toMatchObject({
          minQty: f.minQty,
          ...expected(f, d),
        });
      }

      const bins = await getBinGrid(t.db, drawerId);
      const binItems = bins.bins.flatMap((b) => b.items);
      expect(binItems.map((i) => i.itemId)).toEqual(
        active()
          .filter((f) => f.at === "bin")
          .map((f) => f.id),
      );
      for (const row of binItems) {
        const f = byId(row.itemId) as Fixture;
        expect(row, f.name).toMatchObject({
          minQty: f.minQty,
          ...expected(f, d),
        });
      }
    }
  });

  it("lowStock lists the items at or below their minimum in force, and only those", async () => {
    for (const d of DEFAULTS) {
      await setDefault(d);
      const listed = mine(await lowStock(t.db, { limit: 100 }));
      const want = active().filter((f) => {
        const inForce = minimumInForce(f, d);
        return inForce !== null && f.total <= inForce;
      });
      expect(listed.map((r) => r.itemId).sort(), `default ${d}`).toEqual(
        want.map((f) => f.id).sort(),
      );
      for (const row of listed) {
        const f = byId(row.itemId) as Fixture;
        expect(row, f.name).toMatchObject({
          quantity: f.total,
          minQty: f.minQty,
          minQtyInForce: minimumInForce(f, d),
          state: expected(f, d).state,
        });
      }
    }
  });

  it("reorderList (every item) agrees on states, packs and order", async () => {
    for (const d of DEFAULTS) {
      await setDefault(d);
      const lines = mine(await reorderList(t.db, { onlyLow: false }));
      expect(lines.map((l) => l.itemId).sort()).toEqual(
        active()
          .map((f) => f.id)
          .sort(),
      );
      for (const line of lines) {
        const f = byId(line.itemId) as Fixture;
        expect(line, f.name).toMatchObject({
          minQty: f.minQty,
          ...expected(f, d),
          packQty: f.pack,
          packsToBuy: packsToBuy(minimumInForce(f, d), f.total, f.pack),
        });
      }
      // Worst first: total minus the minimum in force (0 when none), then name.
      const key = (id: string) => {
        const f = byId(id) as Fixture;
        return f.total - (minimumInForce(f, d) ?? 0);
      };
      const order = lines.map((l) => l.itemId);
      const want = [...order].sort(
        (a, b) =>
          key(a) - key(b) ||
          (byId(a) as Fixture).name.localeCompare((byId(b) as Fixture).name),
      );
      expect(order).toEqual(want);
    }
  });

  it("the card's preview counts what the Low tab shows", async () => {
    for (const d of DEFAULTS) {
      await setDefault(d);
      const preview = await lowStockPreview(t.db);
      expect(lowCountWith(preview, d)).toBe((await countsByState(t.db)).low);
    }
    // A typed number is counted against the stored data, not the stored default.
    await setDefault(null);
    const preview = await lowStockPreview(t.db);
    for (const d of [1, 4, 10, 11]) {
      await setDefault(d);
      expect(lowCountWith(preview, d)).toBe((await countsByState(t.db)).low);
    }
  });

  it("with no default stored, every item is judged on its own minimum, as before", async () => {
    await clearSetting(t.db, "defaultMinQty");
    const rows = mine((await searchItems(t.db, { limit: 100 })).items);
    for (const row of rows) {
      expect(row.minQtyInForce, row.id).toBe(row.minQty);
      expect(row.state).toBe(stockState(row.quantity, row.minQty));
    }
    const listed = mine(await lowStock(t.db, { limit: 100 }));
    expect(listed.map((r) => r.minQty)).toEqual(
      listed.map((r) => r.minQtyInForce),
    );
    expect(listed.every((r) => r.minQty !== null)).toBe(true);
  });

  it("a tool never takes the default, and an archived part is in no list or count", async () => {
    await setDefault(10);
    const tool = fixture.find((f) => f.name === "Tool J") as Fixture;
    expect(await findItem(t.db, tool.id)).toMatchObject({
      minQtyInForce: null,
      state: "ok",
    });
    const archived = fixture.find((f) => f.archived) as Fixture;
    const listed = (await lowStock(t.db, { limit: 100 })).map((r) => r.itemId);
    expect(listed).not.toContain(archived.id);
    expect(listed).not.toContain(tool.id);
    expect(
      (await searchItems(t.db, { limit: 100 })).items.map((i) => i.id),
    ).not.toContain(archived.id);
    expect(
      (await reorderList(t.db, { onlyLow: false })).map((l) => l.itemId),
    ).not.toContain(archived.id);
  });
});

describe("a stored value that is not a default", () => {
  const stored = (value: string) =>
    t.db.execute(
      sql`insert into app_settings (key, value) values ('defaultMinQty', ${value}::jsonb)
          on conflict (key) do update set value = excluded.value`,
    );

  it.each([
    ['"ten"', null],
    ["0", null],
    ["-3", null],
    ["1.5", null],
    ["1000000001", null],
    ["true", null],
    ["{}", null],
    ['"10"', null],
    ["10.0000000000000001", null],
    ["9.99999999999999999", null],
    ["10.0", 10],
    ["1000000000", 1_000_000_000],
  ] as const)("%s reads as %s in TypeScript and in every SQL reader", async (json, want) => {
    await stored(json);
    expect(await getDefaultMinQty(t.db)).toBe(want);
    const [row] = rowsOf<{ d: number | null }>(
      await t.db.execute(sql`select ${defaultMinQtySql} as d`),
    );
    expect(row?.d ?? null).toBe(want);
    const part = fixture.find((f) => f.name === "Part F") as Fixture;
    expect(await findItem(t.db, part.id)).toMatchObject({
      minQtyInForce: want,
    });
    const found = (await searchItems(t.db, { limit: 100 })).items.find(
      (i) => i.id === part.id,
    );
    expect(found?.minQtyInForce).toBe(want);
    const listed = (await lowStock(t.db, { limit: 100 })).map((r) => r.itemId);
    expect(listed.includes(part.id)).toBe(want !== null && part.total <= want);
    const counts = await countsByState(t.db);
    const lowNow = active().filter(
      (f) => expected(f, want).state === "low",
    ).length;
    expect(counts.low).toBe(lowNow);
  });

  it("setDefaultMinQty stores, reads back and clears", async () => {
    expect(await setDefaultMinQty(t.db, 7)).toBe(7);
    expect(await getDefaultMinQty(t.db)).toBe(7);
    expect(await setDefaultMinQty(t.db, null)).toBeNull();
    expect(await getDefaultMinQty(t.db)).toBeNull();
    const rows = await t.db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, "defaultMinQty"));
    expect(rows).toHaveLength(0);
  });
});

describe("one statement", () => {
  it("searchItems, categoryFacts and getTree stay one statement with a default stored", async () => {
    await setDefault(10);
    let statements = 0;
    const counting = new Proxy(t.db, {
      get(target, prop, receiver) {
        if (prop === "execute" || prop === "select" || prop === "transaction") {
          statements += 1;
        }
        return Reflect.get(target, prop, receiver);
      },
    });
    await searchItems(counting, { query: "part", limit: 3 });
    expect(statements).toBe(1);
    statements = 0;
    await categoryFacts(counting);
    expect(statements).toBe(1);
    statements = 0;
    await getTree(counting);
    expect(statements).toBe(1);
    statements = 0;
    await lowStockPreview(counting);
    expect(statements).toBe(1);
    statements = 0;
    await lowStock(counting);
    expect(statements).toBe(1);
  });

  it("the tree is read with one execute and no select", async () => {
    await setDefault(10);
    const execute = vi.spyOn(t.db, "execute");
    const select = vi.spyOn(t.db, "select");
    try {
      await getTree(t.db);
      expect(execute).toHaveBeenCalledTimes(1);
      expect(select).not.toHaveBeenCalled();
    } finally {
      execute.mockRestore();
      select.mockRestore();
    }
  });
});
