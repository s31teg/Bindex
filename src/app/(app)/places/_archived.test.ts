import { beforeEach, describe, expect, it } from "vitest";
import {
  archiveLocation,
  createLocation,
  getLocation,
} from "@/server/services/locations";
import { resetData, setupTestDb } from "../../../../test/helpers/db";
import { archivedPlaceOf } from "./_archived";

const t = setupTestDb();

beforeEach(async () => {
  await resetData(t.db);
});

const detail = async (id: string) => {
  const found = await getLocation(t.db, id);
  if (!found) throw new Error("no place");
  return found;
};

describe("the archived place a page answers to (design-spec amendment 50, D24a)", () => {
  it("is nothing on a place that is not archived and has no archived place above it", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Garage" });
    expect(await archivedPlaceOf(t.db, await detail(room.id), null)).toBeNull();
  });

  it("is the place itself, with its own Unarchive, on an archived place's own page", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Garage" });
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Wall rack",
      parentId: room.id,
    });
    await archiveLocation(t.db, shelf.id);
    const answer = await archivedPlaceOf(
      t.db,
      await detail(shelf.id),
      "Wall rack",
    );
    expect(answer).toEqual({
      name: "Wall rack",
      own: true,
      code: shelf.code ?? shelf.id,
    });
  });

  it("is the nearest archived place above, with its code, on a place inside it", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Garage" });
    const crate = await createLocation(t.db, {
      kind: "cabinet",
      name: "Crate",
      parentId: room.id,
    });
    // A place of the same name that is not archived stands between: the answer is the archived one.
    const twin = await createLocation(t.db, {
      kind: "shelf",
      name: "Crate",
      parentId: crate.id,
    });
    const drawer = await createLocation(t.db, {
      kind: "drawer",
      name: "Drawer 2",
      parentId: twin.id,
    });
    await archiveLocation(t.db, crate.id);
    const answer = await archivedPlaceOf(
      t.db,
      await detail(drawer.id),
      "Crate",
    );
    expect(answer).toEqual({
      name: "Crate",
      own: false,
      code: crate.code ?? crate.id,
    });
    expect(answer?.code).not.toBe(twin.code ?? twin.id);
  });
});
