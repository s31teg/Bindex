import { rm } from "node:fs/promises";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { resetEnvCache } from "@/server/env";
import { archiveLocation } from "@/server/services/locations";
import { saveLooseLines } from "@/server/services/loose-contents";
import { makeMediaDir } from "@/server/services/media.fixtures";
import { resetData, setupTestDb } from "../../../../test/helpers/db";
import { makeLocation } from "../../../../test/helpers/factories";
import { loadLoose, loadLooseForDrawer } from "./_data";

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

describe("the card's data for a place that cannot be changed", () => {
  async function crateWithBag() {
    const crate = await makeLocation(t.db, { name: "Crate", kind: "box" });
    const bag = await makeLocation(t.db, {
      name: "Cable bag",
      kind: "box",
      parentId: crate.id,
    });
    await saveLooseLines(t.db, bag.id, { lines: ["Cables"], rev: 0 });
    return { crate, bag };
  }

  it("names the archived place above it, so the card says to unarchive that one", async () => {
    const { crate, bag } = await crateWithBag();
    await archiveLocation(t.db, crate.id);
    const inside = await loadLoose(t.db, bag.id);
    expect(inside.contents.editable).toBe(false);
    expect(inside.contents.archivedName).toBe("Crate");
    const itself = await loadLoose(t.db, crate.id);
    expect(itself.contents.archivedName).toBe("Crate");
  });

  it("names nothing for a place that can be changed", async () => {
    const { bag } = await crateWithBag();
    const live = await loadLoose(t.db, bag.id);
    expect(live.contents.editable).toBe(true);
    expect(live.contents.archivedName).toBeNull();
  });

  it("gives a drawer's bins the archived drawer's name", async () => {
    const drawer = await makeLocation(t.db, {
      name: "Drawer 2",
      kind: "drawer",
      gridRows: 6,
      gridCols: 9,
    });
    const held = await makeLocation(t.db, {
      name: "Bin 4",
      kind: "box",
      parentId: drawer.id,
    });
    const bare = await makeLocation(t.db, {
      name: "Bin 5",
      kind: "box",
      parentId: drawer.id,
    });
    await saveLooseLines(t.db, held.id, { lines: ["Power bank"], rev: 0 });
    await archiveLocation(t.db, drawer.id);
    const loaded = await loadLooseForDrawer(t.db, drawer.id, [
      held.id,
      bare.id,
    ]);
    expect(loaded.drawer.archivedName).toBe("Drawer 2");
    expect(loaded.bins[held.id]?.archivedName).toBe("Drawer 2");
    expect(loaded.bins[bare.id]?.archivedName).toBe("Drawer 2");
  });
});
