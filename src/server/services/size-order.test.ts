import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { resetData, rowsOf, setupTestDb } from "../../../test/helpers/db";
import {
  makeItem,
  makeLocation,
  makeMovement,
} from "../../../test/helpers/factories";
import { allocateCode } from "./codes";
import { searchItems } from "./items";
import { createBox, getBoxGrid, getContents } from "./locations";
import { sizeKey } from "./size-order";
import { reorderList } from "./stock";

/**
 * The order of items that share a name (size-order.ts): by size, as a person
 * counts. Each row of the table is specs in the order they must come, smallest
 * first, as typed (the normaliser runs on them in the database, so "M3 × 8"
 * and "m3x8" are the same size). It runs on PGlite and, with
 * TEST_DATABASE_URL, on a real server: a key built from text compared in the
 * "C" collation must not depend on the server's locale.
 */

const t = setupTestDb();

beforeEach(async () => {
  await resetData(t.db);
});

type Row = { name: string; specs: (string | null)[] };

const CASES: Row[] = [
  {
    name: "whole numbers, as a person counts (not as letters sort)",
    specs: [
      "3x6",
      "3x8",
      "3x10",
      "3x12",
      "3x16",
      "3x20",
      "3x25",
      "3x30",
      "3x35",
      "3x40",
      "3x50",
    ],
  },
  {
    name: "metric threads: diameter, then length, a decimal in its place",
    specs: [
      "M2",
      "M2x6",
      "M2.5",
      "M2.5x12",
      "M3",
      "M3x5x4",
      "M3x8",
      "M3x10",
      "M3x16",
      "M4x6",
      "M10",
      "M10x50",
    ],
  },
  {
    name: "the second number only matters after the first",
    specs: ["M3x40", "M4x6", "M4x10", "M5x8", "M12x20"],
  },
  {
    name: "three numbers (thread, diameter, length)",
    specs: ["M3x5x4", "M3x5x6", "M3x6x4", "M3x10x2", "M4x5x4"],
  },
  {
    name: "letters before the number group by their letters, after plain numbers",
    specs: ["3x8", "BT3x8", "BT3x10", "D5", "D12", "M3x8"],
  },
  {
    name: "a fraction is worth what it says",
    specs: ["1/4-20", "5/16-18", "3/8-16", "1/2-13", "1-1/2", "1-3/4"],
  },
  {
    name: "a number in front of a unit",
    specs: ["6x3 mm", "10x3 mm", "10x4 mm", "10x12 mm"],
  },
  {
    name: "a decimal in front of a unit",
    specs: ["0.5 mm2", "0.75 mm2", "1.5 mm2", "2.5 mm2", "10 mm2"],
  },
  {
    name: "a word with a number",
    specs: ["608-2RS", "623-2RS", "6000-2RS", "NEMA 8", "NEMA 17", "NEMA 23"],
  },
  {
    name: "a leading point and a decimal after a sign",
    specs: ["3x.5", "3x1", "3x1.5", "3x2"],
  },
  {
    name: "no size at all comes last",
    specs: ["M3x8", "M3x10", "NEMA 17", null],
  },
];

/** A fixed shuffle: the order they are inserted in must not matter. */
function shuffled<T>(list: readonly T[]): T[] {
  const copy = [...list];
  let seed = 7;
  for (let i = copy.length - 1; i > 0; i--) {
    seed = (seed * 48271) % 2147483647;
    const j = seed % (i + 1);
    [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
  }
  return copy;
}

/** The size key of each spec, as the database works it out from the normalised spec. */
async function keysOf(specs: readonly (string | null)[]): Promise<string[]> {
  const rows = rowsOf<{ i: number; key: string }>(
    await t.db.execute(sql`
      select v.i, ${sizeKey(sql`bindex_spec_norm(v.spec)`)} as key
      from (values ${sql.join(
        specs.map((spec, i) => sql`(${i}::int, ${spec}::text)`),
        sql`, `,
      )}) as v(i, spec)
      order by v.i
    `),
  );
  return rows.map((r) => r.key);
}

describe("the size key", () => {
  for (const { name, specs } of CASES) {
    it(`sorts ${name}`, async () => {
      const keys = await keysOf(specs);
      const emptyAtEnd = specs.filter((s) => s === null).length;
      const sized = keys.slice(0, keys.length - emptyAtEnd);
      for (let i = 1; i < sized.length; i++) {
        expect(
          (sized[i - 1] as string) < (sized[i] as string),
          `${specs[i - 1]} before ${specs[i]}`,
        ).toBe(true);
      }
      // No size: after every size, and equal to each other.
      for (const key of keys.slice(keys.length - emptyAtEnd)) {
        expect(key).toBe("9");
      }
    });
  }

  it("is the last key for no spec and for an empty one", async () => {
    const [none, empty, sized] = await keysOf([null, "", "9999x9"]);
    expect([none, empty]).toEqual(["9", "9"]);
    expect(sized).toBe("1000099990000002x 100000009000000");
    expect((sized as string) < "9").toBe(true);
  });

  it("is the same for the same size written another way", async () => {
    const same = [
      ["M3x5x4", "m3 x 5 x 4", "M3×5×4", "M3*5*4", "M3 X 5 X 4"],
      ["M2.5", "m2.50", "M2.5000"],
      ["1/4", "0.25", ".25"],
      ["10x3 mm", "10 × 3 MM", "10x3mm"],
    ];
    for (const specs of same) {
      expect(new Set(await keysOf(specs)).size, specs.join(" = ")).toBe(1);
    }
  });

  it("puts a size before the same size with more after it, and a number before a word", async () => {
    const keys = await keysOf(["M3", "M3x8", "3x8", "x8", "mm"]);
    const [m3, m3x8, plain, x8, mm] = keys as string[];
    expect(m3 < m3x8).toBe(true);
    expect(plain < (m3 as string)).toBe(true);
    expect((mm as string) < (x8 as string)).toBe(true);
  });

  it("reads a sign as text, only the digits 0 to 9 as numbers, and a zero denominator as the largest number", async () => {
    const [five, minus, plus, latin, arabic, wide, zeroDen, huge, nine] =
      (await keysOf([
        "5",
        "-5",
        "+5",
        "m3",
        "\u0663x\u0668",
        "\uff13x\uff18",
        "1/0",
        "123456789012",
        "99999999",
      ])) as string[];
    // A sign makes the size text: after every number, in the order of its characters.
    expect(five < (minus as string)).toBe(true);
    expect((plus as string) < (minus as string)).toBe(true);
    expect(minus?.startsWith("2")).toBe(true);
    // Other digits are text, after the Latin letters.
    expect(arabic?.startsWith("2")).toBe(true);
    expect(wide?.startsWith("2")).toBe(true);
    expect((latin as string) < (arabic as string)).toBe(true);
    expect((latin as string) < (wide as string)).toBe(true);
    // A zero denominator is the largest number, as a number of more than 8 digits is.
    expect(zeroDen).toBe(huge);
    expect(zeroDen).toBe(nine);
    expect((zeroDen as string) > (five as string)).toBe(true);
  });

  it("copes with a very long, very large or odd spec", async () => {
    const odd = [
      "1/0",
      "123456789012x1",
      `M3${"x1".repeat(60)}`,
      "..",
      "x/",
      "Ø6x10",
    ];
    const keys = await keysOf(odd);
    expect(keys.every((k) => k.length > 0)).toBe(true);
    // Only the first 40 characters are read.
    expect((keys[2] as string).length).toBeLessThan(40 * 16);
  });
});

/** Seeds items of one name with these specs, in a shuffled order. */
async function seedSame(name: string, specs: readonly (string | null)[]) {
  const made: { id: string; spec: string | null }[] = [];
  for (const spec of shuffled(specs)) {
    const item = await makeItem(t.db, { name, spec });
    await allocateCode(t.db, { itemId: item.id });
    made.push({ id: item.id, spec });
  }
  return made;
}

async function searchSpecs(
  name: string,
  options: { limit?: number } = {},
): Promise<(string | null)[]> {
  const found: (string | null)[] = [];
  let cursor: string | undefined;
  do {
    const page = await searchItems(t.db, {
      limit: options.limit ?? 100,
      cursor,
    });
    found.push(...page.items.filter((i) => i.name === name).map((i) => i.spec));
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return found;
}

describe("searchItems on items of one name", () => {
  for (const { name, specs } of CASES) {
    it(`lists ${name} in size order`, async () => {
      await seedSame("Thing", specs);
      expect(await searchSpecs("Thing")).toEqual(specs);
    });

    it(`pages ${name} in the same order, three at a time`, async () => {
      await seedSame("Thing", specs);
      const all = await searchSpecs("Thing");
      const paged = await searchSpecs("Thing", { limit: 3 });
      expect(paged).toEqual(all);
    });
  }

  it("keeps the order of names, and size only breaks a tie between names", async () => {
    await seedSame("Washer", ["M5", "M3"]);
    await seedSame("Nut", ["M10", "M4"]);
    await seedSame("washer", ["M4"]);
    const { items } = await searchItems(t.db, {});
    expect(items.map((i) => `${i.name.toLowerCase()} ${i.spec}`)).toEqual([
      "nut M4",
      "nut M10",
      "washer M3",
      "washer M4",
      "washer M5",
    ]);
  });

  it("puts two items with the same name and size in a stable order", async () => {
    const made = await seedSame("Bolt", ["M3x8", "M3×8", "M3x8"]);
    const first = (await searchItems(t.db, {})).items.map((i) => i.id);
    const second = (await searchItems(t.db, {})).items.map((i) => i.id);
    expect(first).toEqual(second);
    expect(first).toEqual(made.map((m) => m.id).sort());
  });

  it("ranks a search by size within one name too", async () => {
    await seedSame("Hex nut", ["M10", "M3", "M4", "M2.5"]);
    const { items } = await searchItems(t.db, { query: "hex nut" });
    expect(items.map((i) => i.spec)).toEqual(["M2.5", "M3", "M4", "M10"]);
  });

  it("pages through several names at every page size and always gets the one order", async () => {
    const sets: [string, string[]][] = [
      ["Dowel pin", ["3x40", "3x6", "3x10", "3x8", "3x25"]],
      ["Hex nut", ["M4", "M10", "M3"]],
      ["Washer", ["M3"]],
      ["Spring", ["8x20", "6x20", "10x20", "8x15"]],
    ];
    for (const [name, specs] of sets) await seedSame(name, specs);
    const expected = [
      ["Dowel pin", "3x6"],
      ["Dowel pin", "3x8"],
      ["Dowel pin", "3x10"],
      ["Dowel pin", "3x25"],
      ["Dowel pin", "3x40"],
      ["Hex nut", "M3"],
      ["Hex nut", "M4"],
      ["Hex nut", "M10"],
      ["Spring", "6x20"],
      ["Spring", "8x15"],
      ["Spring", "8x20"],
      ["Spring", "10x20"],
      ["Washer", "M3"],
    ];
    for (const limit of [1, 2, 3, 4, 5, 6, 7, 12, 13, 14]) {
      const read: string[][] = [];
      let cursor: string | undefined;
      do {
        const page = await searchItems(t.db, { limit, cursor });
        read.push(...page.items.map((i) => [i.name, i.spec ?? ""]));
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      expect(read, `limit ${limit}`).toEqual(expected);
    }
  });

  it("pages a search, whose score comes before the name, the same way", async () => {
    await seedSame("Hex nut", ["M10", "M3", "M4", "M5", "M8", "M6"]);
    await seedSame("Hex nut thin", ["M8", "M3"]);
    const whole = await searchItems(t.db, { query: "hex nut", limit: 100 });
    for (const limit of [1, 2, 3, 5]) {
      const read: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await searchItems(t.db, {
          query: "hex nut",
          limit,
          cursor,
        });
        read.push(...page.items.map((i) => i.id));
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      expect(read, `limit ${limit}`).toEqual(whole.items.map((i) => i.id));
    }
    expect(whole.total).toBe(8);
  });

  it("an old cursor, made before the size joined the key, is refused", async () => {
    await seedSame("Pin", ["3x6", "3x8", "3x10"]);
    const old = Buffer.from(
      JSON.stringify([0, "0", "pin", "00000000-0000-4000-8000-000000000000"]),
    ).toString("base64url");
    await expect(searchItems(t.db, { cursor: old })).rejects.toThrow(
      /Invalid cursor/,
    );
  });
});

describe("the places that list items by name follow the same order", () => {
  const SPECS = ["3x40", "3x10", "3x6", "3x50", "3x8", "3x12", null];
  const ORDER = ["3x6", "3x8", "3x10", "3x12", "3x40", "3x50", null];

  it("a box's compartments and its loose items", async () => {
    const { box } = await createBox(t.db, { name: "Box", rows: 1, cols: 1 });
    const cell = (await getBoxGrid(t.db, box.id)).compartments[0];
    if (!cell) throw new Error("no compartment");
    for (const item of await seedSame("D3 Dowel Pin", SPECS)) {
      await makeMovement(t.db, item.id, cell.id, 5);
      await makeMovement(t.db, item.id, box.id, 2);
    }
    const grid = await getBoxGrid(t.db, box.id);
    expect(grid.compartments[0]?.items.map((i) => i.spec ?? null)).toEqual(
      ORDER,
    );
    expect(grid.items.map((i) => i.spec ?? null)).toEqual(ORDER);
  });

  it("the contents of a place, with a recursive read", async () => {
    const shelf = await makeLocation(t.db, { name: "Shelf", kind: "shelf" });
    const drawer = await makeLocation(t.db, {
      name: "Drawer",
      kind: "drawer",
      parentId: shelf.id,
    });
    for (const item of await seedSame("D3 Dowel Pin", SPECS)) {
      await makeMovement(t.db, item.id, drawer.id, 5);
    }
    const here = await getContents(t.db, drawer.id);
    expect(here.map((r) => r.spec ?? null)).toEqual(ORDER);
    const below = await getContents(t.db, shelf.id, { recursive: true });
    expect(below.map((r) => r.spec ?? null)).toEqual(ORDER);
    // The key that ordered them is not part of the row.
    expect(Object.keys(here[0] ?? {})).not.toContain("size");
  });

  it("the same item and size in two places go by where the stock is", async () => {
    const a = await makeLocation(t.db, { name: "A drawer", kind: "drawer" });
    const b = await makeLocation(t.db, { name: "B drawer", kind: "drawer" });
    const parent = await makeLocation(t.db, { name: "Rack", kind: "shelf" });
    for (const place of [a, b]) {
      await t.db.execute(
        sql`update locations set parent_id = ${parent.id} where id = ${place.id}`,
      );
    }
    const [six, ten] = await seedSame("Pin", ["3x6", "3x10"]);
    for (const item of [ten, six]) {
      if (!item) throw new Error("no item");
      await makeMovement(t.db, item.id, b.id, 1);
      await makeMovement(t.db, item.id, a.id, 1);
    }
    const rows = await getContents(t.db, parent.id, { recursive: true });
    expect(
      rows.map((r) => `${r.spec} ${r.pathText.split(" / ").at(-1)}`),
    ).toEqual([
      "3x6 A drawer",
      "3x6 B drawer",
      "3x10 A drawer",
      "3x10 B drawer",
    ]);
  });

  it("the reorder list: worst first, and items as short as each other by name, then by size", async () => {
    // All four are out, 0 of a minimum of 5: as short as each other, so name, then size.
    const place = await makeLocation(t.db, { name: "Rack" });
    const made = await seedSame("Pin", ["3x10", "3x6", "3x8"]);
    const nut = await makeItem(t.db, { name: "Aaa Nut", spec: "M3" });
    for (const item of [...made.map((m) => m.id), nut.id]) {
      await t.db.execute(sql`update items set min_qty = 5 where id = ${item}`);
      await t.db.execute(
        sql`insert into stock (item_id, location_id) values (${item}, ${place.id})`,
      );
    }
    const lines = await reorderList(t.db, { onlyLow: false });
    expect(lines.map((l) => `${l.name} ${l.spec}`)).toEqual([
      "Aaa Nut M3",
      "Pin 3x6",
      "Pin 3x8",
      "Pin 3x10",
    ]);
  });
});
