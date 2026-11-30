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
import { looseContents } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { resetEnvCache } from "@/server/env";
import { createApiFixtures } from "@/server/http/test-harness";
import { createLocation } from "@/server/services/locations";
import {
  getLooseContents,
  saveLooseLines,
  storePlacePhoto,
} from "@/server/services/loose-contents";
import { makeMediaDir, makePlainPhoto } from "@/server/services/media.fixtures";
import {
  resetData,
  setupTestDb,
} from "../../../../../../../../test/helpers/db";
import { makeUser } from "../../../../../../../../test/helpers/factories";
import * as suggestion from "./route";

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

const dismiss = (idOrCode: string, as: "write" | "read" | "none" = "write") =>
  api.call(suggestion.DELETE, {
    method: "DELETE",
    path: `/locations/${idOrCode}/loose-contents/suggestion`,
    params: { idOrCode },
    as,
  });

describe("DELETE /locations/{idOrCode}/loose-contents/suggestion", () => {
  it("dismisses the waiting suggestion, keeps the list and answers the contents", async () => {
    const bin = await createLocation(t.db, { name: "Bin 4", kind: "box" });
    const stored = await storePlacePhoto(t.db, {
      locationId: bin.id,
      bytes: await makePlainPhoto(320, 240),
    });
    await saveLooseLines(t.db, bin.id, { lines: ["Power bank"], rev: 0 });
    await t.db
      .update(looseContents)
      .set({
        suggested: ["Card reader"],
        suggestedNote: "blurred",
        suggestedPhotoId: stored.id,
        suggestedAt: sql`now()`,
      })
      .where(eq(looseContents.locationId, bin.id));
    expect((await getLooseContents(t.db, bin.id)).suggestion).not.toBeNull();

    const answer = await dismiss(bin.code as string);
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({
      lines: ["Power bank"],
      suggestion: null,
    });
    const [row] = await t.db
      .select()
      .from(looseContents)
      .where(eq(looseContents.locationId, bin.id));
    expect(row?.suggested).toBeNull();
    expect(row?.suggestedNote).toBeNull();
    expect(row?.suggestedPhotoId).toBeNull();
    expect(row?.suggestedAt).toBeNull();
    // Idempotent.
    expect((await dismiss(bin.id)).status).toBe(200);
  });

  it("is 404 for an unknown place and needs the write scope", async () => {
    expect((await dismiss("ZZZZZZ")).status).toBe(404);
    const bin = await createLocation(t.db, { name: "Bin 4", kind: "box" });
    expect((await dismiss(bin.id, "read")).status).toBe(403);
    expect((await dismiss(bin.id, "none")).status).toBe(401);
  });
});
