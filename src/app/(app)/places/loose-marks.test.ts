import { rm } from "node:fs/promises";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { looseContents } from "@/server/db/schema";
import { resetEnvCache } from "@/server/env";
import { archiveLocation, getTree } from "@/server/services/locations";
import {
  saveLooseLines,
  storePlacePhoto,
} from "@/server/services/loose-contents";
import { makeMediaDir, makePlainPhoto } from "@/server/services/media.fixtures";
import { resetData, setupTestDb } from "../../../../test/helpers/db";
import { makeLocation } from "../../../../test/helpers/factories";
import { looseMarksFor } from "./_data";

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

describe("looseMarksFor", () => {
  async function workshop() {
    const room = await makeLocation(t.db, { name: "Garage", kind: "room" });
    const drawer = await makeLocation(t.db, {
      name: "Drawer 2",
      kind: "drawer",
      parentId: room.id,
      gridRows: 12,
      gridCols: 18,
    });
    const bin4 = await makeLocation(t.db, {
      name: "Bin 4",
      kind: "box",
      parentId: drawer.id,
    });
    const bin5 = await makeLocation(t.db, {
      name: "Bin 5",
      kind: "box",
      parentId: drawer.id,
    });
    const shelf = await makeLocation(t.db, {
      name: "Shelf",
      kind: "shelf",
      parentId: room.id,
    });
    return { room, drawer, bin4, bin5, shelf };
  }

  it("is empty when nothing holds loose contents", async () => {
    await workshop();
    const marks = await looseMarksFor(t.db, await getTree(t.db));
    expect(marks.holders.size).toBe(0);
    expect(marks.lists.size).toBe(0);
  });

  it("marks a place with a list and every place above it, and keeps the list", async () => {
    const { room, drawer, bin4, bin5, shelf } = await workshop();
    await saveLooseLines(t.db, bin4.id, {
      lines: ["Power bank", "USB sticks"],
      rev: 0,
    });
    const marks = await looseMarksFor(t.db, await getTree(t.db));
    expect([...marks.holders].sort()).toEqual(
      [room.id, drawer.id, bin4.id].sort(),
    );
    expect(marks.holders.has(bin5.id)).toBe(false);
    expect(marks.holders.has(shelf.id)).toBe(false);
    expect(marks.lists.get(bin4.id)).toEqual(["Power bank", "USB sticks"]);
  });

  it("counts a photo with no list, but not a reading's claim alone", async () => {
    const { drawer, bin4, bin5 } = await workshop();
    await storePlacePhoto(t.db, {
      locationId: bin4.id,
      bytes: await makePlainPhoto(333, 250),
    });
    await t.db.insert(looseContents).values({
      locationId: bin5.id,
      readingStartedAt: sql`now()` as unknown as Date,
    });
    const marks = await looseMarksFor(t.db, await getTree(t.db));
    expect(marks.holders.has(bin4.id)).toBe(true);
    expect(marks.holders.has(drawer.id)).toBe(true);
    expect(marks.holders.has(bin5.id)).toBe(false);
    expect(marks.lists.size).toBe(0);
  });

  it("leaves an archived place out, as the tree does", async () => {
    const { shelf } = await workshop();
    await saveLooseLines(t.db, shelf.id, { lines: ["Cables"], rev: 0 });
    await archiveLocation(t.db, shelf.id);
    const marks = await looseMarksFor(t.db, await getTree(t.db));
    expect(marks.holders.has(shelf.id)).toBe(false);
  });
});
