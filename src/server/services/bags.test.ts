import { rm } from "node:fs/promises";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { parseCode } from "@/lib/codes";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import { makeItem, makeMovement } from "../../../test/helpers/factories";
import {
  labelPrintJobs,
  locations,
  looseContents,
  publicCodes,
  stock,
  stockCheckLines,
  stockChecks,
} from "../db/schema";
import { resetEnvCache } from "../env";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { addBags, listBags, nextBagNumberOf, undoAddBags } from "./bags";
import {
  archiveLocation,
  createLocation,
  deleteLocation,
  getLocation,
  listChildren,
  moveLocation,
  updateLocation,
} from "./locations";
import { saveLooseLines, storePlacePhoto } from "./loose-contents";
import { makeMediaDir, makePlainPhoto } from "./media.fixtures";

const t = setupTestDb();

let mediaDir: string;
const saved: Record<string, string | undefined> = {};

beforeAll(async () => {
  mediaDir = await makeMediaDir();
  for (const name of ["MEDIA_DIR", "DATABASE_URL"]) {
    saved[name] = process.env[name];
  }
  process.env.MEDIA_DIR = mediaDir;
  process.env.DATABASE_URL = "postgres://bindex@127.0.0.1:5432/bindex_unused";
  resetEnvCache();
});

afterAll(async () => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  resetEnvCache();
  await rm(mediaDir, { recursive: true, force: true });
});

beforeEach(async () => {
  await resetData(t.db);
});

async function storageBox(name = "Box 07") {
  return createLocation(t.db, { kind: "storage_box", name });
}

const none = (n: number) => Array.from({ length: n }, () => ({}));

const names = async (boxId: string) =>
  (await listChildren(t.db, boxId, { includeArchived: true })).map(
    (p) => p.name,
  );

describe("addBags", () => {
  it("makes eight bags Bag 1 to Bag 8 with valid distinct codes, notes from the descriptions and consecutive sorts", async () => {
    const box = await storageBox();
    const answer = await addBags(t.db, box.id, [
      { description: "USB cables" },
      { description: "  Chargers  " },
      { description: "   " },
      {},
      { description: null },
      { description: "A\tB" },
      {},
      {},
    ]);
    expect(answer.box).toEqual({ id: box.id, code: box.code, name: "Box 07" });
    expect(answer.bags.map((b) => b.name)).toEqual(
      Array.from({ length: 8 }, (_, i) => `Bag ${i + 1}`),
    );
    expect(answer.bags.map((b) => b.notes)).toEqual([
      "USB cables",
      "Chargers",
      null,
      null,
      null,
      "A B",
      null,
      null,
    ]);
    expect(answer.bags.map((b) => b.sort)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(answer.bags.every((b) => b.kind === "bag")).toBe(true);
    expect(answer.bags.every((b) => b.parentId === box.id)).toBe(true);
    const codes = answer.bags.map((b) => b.code);
    expect(new Set(codes).size).toBe(8);
    for (const code of codes) expect(parseCode(code)).toBe(code);
    const stored = await t.db
      .select({ code: publicCodes.code })
      .from(publicCodes)
      .where(
        inArray(
          publicCodes.locationId,
          answer.bags.map((b) => b.id),
        ),
      );
    expect(stored.map((r) => r.code).sort()).toEqual([...codes].sort());
    expect(answer.undo).toEqual({ bagIds: answer.bags.map((b) => b.id) });
  });

  it("finds the box by its code and puts the new bags after what is there", async () => {
    const box = await storageBox();
    await createLocation(t.db, {
      kind: "other",
      name: "Tray",
      parentId: box.id,
      sort: 5,
    });
    const answer = await addBags(t.db, box.code as string, none(2));
    expect(answer.bags.map((b) => [b.name, b.sort])).toEqual([
      ["Bag 1", 6],
      ["Bag 2", 7],
    ]);
  });

  it("is all in one transaction: a typed name that clashes on the fifth leaves none", async () => {
    const box = await storageBox();
    await createLocation(t.db, {
      kind: "other",
      name: "Spare",
      parentId: box.id,
    });
    const error = await addBags(t.db, box.id, [
      {},
      {},
      {},
      {},
      { name: "spare" },
      {},
    ]).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toBe(
      'There is already a place called "spare" here. Names must be unique within one place, ignoring upper and lower case; choose another name.',
    );
    expect(await names(box.id)).toEqual(["Spare"]);
    const codesLeft = await t.db.select().from(publicCodes);
    expect(codesLeft.map((c) => c.locationId)).toContain(box.id);
    expect(codesLeft).toHaveLength(2);
  });

  describe("a typed name moves the number on", () => {
    async function boxWithEight() {
      const box = await storageBox();
      await addBags(t.db, box.id, none(8));
      return box;
    }

    it("[{ name: 'Bag 9' }, {}] makes Bag 9 and Bag 10", async () => {
      const box = await boxWithEight();
      const answer = await addBags(t.db, box.id, [{ name: "Bag 9" }, {}]);
      expect(answer.bags.map((b) => b.name)).toEqual(["Bag 9", "Bag 10"]);
    });

    it("[{ name: 'Bag 40' }, {}] makes Bag 40 and Bag 41", async () => {
      const box = await boxWithEight();
      const answer = await addBags(t.db, box.id, [{ name: "Bag 40" }, {}]);
      expect(answer.bags.map((b) => b.name)).toEqual(["Bag 40", "Bag 41"]);
    });

    it("[{}, { name: 'Bag 9' }] is refused with today's 409 and makes nothing", async () => {
      const box = await boxWithEight();
      const error = await addBags(t.db, box.id, [{}, { name: "Bag 9" }]).catch(
        (e) => e,
      );
      expect(error).toBeInstanceOf(ConflictError);
      expect(error.message).toMatch(/There is already a place called "Bag 9"/);
      expect((await names(box.id)).length).toBe(8);
    });

    it("a typed name that is not a Bag n leaves the numbering alone and is trimmed", async () => {
      const box = await storageBox();
      const answer = await addBags(t.db, box.id, [
        { name: "  USB cables " },
        {},
      ]);
      expect(answer.bags.map((b) => b.name)).toEqual(["USB cables", "Bag 1"]);
    });
  });

  describe("the next number", () => {
    it("after deleting Bag 8 it is 8 again; a delete lower down leaves a gap", async () => {
      const box = await storageBox();
      const { bags } = await addBags(t.db, box.id, none(8));
      await deleteLocation(t.db, bags[7]?.id as string);
      expect(await nextBagNumberOf(t.db, box.id)).toBe(8);
      await deleteLocation(t.db, bags[2]?.id as string);
      expect(await nextBagNumberOf(t.db, box.id)).toBe(8);
      const again = await addBags(t.db, box.id, none(1));
      expect(again.bags[0]?.name).toBe("Bag 8");
    });

    it("after archiving Bag 8 it is 9: the archived bag keeps its number", async () => {
      const box = await storageBox();
      const { bags } = await addBags(t.db, box.id, none(8));
      await archiveLocation(t.db, bags[7]?.id as string);
      expect(await nextBagNumberOf(t.db, box.id)).toBe(9);
    });

    it("after renaming Bag 8 to Spare it is 8", async () => {
      const box = await storageBox();
      const { bags } = await addBags(t.db, box.id, none(8));
      await updateLocation(t.db, bags[7]?.id as string, { name: "Spare" });
      expect(await nextBagNumberOf(t.db, box.id)).toBe(8);
    });

    it("a Bag 12 moved in counts, so the next is 13; a bag moved out stops counting", async () => {
      const box = await storageBox();
      await addBags(t.db, box.id, none(3));
      const shelf = await createLocation(t.db, {
        kind: "shelf",
        name: "Shelf A",
      });
      const stray = await createLocation(t.db, {
        kind: "bag",
        name: "Bag 12",
        parentId: shelf.id,
      });
      await moveLocation(t.db, stray.id, box.id);
      expect(await nextBagNumberOf(t.db, box.id)).toBe(13);
      await moveLocation(t.db, stray.id, shelf.id);
      expect(await nextBagNumberOf(t.db, box.id)).toBe(4);
    });

    it("reads 'bag 07' as 7, and a different place named like a bag counts too", async () => {
      const box = await storageBox();
      await createLocation(t.db, {
        kind: "other",
        name: "bag 07",
        parentId: box.id,
      });
      expect(await nextBagNumberOf(t.db, box.id)).toBe(8);
    });

    it("counts an archived bag: Bags 1 to 3 live and Bag 4 archived give 5, and addBags makes Bag 5", async () => {
      const box = await storageBox();
      const { bags } = await addBags(t.db, box.id, none(4));
      await archiveLocation(t.db, bags[3]?.id as string);
      expect(await nextBagNumberOf(t.db, box.id)).toBe(5);
      const answer = await addBags(t.db, box.id, none(1));
      expect(answer.bags[0]?.name).toBe("Bag 5");
    });

    it("is 1 for an empty box, and bags in different boxes all start at Bag 1", async () => {
      const a = await storageBox("Box 07");
      const b = await storageBox("Box 08");
      expect(await nextBagNumberOf(t.db, a.id)).toBe(1);
      await addBags(t.db, a.id, none(3));
      expect((await addBags(t.db, b.id, none(1))).bags[0]?.name).toBe("Bag 1");
    });
  });

  it("two requests at once on one box both succeed with distinct consecutive numbers", async () => {
    const box = await storageBox();
    const [first, second] = await Promise.all([
      addBags(t.db, box.id, none(3)),
      addBags(t.db, box.id, none(3)),
    ]);
    const all = [...first.bags, ...second.bags].map((b) => b.name);
    expect(new Set(all).size).toBe(6);
    expect([...all].sort()).toEqual([
      "Bag 1",
      "Bag 2",
      "Bag 3",
      "Bag 4",
      "Bag 5",
      "Bag 6",
    ]);
    // Each answer is consecutive, and the sorts follow the numbers.
    for (const answer of [first, second]) {
      const numbers = answer.bags.map((b) => Number(b.name.slice(4)));
      expect(numbers[1]).toBe((numbers[0] as number) + 1);
      expect(numbers[2]).toBe((numbers[1] as number) + 1);
    }
    const children = await listChildren(t.db, box.id);
    expect(children.map((c) => c.name)).toEqual([
      "Bag 1",
      "Bag 2",
      "Bag 3",
      "Bag 4",
      "Bag 5",
      "Bag 6",
    ]);
    expect(new Set(children.map((c) => c.sort)).size).toBe(6);
  });

  describe("refusals", () => {
    it("an unknown box is a 404", async () => {
      await expect(addBags(t.db, "ZZZZZZ", [{}])).rejects.toBeInstanceOf(
        NotFoundError,
      );
      await expect(
        addBags(t.db, "00000000-0000-4000-8000-000000000000", [{}]),
      ).rejects.toThrow("Place not found");
    });

    it("a place that is not a storage box", async () => {
      const shelf = await createLocation(t.db, {
        kind: "shelf",
        name: "Shelf A",
      });
      const error = await addBags(t.db, shelf.id, [{}]).catch((e) => e);
      expect(error).toBeInstanceOf(ValidationError);
      expect(error.message).toBe(
        'Bags are added to a storage box; "Shelf A" is not one.',
      );
      expect(error.details).toMatchObject({ field: "boxId" });
      const bag = await createLocation(t.db, { kind: "bag", name: "Bag 1" });
      await expect(addBags(t.db, bag.id, [{}])).rejects.toBeInstanceOf(
        ValidationError,
      );
      expect(await listChildren(t.db, shelf.id)).toEqual([]);
    });

    it("an archived box and a box inside an archived place", async () => {
      const room = await createLocation(t.db, { kind: "room", name: "Garage" });
      const box = await createLocation(t.db, {
        kind: "storage_box",
        name: "Box 07",
        parentId: room.id,
      });
      await archiveLocation(t.db, box.id);
      const error = await addBags(t.db, box.id, [{}]).catch((e) => e);
      expect(error).toBeInstanceOf(ConflictError);
      expect(error.message).toBe(
        '"Box 07" is archived; unarchive it before putting anything in it',
      );
      const other = await createLocation(t.db, {
        kind: "storage_box",
        name: "Box 08",
        parentId: room.id,
      });
      await archiveLocation(t.db, room.id);
      const inside = await addBags(t.db, other.id, [{}]).catch((e) => e);
      expect(inside).toBeInstanceOf(ConflictError);
      expect(inside.message).toBe(
        '"Garage" is archived; unarchive it before putting anything in it',
      );
    });

    it("0 and 31 bags", async () => {
      const box = await storageBox();
      for (const count of [0, 31]) {
        const error = await addBags(t.db, box.id, none(count)).catch((e) => e);
        expect(error, String(count)).toBeInstanceOf(ValidationError);
        expect(error.message).toBe("Add 1 to 30 bags at a time.");
        expect(error.details).toMatchObject({ field: "bags" });
      }
      expect(await names(box.id)).toEqual([]);
      expect((await addBags(t.db, box.id, none(30))).bags).toHaveLength(30);
    });

    it("a 61-character description, naming the entry", async () => {
      const box = await storageBox();
      const error = await addBags(t.db, box.id, [
        {},
        { description: "x".repeat(61) },
      ]).catch((e) => e);
      expect(error).toBeInstanceOf(ValidationError);
      expect(error.message).toBe("A description can be at most 60 characters.");
      expect(error.details).toMatchObject({ field: "bags.1.description" });
      expect(await names(box.id)).toEqual([]);
      const ok = await addBags(t.db, box.id, [{ description: "x".repeat(60) }]);
      expect(ok.bags[0]?.notes).toBe("x".repeat(60));
    });

    it("the length is of the cleaned line", async () => {
      const box = await storageBox();
      const padded = `  ${"y".repeat(60)}   `;
      await expect(
        addBags(t.db, box.id, [{ description: padded }]),
      ).resolves.toBeDefined();
    });
  });
});

describe("undoAddBags", () => {
  async function made(count = 3) {
    const box = await storageBox();
    const answer = await addBags(t.db, box.id, none(count));
    return { box, ids: answer.bags.map((b) => b.id), bags: answer.bags };
  }
  const left = async (boxId: string) => (await names(boxId)).length;

  it("removes all of them, with their codes, and answers the count", async () => {
    const { box, ids } = await made(8);
    await expect(undoAddBags(t.db, box.id, ids)).resolves.toEqual({
      removed: 8,
    });
    expect(await left(box.id)).toBe(0);
    const codes = await t.db
      .select()
      .from(publicCodes)
      .where(inArray(publicCodes.locationId, ids));
    expect(codes).toEqual([]);
    // The numbers are free again.
    expect((await addBags(t.db, box.id, none(1))).bags[0]?.name).toBe("Bag 1");
  });

  it("finds the box by code and skips an id that no longer exists", async () => {
    const { box, ids } = await made(3);
    await deleteLocation(t.db, ids[1] as string);
    await expect(
      undoAddBags(t.db, box.code as string, [
        ...ids,
        "00000000-0000-4000-8000-000000000000",
        "not-an-id",
      ]),
    ).resolves.toEqual({ removed: 2 });
    expect(await left(box.id)).toBe(0);
  });

  it("an empty list or more than 30 ids is refused", async () => {
    const { box, ids } = await made(1);
    await expect(undoAddBags(t.db, box.id, [])).resolves.toEqual({
      removed: 0,
    });
    const error = await undoAddBags(
      t.db,
      box.id,
      Array.from({ length: 31 }, () => ids[0] as string),
    ).catch((e) => e);
    // 31 copies of one id are 31 ids as sent.
    expect(error).toBeInstanceOf(ValidationError);
    expect(await left(box.id)).toBe(1);
  });

  it("an unknown box is a 404", async () => {
    await expect(undoAddBags(t.db, "ZZZZZZ", [])).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  const REFUSED = (name: string, what: string) =>
    `Not undone: ${name} ${what} now. Remove the bags you do not want from their own pages.`;

  /** Each reason refuses the whole undo and removes nothing. */
  async function refuses(
    prepare: (
      bag: { id: string; name: string },
      box: { id: string },
    ) => Promise<void>,
    what: string,
    reason: string,
  ) {
    const { box, ids, bags } = await made(3);
    const bag = bags[1] as { id: string; name: string };
    await prepare(bag, box);
    const error = await undoAddBags(t.db, box.id, ids).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toBe(REFUSED(bag.name, what));
    expect(error.details).toMatchObject({ locationId: bag.id, reason });
    // Nothing was removed, not even the bags that were fine.
    const present = await t.db
      .select({ id: locations.id })
      .from(locations)
      .where(inArray(locations.id, ids));
    expect(present).toHaveLength(3);
  }

  it("refuses a bag that moved", async () => {
    await refuses(
      async (bag) => {
        const shelf = await createLocation(t.db, {
          kind: "shelf",
          name: "Shelf A",
        });
        await moveLocation(t.db, bag.id, shelf.id);
      },
      "is in another place",
      "moved",
    );
  });

  it("refuses an archived bag", async () => {
    await refuses(
      async (bag) => {
        await archiveLocation(t.db, bag.id);
      },
      "is archived",
      "archived",
    );
  });

  it("refuses a bag with a place inside it", async () => {
    await refuses(
      async (bag) => {
        // A rule of the service forbids this through it; the table allows it.
        await t.db.insert(locations).values({
          kind: "other",
          name: "Inside",
          parentId: bag.id,
        });
      },
      "has a place inside it",
      "has-place",
    );
  });

  it("refuses a bag with a stock row", async () => {
    await refuses(
      async (bag) => {
        const item = await makeItem(t.db);
        await t.db
          .insert(stock)
          .values({ itemId: item.id, locationId: bag.id, qty: 0 });
      },
      "holds an item",
      "holds-item",
    );
  });

  it("refuses a bag with a movement", async () => {
    await refuses(
      async (bag) => {
        const item = await makeItem(t.db);
        await makeMovement(t.db, item.id, bag.id, 2);
        await makeMovement(t.db, item.id, bag.id, -2);
      },
      "holds an item",
      "holds-item",
    );
  });

  it("refuses a bag in a stock check", async () => {
    await refuses(
      async (bag, box) => {
        const [check] = await t.db
          .insert(stockChecks)
          .values({ scopeLocationId: box.id })
          .returning();
        const item = await makeItem(t.db);
        await t.db.insert(stockCheckLines).values({
          checkId: check?.id ?? "",
          itemId: item.id,
          locationId: bag.id,
          expectedQty: 0,
        });
      },
      "holds an item",
      "holds-item",
    );
  });

  it("refuses a bag with a photo", async () => {
    await refuses(
      async (bag) => {
        await storePlacePhoto(t.db, {
          locationId: bag.id,
          bytes: await makePlainPhoto(320, 240),
        });
      },
      "has a photo",
      "has-photo",
    );
  });

  it("refuses a bag with a line on its list, but not one with an emptied list", async () => {
    await refuses(
      async (bag) => {
        await saveLooseLines(t.db, bag.id, { rev: 0, lines: ["SD cards"] });
      },
      "has a list",
      "has-list",
    );
    await resetData(t.db);
    const { box, ids, bags } = await made(2);
    const bag = bags[0] as { id: string };
    await saveLooseLines(t.db, bag.id, { rev: 0, lines: ["SD cards"] });
    await saveLooseLines(t.db, bag.id, { rev: 1, lines: [] });
    await expect(undoAddBags(t.db, box.id, ids)).resolves.toEqual({
      removed: 2,
    });
    expect(
      await t.db
        .select()
        .from(looseContents)
        .where(eq(looseContents.locationId, bag.id)),
    ).toEqual([]);
  });

  for (const status of ["sent", "failed", "browser", "pending"] as const) {
    it(`refuses a bag with a label job that is ${status}`, async () => {
      await refuses(
        async (bag) => {
          await t.db
            .insert(labelPrintJobs)
            .values({ template: "place", locationId: bag.id, status });
        },
        "has a label",
        "has-label",
      );
    });
  }

  it("does not refuse for a cancelled job or a rename", async () => {
    const { box, ids, bags } = await made(3);
    await t.db.insert(labelPrintJobs).values({
      template: "place",
      locationId: bags[0]?.id as string,
      status: "cancelled",
    });
    await updateLocation(t.db, bags[1]?.id as string, { name: "Spare" });
    await expect(undoAddBags(t.db, box.id, ids)).resolves.toEqual({
      removed: 3,
    });
  });

  it("refuses an id that is a place in the box but not a bag", async () => {
    const box = await storageBox();
    const tray = await createLocation(t.db, {
      kind: "other",
      name: "Tray",
      parentId: box.id,
    });
    const error = await undoAddBags(t.db, box.id, [tray.id]).catch((e) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect(await names(box.id)).toEqual(["Tray"]);
  });

  it("refuses a bag of another box as 'in another place now'", async () => {
    const { box } = await made(1);
    const other = await storageBox("Box 08");
    const elsewhere = await addBags(t.db, other.id, none(1));
    const error = await undoAddBags(
      t.db,
      box.id,
      elsewhere.bags.map((b) => b.id),
    ).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toBe(REFUSED("Bag 1", "is in another place"));
    expect(await left(other.id)).toBe(1);
  });
});

describe("listBags", () => {
  it("lists every live place in the box in sibling order with its fields", async () => {
    const box = await storageBox();
    const { bags } = await addBags(t.db, box.id, [
      { description: "USB cables" },
      { description: "Chargers" },
      {},
      {},
    ]);
    // Bag 10 style: a text sort would put it before Bag 2.
    await addBags(t.db, box.id, [{ name: "Bag 10" }]);
    await archiveLocation(t.db, bags[3]?.id as string);
    // A description is the first line of the notes, never all of them.
    await updateLocation(t.db, bags[2]?.id as string, {
      notes: "Spare ones\nthe long ones are in the red box",
    });
    const tray = await createLocation(t.db, {
      kind: "other",
      name: "Tray",
      parentId: box.id,
    });
    await storePlacePhoto(t.db, {
      locationId: bags[0]?.id as string,
      bytes: await makePlainPhoto(320, 240),
    });
    await saveLooseLines(t.db, bags[0]?.id as string, {
      rev: 0,
      lines: ["USB-C cable", "SD cards"],
    });
    const cable = await makeItem(t.db, { minQty: 5 });
    const nut = await makeItem(t.db);
    await makeMovement(t.db, cable.id, bags[1]?.id as string, 2);
    await makeMovement(t.db, nut.id, bags[1]?.id as string, 9);
    const gone = await makeItem(t.db);
    await t.db
      .insert(stock)
      .values({ itemId: gone.id, locationId: tray.id, qty: 0 });
    await makeMovement(t.db, gone.id, tray.id, 1);
    await makeMovement(t.db, gone.id, tray.id, -1);

    const rows = await listBags(t.db, box.id);
    expect(rows.map((r) => r.name)).toEqual([
      "Bag 1",
      "Bag 2",
      "Bag 3",
      "Bag 10",
      "Tray",
    ]);
    const [one, two, three] = rows;
    expect(one).toMatchObject({
      id: bags[0]?.id,
      code: bags[0]?.code,
      kind: "bag",
      description: "USB cables",
      lines: ["USB-C cable", "SD cards"],
      itemCount: 0,
      lowCount: 0,
      outCount: 0,
    });
    expect(one?.photo?.thumbUrl).toMatch(/^\/media\/.+\/thumb\.webp$/);
    expect(two).toMatchObject({
      description: "Chargers",
      photo: null,
      lines: [],
      itemCount: 2,
      lowCount: 1,
      outCount: 0,
    });
    expect(three).toMatchObject({ description: "Spare ones", lines: [] });
    // An item that is out counts as out, not as low.
    expect(rows[4]).toMatchObject({
      kind: "other",
      outCount: 1,
      lowCount: 0,
      itemCount: 1,
    });
    // By code, too.
    expect((await listBags(t.db, box.code as string)).length).toBe(5);
  });

  it("is empty for a box with nothing in it, and refuses a place that is not a storage box", async () => {
    const box = await storageBox();
    expect(await listBags(t.db, box.id)).toEqual([]);
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    const error = await listBags(t.db, shelf.id).catch((e) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.message).toBe(
      'Bags are added to a storage box; "Shelf A" is not one.',
    );
    await expect(listBags(t.db, "ZZZZZZ")).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  describe("a box that is archived, or inside an archived place", () => {
    it("lists the bags of an archived box, with their counts", async () => {
      const room = await createLocation(t.db, { kind: "room", name: "Garage" });
      const box = await createLocation(t.db, {
        kind: "storage_box",
        name: "Box 07",
        parentId: room.id,
      });
      const { bags } = await addBags(t.db, box.id, [
        { description: "Chargers" },
        {},
      ]);
      // A place that holds stock cannot be archived: the stock arrives after (an old movement, a restore).
      await archiveLocation(t.db, box.id);
      const cable = await makeItem(t.db, { minQty: 5 });
      await makeMovement(t.db, cable.id, bags[0]?.id as string, 2);
      const rows = await listBags(t.db, box.id);
      expect(rows.map((r) => r.name)).toEqual(["Bag 1", "Bag 2"]);
      expect(rows[0]).toMatchObject({
        description: "Chargers",
        itemCount: 1,
        lowCount: 1,
      });
      // By code, too.
      expect((await listBags(t.db, box.code as string)).length).toBe(2);
    });

    it("lists the bags of a box inside an archived place", async () => {
      const room = await createLocation(t.db, { kind: "room", name: "Garage" });
      const shelf = await createLocation(t.db, {
        kind: "shelf",
        name: "Shelf A",
        parentId: room.id,
      });
      const box = await createLocation(t.db, {
        kind: "storage_box",
        name: "Box 07",
        parentId: shelf.id,
      });
      await addBags(t.db, box.id, [{}, {}]);
      await archiveLocation(t.db, room.id);
      expect((await listBags(t.db, box.id)).map((r) => r.name)).toEqual([
        "Bag 1",
        "Bag 2",
      ]);
    });

    it("leaves out a bag that was archived by itself, in an archived box and in a live one", async () => {
      const box = await storageBox();
      const { bags } = await addBags(t.db, box.id, [{}, {}, {}]);
      await archiveLocation(t.db, bags[1]?.id as string);
      expect((await listBags(t.db, box.id)).map((r) => r.name)).toEqual([
        "Bag 1",
        "Bag 3",
      ]);
      await archiveLocation(t.db, box.id);
      expect((await listBags(t.db, box.id)).map((r) => r.name)).toEqual([
        "Bag 1",
        "Bag 3",
      ]);
    });

    it("is empty for an archived box that holds no bags", async () => {
      const box = await storageBox();
      await archiveLocation(t.db, box.id);
      expect(await listBags(t.db, box.id)).toEqual([]);
    });
  });

  it("does not count an archived place's description or move it back", async () => {
    const box = await storageBox();
    const { bags } = await addBags(t.db, box.id, [{ description: "Chargers" }]);
    await archiveLocation(t.db, bags[0]?.id as string);
    expect(await listBags(t.db, box.id)).toEqual([]);
    expect((await getLocation(t.db, bags[0]?.id as string))?.notes).toBe(
      "Chargers",
    );
  });
});
