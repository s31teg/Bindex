import { beforeEach, describe, expect, it } from "vitest";
import type { ActionContext } from "@/server/actions";
import { ConflictError } from "@/server/errors";
import { addBags } from "@/server/services/bags";
import { getLocation, updateLocation } from "@/server/services/locations";
import { saveLooseLines } from "@/server/services/loose-contents";
import { resetData, setupTestDb } from "../../../../test/helpers/db";
import {
  addBagsHandler,
  addBagsSchema,
  undoAddBagsHandler,
  undoAddBagsSchema,
} from "./bags-handlers";
import { createPlaceHandler } from "./handlers";

const t = setupTestDb();

beforeEach(async () => {
  await resetData(t.db);
});

const ctx = (): ActionContext => ({
  db: t.db,
  actor: "user:test",
  user: { id: "test" } as ActionContext["user"],
});

async function box(name = "Box 07") {
  const shelf = await createPlaceHandler(
    { kind: "shelf", name: "Wall rack" },
    ctx(),
  );
  return createPlaceHandler(
    { kind: "storage_box", name, parentId: shelf.id },
    ctx(),
  );
}

describe("addBagsHandler", () => {
  it("adds one bag per entry with its description, and words the toast from the names it made", async () => {
    const made = await box();
    const result = await addBagsHandler(
      {
        boxId: made.id,
        descriptions: ["USB cables", "Chargers", null, "  "],
      },
      ctx(),
    );
    expect(result.names).toEqual(["Bag 1", "Bag 2", "Bag 3", "Bag 4"]);
    expect(result.words).toBe("Added Bags 1 to 4 to Box 07.");
    expect(result.box).toMatchObject({ id: made.id, name: "Box 07" });
    expect(result.undo.bagIds).toHaveLength(4);
    const first = await getLocation(t.db, result.undo.bagIds[0] as string);
    expect(first?.notes).toBe("USB cables");
    const third = await getLocation(t.db, result.undo.bagIds[2] as string);
    expect(third?.notes).toBeNull();
    const fourth = await getLocation(t.db, result.undo.bagIds[3] as string);
    expect(fourth?.notes).toBeNull();
  });

  it("says one bag in the singular", async () => {
    const made = await box();
    const result = await addBagsHandler(
      { boxId: made.id, descriptions: ["Chargers"] },
      ctx(),
    );
    expect(result.words).toBe("Added Bag 1 to Box 07.");
  });

  it("names what the server made, also when another device added bags after the sheet's labels were read", async () => {
    const made = await box();
    // The sheet was opened with nextNumber 5: its fields read Bag 5 and Bag 6.
    await addBags(t.db, made.id, [{}, {}, {}, {}]);
    // Another device adds Bag 5 and Bag 6 before this press.
    await addBags(t.db, made.id, [{}, {}]);
    const result = await addBagsHandler(
      { boxId: made.id, descriptions: [null, null] },
      ctx(),
    );
    expect(result.names).toEqual(["Bag 7", "Bag 8"]);
    expect(result.words).toBe("Added Bags 7 to 8 to Box 07.");
  });

  it("keeps the count between 1 and 30 and a description to 60 characters", () => {
    const ok = (descriptions: (string | null)[]) =>
      addBagsSchema.safeParse({ boxId: "x", descriptions });
    expect(ok([]).success).toBe(false);
    expect(ok(Array.from({ length: 31 }, () => null)).success).toBe(false);
    expect(ok(Array.from({ length: 30 }, () => null)).success).toBe(true);
    expect(ok(["x".repeat(61)]).success).toBe(false);
    expect(ok(["x".repeat(60)]).success).toBe(true);
    expect(
      addBagsSchema.safeParse({ boxId: "x", descriptions: [null], extra: 1 })
        .success,
    ).toBe(false);
  });

  it("names the field of a description that is too long, so the sheet can show it under that field", () => {
    const parsed = addBagsSchema.safeParse({
      boxId: "x",
      descriptions: ["fine", "x".repeat(61)],
    });
    expect(parsed.error?.issues[0]?.path).toEqual(["descriptions", 1]);
    expect(parsed.error?.issues[0]?.message).toBe(
      "A description can be at most 60 characters.",
    );
  });

  it("refuses a place that is not a storage box, in the service's words", async () => {
    const shelf = await createPlaceHandler(
      { kind: "shelf", name: "Shelf A" },
      ctx(),
    );
    await expect(
      addBagsHandler({ boxId: shelf.id, descriptions: [null] }, ctx()),
    ).rejects.toThrow('Bags are added to a storage box; "Shelf A" is not one.');
  });
});

describe("undoAddBagsHandler", () => {
  it("removes the bags that were just added", async () => {
    const made = await box();
    const added = await addBagsHandler(
      { boxId: made.id, descriptions: ["a", "b"] },
      ctx(),
    );
    const result = await undoAddBagsHandler(
      { boxId: made.id, bagIds: added.undo.bagIds },
      ctx(),
    );
    expect(result).toEqual({ removed: 2 });
    expect(await getLocation(t.db, added.undo.bagIds[0] as string)).toBeNull();
  });

  it("refuses with the server's sentence once a bag has been used, and removes nothing", async () => {
    const made = await box();
    const added = await addBagsHandler(
      { boxId: made.id, descriptions: [null, null] },
      ctx(),
    );
    const second = added.undo.bagIds[1] as string;
    await saveLooseLines(t.db, second, {
      lines: ["SD cards"],
      rev: 0,
    });
    const attempt = undoAddBagsHandler(
      { boxId: made.id, bagIds: added.undo.bagIds },
      ctx(),
    );
    await expect(attempt).rejects.toBeInstanceOf(ConflictError);
    await expect(attempt).rejects.toThrow(
      "Not undone: Bag 2 has a list now. Remove the bags you do not want from their own pages.",
    );
    expect(
      await getLocation(t.db, added.undo.bagIds[0] as string),
    ).not.toBeNull();
  });

  it("does not refuse for a rename", async () => {
    const made = await box();
    const added = await addBagsHandler(
      { boxId: made.id, descriptions: [null] },
      ctx(),
    );
    await updateLocation(t.db, added.undo.bagIds[0] as string, {
      name: "Spare",
    });
    expect(
      await undoAddBagsHandler(
        { boxId: made.id, bagIds: added.undo.bagIds },
        ctx(),
      ),
    ).toEqual({ removed: 1 });
  });

  it("takes 1 to 30 ids", () => {
    expect(
      undoAddBagsSchema.safeParse({ boxId: "x", bagIds: [] }).success,
    ).toBe(false);
    expect(
      undoAddBagsSchema.safeParse({
        boxId: "x",
        bagIds: Array.from({ length: 31 }, (_, i) => `id${i}`),
      }).success,
    ).toBe(false);
  });
});
