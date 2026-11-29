import { beforeEach, describe, expect, it } from "vitest";
import { RUN_KIND_IDS } from "@/lib/item-run";
import { KIND_IDS } from "@/lib/part-kind/kinds";
import { type ActionContext, runAction } from "@/server/actions";
import { labelPrintJobs, printers, stockMovements } from "@/server/db/schema";
import { createBox, createLocation } from "@/server/services/locations";
import { resetData, setupTestDb } from "../../../../../test/helpers/db";
import { createRunHandler, runGridHandler } from "./handlers";
import { runActionSchema, runGridSchema } from "./schemas";

const t = setupTestDb();

beforeEach(async () => {
  await resetData(t.db);
});

const ctx = (): ActionContext => ({
  db: t.db,
  actor: "user:test",
  user: { id: "test" } as ActionContext["user"],
});

const line = (spec: string, locationId: string | null, quantity = 0) => ({
  kind: "part" as const,
  name: "SHCS Machine Screw",
  spec,
  material: null,
  category: null,
  placement: locationId ? { locationId, quantity, share: false } : null,
});

describe("the run's handlers", () => {
  it("each handler validates and calls its service", async () => {
    const made = await createBox(t.db, { name: "Box 06", rows: 1, cols: 3 });
    const cells = made.compartments;
    // the schemas are the strict ones of the service
    expect(
      runActionSchema.safeParse({ lines: [line("M4×6", null)], extra: 1 })
        .success,
    ).toBe(false);
    expect(runActionSchema.safeParse({ lines: [] }).success).toBe(false);
    expect(
      runActionSchema.safeParse({ lines: [line("M4×6", cells[0]?.id ?? null)] })
        .success,
    ).toBe(true);
    expect(runGridSchema.safeParse({ kind: "bolt" }).success).toBe(false);
    // a kind a run does not offer is refused, and every kind it offers is not
    for (const kind of KIND_IDS) {
      expect(runGridSchema.safeParse({ kind }).success).toBe(
        (RUN_KIND_IDS as readonly string[]).includes(kind),
      );
    }
    expect(
      runGridSchema.safeParse({ kind: "nut", split: { colour: "red" } })
        .success,
    ).toBe(false);
    expect(
      runGridSchema.safeParse({
        kind: "nut",
        split: { finish: "black" },
        placeId: null,
      }).success,
    ).toBe(true);
    expect(
      runGridSchema.safeParse({ kind: "nut", placeId: "not-an-id" }).success,
    ).toBe(false);

    const data = runActionSchema.parse({
      lines: [
        line("M4×6", cells[0]?.id ?? null, 4),
        line("M4×8", cells[1]?.id ?? null),
      ],
    });
    const done = await createRunHandler(data, ctx());
    expect(done.added).toHaveLength(2);
    expect(done.had).toEqual([]);

    const grid = await runGridHandler(
      runGridSchema.parse({ kind: "machine-screw", placeId: made.box.id }),
      ctx(),
    );
    expect(grid.split).toEqual({ thread: "M4", finish: "plain" });
    expect(grid.existing.map((e) => e.rowKey).sort()).toEqual(
      ["6", "8"].sort(),
    );
    expect(grid.suggestedPlaceId).toBe(made.box.id);
  });

  it("create returns the added and had codes", async () => {
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    const first = runActionSchema.parse({
      lines: [
        line("M4×6", shelf.id),
        line("M4×8", shelf.id),
        line("M4×10", null),
      ].map((l) =>
        l.placement ? { ...l, placement: { ...l.placement, share: true } } : l,
      ),
    });
    const one = await createRunHandler(first, ctx());
    expect(one.added).toHaveLength(3);
    expect(one.added.every((code) => /^[0-9A-Z]{6}$/.test(code))).toBe(true);
    expect(one.had).toEqual([]);
    // the same request again, and a request that adds one more
    const second = runActionSchema.parse({
      lines: [...first.lines, line("M4×12", null)],
    });
    const two = await createRunHandler(second, ctx());
    expect(two.had).toEqual(one.added);
    expect(two.added).toHaveLength(1);
    expect(one.added).not.toContain(two.added[0]);
  });

  it("through runAction: a refusal comes back with its lines, a field error beside its field", async () => {
    const made = await createBox(t.db, { name: "Box 06", rows: 1, cols: 2 });
    const deps = {
      requireUser: async () => ({ id: "test" }) as never,
      getDb: () => t.db,
    };
    const gone = "0a1b2c3d-0000-4000-8000-000000000001";
    const refused = await runAction(
      runActionSchema,
      {
        lines: [
          line("M4×6", made.compartments[0]?.id ?? null),
          line("M4×8", gone),
        ],
      },
      createRunHandler,
      deps,
    );
    expect(refused).toMatchObject({
      ok: false,
      error: {
        code: "conflict",
        message: "Some places changed after you chose them",
        details: { lines: [{ index: 1, code: "place_gone", place: gone }] },
      },
    });
    const field = await runAction(
      runActionSchema,
      { lines: [{ ...line("M4×6", null), name: "x".repeat(300) }] },
      createRunHandler,
      deps,
    );
    expect(field).toMatchObject({
      ok: false,
      error: {
        code: "validation_error",
        fields: { "lines.0.name": expect.any(String) },
      },
    });
    const structural = await runAction(
      runActionSchema,
      { lines: [{ ...line("M4×6", null), quantity: 3 }] },
      createRunHandler,
      deps,
    );
    expect(structural.ok).toBe(false);
  });

  it("nothing is printed by a run", async () => {
    // A default printer is set up, so a print attempt would record a job.
    await t.db.insert(printers).values({
      name: "Test printer",
      host: "192.0.2.10",
      isDefault: true,
    });
    const made = await createBox(t.db, { name: "Box 06", rows: 1, cols: 3 });
    await createRunHandler(
      runActionSchema.parse({
        lines: made.compartments.map((c, i) => line(`M4×${6 + i}`, c.id, 10)),
      }),
      ctx(),
    );
    expect(await t.db.select().from(labelPrintJobs)).toHaveLength(0);
    // the items were made, with their movements, and nothing else was asked of a printer
    expect(await t.db.select().from(stockMovements)).toHaveLength(3);
  });
});
