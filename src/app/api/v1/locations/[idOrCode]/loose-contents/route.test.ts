import { rm } from "node:fs/promises";
import { eq, sql } from "drizzle-orm";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { locations, looseContents } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { resetEnvCache } from "@/server/env";
import { createApiFixtures } from "@/server/http/test-harness";
import { createLocation } from "@/server/services/locations";
import { storePlacePhoto } from "@/server/services/loose-contents";
import { makeMediaDir, makePlainPhoto } from "@/server/services/media.fixtures";
import { resetData, setupTestDb } from "../../../../../../../test/helpers/db";
import {
  makeLocation,
  makeUser,
} from "../../../../../../../test/helpers/factories";
import * as loose from "./route";

vi.mock("next/server", () => ({ connection: async () => {} }));
const holder = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@/server/db/client", () => ({ getDb: () => holder.db }));

const t = setupTestDb();
let api: Awaited<ReturnType<typeof createApiFixtures>>;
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
  holder.db = t.db as Database;
  api = await createApiFixtures(t.db, (await makeUser(t.db)).id);
});

const get = (idOrCode: string, as: "read" | "none" = "read") =>
  api.call(loose.GET, {
    path: `/locations/${idOrCode}/loose-contents`,
    params: { idOrCode },
    as,
  });

const put = (idOrCode: string, body: unknown, as: "write" | "read" = "write") =>
  api.call(loose.PUT, {
    method: "PUT",
    path: `/locations/${idOrCode}/loose-contents`,
    params: { idOrCode },
    body,
    as,
  });

async function bin() {
  return createLocation(t.db, { name: "Bin 4", kind: "box" });
}

describe("GET /locations/{idOrCode}/loose-contents", () => {
  it("answers an empty list at rev 0 for a place with nothing", async () => {
    const place = await bin();
    const answer = await get(place.id);
    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({
      locationId: place.id,
      lines: [],
      rev: 0,
      linesUpdatedAt: null,
      photo: null,
      suggestion: null,
      reading: null,
      editable: true,
    });
  });

  it("shows the photo, the list and a waiting suggestion, by id or code", async () => {
    const place = await bin();
    const stored = await storePlacePhoto(t.db, {
      locationId: place.id,
      bytes: await makePlainPhoto(320, 240),
    });
    await put(place.id, { lines: ["Power bank", "USB sticks"], rev: 0 });
    await t.db
      .update(looseContents)
      .set({
        suggested: ["Card reader"],
        suggestedNote: "blurred",
        suggestedPhotoId: stored.id,
        suggestedAt: sql`now()`,
      })
      .where(eq(looseContents.locationId, place.id));
    const answer = await get(place.code as string);
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({
      lines: ["Power bank", "USB sticks"],
      rev: 1,
      photo: {
        id: stored.id,
        url: `/media/${stored.id}/full.jpg`,
        thumbUrl: `/media/${stored.id}/thumb.webp`,
      },
      suggestion: {
        names: ["Card reader"],
        note: "blurred",
        photoId: stored.id,
      },
      reading: null,
      editable: true,
    });
    expect(answer.body.linesUpdatedAt).toMatch(/^\d{4}-\d\d-\d\dT.*Z$/);
    expect(answer.body.photo.width).toBeGreaterThan(0);
  });

  it("is editable: false for a compartment, 404 for an unknown place, 401 without credentials", async () => {
    const box = await makeLocation(t.db, {
      name: "Box 01",
      kind: "box",
      gridRows: 1,
      gridCols: 1,
    });
    const cell = await makeLocation(t.db, {
      name: "A1",
      kind: "compartment",
      parentId: box.id,
      rowIdx: 0,
      colIdx: 0,
    });
    expect((await get(cell.id)).body.editable).toBe(false);
    expect((await get("ZZZZZZ")).status).toBe(404);
    expect((await get(cell.id, "none")).status).toBe(401);
  });
});

describe("PUT /locations/{idOrCode}/loose-contents", () => {
  it("saves a cleaned list and answers the contents with the next rev", async () => {
    const place = await bin();
    const answer = await put(place.id, {
      lines: ["  Power   bank ", "power bank", "", "USB sticks"],
      rev: 0,
    });
    expect(answer.status).toBe(200);
    expect(answer.body.lines).toEqual(["Power bank", "USB sticks"]);
    expect(answer.body.rev).toBe(1);
    const emptied = await put(place.code as string, { lines: [], rev: 1 });
    expect(emptied.body).toMatchObject({ lines: [], rev: 2 });
  });

  it("is strict: unknown fields, a missing rev, a negative or fractional rev, a bad reviewed", async () => {
    const place = await bin();
    for (const body of [
      { lines: [], rev: 0, extra: 1 },
      { lines: [] },
      { rev: 0 },
      { lines: [], rev: -1 },
      { lines: [], rev: 0.5 },
      { lines: [], rev: 0, reviewed: "yesterday" },
      { lines: ["ok", 3], rev: 0 },
      { lines: "Power bank", rev: 0 },
    ]) {
      const answer = await put(place.id, body);
      expect(answer.status, JSON.stringify(body)).toBe(400);
    }
  });

  it("keeps to its limits: 50 lines, 200 characters before cleaning, 80 after", async () => {
    const place = await bin();
    const fifty = Array.from({ length: 50 }, (_, n) => `Thing ${n}`);
    expect((await put(place.id, { lines: fifty, rev: 0 })).status).toBe(200);
    const tooMany = await put(place.id, {
      lines: [...fifty, "One more"],
      rev: 1,
    });
    expect(tooMany.status).toBe(400);
    const tooLong = await put(place.id, { lines: ["x".repeat(201)], rev: 1 });
    expect(tooLong.status).toBe(400);
    const longLine = await put(place.id, { lines: ["x".repeat(81)], rev: 1 });
    expect(longLine.status).toBe(400);
    expect(longLine.body.error.message).toBe(
      `A line can be at most 80 characters: “${"x".repeat(20)}…”.`,
    );
    // The body holds at most 50 items, and cleaning can leave fewer lines.
    const withBlanks = await put(place.id, {
      lines: [...fifty.slice(0, 48), "", "thing 1"],
      rev: 1,
    });
    expect(withBlanks.status).toBe(200);
    expect(withBlanks.body.lines).toHaveLength(48);
  });

  it("answers 409 with the current rev and lines when the list changed on another device", async () => {
    const place = await bin();
    await put(place.id, { lines: ["Power bank"], rev: 0 });
    const stale = await put(place.id, { lines: ["Mine"], rev: 0 });
    expect(stale.status).toBe(409);
    expect(stale.body.error.message).toBe(
      "This list was changed on another device a moment ago. Save again to replace it with yours, or Cancel to see the other one.",
    );
    expect(stale.body.error.details).toEqual({
      reason: "loose-changed",
      rev: 1,
      lines: ["Power bank"],
    });
    expect((await get(place.id)).body.lines).toEqual(["Power bank"]);
  });

  it("clears the suggestion that `reviewed` names, and only that one", async () => {
    const place = await bin();
    const stored = await storePlacePhoto(t.db, {
      locationId: place.id,
      bytes: await makePlainPhoto(320, 240),
    });
    await put(place.id, { lines: [], rev: 0 });
    await t.db
      .update(looseContents)
      .set({
        suggested: ["Card reader"],
        suggestedPhotoId: stored.id,
        suggestedAt: sql`now()`,
      })
      .where(eq(looseContents.locationId, place.id));
    const at = (await get(place.id)).body.suggestion.at as string;
    const other = await put(place.id, {
      lines: ["Card reader"],
      rev: 1,
      reviewed: "2020-01-01T00:00:00.000Z",
    });
    expect(other.body.suggestion).not.toBeNull();
    const matching = await put(place.id, {
      lines: ["Card reader"],
      rev: 2,
      reviewed: at,
    });
    expect(matching.status).toBe(200);
    expect(matching.body.suggestion).toBeNull();
    expect(matching.body.lines).toEqual(["Card reader"]);
  });

  it("refuses a compartment (400) and an archived place (409), and a read token (403)", async () => {
    const box = await makeLocation(t.db, {
      name: "Box 01",
      kind: "box",
      gridRows: 1,
      gridCols: 1,
    });
    const cell = await makeLocation(t.db, {
      name: "A1",
      kind: "compartment",
      parentId: box.id,
      rowIdx: 0,
      colIdx: 0,
    });
    const compartment = await put(cell.id, { lines: ["x"], rev: 0 });
    expect(compartment.status).toBe(400);
    expect(compartment.body.error.message).toBe(
      "A compartment has no list of its own. Give its box one.",
    );
    const place = await bin();
    expect((await put(place.id, { lines: ["x"], rev: 0 }, "read")).status).toBe(
      403,
    );
    await t.db
      .update(locations)
      .set({ archivedAt: new Date() })
      .where(eq(locations.id, place.id));
    const archived = await put(place.id, { lines: ["x"], rev: 0 });
    expect(archived.status).toBe(409);
    expect(archived.body.error.message).toBe(
      "Unarchive Bin 4 to change its photo or list.",
    );
    expect(archived.body.error.details).toEqual({ reason: "archived" });
  });
});
