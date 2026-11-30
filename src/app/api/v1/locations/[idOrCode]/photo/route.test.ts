import { rm, stat } from "node:fs/promises";
import { eq } from "drizzle-orm";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { locations, photos } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { resetEnvCache } from "@/server/env";
import { createApiFixtures } from "@/server/http/test-harness";
import { createLocation } from "@/server/services/locations";
import { storePlacePhoto } from "@/server/services/loose-contents";
import { resolveMediaPath } from "@/server/services/media";
import { makeMediaDir, makePlainPhoto } from "@/server/services/media.fixtures";
import { resetData, setupTestDb } from "../../../../../../../test/helpers/db";
import {
  makeLocation,
  makeUser,
} from "../../../../../../../test/helpers/factories";
import * as photo from "./route";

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

const remove = (idOrCode: string, as: "write" | "read" | "none" = "write") =>
  api.call(photo.DELETE, {
    method: "DELETE",
    path: `/locations/${idOrCode}/photo`,
    params: { idOrCode },
    as,
  });

describe("DELETE /locations/{idOrCode}/photo", () => {
  it("removes the photo, row and files, and answers its id", async () => {
    const bin = await makeLocation(t.db, { name: "Bin 4", kind: "box" });
    const stored = await storePlacePhoto(t.db, {
      locationId: bin.id,
      bytes: await makePlainPhoto(320, 240),
    });
    const [row] = await t.db.select().from(photos);
    const answer = await remove(bin.id);
    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({ removedPhotoId: stored.id });
    expect(await t.db.select().from(photos)).toHaveLength(0);
    await expect(
      stat(resolveMediaPath(mediaDir, row?.storageKey ?? "")),
    ).rejects.toThrow();
    const [place] = await t.db
      .select()
      .from(locations)
      .where(eq(locations.id, bin.id));
    expect(place?.photoId).toBeNull();
  });

  it("finds the place by its short code, and answers null when it had no photo", async () => {
    const bin = await createLocation(t.db, { name: "Bin 4", kind: "box" });
    const answer = await remove(bin.code as string);
    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({ removedPhotoId: null });
  });

  it("is 404 for an unknown place and refused to a read token", async () => {
    expect((await remove("ZZZZZZ")).status).toBe(404);
    const bin = await makeLocation(t.db, { name: "Bin 4", kind: "box" });
    const stored = await storePlacePhoto(t.db, {
      locationId: bin.id,
      bytes: await makePlainPhoto(320, 240),
    });
    const refused = await remove(bin.id, "read");
    expect(refused.status).toBe(403);
    expect(refused.body.error.details).toEqual({ requiredScope: "write" });
    expect((await remove(bin.id, "none")).status).toBe(401);
    const [place] = await t.db
      .select()
      .from(locations)
      .where(eq(locations.id, bin.id));
    expect(place?.photoId).toBe(stored.id);
  });

  it("answers 409 for an archived place and keeps the photo", async () => {
    const bin = await makeLocation(t.db, { name: "Bin 4", kind: "box" });
    await storePlacePhoto(t.db, {
      locationId: bin.id,
      bytes: await makePlainPhoto(320, 240),
    });
    await t.db
      .update(locations)
      .set({ archivedAt: new Date() })
      .where(eq(locations.id, bin.id));
    const answer = await remove(bin.id);
    expect(answer.status).toBe(409);
    expect(answer.body.error.message).toBe(
      "Unarchive Bin 4 to change its photo or list.",
    );
    expect(await t.db.select().from(photos)).toHaveLength(1);
  });
});
