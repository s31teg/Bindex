import { rm, stat } from "node:fs/promises";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { resetData, rowsOf, setupTestDb } from "../../../test/helpers/db";
import {
  makeItem,
  makeLocation,
  makeMovement,
} from "../../../test/helpers/factories";
import { transaction } from "../db/client";
import {
  items,
  locations,
  looseContents,
  photos,
  stock,
  stockCheckLines,
  stockMovements,
} from "../db/schema";
import { resetEnvCache } from "../env";
import {
  type AppError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from "../errors";
import { archiveLocation } from "./locations";
import {
  dismissSuggestion,
  getArchivedBlockers,
  getLooseContents,
  getLooseFor,
  promoteLooseLine,
  removeLooseLine,
  removePlacePhoto,
  saveLooseLines,
  searchLooseContents,
  setPlacePhoto,
  storePlacePhoto,
} from "./loose-contents";
import { resolveMediaPath, storePhoto } from "./media";
import { makeMediaDir, makePlainPhoto, makeQrPng } from "./media.fixtures";
import { startCheck } from "./stock-checks";

const t = setupTestDb();
let mediaDir: string;

beforeAll(async () => {
  mediaDir = await makeMediaDir();
  process.env.MEDIA_DIR = mediaDir;
  process.env.DATABASE_URL = "postgres://bindex@127.0.0.1:5432/bindex_unused";
  resetEnvCache();
});

afterAll(async () => {
  await rm(mediaDir, { recursive: true, force: true });
});

beforeEach(async () => {
  await resetData(t.db);
});

// --- Helpers ---------------------------------------------------------------------

let pictureNumber = 0;
/** A drawn picture that differs from every other one (so its hash does). */
async function picture() {
  pictureNumber += 1;
  return makePlainPhoto(320 + pictureNumber, 240);
}

async function fileExists(key: string) {
  try {
    await stat(resolveMediaPath(mediaDir, key));
    return true;
  } catch {
    return false;
  }
}

/** Garage > Tool cabinet > Drawer 2 > Bin 4, with Bin 4 a box. */
async function drawerWithBin() {
  const garage = await makeLocation(t.db, { name: "Garage", kind: "room" });
  const cabinet = await makeLocation(t.db, {
    name: "Tool cabinet",
    kind: "cabinet",
    parentId: garage.id,
  });
  const drawer = await makeLocation(t.db, {
    name: "Drawer 2",
    kind: "drawer",
    parentId: cabinet.id,
  });
  const bin = await makeLocation(t.db, {
    name: "Bin 4",
    kind: "box",
    parentId: drawer.id,
  });
  return { garage, cabinet, drawer, bin };
}

async function compartmentOfBox() {
  const box = await makeLocation(t.db, {
    name: "Box 01",
    kind: "box",
    gridRows: 1,
    gridCols: 2,
  });
  const cell = await makeLocation(t.db, {
    name: "A1",
    kind: "compartment",
    parentId: box.id,
    rowIdx: 0,
    colIdx: 0,
  });
  return { box, cell };
}

async function rowOf(locationId: string) {
  const [row] = await t.db
    .select()
    .from(looseContents)
    .where(eq(looseContents.locationId, locationId));
  return row;
}

async function counts() {
  const one = async (table: string) =>
    Number(
      rowsOf<{ n: number }>(
        await t.db.execute(sql.raw(`select count(*)::int as n from ${table}`)),
      )[0]?.n,
    );
  return {
    stock: await one("stock"),
    movements: await one("stock_movements"),
    checkLines: await one("stock_check_lines"),
  };
}

async function save(locationId: string, lines: string[]) {
  const current = await getLooseContents(t.db, locationId);
  return saveLooseLines(t.db, locationId, { lines, rev: current.rev });
}

async function refusal(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    return error as AppError;
  }
  throw new Error("expected a refusal");
}

// --- The list ----------------------------------------------------------------------

describe("getLooseContents", () => {
  it("is empty and at rev 0 for a place with no row", async () => {
    const { bin } = await drawerWithBin();
    const contents = await getLooseContents(t.db, bin.id);
    expect(contents).toEqual({
      locationId: bin.id,
      lines: [],
      rev: 0,
      linesUpdatedAt: null,
      photo: null,
      suggestion: null,
      reading: null,
      editable: true,
    });
    expect(await rowOf(bin.id)).toBeUndefined();
  });

  it("refuses an unknown place and a malformed id", async () => {
    await expect(
      getLooseContents(t.db, "00000000-0000-4000-8000-000000000000"),
    ).rejects.toThrow(NotFoundError);
    await expect(getLooseContents(t.db, "nope")).rejects.toThrow(
      "Place not found",
    );
  });

  it("is not editable for a compartment, an archived place or one inside it", async () => {
    const { cell } = await compartmentOfBox();
    expect((await getLooseContents(t.db, cell.id)).editable).toBe(false);
    const { drawer, bin } = await drawerWithBin();
    expect((await getLooseContents(t.db, bin.id)).editable).toBe(true);
    await archiveLocation(t.db, drawer.id);
    expect((await getLooseContents(t.db, drawer.id)).editable).toBe(false);
    expect((await getLooseContents(t.db, bin.id)).editable).toBe(false);
  });

  it("does not show a suggestion whose photo is no longer the place's photo", async () => {
    const { bin } = await drawerWithBin();
    const first = await storePlacePhoto(t.db, {
      locationId: bin.id,
      bytes: await picture(),
    });
    await t.db.insert(looseContents).values({
      locationId: bin.id,
      suggested: ["Power bank"],
      suggestedNote: "blurred",
      suggestedPhotoId: first.id,
      suggestedAt: sql`now()` as unknown as Date,
    });
    const shown = await getLooseContents(t.db, bin.id);
    expect(shown.suggestion).toMatchObject({
      names: ["Power bank"],
      note: "blurred",
      photoId: first.id,
    });
    expect(shown.suggestion?.at).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/);

    // The photo is replaced behind a reading's back: its suggestion is kept
    // on the row but not shown.
    await t.db
      .update(looseContents)
      .set({ suggestedPhotoId: first.id })
      .where(eq(looseContents.locationId, bin.id));
    await t.db
      .update(locations)
      .set({ photoId: null })
      .where(eq(locations.id, bin.id));
    expect((await getLooseContents(t.db, bin.id)).suggestion).toBeNull();
  });

  it("counts a claim as a reading only for 3 minutes", async () => {
    const { bin } = await drawerWithBin();
    await t.db.insert(looseContents).values({
      locationId: bin.id,
      readingStartedAt: sql`now() - interval '2 minutes'` as unknown as Date,
    });
    const young = await getLooseContents(t.db, bin.id);
    expect(young.reading?.startedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    await t.db
      .update(looseContents)
      .set({
        readingStartedAt: sql`now() - interval '4 minutes'` as unknown as Date,
      })
      .where(eq(looseContents.locationId, bin.id));
    expect((await getLooseContents(t.db, bin.id)).reading).toBeNull();
  });
});

describe("getArchivedBlockers", () => {
  it("names the nearest archived place for a place inside one, and the place itself when it is archived", async () => {
    const crate = await makeLocation(t.db, { name: "Crate", kind: "box" });
    const bag = await makeLocation(t.db, {
      name: "Cable bag",
      kind: "box",
      parentId: crate.id,
    });
    const pouch = await makeLocation(t.db, {
      name: "Pouch",
      kind: "box",
      parentId: bag.id,
    });
    const shelf = await makeLocation(t.db, { name: "Shelf", kind: "shelf" });
    await archiveLocation(t.db, crate.id);
    const blockers = await getArchivedBlockers(t.db, [
      crate.id,
      bag.id,
      pouch.id,
      shelf.id,
    ]);
    // The refusal of a change names the same place.
    await expect(save(bag.id, ["Cables"])).rejects.toThrow(
      "Unarchive Crate to change its photo or list.",
    );
    expect(blockers.get(bag.id)).toBe("Crate");
    expect(blockers.get(pouch.id)).toBe("Crate");
    expect(blockers.get(crate.id)).toBe("Crate");
    expect(blockers.has(shelf.id)).toBe(false);
  });
});

describe("saveLooseLines", () => {
  it("cleans lines, drops empties and repeats by key (keeping the first), keeps the order", async () => {
    const { bin } = await drawerWithBin();
    const saved = await saveLooseLines(t.db, bin.id, {
      rev: 0,
      lines: [
        "  USB   sticks ",
        "",
        "Power​bank",
        "usb STICKS",
        "   ",
        "SD cards",
        "power bank",
      ],
    });
    expect(saved.lines).toEqual(["USB sticks", "Power bank", "SD cards"]);
    expect(saved.rev).toBe(1);
    expect(saved.linesUpdatedAt).toMatch(/Z$/);
    expect((await getLooseContents(t.db, bin.id)).lines).toEqual(saved.lines);
  });

  it("can empty a list and keeps the row so rev never goes back", async () => {
    const { bin } = await drawerWithBin();
    await save(bin.id, ["Power bank"]);
    const emptied = await save(bin.id, []);
    expect(emptied.lines).toEqual([]);
    expect(emptied.rev).toBe(2);
    expect((await rowOf(bin.id))?.rev).toBe(2);
  });

  it("holds 50 lines and refuses 51 after cleaning", async () => {
    const { bin } = await drawerWithBin();
    const many = (n: number) =>
      Array.from({ length: n }, (_, i) => `Thing ${i}`);
    expect(
      (await saveLooseLines(t.db, bin.id, { rev: 0, lines: many(50) })).lines,
    ).toHaveLength(50);
    const error = await refusal(
      saveLooseLines(t.db, bin.id, { rev: 1, lines: many(51) }),
    );
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.message).toBe("A list holds at most 50 things.");
    // Repeats and empties do not count towards the 50.
    expect(
      (
        await saveLooseLines(t.db, bin.id, {
          rev: 1,
          lines: [...many(50), "thing 3", "", "  "],
        })
      ).lines,
    ).toHaveLength(50);
  });

  it("holds a line of 80 characters and refuses 81, naming the start of it", async () => {
    const { bin } = await drawerWithBin();
    const ok = "x".repeat(80);
    expect(
      (await saveLooseLines(t.db, bin.id, { rev: 0, lines: [ok] })).lines,
    ).toEqual([ok]);
    const long = `Very long name ${"y".repeat(70)}`;
    const error = await refusal(
      saveLooseLines(t.db, bin.id, { rev: 1, lines: [long] }),
    );
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.message).toBe(
      "A line can be at most 80 characters: “Very long name yyyyy…”.",
    );
    expect(error.details).toMatchObject({ field: "lines" });
  });

  it("measures a line after cleaning, not before", async () => {
    const { bin } = await drawerWithBin();
    const padded = `  ${"a".repeat(80)}  ​`;
    expect(
      (await saveLooseLines(t.db, bin.id, { rev: 0, lines: [padded] })).lines,
    ).toEqual(["a".repeat(80)]);
  });

  it("refuses a compartment, with the compartment's words", async () => {
    const { cell } = await compartmentOfBox();
    const error = await refusal(
      saveLooseLines(t.db, cell.id, { rev: 0, lines: ["Wallet"] }),
    );
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.message).toBe(
      "A compartment has no list of its own. Give its box one.",
    );
    expect(await rowOf(cell.id)).toBeUndefined();
  });

  it("refuses an unknown place", async () => {
    await expect(
      saveLooseLines(t.db, "00000000-0000-4000-8000-000000000000", {
        rev: 0,
        lines: [],
      }),
    ).rejects.toThrow(NotFoundError);
  });

  it("refuses an archived place and one inside an archived place, naming what to unarchive", async () => {
    const { drawer, bin } = await drawerWithBin();
    await save(bin.id, ["Power bank"]);
    await archiveLocation(t.db, bin.id);
    const own = await refusal(
      saveLooseLines(t.db, bin.id, { rev: 1, lines: ["Other"] }),
    );
    expect(own).toBeInstanceOf(ConflictError);
    expect(own.message).toBe("Unarchive Bin 4 to change its photo or list.");
    expect(own.details).toEqual({ reason: "archived" });

    const { bin: bin2 } = await (async () => {
      const b = await makeLocation(t.db, {
        name: "Bin 9",
        kind: "box",
        parentId: drawer.id,
      });
      return { bin: b };
    })();
    await archiveLocation(t.db, drawer.id).catch(() => undefined);
    const inside = await refusal(
      saveLooseLines(t.db, bin2.id, { rev: 0, lines: ["Other"] }),
    );
    expect(inside).toBeInstanceOf(ConflictError);
    expect(inside.message).toBe(
      "Unarchive Drawer 2 to change its photo or list.",
    );
    expect((await rowOf(bin.id))?.lines).toEqual(["Power bank"]);
  });

  it("refuses a stale rev with the current lines in details, and saves nothing", async () => {
    const { bin } = await drawerWithBin();
    await saveLooseLines(t.db, bin.id, { rev: 0, lines: ["A"] });
    await saveLooseLines(t.db, bin.id, { rev: 1, lines: ["A", "B"] });
    const error = await refusal(
      saveLooseLines(t.db, bin.id, { rev: 1, lines: ["Mine"] }),
    );
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toBe(
      "This list was changed on another device a moment ago. Save again to replace it with yours, or Cancel to see the other one.",
    );
    expect(error.details).toEqual({
      reason: "loose-changed",
      rev: 2,
      lines: ["A", "B"],
    });
    expect((await rowOf(bin.id))?.lines).toEqual(["A", "B"]);
    // Saving again with the rev it names works.
    expect(
      (await saveLooseLines(t.db, bin.id, { rev: 2, lines: ["Mine"] })).rev,
    ).toBe(3);
  });

  it("lets only one of two saves from the same rev win", async () => {
    const { bin } = await drawerWithBin();
    const results = await Promise.allSettled([
      saveLooseLines(t.db, bin.id, { rev: 0, lines: ["From phone"] }),
      saveLooseLines(t.db, bin.id, { rev: 0, lines: ["From desktop"] }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
    expect((await rowOf(bin.id))?.rev).toBe(1);
  });

  it("clears the waiting suggestion only when `reviewed` names it", async () => {
    const { bin } = await drawerWithBin();
    const photo = await storePlacePhoto(t.db, {
      locationId: bin.id,
      bytes: await picture(),
    });
    await t.db.insert(looseContents).values({
      locationId: bin.id,
      suggested: ["Power bank", "Wallet"],
      suggestedNote: "too_dark",
      suggestedPhotoId: photo.id,
      suggestedAt: sql`now()` as unknown as Date,
    });
    const waiting = (await getLooseContents(t.db, bin.id)).suggestion;
    expect(waiting).not.toBeNull();

    // No `reviewed`, and one for another suggestion: the suggestion stays.
    await saveLooseLines(t.db, bin.id, { rev: 0, lines: ["Wallet"] });
    expect((await getLooseContents(t.db, bin.id)).suggestion).not.toBeNull();
    await saveLooseLines(t.db, bin.id, {
      rev: 1,
      lines: ["Wallet"],
      reviewed: "2020-01-01T00:00:00.000Z",
    });
    expect((await getLooseContents(t.db, bin.id)).suggestion).not.toBeNull();

    // The one the list was made from: cleared, all four columns.
    const done = await saveLooseLines(t.db, bin.id, {
      rev: 2,
      lines: ["Wallet", "Power bank"],
      reviewed: waiting?.at,
    });
    expect(done.suggestion).toBeNull();
    const row = await rowOf(bin.id);
    expect(row?.suggested).toBeNull();
    expect(row?.suggestedNote).toBeNull();
    expect(row?.suggestedPhotoId).toBeNull();
    expect(row?.suggestedAt).toBeNull();
  });

  it("names the suggestion to clear to the millisecond, whatever the microseconds", async () => {
    const { bin } = await drawerWithBin();
    const photo = await storePlacePhoto(t.db, {
      locationId: bin.id,
      bytes: await picture(),
    });
    await t.db.insert(looseContents).values({
      locationId: bin.id,
      suggested: ["Wallet"],
      suggestedPhotoId: photo.id,
      suggestedAt:
        sql`timestamptz '2026-11-03 10:12:00.123987+00'` as unknown as Date,
    });
    const at = (await getLooseContents(t.db, bin.id)).suggestion?.at;
    expect(at).toBe("2026-11-03T10:12:00.123Z");
    await saveLooseLines(t.db, bin.id, { rev: 0, lines: [], reviewed: at });
    expect((await getLooseContents(t.db, bin.id)).suggestion).toBeNull();
  });

  it("leaves a newer suggestion waiting when the list was made from an older one", async () => {
    const { bin } = await drawerWithBin();
    const photo = await storePlacePhoto(t.db, {
      locationId: bin.id,
      bytes: await picture(),
    });
    await t.db.insert(looseContents).values({
      locationId: bin.id,
      suggested: ["Newer"],
      suggestedPhotoId: photo.id,
      suggestedAt: sql`now()` as unknown as Date,
    });
    await saveLooseLines(t.db, bin.id, {
      rev: 0,
      lines: ["Kept"],
      reviewed: "2020-01-01T00:00:00.000Z",
    });
    const after = await getLooseContents(t.db, bin.id);
    expect(after.suggestion?.names).toEqual(["Newer"]);
    expect(after.lines).toEqual(["Kept"]);
  });
});

describe("removeLooseLine", () => {
  it("removes the first line with the same key and bumps rev", async () => {
    const { bin } = await drawerWithBin();
    await save(bin.id, ["Power bank", "USB sticks", "SD cards"]);
    const result = await removeLooseLine(t.db, bin.id, "  usb   STICKS ");
    expect(result.removed).toBe(true);
    expect(result.contents.lines).toEqual(["Power bank", "SD cards"]);
    expect(result.contents.rev).toBe(2);
  });

  it("changes nothing for an absent line or a place with no list", async () => {
    const { bin } = await drawerWithBin();
    const none = await removeLooseLine(t.db, bin.id, "Wallet");
    expect(none.removed).toBe(false);
    expect(await rowOf(bin.id)).toBeUndefined();
    await save(bin.id, ["Power bank"]);
    const absent = await removeLooseLine(t.db, bin.id, "Wallet");
    expect(absent.removed).toBe(false);
    expect(absent.contents.rev).toBe(1);
    expect(absent.contents.lines).toEqual(["Power bank"]);
  });

  it("refuses an unknown and an archived place", async () => {
    await expect(
      removeLooseLine(t.db, "00000000-0000-4000-8000-000000000000", "x"),
    ).rejects.toThrow(NotFoundError);
    const { bin } = await drawerWithBin();
    await save(bin.id, ["Power bank"]);
    await archiveLocation(t.db, bin.id);
    const error = await refusal(removeLooseLine(t.db, bin.id, "Power bank"));
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.details).toEqual({ reason: "archived" });
  });

  it("is undone by a save that puts the line back at its old index", async () => {
    const { bin } = await drawerWithBin();
    await save(bin.id, ["A", "B", "C"]);
    const removed = await removeLooseLine(t.db, bin.id, "B");
    const back = await saveLooseLines(t.db, bin.id, {
      rev: removed.contents.rev,
      lines: ["A", "B", "C"],
    });
    expect(back.lines).toEqual(["A", "B", "C"]);
  });
});

describe("dismissSuggestion", () => {
  it("clears the suggestion, leaves the list and is idempotent", async () => {
    const { bin } = await drawerWithBin();
    const photo = await storePlacePhoto(t.db, {
      locationId: bin.id,
      bytes: await picture(),
    });
    await save(bin.id, ["Kept"]);
    await t.db
      .update(looseContents)
      .set({
        suggested: ["Wallet"],
        suggestedPhotoId: photo.id,
        suggestedAt: sql`now()` as unknown as Date,
      })
      .where(eq(looseContents.locationId, bin.id));
    const once = await dismissSuggestion(t.db, bin.id);
    expect(once.suggestion).toBeNull();
    expect(once.lines).toEqual(["Kept"]);
    expect((await dismissSuggestion(t.db, bin.id)).suggestion).toBeNull();
    // A place that never had a row stays without one.
    const other = await makeLocation(t.db, { kind: "drawer", name: "Other" });
    expect((await dismissSuggestion(t.db, other.id)).lines).toEqual([]);
    expect(await rowOf(other.id)).toBeUndefined();
    await expect(
      dismissSuggestion(t.db, "00000000-0000-4000-8000-000000000000"),
    ).rejects.toThrow(NotFoundError);
  });
});

describe("getLooseFor", () => {
  it("holds only places with lines, a photo, a suggestion or a claim", async () => {
    const withLines = await makeLocation(t.db, { kind: "drawer", name: "L" });
    const withPhoto = await makeLocation(t.db, { kind: "drawer", name: "P" });
    const withClaim = await makeLocation(t.db, { kind: "drawer", name: "C" });
    const emptied = await makeLocation(t.db, { kind: "drawer", name: "E" });
    const nothing = await makeLocation(t.db, { kind: "drawer", name: "N" });
    await save(withLines.id, ["Wallet"]);
    await storePlacePhoto(t.db, {
      locationId: withPhoto.id,
      bytes: await picture(),
    });
    await t.db.insert(looseContents).values({
      locationId: withClaim.id,
      readingStartedAt: sql`now()` as unknown as Date,
    });
    await save(emptied.id, ["x"]);
    await save(emptied.id, []);
    const map = await getLooseFor(t.db, [
      withLines.id,
      withPhoto.id,
      withClaim.id,
      emptied.id,
      nothing.id,
      "not-an-id",
    ]);
    expect([...map.keys()].sort()).toEqual(
      [withLines.id, withPhoto.id, withClaim.id].sort(),
    );
    expect(map.get(withLines.id)?.lines).toEqual(["Wallet"]);
    expect(map.get(withPhoto.id)?.photo).toMatchObject({
      width: expect.any(Number),
      thumbUrl: expect.stringMatching(/^\/media\/.+\/thumb\.webp$/),
    });
    expect(await getLooseFor(t.db, [])).toEqual(new Map());
  });
});

// --- Search --------------------------------------------------------------------------

describe("searchLooseContents", () => {
  async function fixture() {
    const { garage, cabinet, drawer, bin } = await drawerWithBin();
    const bin5 = await makeLocation(t.db, {
      name: "Bin 5",
      kind: "box",
      parentId: drawer.id,
    });
    await save(bin.id, ["Power bank", "USB sticks", "SD cards", "Card reader"]);
    await save(bin5.id, ["Power drill", "Bank cards"]);
    return { garage, cabinet, drawer, bin, bin5 };
  }

  it("finds the words within one line and not across two lines", async () => {
    const f = await fixture();
    const hits = await searchLooseContents(t.db, { query: "power bank" });
    expect(hits.map((h) => h.location.id)).toEqual([f.bin.id]);
    expect(hits[0]?.matched).toEqual(["Power bank"]);
    expect(hits[0]?.match).toBe("text");
    expect(hits[0]?.lineCount).toBe(4);
  });

  it("finds a plural by its singular as text, which the similar tier cannot stand in for", async () => {
    const f = await fixture();
    const bin6 = await makeLocation(t.db, {
      name: "Bin 6",
      kind: "box",
      parentId: f.drawer.id,
    });
    await save(bin6.id, ["Hand cream"]);
    // "banks" and "creams" are not the start of any word on the lists: only
    // the singular form of the plural reaches the line as text. A line found
    // by similar spelling would say "similar", so the kind is the proof.
    const banks = await searchLooseContents(t.db, { query: "power banks" });
    expect(banks.map((h) => [h.location.id, h.match])).toEqual([
      [f.bin.id, "text"],
    ]);
    const creams = await searchLooseContents(t.db, { query: "creams" });
    expect(creams.map((h) => [h.location.id, h.match])).toEqual([
      [bin6.id, "text"],
    ]);
    expect(creams[0]?.matched).toEqual(["Hand cream"]);
  });

  it("finds a plural by its singular and a prefix of the last word", async () => {
    const f = await fixture();
    expect(
      (await searchLooseContents(t.db, { query: "power banks" })).map(
        (h) => h.location.id,
      ),
    ).toEqual([f.bin.id]);
    expect(
      (await searchLooseContents(t.db, { query: "usb stick" })).map(
        (h) => h.location.id,
      ),
    ).toEqual([f.bin.id]);
    const prefix = await searchLooseContents(t.db, { query: "power b" });
    // "power b" starts "Power bank" (text). A line like "Power drill" may
    // also be near enough to count as similar, but never as text.
    expect(prefix[0]?.location.id).toBe(f.bin.id);
    expect(prefix[0]?.match).toBe("text");
    expect(
      prefix.filter((h) => h.match === "text").map((h) => h.location.id),
    ).toEqual([f.bin.id]);
  });

  it("finds similar spellings after the text matches", async () => {
    const f = await fixture();
    for (const query of ["powerbank", "powr bank"]) {
      const hits = await searchLooseContents(t.db, { query });
      expect(
        hits.map((h) => h.location.id),
        query,
      ).toContain(f.bin.id);
      const hit = hits.find((h) => h.location.id === f.bin.id);
      expect(hit?.match, query).toBe("similar");
      expect(hit?.matched, query).toContain("Power bank");
    }
  });

  it("returns every matching line of a place, in list order", async () => {
    const f = await fixture();
    const hits = await searchLooseContents(t.db, { query: "card" });
    const bin = hits.find((h) => h.location.id === f.bin.id);
    expect(bin?.matched).toEqual(["SD cards", "Card reader"]);
    const bin5 = hits.find((h) => h.location.id === f.bin5.id);
    expect(bin5?.matched).toEqual(["Bank cards"]);
  });

  it("gives no hit for a query with no words, and none for words nobody lists", async () => {
    await fixture();
    expect(await searchLooseContents(t.db, { query: "   " })).toEqual([]);
    expect(await searchLooseContents(t.db, { query: "!!!" })).toEqual([]);
    expect(
      await searchLooseContents(t.db, { query: "soldering iron" }),
    ).toEqual([]);
  });

  it("leaves out archived places and places inside an archived place", async () => {
    const f = await fixture();
    await archiveLocation(t.db, f.bin5.id);
    expect(
      (await searchLooseContents(t.db, { query: "power drill" })).map(
        (h) => h.location.id,
      ),
    ).toEqual([]);
    expect(
      (await searchLooseContents(t.db, { query: "power bank" })).map(
        (h) => h.location.id,
      ),
    ).toEqual([f.bin.id]);
    await archiveLocation(t.db, f.cabinet.id).catch(() => undefined);
    await t.db
      .update(locations)
      .set({ archivedAt: new Date() })
      .where(eq(locations.id, f.cabinet.id));
    expect(await searchLooseContents(t.db, { query: "power bank" })).toEqual(
      [],
    );
    // Unarchived, it is found again.
    await t.db
      .update(locations)
      .set({ archivedAt: null })
      .where(eq(locations.id, f.cabinet.id));
    expect(
      (await searchLooseContents(t.db, { query: "power bank" })).map(
        (h) => h.location.id,
      ),
    ).toEqual([f.bin.id]);
  });

  it("limits the search to a place and what is beneath it", async () => {
    const f = await fixture();
    const elsewhere = await makeLocation(t.db, {
      name: "Shelf",
      kind: "shelf",
    });
    await save(elsewhere.id, ["Power bank"]);
    expect(
      (await searchLooseContents(t.db, { query: "power bank" }))
        .map((h) => h.location.id)
        .sort(),
    ).toEqual([f.bin.id, elsewhere.id].sort());
    expect(
      (
        await searchLooseContents(t.db, {
          query: "power bank",
          locationId: f.drawer.id,
        })
      ).map((h) => h.location.id),
    ).toEqual([f.bin.id]);
    expect(
      (
        await searchLooseContents(t.db, {
          query: "power bank",
          locationId: f.bin5.id,
        })
      ).map((h) => h.location.id),
    ).toEqual([]);
    // A place that is itself archived has nothing to search.
    await archiveLocation(t.db, f.bin5.id);
    expect(
      await searchLooseContents(t.db, {
        query: "power",
        locationId: f.bin5.id,
      }),
    ).toEqual([]);
    await expect(
      searchLooseContents(t.db, { query: "power", locationId: "nope" }),
    ).rejects.toThrow(ValidationError);
  });

  it("orders text before similar, then better rank, then shallower, then path", async () => {
    const f = await fixture();
    const shelf = await makeLocation(t.db, { name: "Shelf", kind: "shelf" });
    await save(shelf.id, ["Power bank"]); // depth 1, text
    const typo = await makeLocation(t.db, { name: "Attic", kind: "shelf" });
    await save(typo.id, ["Powerbank"]); // depth 1, similar only
    const hits = await searchLooseContents(t.db, { query: "power bank" });
    // Text hits first (the shallow shelf before the deep bin), then the similar one.
    expect(hits.map((h) => [h.location.name, h.match])).toEqual([
      ["Shelf", "text"],
      ["Bin 4", "text"],
      ["Attic", "similar"],
    ]);
    expect(f.bin.id).toBeDefined();
  });

  it("orders equal places by their path", async () => {
    const b = await makeLocation(t.db, { name: "B shelf", kind: "shelf" });
    const a = await makeLocation(t.db, { name: "A shelf", kind: "shelf" });
    await save(b.id, ["Wallet"]);
    await save(a.id, ["Wallet"]);
    const hits = await searchLooseContents(t.db, { query: "wallet" });
    expect(hits.map((h) => h.location.name)).toEqual(["A shelf", "B shelf"]);
  });

  it("applies the limit, defaulting to 20", async () => {
    for (let i = 0; i < 22; i++) {
      const place = await makeLocation(t.db, {
        name: `Shelf ${String(i).padStart(2, "0")}`,
        kind: "shelf",
      });
      await save(place.id, ["Wallet"]);
    }
    expect(await searchLooseContents(t.db, { query: "wallet" })).toHaveLength(
      20,
    );
    expect(
      await searchLooseContents(t.db, { query: "wallet", limit: 3 }),
    ).toHaveLength(3);
    expect(
      await searchLooseContents(t.db, { query: "wallet", limit: 50 }),
    ).toHaveLength(22);
    await expect(
      searchLooseContents(t.db, { query: "wallet", limit: 0 }),
    ).rejects.toThrow(ValidationError);
    await expect(
      searchLooseContents(t.db, { query: "wallet", limit: 51 }),
    ).rejects.toThrow(ValidationError);
  });

  it("gives the place's path, short path and photo", async () => {
    const f = await fixture();
    const photo = await storePlacePhoto(t.db, {
      locationId: f.bin.id,
      bytes: await picture(),
    });
    const [hit] = await searchLooseContents(t.db, { query: "power bank" });
    expect(hit?.location).toMatchObject({
      id: f.bin.id,
      name: "Bin 4",
      kind: "box",
      path: ["Garage", "Tool cabinet", "Drawer 2", "Bin 4"],
      pathText: "Garage / Tool cabinet / Drawer 2 / Bin 4",
      shortPath: "Drawer 2 / Bin 4",
    });
    expect(hit?.photo).toEqual({
      id: photo.id,
      url: `/media/${photo.id}/full.jpg`,
      thumbUrl: `/media/${photo.id}/thumb.webp`,
      addedAt: photo.createdAt.toISOString(),
    });
    const top = await makeLocation(t.db, { name: "Shelf", kind: "shelf" });
    await save(top.id, ["Wallet"]);
    const [topHit] = await searchLooseContents(t.db, { query: "wallet" });
    expect(topHit?.location.shortPath).toBe("Shelf");
    expect(topHit?.photo).toBeNull();
  });

  it("never finds a waiting suggestion", async () => {
    const { bin } = await drawerWithBin();
    const photo = await storePlacePhoto(t.db, {
      locationId: bin.id,
      bytes: await picture(),
    });
    await t.db.insert(looseContents).values({
      locationId: bin.id,
      suggested: ["Power bank"],
      suggestedPhotoId: photo.id,
      suggestedAt: sql`now()` as unknown as Date,
    });
    expect(await searchLooseContents(t.db, { query: "power bank" })).toEqual(
      [],
    );
  });
});

// --- The photo -------------------------------------------------------------------------

describe("storePlacePhoto", () => {
  it("makes the new photo the place's and deletes the old row and both files", async () => {
    const { bin } = await drawerWithBin();
    const first = await storePlacePhoto(t.db, {
      locationId: bin.id,
      bytes: await picture(),
    });
    expect(first.replacedPhotoId).toBeNull();
    expect((await getLooseContents(t.db, bin.id)).photo?.id).toBe(first.id);
    const [old] = await t.db
      .select()
      .from(photos)
      .where(eq(photos.id, first.id));
    expect(await fileExists(old?.storageKey ?? "")).toBe(true);

    const second = await storePlacePhoto(t.db, {
      locationId: bin.id,
      bytes: await picture(),
    });
    expect(second.replacedPhotoId).toBe(first.id);
    expect((await getLooseContents(t.db, bin.id)).photo).toMatchObject({
      id: second.id,
      addedAt: second.createdAt.toISOString(),
    });
    expect(
      await t.db.select().from(photos).where(eq(photos.id, first.id)),
    ).toEqual([]);
    expect(await fileExists(old?.storageKey ?? "")).toBe(false);
    expect(await fileExists(old?.thumbKey ?? "")).toBe(false);
    const [now] = await t.db
      .select()
      .from(photos)
      .where(eq(photos.id, second.id));
    expect(now?.locationId).toBe(bin.id);
    expect(await fileExists(now?.storageKey ?? "")).toBe(true);
  });

  it("keeps an old photo that is also an item's, detaching it from the place only", async () => {
    const { bin } = await drawerWithBin();
    const item = await makeItem(t.db, { name: "Power bank" });
    const first = await storePlacePhoto(t.db, {
      locationId: bin.id,
      bytes: await picture(),
    });
    await t.db
      .update(photos)
      .set({ itemId: item.id })
      .where(eq(photos.id, first.id));
    await t.db
      .update(items)
      .set({ primaryPhotoId: first.id })
      .where(eq(items.id, item.id));
    const [old] = await t.db
      .select()
      .from(photos)
      .where(eq(photos.id, first.id));

    const second = await storePlacePhoto(t.db, {
      locationId: bin.id,
      bytes: await picture(),
    });
    expect(second.replacedPhotoId).toBe(first.id);
    const [kept] = await t.db
      .select()
      .from(photos)
      .where(eq(photos.id, first.id));
    expect(kept?.itemId).toBe(item.id);
    expect(kept?.locationId).toBeNull();
    expect(await fileExists(old?.storageKey ?? "")).toBe(true);
    const [still] = await t.db
      .select()
      .from(items)
      .where(eq(items.id, item.id));
    expect(still?.primaryPhotoId).toBe(first.id);
  });

  it("refuses a compartment and an archived place before storing anything", async () => {
    const { cell } = await compartmentOfBox();
    const bytes = await picture();
    const error = await refusal(
      storePlacePhoto(t.db, { locationId: cell.id, bytes }),
    );
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.message).toBe(
      "A compartment has no photo of its own. Give its box one.",
    );
    const { bin } = await drawerWithBin();
    await archiveLocation(t.db, bin.id);
    const archived = await refusal(
      storePlacePhoto(t.db, { locationId: bin.id, bytes }),
    );
    expect(archived).toBeInstanceOf(ConflictError);
    expect(archived.message).toBe(
      "Unarchive Bin 4 to change its photo or list.",
    );
    await expect(
      storePlacePhoto(t.db, {
        locationId: "00000000-0000-4000-8000-000000000000",
        bytes,
      }),
    ).rejects.toThrow(NotFoundError);
    expect(await t.db.select().from(photos)).toEqual([]);
  });

  it("gives storePhoto's refusals for a bad upload and leaves the old photo", async () => {
    const { bin } = await drawerWithBin();
    const first = await storePlacePhoto(t.db, {
      locationId: bin.id,
      bytes: await picture(),
    });
    await expect(
      storePlacePhoto(t.db, {
        locationId: bin.id,
        bytes: Buffer.from("not a picture at all"),
      }),
    ).rejects.toThrow(ValidationError);
    expect((await getLooseContents(t.db, bin.id)).photo?.id).toBe(first.id);
  });

  it("gives the 409 for the same bytes on a second place", async () => {
    const one = await makeLocation(t.db, { name: "One", kind: "drawer" });
    const two = await makeLocation(t.db, { name: "Two", kind: "drawer" });
    const bytes = await picture();
    await storePlacePhoto(t.db, { locationId: one.id, bytes });
    const error = await refusal(
      storePlacePhoto(t.db, { locationId: two.id, bytes }),
    );
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toBe(
      "That photo is already attached to a different location",
    );
    expect((await getLooseContents(t.db, two.id)).photo).toBeNull();
  });

  it("changes nothing when the same upload comes twice for one place", async () => {
    const { bin } = await drawerWithBin();
    const bytes = await picture();
    const first = await storePlacePhoto(t.db, { locationId: bin.id, bytes });
    const again = await storePlacePhoto(t.db, { locationId: bin.id, bytes });
    expect(again.id).toBe(first.id);
    expect(again.replacedPhotoId).toBeNull();
    expect(again.duplicate).toBe(true);
    expect(await t.db.select().from(photos)).toHaveLength(1);
    expect((await getLooseContents(t.db, bin.id)).photo?.id).toBe(first.id);
  });

  it("clears a waiting suggestion when the photo is replaced, and keeps the list", async () => {
    const { bin } = await drawerWithBin();
    const first = await storePlacePhoto(t.db, {
      locationId: bin.id,
      bytes: await picture(),
    });
    await save(bin.id, ["Wallet"]);
    await t.db
      .update(looseContents)
      .set({
        suggested: ["Power bank"],
        suggestedNote: "blurred",
        suggestedPhotoId: first.id,
        suggestedAt: sql`now()` as unknown as Date,
      })
      .where(eq(looseContents.locationId, bin.id));
    await storePlacePhoto(t.db, { locationId: bin.id, bytes: await picture() });
    const after = await getLooseContents(t.db, bin.id);
    expect(after.suggestion).toBeNull();
    expect(after.lines).toEqual(["Wallet"]);
    const row = await rowOf(bin.id);
    expect(row?.suggested).toBeNull();
    expect(row?.suggestedNote).toBeNull();
    expect(row?.suggestedPhotoId).toBeNull();
  });

  it("leaves the files to the clean-up inside a caller's transaction", async () => {
    const { bin } = await drawerWithBin();
    const first = await storePlacePhoto(t.db, {
      locationId: bin.id,
      bytes: await picture(),
    });
    const [old] = await t.db
      .select()
      .from(photos)
      .where(eq(photos.id, first.id));
    const bytes = await picture();
    const second = await transaction(
      (tx) => storePlacePhoto(tx, { locationId: bin.id, bytes }),
      t.db,
    );
    expect(second.replacedPhotoId).toBe(first.id);
    expect(
      await t.db.select().from(photos).where(eq(photos.id, first.id)),
    ).toEqual([]);
    expect(await fileExists(old?.storageKey ?? "")).toBe(true);
  });
});

describe("a place's photo and the codes in it", () => {
  it("keeps no decoded text and answers none, though the picture holds a QR code", async () => {
    const { bin } = await drawerWithBin();
    const stored = await storePlacePhoto(t.db, {
      locationId: bin.id,
      bytes: await makeQrPng("LOOSE-QR-MADE-UP-TEXT"),
    });
    expect(stored.decoded).toEqual([]);
    const [row] = await t.db
      .select()
      .from(photos)
      .where(eq(photos.id, stored.id));
    expect(row?.decoded).toEqual([]);
    expect(JSON.stringify(stored)).not.toContain("LOOSE-QR-MADE-UP-TEXT");
  });

  it("still reads codes for a photo stored the usual way", async () => {
    const stored = await storePhoto(t.db, {
      bytes: await makeQrPng("LOOSE-QR-MADE-UP-TEXT"),
    });
    expect(stored.decoded.map((code) => code.text)).toEqual([
      "LOOSE-QR-MADE-UP-TEXT",
    ]);
  });
});

describe("setPlacePhoto and removePlacePhoto", () => {
  it("removes the photo, keeps the list and gives the old id", async () => {
    const { bin } = await drawerWithBin();
    const photo = await storePlacePhoto(t.db, {
      locationId: bin.id,
      bytes: await picture(),
    });
    const [row] = await t.db
      .select()
      .from(photos)
      .where(eq(photos.id, photo.id));
    await save(bin.id, ["Wallet"]);
    expect(await removePlacePhoto(t.db, bin.id)).toEqual({
      removedPhotoId: photo.id,
    });
    const after = await getLooseContents(t.db, bin.id);
    expect(after.photo).toBeNull();
    expect(after.lines).toEqual(["Wallet"]);
    expect(await t.db.select().from(photos)).toEqual([]);
    expect(await fileExists(row?.storageKey ?? "")).toBe(false);
  });

  it("answers null when there was none, and refuses unknown and archived places", async () => {
    const { bin } = await drawerWithBin();
    expect(await removePlacePhoto(t.db, bin.id)).toEqual({
      removedPhotoId: null,
    });
    await expect(
      removePlacePhoto(t.db, "00000000-0000-4000-8000-000000000000"),
    ).rejects.toThrow(NotFoundError);
    await archiveLocation(t.db, bin.id);
    const error = await refusal(removePlacePhoto(t.db, bin.id));
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.details).toEqual({ reason: "archived" });
  });

  it("sets a stored photo as the place's and refuses one that does not exist", async () => {
    const { bin } = await drawerWithBin();
    const stored = await storePhoto(t.db, {
      bytes: await picture(),
      kind: "location",
    });
    expect(await setPlacePhoto(t.db, bin.id, stored.id)).toEqual({
      replacedPhotoId: null,
    });
    expect((await getLooseContents(t.db, bin.id)).photo?.id).toBe(stored.id);
    expect(await setPlacePhoto(t.db, bin.id, stored.id)).toEqual({
      replacedPhotoId: null,
    });
    await expect(
      setPlacePhoto(t.db, bin.id, "00000000-0000-4000-8000-000000000000"),
    ).rejects.toThrow(NotFoundError);
  });
});

// --- Making a line an item ---------------------------------------------------------------

describe("promoteLooseLine", () => {
  it("makes the item with a stock row at the place and takes the line off in the same transaction", async () => {
    const { bin } = await drawerWithBin();
    await save(bin.id, ["Power bank", "USB sticks"]);
    const made = await promoteLooseLine(
      t.db,
      {
        kind: "part",
        name: "USB sticks",
        placement: { locationId: bin.id, quantity: 6 },
      },
      { locationId: bin.id, line: "usb sticks" },
      "user:test",
    );
    expect(made.name).toBe("USB sticks");
    expect(made.stock.map((s) => [s.locationId, s.quantity])).toEqual([
      [bin.id, 6],
    ]);
    expect((await getLooseContents(t.db, bin.id)).lines).toEqual([
      "Power bank",
    ]);
    const movements = await t.db.select().from(stockMovements);
    expect(movements.map((m) => [m.delta, m.reason])).toEqual([[6, "initial"]]);
  });

  it("makes a tool of 1 with an initial movement", async () => {
    const { bin } = await drawerWithBin();
    await save(bin.id, ["Card reader"]);
    const made = await promoteLooseLine(
      t.db,
      {
        kind: "tool",
        name: "Card reader",
        placement: { locationId: bin.id, quantity: 1 },
      },
      { locationId: bin.id, line: "Card reader" },
      "user:test",
    );
    expect(made.kind).toBe("tool");
    const movements = await t.db.select().from(stockMovements);
    expect(movements.map((m) => [m.delta, m.reason])).toEqual([[1, "initial"]]);
    expect((await getLooseContents(t.db, bin.id)).lines).toEqual([]);
  });

  it("still makes the item when the line is already gone", async () => {
    const { bin } = await drawerWithBin();
    await save(bin.id, ["Power bank"]);
    const made = await promoteLooseLine(
      t.db,
      {
        kind: "part",
        name: "Wallet",
        placement: { locationId: bin.id, quantity: 1 },
      },
      { locationId: bin.id, line: "Wallet" },
      "user:test",
    );
    expect(made.name).toBe("Wallet");
    const after = await getLooseContents(t.db, bin.id);
    expect(after.lines).toEqual(["Power bank"]);
    expect(after.rev).toBe(1);
  });

  it("leaves the line, and makes no item, when the item is refused", async () => {
    const { bin } = await drawerWithBin();
    await save(bin.id, ["Power bank"]);
    const error = await refusal(
      promoteLooseLine(
        t.db,
        { kind: "tool", name: "Power bank", labelQty: 5 },
        { locationId: bin.id, line: "Power bank" },
        "user:test",
      ),
    );
    expect(error).toBeInstanceOf(ValidationError);
    await expect(
      promoteLooseLine(
        t.db,
        { kind: "part", name: "" },
        { locationId: bin.id, line: "Power bank" },
        "user:test",
      ),
    ).rejects.toThrow(ValidationError);
    // A refusal of the place, after the item was written: it rolls back too.
    await archiveLocation(t.db, bin.id);
    await expect(
      promoteLooseLine(
        t.db,
        { kind: "part", name: "Power bank" },
        { locationId: bin.id, line: "Power bank" },
        "user:test",
      ),
    ).rejects.toThrow(ConflictError);
    expect(await t.db.select().from(items)).toEqual([]);
    expect((await getLooseContents(t.db, bin.id)).lines).toEqual([
      "Power bank",
    ]);
  });
});

describe("promoteLooseLine and a chosen picture", () => {
  const drawing = {
    type: "insert",
    thread: "M2",
    length: 3,
    outerDiameter: 4,
    material: "brass",
  };

  it("stores a chosen drawing on the new item", async () => {
    const { bin } = await drawerWithBin();
    await save(bin.id, ["Heat-set insert"]);
    const made = await promoteLooseLine(
      t.db,
      {
        kind: "part",
        name: "Heat-set insert",
        pictureChoice: { source: "drawing", drawing } as never,
        placement: { locationId: bin.id, quantity: 4 },
      },
      { locationId: bin.id, line: "Heat-set insert" },
      "user:test",
    );
    expect(made.pictureChoice).toEqual({ source: "drawing", drawing });
  });

  it("refuses a tool with a chosen picture and keeps the line", async () => {
    const { bin } = await drawerWithBin();
    await save(bin.id, ["Card reader"]);
    const error = await refusal(
      promoteLooseLine(
        t.db,
        {
          kind: "tool",
          name: "Card reader",
          pictureChoice: { source: "none" },
        },
        { locationId: bin.id, line: "Card reader" },
        "user:test",
      ),
    );
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.details).toEqual({ field: "pictureChoice" });
    expect((await getLooseContents(t.db, bin.id)).lines).toEqual([
      "Card reader",
    ]);
  });
});

// --- Never stock -------------------------------------------------------------------------

describe("loose contents are never stock", () => {
  it("writes no stock, movement or check line, whatever is done", async () => {
    const { drawer, bin } = await drawerWithBin();
    // A counted item lives in the same drawer and bin, so that a stock row or
    // a movement written for a place would change the counts below.
    const screws = await makeItem(t.db, { name: "Counted M3 screws" });
    await makeMovement(t.db, screws.id, bin.id, 5);
    await makeMovement(t.db, screws.id, drawer.id, 2);
    const before = await counts();
    expect(before.stock).toBeGreaterThan(0);
    expect(before.movements).toBeGreaterThan(0);
    const first = await storePlacePhoto(t.db, {
      locationId: bin.id,
      bytes: await picture(),
    });
    await save(bin.id, ["Power bank", "USB sticks", "SD cards"]);
    await save(drawer.id, ["Spare drawer liner"]);
    await removeLooseLine(t.db, bin.id, "SD cards");
    await t.db
      .insert(looseContents)
      .values({
        locationId: drawer.id,
        suggested: ["X"],
        suggestedPhotoId: first.id,
        suggestedAt: sql`now()`,
      })
      .onConflictDoUpdate({
        target: looseContents.locationId,
        set: {
          suggested: ["X"],
          suggestedPhotoId: first.id,
          suggestedAt: sql`now()`,
        },
      });
    await dismissSuggestion(t.db, drawer.id);
    await storePlacePhoto(t.db, { locationId: bin.id, bytes: await picture() });
    await searchLooseContents(t.db, { query: "power bank" });
    await getLooseFor(t.db, [bin.id, drawer.id]);
    await removePlacePhoto(t.db, bin.id);
    expect(await counts()).toEqual(before);
  });

  it("gives a check of a drawer whose bins hold only loose contents no line", async () => {
    const { drawer, bin } = await drawerWithBin();
    const bin5 = await makeLocation(t.db, {
      name: "Bin 5",
      kind: "box",
      parentId: drawer.id,
    });
    await save(bin.id, ["Power bank"]);
    await save(bin5.id, ["Wallet"]);
    await storePlacePhoto(t.db, {
      locationId: bin5.id,
      bytes: await picture(),
    });
    const started = await startCheck(
      t.db,
      { scopeLocationId: drawer.id },
      "user:test",
    );
    expect(started.lineCount).toBe(0);
    expect(await t.db.select().from(stockCheckLines)).toEqual([]);
  });

  it("adds only the new item's own row when a line is promoted", async () => {
    const { bin } = await drawerWithBin();
    await save(bin.id, ["Wallet"]);
    const before = await counts();
    await promoteLooseLine(
      t.db,
      {
        kind: "part",
        name: "Wallet",
        placement: { locationId: bin.id, quantity: 2 },
      },
      { locationId: bin.id, line: "Wallet" },
      "user:test",
    );
    expect(await counts()).toEqual({
      stock: before.stock + 1,
      movements: before.movements + 1,
      checkLines: before.checkLines,
    });
    expect((await t.db.select().from(stock))[0]?.qty).toBe(2);
  });
});
