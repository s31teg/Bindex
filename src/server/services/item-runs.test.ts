import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  placeReducer,
  RUN_KIND_IDS,
  readsBack,
  runLines,
  startPlacing,
  tickGrid,
  toRunInput,
} from "@/lib/item-run";
import { KIND_IDS } from "@/lib/part-kind/kinds";
import { readPart } from "@/lib/part-kind/read";
import { resetData, rowsOf, setupTestDb } from "../../../test/helpers/db";
import { makeItem, makeMovement } from "../../../test/helpers/factories";
import {
  items,
  labelPrintJobs,
  printers,
  stock,
  stockMovements,
} from "../db/schema";
import { ConflictError, ValidationError } from "../errors";
import { addGrid, arrangeBins } from "./bins";
import {
  createRun,
  MAX_RUN_LINES,
  refusalFor,
  runDone,
  runGrid,
  runInputSchema,
  runSetup,
} from "./item-runs";
import { archiveItem, createItem } from "./items";
import { archiveLocation, createBox, createLocation } from "./locations";

const t = setupTestDb();

beforeEach(async () => {
  await resetData(t.db);
});

type Line = {
  kind?: "part" | "tool";
  name: string;
  spec: string | null;
  material?: string | null;
  category?: string | null;
  placement?: { locationId: string; quantity: number; share?: boolean } | null;
};

const line = (input: Line) => ({
  kind: input.kind ?? ("part" as const),
  name: input.name,
  spec: input.spec,
  material: input.material ?? null,
  category: input.category ?? null,
  placement: input.placement ? { share: false, ...input.placement } : null,
});

async function box(rows = 2, cols = 4, name = "Box 06") {
  const made = await createBox(t.db, { name, rows, cols });
  return { box: made.box, cells: made.compartments };
}

const screws = (n: number, cells: { id: string }[] = [], quantity = 0) =>
  Array.from({ length: n }, (_, i) =>
    line({
      name: "SHCS Machine Screw",
      spec: `M4×${6 + 2 * i}`,
      placement: cells[i] ? { locationId: cells[i].id, quantity } : null,
    }),
  );

async function refusal(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected a refusal");
}

const countOf = async (table: string) =>
  Number(
    rowsOf<{ n: number }>(
      await t.db.execute(sql.raw(`select count(*)::int as n from ${table}`)),
    )[0]?.n,
  );

describe("createRun", () => {
  it("makes eight items with codes and empty stock rows", async () => {
    const { cells } = await box();
    const result = await createRun(
      t.db,
      { lines: screws(8, cells) },
      "user:test",
    );
    expect(result.lines).toHaveLength(8);
    expect(result.lines.map((l) => l.status)).toEqual(Array(8).fill("created"));
    expect(result.lines.map((l) => l.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(new Set(result.lines.map((l) => l.item.code)).size).toBe(8);
    for (const [i, entry] of result.lines.entries()) {
      expect(entry.item.code).toMatch(/^[0-9A-Z]{6}$/);
      expect(entry.item.name).toBe("SHCS Machine Screw");
      expect(entry.item.spec).toBe(`M4×${6 + 2 * i}`);
      expect(entry.item.quantity).toBe(0);
      expect(entry.item.state).toBe("out");
      expect(entry.item.locationId).toBe(cells[i]?.id);
    }
    // 0 means it lives there, empty: a stock row, and no movement
    expect(await t.db.select().from(stock)).toHaveLength(8);
    expect(await t.db.select().from(stockMovements)).toHaveLength(0);
  });

  it("an initial movement above 0, and a stock row that follows from it", async () => {
    const { cells } = await box();
    const result = await createRun(
      t.db,
      {
        lines: [
          line({
            name: "Hex Nut",
            spec: "M4",
            placement: { locationId: cells[0]?.id as string, quantity: 25 },
          }),
          line({
            name: "Flat Washer",
            spec: "M4",
            placement: { locationId: cells[1]?.id as string, quantity: 0 },
          }),
        ],
      },
      "user:test",
    );
    expect(result.lines.map((l) => l.item.quantity)).toEqual([25, 0]);
    const movements = await t.db.select().from(stockMovements);
    expect(movements).toHaveLength(1);
    expect(movements[0]).toMatchObject({
      delta: 25,
      reason: "initial",
      actor: "user:test",
    });
    expect(movements[0]?.itemId).toBe(result.lines[0]?.item.id);
  });

  it("a line with no place is made with no stock row", async () => {
    const result = await createRun(t.db, { lines: screws(3) }, "user:test");
    expect(result.lines.map((l) => l.status)).toEqual([
      "created",
      "created",
      "created",
    ]);
    expect(result.lines.every((l) => l.item.locationId === null)).toBe(true);
    expect(await t.db.select().from(stock)).toHaveLength(0);
    expect(await t.db.select().from(stockMovements)).toHaveLength(0);
    expect(result.lines.every((l) => l.item.code)).toBe(true);
  });

  it("all or nothing: a gone compartment makes none and names the line", async () => {
    const { cells } = await box();
    const gone = "0a1b2c3d-0000-4000-8000-000000000001";
    const error = await refusal(
      createRun(
        t.db,
        {
          lines: [
            line({
              name: "SHCS Machine Screw",
              spec: "M4×6",
              placement: { locationId: cells[0]?.id as string, quantity: 0 },
            }),
            line({
              name: "SHCS Machine Screw",
              spec: "M4×8",
              placement: { locationId: gone, quantity: 0 },
            }),
          ],
        },
        "user:test",
      ),
    );
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ConflictError).message).toBe(
      "Some places changed after you chose them",
    );
    expect((error as ConflictError).details).toEqual({
      lines: [{ index: 1, code: "place_gone", place: gone }],
    });
    expect(await t.db.select().from(items)).toHaveLength(0);
    expect(await t.db.select().from(stock)).toHaveLength(0);
  });

  it("a compartment that now holds something is refused unless shared", async () => {
    const { cells } = await box();
    const held = await makeItem(t.db, { name: "Hex Nut", spec: "M5" });
    await makeMovement(t.db, held.id, cells[3]?.id as string, 4);
    const request = (share: boolean) => ({
      lines: [
        line({
          name: "SHCS Machine Screw",
          spec: "M4×6",
          placement: { locationId: cells[0]?.id as string, quantity: 0 },
        }),
        line({
          name: "SHCS Machine Screw",
          spec: "M4×8",
          placement: { locationId: cells[3]?.id as string, quantity: 0, share },
        }),
      ],
    });
    const error = await refusal(createRun(t.db, request(false), "user:test"));
    expect((error as ConflictError).details).toEqual({
      lines: [
        {
          index: 1,
          code: "now_used",
          place: cells[3]?.name,
          holds: "Hex Nut M5",
        },
      ],
    });
    expect(await t.db.select().from(items)).toHaveLength(1); // only the one that was there
    const shared = await createRun(t.db, request(true), "user:test");
    expect(shared.lines.map((l) => l.status)).toEqual(["created", "created"]);
    const there = await t.db
      .select()
      .from(stock)
      .where(eq(stock.locationId, cells[3]?.id as string));
    expect(there).toHaveLength(2);
  });

  it("an archived item's stock row counts as holding something", async () => {
    const { cells } = await box();
    const old = await createItem(
      t.db,
      {
        kind: "part",
        name: "Old Spacer",
        spec: "M3",
        placement: { locationId: cells[0]?.id as string, quantity: 0 },
      },
      "user:test",
    );
    await archiveItem(t.db, old.id);
    const error = await refusal(
      createRun(t.db, { lines: screws(1, cells) }, "user:test"),
    );
    expect((error as ConflictError).details).toEqual({
      lines: [
        {
          index: 0,
          code: "now_used",
          place: cells[0]?.name,
          holds: "Old Spacer M3",
        },
      ],
    });
  });

  it("two lines in one compartment need share", async () => {
    const { cells } = await box();
    const one = cells[0]?.id as string;
    const request = (share: boolean) => ({
      lines: [
        line({
          name: "SHCS Machine Screw",
          spec: "M4×6",
          placement: { locationId: one, quantity: 0 },
        }),
        line({
          name: "SHCS Machine Screw",
          spec: "M4×8",
          placement: { locationId: one, quantity: 0, share },
        }),
      ],
    });
    const error = await refusal(createRun(t.db, request(false), "user:test"));
    expect((error as ConflictError).details).toEqual({
      lines: [{ index: 1, code: "twice", place: cells[0]?.name }],
    });
    expect(await t.db.select().from(items)).toHaveLength(0);
    await createRun(t.db, request(true), "user:test");
    expect(
      await t.db.select().from(stock).where(eq(stock.locationId, one)),
    ).toHaveLength(2);
  });

  it("an archived box refuses with its sentence on the line", async () => {
    const { box: archived } = await box(1, 2, "Box 09");
    await archiveLocation(t.db, archived.id);
    const error = await refusal(
      createRun(
        t.db,
        {
          lines: [
            line({
              name: "Hex Nut",
              spec: "M4",
              placement: { locationId: archived.id, quantity: 0 },
            }),
          ],
        },
        "user:test",
      ),
    );
    expect((error as ConflictError).details).toEqual({
      lines: [{ index: 0, code: "archived", place: "Box 09" }],
    });
  });

  it("an archived ancestor refuses with details.lines code archived (the insertItem path)", async () => {
    const { box: parent, cells } = await box(1, 2, "Box 10");
    await archiveLocation(t.db, parent.id);
    const error = await refusal(
      createRun(
        t.db,
        {
          lines: [
            line({ name: "Hex Nut", spec: "M3" }),
            line({
              name: "Hex Nut",
              spec: "M4",
              placement: { locationId: cells[1]?.id as string, quantity: 0 },
            }),
          ],
        },
        "user:test",
      ),
    );
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ConflictError).message).toBe(
      "Some places changed after you chose them",
    );
    expect((error as ConflictError).details).toEqual({
      lines: [
        // the sentence names the archived box, not the compartment inside it
        { index: 1, code: "archived", place: "Box 10" },
      ],
    });
    // the line before it was rolled back
    expect(await t.db.select().from(items)).toHaveLength(0);
    expect(await t.db.select().from(stock)).toHaveLength(0);
  });

  it("an archived box marks every line that goes in it, whichever compartment, and an archived room names the room", async () => {
    const { box: parent, cells } = await box(1, 3, "Box 11");
    await archiveLocation(t.db, parent.id);
    const error = await refusal(
      createRun(
        t.db,
        {
          lines: [
            line({
              name: "Hex Nut",
              spec: "M3",
              placement: { locationId: cells[0]?.id as string, quantity: 0 },
            }),
            line({ name: "Hex Nut", spec: "M4" }),
            line({
              name: "Hex Nut",
              spec: "M5",
              placement: { locationId: cells[2]?.id as string, quantity: 0 },
            }),
          ],
        },
        "user:test",
      ),
    );
    expect((error as ConflictError).details).toEqual({
      lines: [
        { index: 0, code: "archived", place: "Box 11" },
        { index: 2, code: "archived", place: "Box 11" },
      ],
    });
    expect(await t.db.select().from(items)).toHaveLength(0);

    // The compartment itself is not archived, only the box above it.
    const [a1] = rowsOf<{ archived_at: string | null }>(
      await t.db.execute(
        sql`select archived_at from locations where id = ${cells[0]?.id as string}`,
      ),
    );
    expect(a1?.archived_at).toBeNull();
  });

  it("a compartment deleted after the check is a gone place on its line (the foreign-key answer of the insert)", async () => {
    const { cells } = await box(1, 2, "Box 12");
    const target = cells[1]?.id as string;
    const parsed = {
      data: { placement: { locationId: target, quantity: 4 } },
      share: false,
    } as unknown as Parameters<typeof refusalFor>[2];
    for (const constraint of [
      "stock_location_id_locations_id_fk",
      "stock_movements_location_id_locations_id_fk",
    ]) {
      const answer = await refusalFor(
        t.db,
        3,
        parsed,
        new ConflictError("Related records prevent this change", {
          details: { constraint },
        }),
      );
      expect(answer).toBeInstanceOf(ConflictError);
      expect(answer?.details).toEqual({
        lines: [{ index: 3, code: "place_gone", place: target }],
      });
    }
    // another foreign key is not the run's to explain
    expect(
      await refusalFor(
        t.db,
        0,
        parsed,
        new ConflictError("Related records prevent this change", {
          details: { constraint: "items_something_else_fk" },
        }),
      ),
    ).toBeNull();
  });

  it("codes are allocated in the transaction of the item: it has one before its stock is written, and a failing line leaves nothing", async () => {
    const { cells } = await box(1, 3, "Box 13");
    await t.db.execute(sql`
      create function bindex_test_code_first() returns trigger language plpgsql as $$
      begin
        if not exists (select 1 from public_codes where item_id = new.item_id) then
          raise exception 'the item has no code yet';
        end if;
        if tg_table_name = 'stock_movements' then
          if (to_jsonb(new) ->> 'delta')::int = 7 then
            raise exception 'a later line fails';
          end if;
        end if;
        return new;
      end $$`);
    await t.db.execute(sql`
      create trigger bindex_test_code_first_stock before insert on stock
        for each row execute function bindex_test_code_first()`);
    await t.db.execute(sql`
      create trigger bindex_test_code_first_moves before insert on stock_movements
        for each row execute function bindex_test_code_first()`);
    try {
      const made = await createRun(
        t.db,
        {
          lines: [
            line({
              name: "Hex Nut",
              spec: "M3",
              placement: { locationId: cells[0]?.id as string, quantity: 0 },
            }),
            line({
              name: "Hex Nut",
              spec: "M4",
              placement: { locationId: cells[1]?.id as string, quantity: 5 },
            }),
          ],
        },
        "user:test",
      );
      expect(made.lines.map((l) => l.status)).toEqual(["created", "created"]);
      expect(await countOf("public_codes where item_id is not null")).toBe(2);

      // The second line fails after the first was inserted: nothing stays, no code either.
      await resetData(t.db);
      const again = await box(1, 3, "Box 14");
      await expect(
        createRun(
          t.db,
          {
            lines: [
              line({
                name: "Hex Nut",
                spec: "M3",
                placement: {
                  locationId: again.cells[0]?.id as string,
                  quantity: 0,
                },
              }),
              line({
                name: "Hex Nut",
                spec: "M4",
                placement: {
                  locationId: again.cells[1]?.id as string,
                  quantity: 7,
                },
              }),
            ],
          },
          "user:test",
        ),
      ).rejects.toThrow();
      expect(await countOf("items")).toBe(0);
      expect(await countOf("public_codes where item_id is not null")).toBe(0);
      expect(await countOf("stock")).toBe(0);
    } finally {
      await t.db.execute(
        sql`drop trigger if exists bindex_test_code_first_stock on stock`,
      );
      await t.db.execute(
        sql`drop trigger if exists bindex_test_code_first_moves on stock_movements`,
      );
      await t.db.execute(sql`drop function if exists bindex_test_code_first()`);
    }
  });

  it("older items whose name or material has doubled or trailing spaces still count as the same item", async () => {
    const one = await createItem(
      t.db,
      { kind: "part", name: "BHCS Machine Screw", spec: "M3×8" },
      "user:test",
    );
    const two = await createItem(
      t.db,
      {
        kind: "part",
        name: "SHCS Machine Screw",
        spec: "M3×12",
        material: "Black oxide",
      },
      "user:test",
    );
    await t.db.execute(
      sql`update items set name = 'BHCS  Machine Screw ' where id = ${one.id}`,
    );
    await t.db.execute(
      sql`update items set material = ' Black  oxide' where id = ${two.id}`,
    );
    const result = await createRun(
      t.db,
      {
        lines: [
          line({ name: "BHCS Machine Screw", spec: "M3×8" }),
          line({
            name: "SHCS Machine Screw",
            spec: "M3×12",
            material: "Black oxide",
          }),
        ],
      },
      "user:test",
    );
    expect(result.lines.map((l) => l.status)).toEqual(["existing", "existing"]);
    expect(await t.db.select().from(items)).toHaveLength(2);
  });

  describe("a material with inner whitespace is the same material when the run is sent again", () => {
    const materials = [
      ["two spaces", "Black  oxide"],
      ["a tab", "Black\toxide"],
    ] as const;
    for (const [label, material] of materials) {
      for (const placed of [false, true]) {
        it(`${label}, ${placed ? "with a place" : "with no place"}: the second answer is existing for every line`, async () => {
          const { cells } = await box();
          const request = {
            lines: [0, 1, 2].map((i) =>
              line({
                name: "SHCS Machine Screw",
                spec: `M4×${6 + 2 * i}`,
                material,
                placement: placed
                  ? { locationId: cells[i]?.id as string, quantity: 5 }
                  : null,
              }),
            ),
          };
          const first = await createRun(t.db, request, "user:test");
          expect(first.lines.map((l) => l.status)).toEqual(
            Array(3).fill("created"),
          );
          const second = await createRun(t.db, request, "user:test");
          expect(second.lines.map((l) => l.status)).toEqual(
            Array(3).fill("existing"),
          );
          expect(second.lines.map((l) => l.item.id)).toEqual(
            first.lines.map((l) => l.item.id),
          );
          expect(await t.db.select().from(items)).toHaveLength(3);
          expect(await t.db.select().from(stock)).toHaveLength(placed ? 3 : 0);
        });
      }
    }

    it("an older item stored with doubled spaces or a tab in its name or material is found, whatever the case", async () => {
      const one = await createItem(
        t.db,
        { kind: "part", name: "Hex Nut", spec: "M4" },
        "user:test",
      );
      const two = await createItem(
        t.db,
        {
          kind: "part",
          name: "Flat Washer",
          spec: "M4",
          material: "Zinc plated",
        },
        "user:test",
      );
      await t.db.execute(
        sql`update items set name = E'hex \t nut' where id = ${one.id}`,
      );
      await t.db.execute(
        sql`update items set material = E'ZINC \t  Plated' where id = ${two.id}`,
      );
      const result = await createRun(
        t.db,
        {
          lines: [
            line({ name: "Hex Nut", spec: "M4" }),
            line({
              name: "Flat Washer",
              spec: "M4",
              material: "zinc  plated",
            }),
          ],
        },
        "user:test",
      );
      expect(result.lines.map((l) => l.status)).toEqual([
        "existing",
        "existing",
      ]);
      expect(await t.db.select().from(items)).toHaveLength(2);
    });

    it("a material that differs only by case or spacing counts as the same, an absent one as an empty one", async () => {
      await createRun(
        t.db,
        {
          lines: [
            line({ name: "Hex Nut", spec: "M4", material: "Black oxide" }),
            line({ name: "Hex Nut", spec: "M5", material: null }),
          ],
        },
        "user:test",
      );
      const again = await createRun(
        t.db,
        {
          lines: [
            line({ name: "Hex Nut", spec: "M4", material: " BLACK \t OXIDE " }),
            line({ name: "Hex Nut", spec: "M5", material: "   " }),
          ],
        },
        "user:test",
      );
      expect(again.lines.map((l) => l.status)).toEqual([
        "existing",
        "existing",
      ]);
      expect(await t.db.select().from(items)).toHaveLength(2);
    });

    it("two lines of one request that differ only by the material's spacing are the same line", async () => {
      const error = await refusal(
        createRun(
          t.db,
          {
            lines: [
              line({ name: "Hex Nut", spec: "M4", material: "Black oxide" }),
              line({ name: "Hex Nut", spec: "M4", material: "black \t oxide" }),
            ],
          },
          "user:test",
        ),
      );
      expect(error).toBeInstanceOf(ValidationError);
      expect((error as ValidationError).details?.issues).toEqual([
        { path: "lines.1.name", message: "This line is in the run twice." },
      ]);
      expect(await t.db.select().from(items)).toHaveLength(0);
    });
  });

  it("a plain place takes every line", async () => {
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    const lines = ["M3", "M4", "M5"].map((spec) =>
      line({
        name: "Hex Nut",
        spec,
        placement: { locationId: shelf.id, quantity: 10, share: true },
      }),
    );
    const result = await createRun(t.db, { lines }, "user:test");
    expect(
      result.lines.every(
        (l) => l.item.locationId === shelf.id && l.item.quantity === 10,
      ),
    ).toBe(true);
    // and the same shelf, shared by a second run
    const again = await createRun(
      t.db,
      {
        lines: [
          line({
            name: "Hex Nut",
            spec: "M6",
            placement: { locationId: shelf.id, quantity: 0, share: true },
          }),
        ],
      },
      "user:test",
    );
    expect(again.lines[0]?.status).toBe("created");
  });

  it("a line already there by name, size and material is existing and not placed", async () => {
    const { cells } = await box();
    const had = await createItem(
      t.db,
      {
        kind: "part",
        name: "SHCS Machine Screw",
        spec: "M4×10",
        placement: { locationId: cells[7]?.id as string, quantity: 9 },
      },
      "user:test",
    );
    const result = await createRun(
      t.db,
      {
        lines: [
          line({
            name: "shcs machine screw",
            spec: "M4 x 10",
            placement: { locationId: cells[0]?.id as string, quantity: 50 },
          }),
          line({
            name: "SHCS Machine Screw",
            spec: "M4×12",
            placement: { locationId: cells[1]?.id as string, quantity: 0 },
          }),
        ],
      },
      "user:test",
    );
    expect(result.lines.map((l) => l.status)).toEqual(["existing", "created"]);
    expect(result.lines[0]?.item.id).toBe(had.id);
    // not placed again, not counted again
    expect(result.lines[0]?.item).toMatchObject({
      quantity: 9,
      locationId: cells[7]?.id,
    });
    expect(
      await t.db.select().from(stock).where(eq(stock.itemId, had.id)),
    ).toHaveLength(1);
    // another material is another item; an archived item does not count
    const other = await createRun(
      t.db,
      {
        lines: [
          line({
            name: "SHCS Machine Screw",
            spec: "M4×10",
            material: "Black oxide",
          }),
        ],
      },
      "user:test",
    );
    expect(other.lines[0]?.status).toBe("created");
    await archiveItem(t.db, had.id);
    const archived = await createRun(
      t.db,
      { lines: [line({ name: "SHCS Machine Screw", spec: "M4×10" })] },
      "user:test",
    );
    expect(archived.lines[0]?.status).toBe("created");
    // a tool of that name is not a part of that name
    const tool = await createRun(
      t.db,
      {
        lines: [
          line({ kind: "tool", name: "SHCS Machine Screw", spec: "M4×12" }),
        ],
      },
      "user:test",
    );
    expect(tool.lines[0]?.status).toBe("created");
  });

  it("an item with no size is matched only by a line with no size", async () => {
    await createItem(
      t.db,
      { kind: "part", name: "Red butt splice" },
      "user:test",
    );
    const result = await createRun(
      t.db,
      {
        lines: [
          line({ name: "red butt splice", spec: null }),
          line({ name: "Red butt splice", spec: "M3" }),
        ],
      },
      "user:test",
    );
    expect(result.lines.map((l) => l.status)).toEqual(["existing", "created"]);
  });

  it("a repeated request creates nothing and answers existing for every line", async () => {
    const { cells } = await box();
    const request = { lines: screws(8, cells, 3) };
    const first = await createRun(t.db, request, "user:test");
    const itemsAfterFirst = await t.db.select().from(items);
    const movementsAfterFirst = await t.db.select().from(stockMovements);
    const second = await createRun(t.db, request, "user:test");
    expect(second.lines.map((l) => l.status)).toEqual(
      Array(8).fill("existing"),
    );
    expect(second.lines.map((l) => l.item.id)).toEqual(
      first.lines.map((l) => l.item.id),
    );
    expect(second.lines.map((l) => l.item.code)).toEqual(
      first.lines.map((l) => l.item.code),
    );
    expect(await t.db.select().from(items)).toHaveLength(
      itemsAfterFirst.length,
    );
    expect(await t.db.select().from(stockMovements)).toHaveLength(
      movementsAfterFirst.length,
    );
    expect(second.lines.map((l) => l.item.quantity)).toEqual(Array(8).fill(3));
  });

  // The advisory lock is what makes this pass: without it both requests read
  // "nothing there yet" and each makes the set. PGlite runs one transaction at
  // a time, so on PGlite this passes with or without the lock; only a run on
  // PostgreSQL (TEST_DATABASE_URL) proves it.
  it("two identical requests at once make one set", async () => {
    const { cells } = await box();
    const request = { lines: screws(8, cells, 2) };
    const [a, b] = await Promise.all([
      createRun(t.db, request, "user:a"),
      createRun(t.db, request, "user:b"),
    ]);
    const statuses = [a, b].map((r) => r.lines.map((l) => l.status));
    // one made the set, the other found it
    expect(
      statuses.filter((s) => s.every((x) => x === "created")),
    ).toHaveLength(1);
    expect(
      statuses.filter((s) => s.every((x) => x === "existing")),
    ).toHaveLength(1);
    expect(a.lines.map((l) => l.item.id)).toEqual(
      b.lines.map((l) => l.item.id),
    );
    expect(await t.db.select().from(items)).toHaveLength(8);
    expect(await t.db.select().from(stockMovements)).toHaveLength(8);
    expect(await t.db.select().from(stock)).toHaveLength(8);
  });

  it("four different runs at once each make their own set, with no shared codes", async () => {
    const { cells } = await box(3, 4);
    const runs = [0, 1, 2, 3].map((n) => ({
      lines: [
        line({
          name: "Hex Nut",
          spec: `M${3 + n}`,
          placement: { locationId: cells[n]?.id as string, quantity: 1 },
        }),
        line({ name: "Flat Washer", spec: `M${3 + n}` }),
      ],
    }));
    const results = await Promise.all(
      runs.map((r) => createRun(t.db, r, "user:test")),
    );
    expect(
      results.every((r) => r.lines.every((l) => l.status === "created")),
    ).toBe(true);
    expect(await t.db.select().from(items)).toHaveLength(8);
  });

  it("a field error has the path lines.<i>.<field>", async () => {
    const error = await refusal(
      createRun(
        t.db,
        {
          lines: [
            line({ name: "Hex Nut", spec: "M3" }),
            line({ name: "x".repeat(250), spec: "M4" }),
            line({ name: "   ", spec: "M5" }),
          ],
        },
        "user:test",
      ),
    );
    expect(error).toBeInstanceOf(ValidationError);
    const issues = (error as ValidationError).details?.issues as {
      path: string;
      message: string;
    }[];
    expect(issues.map((i) => i.path)).toEqual(["lines.1.name", "lines.2.name"]);
    expect(issues[1]?.message).toBe("name is required");
    expect(await t.db.select().from(items)).toHaveLength(0);
    // a structural error comes from the request schema, with the same path form
    const structural = await refusal(
      createRun(
        t.db,
        { lines: [{ ...line({ name: "Hex Nut", spec: "M3" }), quantity: 5 }] },
        "user:test",
      ),
    );
    expect(structural).toBeInstanceOf(ValidationError);
    const bad = await refusal(
      createRun(
        t.db,
        { lines: [line({ name: "y".repeat(401), spec: "M3" })] },
        "user:test",
      ),
    );
    expect(
      ((bad as ValidationError).details?.issues as { path: string }[])[0]?.path,
    ).toBe("lines.0.name");
  });

  it("a line in the run twice is refused", async () => {
    const error = await refusal(
      createRun(
        t.db,
        {
          lines: [
            line({ name: "SHCS Machine Screw", spec: "M4×10" }),
            line({ name: "Hex Nut", spec: "M4" }),
            line({ name: "shcs machine screw", spec: "m4 x 10" }),
          ],
        },
        "user:test",
      ),
    );
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).details?.issues).toEqual([
      { path: "lines.2.name", message: "This line is in the run twice." },
    ]);
    expect(await t.db.select().from(items)).toHaveLength(0);
    // another material is not the same line
    await createRun(
      t.db,
      {
        lines: [
          line({ name: "Hex Nut", spec: "M4" }),
          line({ name: "Hex Nut", spec: "M4", material: "Brass" }),
        ],
      },
      "user:test",
    );
  });

  it("49 lines are refused", async () => {
    expect(MAX_RUN_LINES).toBe(48);
    const many = (n: number) => ({
      lines: Array.from({ length: n }, (_, i) =>
        line({ name: "Hex Nut", spec: `M${i + 1}` }),
      ),
    });
    const error = await refusal(createRun(t.db, many(49), "user:test"));
    expect(error).toBeInstanceOf(ValidationError);
    expect(await t.db.select().from(items)).toHaveLength(0);
    const empty = await refusal(createRun(t.db, { lines: [] }, "user:test"));
    expect(empty).toBeInstanceOf(ValidationError);
    const ok = await createRun(t.db, many(48), "user:test");
    expect(ok.lines).toHaveLength(48);
    expect(new Set(ok.lines.map((l) => l.item.code)).size).toBe(48);
  });

  it("names and specs are cleaned as createItem cleans them", async () => {
    const result = await createRun(
      t.db,
      {
        lines: [
          line({
            name: "  SHCS   Machine\tScrew ",
            spec: "M3 x 16",
            material: "  Black oxide ",
          }),
          line({ name: "Hex Nut", spec: "   " }),
        ],
      },
      "user:test",
    );
    expect(result.lines[0]?.item).toMatchObject({
      name: "SHCS Machine Screw",
      spec: "M3×16",
      material: "Black oxide",
    });
    expect(result.lines[1]?.item.spec).toBeNull();
    // and the cleaned form is what the next request is matched against
    const again = await createRun(
      t.db,
      {
        lines: [
          line({
            name: "SHCS Machine Screw",
            spec: "M3×16",
            material: "black oxide",
          }),
        ],
      },
      "user:test",
    );
    expect(again.lines[0]?.status).toBe("existing");
  });

  it("never writes labelQty, minQty or tags", async () => {
    // A printer is set up, so a run that tried to print would leave a job row.
    await t.db.insert(printers).values({
      name: "Test printer",
      host: "192.0.2.10",
      isDefault: true,
    });
    const { cells } = await box();
    const result = await createRun(
      t.db,
      { lines: screws(3, cells, 10) },
      "user:test",
    );
    for (const entry of result.lines) {
      expect(entry.item).toMatchObject({
        labelQty: null,
        minQty: null,
        tags: [],
        brand: null,
        category: null,
        unit: "pcs",
      });
    }
    const rows = await t.db.select().from(items);
    expect(
      rows.every(
        (r) =>
          r.labelQty === null &&
          r.minQty === null &&
          r.tags.length === 0 &&
          r.category === null,
      ),
    ).toBe(true);
    expect(await countOf("supplier_links")).toBe(0);
    expect(await countOf("photos")).toBe(0);
    expect(await t.db.select().from(labelPrintJobs)).toHaveLength(0);
  });

  it("the service schema accepts what toRunInput makes", async () => {
    const { cells } = await box();
    const grid = tickGrid(
      "machine-screw",
      { thread: "M4", finish: "plain" },
      [],
      [],
    );
    const ticked = new Set(
      grid.cells
        .flat()
        .flatMap((c) =>
          c.colKey === "shcs" && ["6", "8", "10"].includes(c.rowKey)
            ? [c.key]
            : [],
        ),
    );
    const lines = runLines(grid, ticked, {}, null);
    expect(lines).toHaveLength(3);
    const compartments = cells.map((c, i) => ({
      id: c.id,
      name: c.name,
      rowIdx: Math.floor(i / 4),
      colIdx: i % 4,
      used: false,
      holds: null,
    }));
    let placing = startPlacing(lines.map((l) => l.key));
    placing = placeReducer(placing, { type: "fill", compartments });
    placing = placeReducer(placing, { type: "skip" });
    const input = toRunInput(
      lines,
      placing,
      Object.fromEntries(lines.map((l) => [l.key, 5])),
      { id: "x", isBox: true },
    );
    expect(runInputSchema.safeParse(input).success).toBe(true);
    const plain = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf B",
    });
    const onShelf = toRunInput(
      lines,
      startPlacing([]),
      {},
      { id: plain.id, isBox: false },
    );
    expect(runInputSchema.safeParse(onShelf).success).toBe(true);
    const none = toRunInput(lines, startPlacing([]), {}, null);
    expect(runInputSchema.safeParse(none).success).toBe(true);
    // and the service makes items that read back as the variants ticked
    const result = await createRun(t.db, onShelf, "user:test");
    for (const [i, entry] of result.lines.entries()) {
      const stored = readPart({
        kind: "part",
        name: entry.item.name,
        spec: entry.item.spec,
        material: entry.item.material,
      });
      expect(stored).not.toBeNull();
      expect(
        readsBack({
          ...(lines[i] as (typeof lines)[number]),
          name: entry.item.name,
          spec: entry.item.spec,
          material: entry.item.material,
        }),
      ).toBe(true);
    }
  });

  it("every item made by a run reads back as the variant that was ticked", async () => {
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf C",
    });
    const grids = [
      tickGrid("machine-screw", { thread: "M5", finish: "black" }, [], []),
      tickGrid("nut", { finish: "nylon" }, [], []),
      tickGrid("insert", {}, [], ["M3×5×4"]),
      tickGrid("lever-connector", {}, [], []),
      tickGrid("ferrule", { form: "insulated" }, [], []),
      tickGrid("crimp-terminal", { type: "female" }, [], []),
    ];
    for (const grid of grids) {
      const keys = new Set(
        grid.cells.flat().flatMap((c) => (c.state === "free" ? [c.key] : [])),
      );
      const lines = runLines(grid, keys, {}, null).slice(0, 12);
      const input = toRunInput(
        lines,
        startPlacing([]),
        {},
        { id: shelf.id, isBox: false },
      );
      const result = await createRun(t.db, input, "user:test");
      for (const [i, entry] of result.lines.entries()) {
        expect(entry.status).toBe("created");
        expect(
          readsBack({
            ...(lines[i] as (typeof lines)[number]),
            name: entry.item.name,
            spec: entry.item.spec,
            material: entry.item.material,
          }),
          `${grid.kind} ${entry.item.name} ${entry.item.spec}`,
        ).toBe(true);
      }
    }
  });
});

describe("runSetup", () => {
  it("a box, a compartment's box, a plain place; an archived or unknown place is left out", async () => {
    const { box: organiser, cells } = await box(2, 2, "Box 06");
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    const gone = await box(1, 1, "Box 99");
    await archiveLocation(t.db, gone.box.id);
    const codeOf = async (id: string) =>
      (await runSetup(t.db, { place: id, kind: null, step: "what" })).place
        ?.code ?? null;

    const asBox = await runSetup(t.db, {
      place: organiser.id,
      kind: null,
      step: "what",
    });
    expect(asBox.place).toMatchObject({
      id: organiser.id,
      name: "Box 06",
      path: "Box 06",
      isBox: true,
    });
    expect(asBox.place?.code).toMatch(/^[0-9A-Z]{6}$/);
    expect(asBox.backHref).toBe(`/places/${asBox.place?.code}`);

    // by code, and a compartment is its box
    const byCode = await runSetup(t.db, {
      place: asBox.place?.code ?? null,
      kind: "nut",
      step: "which",
    });
    expect(byCode.place?.id).toBe(organiser.id);
    const compartment = await runSetup(t.db, {
      place: cells[2]?.id ?? null,
      kind: null,
      step: "what",
    });
    expect(compartment.place).toMatchObject({ id: organiser.id, isBox: true });

    const plain = await runSetup(t.db, {
      place: shelf.id,
      kind: null,
      step: "what",
    });
    expect(plain.place).toMatchObject({
      id: shelf.id,
      name: "Shelf A",
      isBox: false,
    });
    expect(await codeOf(shelf.id)).toBe(plain.place?.code);

    for (const place of [
      gone.box.id,
      "0a1b2c3d-0000-4000-8000-000000000001",
      "ZZZZZZ",
      null,
    ]) {
      const none = await runSetup(t.db, { place, kind: null, step: "what" });
      expect(none.place, String(place)).toBeNull();
      expect(none.backHref).toBe("/inventory");
    }
    // a compartment of an archived box has no place either
    const inArchived = await runSetup(t.db, {
      place: gone.cells[0]?.id ?? null,
      kind: null,
      step: "what",
    });
    expect(inArchived.place).toBeNull();

    // the places to choose: boxes and plain places by their path, no compartments, no archived ones
    expect(asBox.places.map((p) => p.path).sort()).toEqual([
      "Box 06",
      "Shelf A",
    ]);
    expect(asBox.places.every((p) => p.kind !== "compartment")).toBe(true);
  });

  it("a place inside another is shown by its path", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Office" });
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
      parentId: room.id,
    });
    const made = await createBox(t.db, {
      name: "Box 06",
      rows: 1,
      cols: 2,
      parentId: shelf.id,
    });
    const setup = await runSetup(t.db, {
      place: made.box.id,
      kind: null,
      step: "what",
    });
    expect(setup.place?.path).toBe("Office / Shelf A / Box 06");
    expect(setup.places.map((p) => p.path)).toEqual([
      "Office",
      "Office / Shelf A",
      "Office / Shelf A / Box 06",
    ]);
  });
});

describe("runGrid", () => {
  async function owned() {
    const one = await box(2, 3, "Box 05");
    const two = await box(2, 3, "Box 06");
    const make = async (
      name: string,
      spec: string | null,
      cell: { id: string },
      quantity: number,
      material: string | null = null,
    ) =>
      createItem(
        t.db,
        {
          kind: "part",
          name,
          spec,
          material,
          placement: { locationId: cell.id, quantity },
        },
        "user:test",
      );
    const m3 = [
      await make(
        "BHCS Machine Screw",
        "M3×6",
        one.cells[0] as { id: string },
        48,
      ),
      await make(
        "BHCS Machine Screw",
        "M3×8",
        one.cells[1] as { id: string },
        120,
      ),
      await make(
        "SHCS Machine Screw",
        "M3×8",
        one.cells[2] as { id: string },
        35,
      ),
    ];
    const m4 = [
      await make(
        "Socket Head Cap Screw",
        "M4×10",
        two.cells[0] as { id: string },
        14,
      ),
      await make(
        "Socket Head Cap Screw",
        "M4×12",
        two.cells[1] as { id: string },
        9,
      ),
    ];
    const black = await make(
      "SHCS Machine Screw",
      "M3×8",
      one.cells[3] as { id: string },
      7,
      "Black oxide",
    );
    return { one, two, m3, m4, black };
  }

  it("the split defaults from the box; existing is only that split; siblings carry name and column; it writes nothing", async () => {
    const { one, two } = await owned();
    const before = await countOf("items");

    // in Box 06 the most common thread is M4, in Box 05 it is M3; nothing chosen: overall (M3 has 4, M4 has 2)
    const inTwo = await runGrid(t.db, {
      kind: "machine-screw",
      placeId: two.box.id,
    });
    expect(inTwo.split).toEqual({ thread: "M4", finish: "plain" });
    expect(
      inTwo.existing
        .map((e) => [e.rowKey, e.colKey, e.quantity, e.name])
        .sort(),
    ).toEqual([
      ["10", "shcs", 14, "Socket Head Cap Screw"],
      ["12", "shcs", 9, "Socket Head Cap Screw"],
    ]);
    expect(
      inTwo.existing.every((e) => e.key.startsWith("machine-screw|M4|plain|")),
    ).toBe(true);
    expect(inTwo.existing.every((e) => e.code?.match(/^[0-9A-Z]{6}$/))).toBe(
      true,
    );
    const inOne = await runGrid(t.db, {
      kind: "machine-screw",
      placeId: one.box.id,
    });
    expect(inOne.split).toEqual({ thread: "M3", finish: "plain" });
    expect(inOne.existing).toHaveLength(3); // the black one is another split
    const overall = await runGrid(t.db, { kind: "machine-screw" });
    expect(overall.split.thread).toBe("M3");
    // a compartment or a plain place gives no box to prefer
    const chosen = await runGrid(t.db, {
      kind: "machine-screw",
      split: { thread: "M4" },
      placeId: one.box.id,
    });
    expect(chosen.split).toEqual({ thread: "M4", finish: "plain" });
    const black = await runGrid(t.db, {
      kind: "machine-screw",
      split: { thread: "M3", finish: "black" },
    });
    expect(black.existing.map((e) => e.rowKey)).toEqual(["8"]);

    // siblings: name, split and column of every item in a cell, in every split
    expect(inTwo.siblings).toHaveLength(6);
    expect(inTwo.siblings.map((s) => s.colKey).sort()).toEqual([
      "bhcs",
      "bhcs",
      "shcs",
      "shcs",
      "shcs",
      "shcs",
    ]);
    expect(
      inTwo.siblings.find((s) => s.name === "Socket Head Cap Screw")?.split,
    ).toEqual({ thread: "M4", finish: "plain" });
    expect(Object.keys(inTwo.siblings[0] ?? {}).sort()).toEqual([
      "colKey",
      "name",
      "split",
    ]);
    expect(inTwo.ownSplits.threads).toEqual(["M3", "M4"]);
    expect(inTwo.suggestedPlaceId).toBe(one.box.id); // four of the six are in Box 05

    expect(await countOf("items")).toBe(before);
    expect(await countOf("stock_movements")).toBe(6);
  });

  it("the other kinds", async () => {
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    const at = (quantity: number) => ({ locationId: shelf.id, quantity });
    await createItem(
      t.db,
      { kind: "part", name: "Hex Nut", spec: "M4", placement: at(210) },
      "user:test",
    );
    await createItem(
      t.db,
      {
        kind: "part",
        name: "Hex Nut",
        spec: "M5",
        material: "Black oxide",
        placement: at(1),
      },
      "user:test",
    );
    await createItem(
      t.db,
      { kind: "part", name: "Wago 221-413", placement: at(50) },
      "user:test",
    );
    await createItem(
      t.db,
      {
        kind: "part",
        name: "Bootlace ferrule grey",
        spec: "0.75 mm²",
        placement: at(100),
      },
      "user:test",
    );
    await createItem(
      t.db,
      { kind: "part", name: "Red ring terminal", spec: "M4", placement: at(5) },
      "user:test",
    );
    await createItem(
      t.db,
      { kind: "tool", name: "Hex Nut", spec: "M3" },
      "user:test",
    );

    const nuts = await runGrid(t.db, { kind: "nut" });
    expect(nuts.split).toEqual({ finish: "plain" });
    expect(nuts.existing.map((e) => [e.rowKey, e.colKey, e.quantity])).toEqual([
      ["M4", "hex", 210],
    ]);
    expect(nuts.ownSplits.threads).toEqual(["M4", "M5"]);
    expect(nuts.suggestedPlaceId).toBeNull(); // a shelf is not a box

    const levers = await runGrid(t.db, { kind: "lever-connector" });
    expect(
      levers.existing.map((e) => [e.rowKey, e.colKey, e.quantity]),
    ).toEqual([["221-4", "3", 50]]);
    expect(levers.ownSplits.threads).toEqual([]);
    const ferrules = await runGrid(t.db, {
      kind: "ferrule",
      split: { form: "insulated" },
    });
    expect(ferrules.existing.map((e) => [e.rowKey, e.colKey])).toEqual([
      ["0.75", "single"],
    ]);
    expect(
      (await runGrid(t.db, { kind: "ferrule", split: { form: "bare" } }))
        .existing,
    ).toEqual([]);
    const crimps = await runGrid(t.db, { kind: "crimp-terminal" });
    expect(crimps.split).toEqual({ type: "ring" });
    expect(crimps.existing.map((e) => [e.rowKey, e.colKey])).toEqual([
      ["M4", "red"],
    ]);
    const washers = await runGrid(t.db, { kind: "washer" });
    expect(washers).toMatchObject({
      existing: [],
      siblings: [],
      suggestedPlaceId: null,
    });
    expect(washers.ownSplits.threads).toEqual([]);
    // the tool of the same name is nobody's sibling
    expect(nuts.siblings.map((s) => s.name)).toEqual(["Hex Nut", "Hex Nut"]);
  });

  it("refuses a kind a run does not offer, with a validation error and not a half answer", async () => {
    const others = KIND_IDS.filter(
      (kind) => !(RUN_KIND_IDS as readonly string[]).includes(kind),
    );
    expect(others).toEqual([
      "self-tapping-screw",
      "dowel-pin",
      "magnet",
      "spring-plunger",
    ]);
    for (const kind of others) {
      // `never`: a caller outside the type system, which the type would refuse
      await expect(
        runGrid(t.db, { kind: kind as never }),
      ).rejects.toBeInstanceOf(ValidationError);
    }
  });

  it("a tick grid built from it marks what the owner has", async () => {
    const { two } = await owned();
    const grid = await runGrid(t.db, {
      kind: "machine-screw",
      placeId: two.box.id,
    });
    const ticks = tickGrid("machine-screw", grid.split, grid.existing, []);
    const cell = (row: string, col: string) =>
      ticks.cells.flat().find((c) => c.rowKey === row && c.colKey === col);
    expect(cell("10", "shcs")).toMatchObject({
      state: "have",
      have: { quantity: 14 },
    });
    expect(cell("12", "shcs")?.state).toBe("have");
    expect(cell("10", "bhcs")?.state).toBe("free");
  });
});

describe("runDone", () => {
  it("codes in order, unknown ones left out", async () => {
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    const made = await createRun(
      t.db,
      {
        lines: ["M3", "M4", "M5"].map((spec) =>
          line({
            name: "Hex Nut",
            spec,
            placement: { locationId: shelf.id, quantity: 0, share: true },
          }),
        ),
      },
      "user:test",
    );
    const codes = made.lines.map((l) => l.item.code as string);
    const result = await runDone(t.db, {
      added: [
        codes[2] as string,
        "ZZZZZZ",
        codes[0] as string,
        codes[2] as string,
      ],
      had: [codes[1] as string, "not a code"],
      place: shelf.id,
    });
    expect(result.added.map((i) => i.spec)).toEqual(["M5", "M3"]);
    expect(result.had.map((i) => i.spec)).toEqual(["M4"]);
    expect(result.place).toMatchObject({
      name: "Shelf A",
      href: `/places/${result.place?.code}`,
    });
    expect(result.place?.code).toMatch(/^[0-9A-Z]{6}$/);
    // by code too, and an unknown or missing place gives none
    const byCode = await runDone(t.db, {
      added: [],
      had: [],
      place: result.place?.code ?? null,
    });
    expect(byCode.place?.name).toBe("Shelf A");
    expect(byCode.added).toEqual([]);
    expect(
      (await runDone(t.db, { added: [], had: [], place: null })).place,
    ).toBeNull();
    expect(
      (await runDone(t.db, { added: [], had: [], place: "ZZZZZZ" })).place,
    ).toBeNull();
    // at most 48 codes of each list are looked at
    const many = Array.from({ length: 60 }, () => codes[0] as string);
    expect(
      (await runDone(t.db, { added: many, had: [], place: null })).added,
    ).toHaveLength(1);
    // reading it writes nothing
    expect(await countOf("items")).toBe(3);
  });
});

describe("a drawer with a grid", () => {
  /** A drawer with a 4 x 2 unit grid and three bins: Bin 1 and Bin 2 on it, Bin 3 off it. */
  async function gridded() {
    const room = await createLocation(t.db, { kind: "room", name: "Garage" });
    const drawer = await createLocation(t.db, {
      kind: "drawer",
      name: "Drawer 2",
      parentId: room.id,
    });
    await addGrid(t.db, drawer.id, 4, 8);
    const made = await arrangeBins(t.db, drawer.id, [
      { op: "add", rect: { rowIdx: 0, colIdx: 0, rowSpan: 2, colSpan: 2 } },
      { op: "add", rect: { rowIdx: 0, colIdx: 2, rowSpan: 2, colSpan: 2 } },
      { op: "add", rect: { rowIdx: 2, colIdx: 0, rowSpan: 2, colSpan: 2 } },
    ]);
    const [one, two, three] = made.bins;
    if (!one || !two || !three) throw new Error("no bins");
    await arrangeBins(t.db, drawer.id, [{ op: "liftOut", binId: three.id }]);
    return { drawer, one, two, three };
  }

  it("is a place with a map: its page, and a bin on its grid, name it", async () => {
    const { drawer, one, three } = await gridded();
    const asDrawer = await runSetup(t.db, {
      place: drawer.id,
      kind: null,
      step: "what",
    });
    expect(asDrawer.place).toMatchObject({ id: drawer.id, isBox: true });
    // a bin with a spot is its drawer, as a compartment is its box
    const asBin = await runSetup(t.db, {
      place: one.id,
      kind: null,
      step: "what",
    });
    expect(asBin.place).toMatchObject({ id: drawer.id, isBox: true });
    // a bin off the grid is a plain place
    const off = await runSetup(t.db, {
      place: three.id,
      kind: null,
      step: "what",
    });
    expect(off.place).toMatchObject({ id: three.id, isBox: false });
  });

  it("leaves the bins that have a spot out of the places to choose, and keeps the drawer and a bin off the grid", async () => {
    const { three } = await gridded();
    const setup = await runSetup(t.db, {
      place: null,
      kind: null,
      step: "what",
    });
    expect(setup.places.map((p) => p.path)).toEqual([
      "Garage",
      "Garage / Drawer 2",
      `Garage / Drawer 2 / ${three.name}`,
    ]);
  });

  it("refuses a line in a bin that holds something, and two lines in one bin, without share", async () => {
    const { one, two } = await gridded();
    const held = await makeItem(t.db, { name: "Hex Nut", spec: "M5" });
    await makeMovement(t.db, held.id, two.id, 4);
    const request = (share: boolean) => ({
      lines: [
        line({
          name: "SHCS Machine Screw",
          spec: "M4×6",
          placement: { locationId: one.id, quantity: 0 },
        }),
        line({
          name: "SHCS Machine Screw",
          spec: "M4×8",
          placement: { locationId: two.id, quantity: 0, share },
        }),
        line({
          name: "SHCS Machine Screw",
          spec: "M4×10",
          placement: { locationId: one.id, quantity: 0, share },
        }),
      ],
    });
    const error = await refusal(createRun(t.db, request(false), "user:test"));
    expect((error as ConflictError).details).toEqual({
      lines: [
        { index: 1, code: "now_used", place: two.name, holds: "Hex Nut M5" },
        { index: 2, code: "twice", place: one.name },
      ],
    });
    expect(await t.db.select().from(items)).toHaveLength(1); // only the one that was there
    const shared = await createRun(t.db, request(true), "user:test");
    expect(shared.lines.map((l) => l.status)).toEqual([
      "created",
      "created",
      "created",
    ]);
    expect(
      await t.db.select().from(stock).where(eq(stock.locationId, two.id)),
    ).toHaveLength(2);
  });

  it("does not count a bin off the grid, or a box in a plain place, as a space on a map", async () => {
    const { three } = await gridded();
    const held = await makeItem(t.db, { name: "Hex Nut", spec: "M5" });
    await makeMovement(t.db, held.id, three.id, 4);
    // a plain place takes any number of lines
    const made = await createRun(
      t.db,
      {
        lines: [
          line({
            name: "SHCS Machine Screw",
            spec: "M4×6",
            placement: { locationId: three.id, quantity: 0 },
          }),
          line({
            name: "SHCS Machine Screw",
            spec: "M4×8",
            placement: { locationId: three.id, quantity: 0 },
          }),
        ],
      },
      "user:test",
    );
    expect(made.lines.map((l) => l.status)).toEqual(["created", "created"]);
  });

  it("suggests the drawer for a kind whose parts are in its bins", async () => {
    const { drawer, one, two } = await gridded();
    for (const [bin, spec] of [
      [one, "M4×6"],
      [two, "M4×8"],
    ] as const) {
      await createItem(
        t.db,
        {
          kind: "part",
          name: "SHCS Machine Screw",
          spec,
          placement: { locationId: bin.id, quantity: 3 },
        },
        "user:test",
      );
    }
    const grid = await runGrid(t.db, { kind: "machine-screw" });
    expect(grid.suggestedPlaceId).toBe(drawer.id);
    // and a drawer chosen as the place is a place with a map for the split's default
    const inDrawer = await runGrid(t.db, {
      kind: "machine-screw",
      placeId: drawer.id,
    });
    expect(inDrawer.suggestedPlaceId).toBe(drawer.id);
  });
});
