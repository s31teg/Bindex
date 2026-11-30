import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { setupTestDb } from "../../../test/helpers/db";
import { makeLocation } from "../../../test/helpers/factories";
import { pgErrorInfo } from "../errors";
import { locations, looseContents, photos } from "./schema";

const t = setupTestDb();

async function expectConstraint(
  promise: PromiseLike<unknown>,
  constraint: string,
) {
  let error: unknown;
  try {
    await promise;
  } catch (caught) {
    error = caught;
  }
  expect(error, `expected ${constraint} to reject the statement`).toBeDefined();
  expect(pgErrorInfo(error)?.constraint).toBe(constraint);
}

const lines = (n: number) => Array.from({ length: n }, (_, i) => `Thing ${i}`);

async function makePhoto(name: string) {
  const [row] = await t.db
    .insert(photos)
    .values({
      sha256: `loose-schema-${name}`,
      storageKey: `x/${name}/full.jpg`,
      thumbKey: `x/${name}/thumb.webp`,
      mime: "image/jpeg",
      width: 10,
      height: 10,
      bytes: 1,
      kind: "location",
    })
    .returning();
  if (!row) throw new Error("no photo");
  return row;
}

describe("loose_contents", () => {
  it("starts with an empty list, revision 0 and no suggestion", async () => {
    const place = await makeLocation(t.db, { kind: "drawer" });
    const [row] = await t.db
      .insert(looseContents)
      .values({ locationId: place.id })
      .returning();
    expect(row?.lines).toEqual([]);
    expect(row?.rev).toBe(0);
    expect(row?.suggested).toBeNull();
    expect(row?.suggestedNote).toBeNull();
    expect(row?.readingStartedAt).toBeNull();
  });

  it("holds 50 lines and refuses 51", async () => {
    const place = await makeLocation(t.db, { kind: "drawer" });
    await t.db
      .insert(looseContents)
      .values({ locationId: place.id, lines: lines(50) });
    await expectConstraint(
      t.db
        .update(looseContents)
        .set({ lines: lines(51) })
        .where(eq(looseContents.locationId, place.id)),
      "loose_contents_lines_count",
    );
  });

  it("holds 25 suggested names and refuses 26", async () => {
    const place = await makeLocation(t.db, { kind: "drawer" });
    await t.db
      .insert(looseContents)
      .values({ locationId: place.id, suggested: lines(25) });
    await expectConstraint(
      t.db
        .update(looseContents)
        .set({ suggested: lines(26) })
        .where(eq(looseContents.locationId, place.id)),
      "loose_contents_suggested_count",
    );
  });

  it("accepts the three notes and refuses another", async () => {
    const place = await makeLocation(t.db, { kind: "drawer" });
    await t.db.insert(looseContents).values({ locationId: place.id });
    for (const note of ["too_dark", "blurred", "nothing_seen"] as const) {
      await t.db
        .update(looseContents)
        .set({ suggestedNote: note })
        .where(eq(looseContents.locationId, place.id));
    }
    await expectConstraint(
      t.db
        .update(looseContents)
        .set({ suggestedNote: "sunny" as "blurred" })
        .where(eq(looseContents.locationId, place.id)),
      "loose_contents_suggested_note_check",
    );
  });

  it("refuses a negative revision", async () => {
    const place = await makeLocation(t.db, { kind: "drawer" });
    await expectConstraint(
      t.db.insert(looseContents).values({ locationId: place.id, rev: -1 }),
      "loose_contents_rev_non_negative",
    );
  });

  it("is one row per place", async () => {
    const place = await makeLocation(t.db, { kind: "drawer" });
    await t.db.insert(looseContents).values({ locationId: place.id });
    await expectConstraint(
      t.db.insert(looseContents).values({ locationId: place.id }),
      "loose_contents_pkey",
    );
  });

  it("goes with its place", async () => {
    const place = await makeLocation(t.db, { kind: "drawer" });
    await t.db
      .insert(looseContents)
      .values({ locationId: place.id, lines: ["Power bank"] });
    await t.db.delete(locations).where(eq(locations.id, place.id));
    const rows = await t.db
      .select()
      .from(looseContents)
      .where(eq(looseContents.locationId, place.id));
    expect(rows).toEqual([]);
  });

  it("forgets the photo a suggestion was read from when that photo is deleted", async () => {
    const place = await makeLocation(t.db, { kind: "drawer" });
    const photo = await makePhoto("a");
    await t.db.insert(looseContents).values({
      locationId: place.id,
      suggested: ["Power bank"],
      suggestedPhotoId: photo.id,
    });
    await t.db.delete(photos).where(eq(photos.id, photo.id));
    const [row] = await t.db
      .select()
      .from(looseContents)
      .where(eq(looseContents.locationId, place.id));
    expect(row?.suggestedPhotoId).toBeNull();
    expect(row?.suggested).toEqual(["Power bank"]);
  });
});
