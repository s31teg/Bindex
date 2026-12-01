import { beforeEach, describe, expect, it, vi } from "vitest";
import { labelPrintJobs, locations } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { createApiFixtures } from "@/server/http/test-harness";
import { addBags } from "@/server/services/bags";
import { createLocation } from "@/server/services/locations";
import {
  resetData,
  setupTestDb,
} from "../../../../../../../../test/helpers/db";
import { makeUser } from "../../../../../../../../test/helpers/factories";
import * as undo from "./route";

vi.mock("next/server", () => ({ connection: async () => {} }));
const holder = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@/server/db/client", () => ({ getDb: () => holder.db }));

const t = setupTestDb();
let api: Awaited<ReturnType<typeof createApiFixtures>>;

beforeEach(async () => {
  await resetData(t.db);
  holder.db = t.db as Database;
  api = await createApiFixtures(t.db, (await makeUser(t.db)).id);
});

const post = (
  idOrCode: string,
  body: unknown,
  as: "write" | "read" | "none" = "write",
) =>
  api.call(undo.POST, {
    method: "POST",
    path: `/locations/${idOrCode}/bags/undo`,
    params: { idOrCode },
    body,
    as,
  });

async function made(count = 3) {
  const box = await createLocation(t.db, {
    kind: "storage_box",
    name: "Box 07",
  });
  const answer = await addBags(
    t.db,
    box.id,
    Array.from({ length: count }, () => ({})),
  );
  return { box, ids: answer.undo.bagIds };
}

describe("POST /locations/{idOrCode}/bags/undo", () => {
  it("removes the bags and answers the count, by id and by code", async () => {
    const { box, ids } = await made(3);
    const answer = await post(box.id, { bagIds: ids.slice(0, 2) });
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    expect(answer.body).toEqual({ removed: 2 });
    const byCode = await post(box.code as string, { bagIds: ids });
    expect(byCode.body).toEqual({ removed: 1 });
    expect(await t.db.select().from(locations)).toHaveLength(1);
  });

  it("skips an id that no longer exists", async () => {
    const { box, ids } = await made(1);
    const answer = await post(box.id, {
      bagIds: [...ids, "00000000-0000-4000-8000-000000000000"],
    });
    expect(answer.body).toEqual({ removed: 1 });
  });

  it("is strict: unknown keys, no ids, 31 ids, an id that is not a uuid", async () => {
    const { box, ids } = await made(1);
    for (const body of [
      { bagIds: ids, extra: 1 },
      {},
      { bagIds: [] },
      { bagIds: Array.from({ length: 31 }, () => ids[0]) },
      { bagIds: ["Bag 1"] },
      { bagIds: ids[0] },
    ]) {
      expect((await post(box.id, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(await t.db.select().from(locations)).toHaveLength(2);
  });

  it("says the count in its issue, and a place that is not a bag in a 400", async () => {
    const { box, ids } = await made(1);
    const tooMany = await post(box.id, {
      bagIds: Array.from({ length: 31 }, () => ids[0]),
    });
    expect(tooMany.body.error.details.issues).toEqual([
      { path: "bagIds", message: "Undo at most 30 bags at a time." },
    ]);
    const none = await post(box.id, { bagIds: [] });
    expect(none.body.error.details.issues).toEqual([
      { path: "bagIds", message: "Undo 1 to 30 bags at a time." },
    ]);
    const tray = await createLocation(t.db, {
      kind: "other",
      name: "Tray",
      parentId: box.id,
    });
    const notBag = await post(box.id, { bagIds: [tray.id] });
    expect(notBag.status).toBe(400);
    expect(notBag.body.error.message).toBe(
      '"Tray" is not a bag; only bags that Add bags made can be undone.',
    );
  });

  it("answers 409 with the sentence and details.reason, and removes nothing", async () => {
    const { box, ids } = await made(3);
    await t.db.insert(labelPrintJobs).values({
      template: "place",
      locationId: ids[1],
      status: "sent",
    });
    const answer = await post(box.id, { bagIds: ids });
    expect(answer.status).toBe(409);
    expect(answer.body.error.message).toBe(
      "Not undone: Bag 2 has a label now. Remove the bags you do not want from their own pages.",
    );
    expect(answer.body.error.details).toEqual({
      locationId: ids[1],
      reason: "has-label",
    });
    expect(await t.db.select().from(locations)).toHaveLength(4);
  });

  it("answers 404 for an unknown box, 401 without credentials, 403 with a read token", async () => {
    const { box, ids } = await made(1);
    expect((await post("ZZZZZZ", { bagIds: ids })).status).toBe(404);
    expect((await post(box.id, { bagIds: ids }, "none")).status).toBe(401);
    expect((await post(box.id, { bagIds: ids }, "read")).status).toBe(403);
  });
});
