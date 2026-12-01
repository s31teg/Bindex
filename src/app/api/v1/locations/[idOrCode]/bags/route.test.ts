import { beforeEach, describe, expect, it, vi } from "vitest";
import { locations } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { createApiFixtures } from "@/server/http/test-harness";
import { archiveLocation, createLocation } from "@/server/services/locations";
import { resetData, setupTestDb } from "../../../../../../../test/helpers/db";
import { makeUser } from "../../../../../../../test/helpers/factories";
import * as bags from "./route";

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
  api.call(bags.POST, {
    method: "POST",
    path: `/locations/${idOrCode}/bags`,
    params: { idOrCode },
    body,
    as,
  });

const box = (name = "Box 07") =>
  createLocation(t.db, { kind: "storage_box", name });

describe("POST /locations/{idOrCode}/bags", () => {
  it("adds the bags of the sample, by id, and answers 201 with the box, the bags and the undo", async () => {
    const place = await box();
    const answer = await post(place.id, {
      bags: [{ description: "USB cables" }, { description: "Chargers" }, {}],
    });
    expect(answer.status, JSON.stringify(answer.body)).toBe(201);
    expect(answer.body.box).toEqual({
      id: place.id,
      code: place.code,
      name: "Box 07",
    });
    expect(answer.body.bags).toHaveLength(3);
    expect(answer.body.bags.map((b: { name: string }) => b.name)).toEqual([
      "Bag 1",
      "Bag 2",
      "Bag 3",
    ]);
    expect(answer.body.bags[0]).toMatchObject({
      kind: "bag",
      parentId: place.id,
      notes: "USB cables",
      sort: 0,
      code: expect.stringMatching(/^[0-9A-Z]{6}$/),
    });
    expect(answer.body.bags[2].notes).toBeNull();
    expect(answer.body.undo).toEqual({
      bagIds: answer.body.bags.map((b: { id: string }) => b.id),
    });
  });

  it("finds the box by its code and numbers on from what is there, typed names included", async () => {
    const place = await box();
    await post(place.code as string, { bags: [{}, {}, {}] });
    const answer = await post(place.code as string, {
      bags: [{ name: "Bag 9" }, {}, { name: "Spare" }, {}],
    });
    expect(answer.status).toBe(201);
    expect(answer.body.bags.map((b: { name: string }) => b.name)).toEqual([
      "Bag 9",
      "Bag 10",
      "Spare",
      "Bag 11",
    ]);
  });

  it("is strict: an unknown key at any depth, a missing or empty bags, 31 bags, a wrong type", async () => {
    const place = await box();
    for (const body of [
      { bags: [{}], extra: 1 },
      { bags: [{ colour: "red" }] },
      {},
      { bags: [] },
      { bags: Array.from({ length: 31 }, () => ({})) },
      { bags: "Bag 1" },
      { bags: [{ name: 3 }] },
      { bags: [{ description: 3 }] },
      { bags: [null] },
    ]) {
      const answer = await post(place.id, body);
      expect(answer.status, JSON.stringify(body)).toBe(400);
    }
    const thirty = await post(place.id, {
      bags: Array.from({ length: 30 }, () => ({})),
    });
    expect(thirty.status).toBe(201);
    expect(thirty.body.bags).toHaveLength(30);
  });

  it("says the count in its issue", async () => {
    const place = await box();
    for (const list of [[], Array.from({ length: 31 }, () => ({}))]) {
      const answer = await post(place.id, { bags: list });
      expect(answer.status).toBe(400);
      expect(answer.body.error.details.issues).toEqual([
        { path: "bags", message: "Add 1 to 30 bags at a time." },
      ]);
    }
  });

  it("answers 400 for a place that is not a storage box and for a description over 60 characters", async () => {
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    const notBox = await post(shelf.id, { bags: [{}] });
    expect(notBox.status).toBe(400);
    expect(notBox.body.error.message).toBe(
      'Bags are added to a storage box; "Shelf A" is not one.',
    );
    const place = await box();
    const long = await post(place.id, {
      bags: [{ description: "x".repeat(61) }],
    });
    expect(long.status).toBe(400);
    expect(long.body.error.message).toBe(
      "A description can be at most 60 characters.",
    );
    expect(long.body.error.details).toMatchObject({
      field: "bags.0.description",
    });
    expect(await t.db.select().from(locations)).toHaveLength(2);
  });

  it("answers 404 for an unknown box, 409 for an archived box and for a taken name", async () => {
    expect((await post("ZZZZZZ", { bags: [{}] })).status).toBe(404);
    const place = await box();
    const taken = await post(place.id, { bags: [{}, { name: "bag 1" }] });
    expect(taken.status).toBe(409);
    expect(taken.body.error.message).toMatch(
      /There is already a place called "bag 1" here/,
    );
    expect(await t.db.select().from(locations)).toHaveLength(1);
    await archiveLocation(t.db, place.id);
    const archived = await post(place.id, { bags: [{}] });
    expect(archived.status).toBe(409);
    expect(archived.body.error.message).toBe(
      '"Box 07" is archived; unarchive it before putting anything in it',
    );
  });

  it("is 401 without credentials and 403 with a read token", async () => {
    const place = await box();
    expect((await post(place.id, { bags: [{}] }, "none")).status).toBe(401);
    expect((await post(place.id, { bags: [{}] }, "read")).status).toBe(403);
  });
});
