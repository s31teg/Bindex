import { rm } from "node:fs/promises";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { type ActionContext, runAction } from "@/server/actions";
import { looseContents } from "@/server/db/schema";
import { resetEnvCache } from "@/server/env";
import { ConflictError } from "@/server/errors";
import {
  getLooseContents,
  saveLooseLines,
  storePlacePhoto,
} from "@/server/services/loose-contents";
import { makeMediaDir, makePlainPhoto } from "@/server/services/media.fixtures";
import { resetData, rowsOf, setupTestDb } from "../../../../test/helpers/db";
import { makeLocation } from "../../../../test/helpers/factories";
import {
  dismissSuggestionHandler,
  placeOnlySchema,
  removeLooseLineHandler,
  removeLooseLineSchema,
  removePlacePhotoHandler,
  saveLooseListHandler,
  saveLooseListSchema,
} from "./loose-handlers";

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

const ctx = (): ActionContext => ({
  db: t.db,
  actor: "user:test",
  user: { id: "test" } as ActionContext["user"],
});

/** What a server action does: the same schema and handler behind runAction, as a signed-in user. */
const act = <S extends Parameters<typeof runAction>[0]>(
  schema: S,
  input: unknown,
  handler: Parameters<typeof runAction<S, unknown>>[2],
) =>
  runAction(schema, input, handler, {
    requireUser: async () => ({ id: "test" }) as never,
    getDb: () => t.db,
    log: () => {},
  });

const bin = () => makeLocation(t.db, { name: "Bin 4", kind: "box" });

describe("saveLooseListHandler", () => {
  it("saves the lines in order and answers the contents with the new rev", async () => {
    const place = await bin();
    const saved = await saveLooseListHandler(
      saveLooseListSchema.parse({
        placeId: place.id,
        lines: ["Power bank", "USB sticks"],
        rev: 0,
      }),
      ctx(),
    );
    expect(saved.lines).toEqual(["Power bank", "USB sticks"]);
    expect(saved.rev).toBe(1);
  });

  it("clears only the suggestion it names with `reviewed`", async () => {
    const place = await bin();
    await t.db.insert(looseContents).values({ locationId: place.id });
    await t.db.execute(sql`
      update loose_contents set suggested = '{A}', suggested_at = now(),
        suggested_photo_id = null where location_id = ${place.id}`);
    const [at] = rowsOf<{ at: string }>(
      await t.db.execute(
        sql`select to_char(suggested_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at from loose_contents where location_id = ${place.id}`,
      ),
    );
    const kept = await saveLooseListHandler(
      saveLooseListSchema.parse({
        placeId: place.id,
        lines: ["A"],
        rev: 0,
        reviewed: "2020-01-01T00:00:00.000Z",
      }),
      ctx(),
    );
    expect(kept.rev).toBe(1);
    const [row] = await t.db
      .select({ suggested: looseContents.suggested })
      .from(looseContents)
      .where(eq(looseContents.locationId, place.id));
    expect(row?.suggested).toEqual(["A"]);
    await saveLooseListHandler(
      saveLooseListSchema.parse({
        placeId: place.id,
        lines: ["A"],
        rev: 1,
        reviewed: at?.at,
      }),
      ctx(),
    );
    const [after] = await t.db
      .select({ suggested: looseContents.suggested })
      .from(looseContents)
      .where(eq(looseContents.locationId, place.id));
    expect(after?.suggested).toBeNull();
  });

  it("a stale rev comes back as the action's state with the current rev and lines", async () => {
    const place = await bin();
    await saveLooseLines(t.db, place.id, { lines: ["Other"], rev: 0 });
    const result = await act(
      saveLooseListSchema,
      { placeId: place.id, lines: ["Mine"], rev: 0 },
      saveLooseListHandler as never,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("conflict");
    expect(result.error.details).toMatchObject({
      reason: "loose-changed",
      rev: 1,
      lines: ["Other"],
    });
    expect((await getLooseContents(t.db, place.id)).lines).toEqual(["Other"]);
  });

  it("a compartment's refusal comes back as the action's state with the service's sentence", async () => {
    const box = await makeLocation(t.db, {
      name: "Box 1",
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
    const result = await act(
      saveLooseListSchema,
      { placeId: cell.id, lines: ["x"], rev: 0 },
      saveLooseListHandler as never,
    );
    expect(result).toMatchObject({
      ok: false,
      error: {
        message: "A compartment has no list of its own. Give its box one.",
      },
    });
  });

  it("refuses more than 50 lines, a negative rev, a misspelt field and a bad `reviewed` before any service runs", () => {
    const base = { placeId: "p", lines: ["a"], rev: 0 };
    expect(saveLooseListSchema.safeParse(base).success).toBe(true);
    expect(
      saveLooseListSchema.safeParse({
        ...base,
        lines: Array.from({ length: 51 }, (_, i) => `t${i}`),
      }).success,
    ).toBe(false);
    expect(saveLooseListSchema.safeParse({ ...base, rev: -1 }).success).toBe(
      false,
    );
    expect(saveLooseListSchema.safeParse({ ...base, rv: 1 }).success).toBe(
      false,
    );
    expect(
      saveLooseListSchema.safeParse({ ...base, reviewed: "yesterday" }).success,
    ).toBe(false);
    expect(
      saveLooseListSchema.safeParse({ ...base, lines: ["x".repeat(201)] })
        .success,
    ).toBe(false);
  });

  it("cleans the lines: a repeat by case is dropped and empties go", async () => {
    const place = await bin();
    const saved = await saveLooseListHandler(
      saveLooseListSchema.parse({
        placeId: place.id,
        lines: ["USB sticks", " ", "usb  STICKS", "Card reader"],
        rev: 0,
      }),
      ctx(),
    );
    expect(saved.lines).toEqual(["USB sticks", "Card reader"]);
  });
});

describe("removeLooseLineHandler", () => {
  it("removes the line and answers the list as it is now, so Undo can put it back", async () => {
    const place = await bin();
    await saveLooseLines(t.db, place.id, {
      lines: ["Power bank", "USB sticks", "SD cards"],
      rev: 0,
    });
    const result = await removeLooseLineHandler(
      removeLooseLineSchema.parse({ placeId: place.id, line: "usb sticks" }),
      ctx(),
    );
    expect(result.removed).toBe(true);
    expect(result.contents.lines).toEqual(["Power bank", "SD cards"]);
    expect(result.contents.rev).toBe(2);
    // Undo: the same save the card sends, the line back at its old place.
    const undone = await saveLooseListHandler(
      saveLooseListSchema.parse({
        placeId: place.id,
        lines: ["Power bank", "USB sticks", "SD cards"],
        rev: result.contents.rev,
      }),
      ctx(),
    );
    expect(undone.lines).toEqual(["Power bank", "USB sticks", "SD cards"]);
  });

  it("a line that is not there removes nothing", async () => {
    const place = await bin();
    await saveLooseLines(t.db, place.id, { lines: ["A"], rev: 0 });
    const result = await removeLooseLineHandler(
      removeLooseLineSchema.parse({ placeId: place.id, line: "B" }),
      ctx(),
    );
    expect(result.removed).toBe(false);
    expect(result.contents.rev).toBe(1);
  });

  it("an archived place is refused with 'Unarchive … to change its photo or list.'", async () => {
    const place = await makeLocation(t.db, {
      name: "Bin 4",
      kind: "box",
      archivedAt: new Date(),
    });
    await expect(
      removeLooseLineHandler(
        removeLooseLineSchema.parse({ placeId: place.id, line: "A" }),
        ctx(),
      ),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("dismissSuggestionHandler and removePlacePhotoHandler", () => {
  it("dismiss clears the waiting suggestion and keeps the list", async () => {
    const place = await bin();
    await saveLooseLines(t.db, place.id, { lines: ["Keep"], rev: 0 });
    await t.db.execute(sql`
      update loose_contents set suggested = '{A}', suggested_at = now()
       where location_id = ${place.id}`);
    const contents = await dismissSuggestionHandler(
      placeOnlySchema.parse({ placeId: place.id }),
      ctx(),
    );
    expect(contents.suggestion).toBeNull();
    expect(contents.lines).toEqual(["Keep"]);
    const [row] = await t.db
      .select({ suggested: looseContents.suggested })
      .from(looseContents)
      .where(eq(looseContents.locationId, place.id));
    expect(row?.suggested).toBeNull();
  });

  it("removing the photo answers its id, leaves the list and then has nothing to remove", async () => {
    const place = await bin();
    await saveLooseLines(t.db, place.id, { lines: ["Keep"], rev: 0 });
    const stored = await storePlacePhoto(t.db, {
      locationId: place.id,
      bytes: await makePlainPhoto(333, 240),
    });
    const removed = await removePlacePhotoHandler(
      placeOnlySchema.parse({ placeId: place.id }),
      ctx(),
    );
    expect(removed).toEqual({ removedPhotoId: stored.id });
    const contents = await getLooseContents(t.db, place.id);
    expect(contents.photo).toBeNull();
    expect(contents.lines).toEqual(["Keep"]);
    expect(
      await removePlacePhotoHandler(
        placeOnlySchema.parse({ placeId: place.id }),
        ctx(),
      ),
    ).toEqual({ removedPhotoId: null });
  });

  it("an unknown place is the action's 'not found' state", async () => {
    const result = await act(
      placeOnlySchema,
      { placeId: "00000000-0000-4000-8000-000000000000" },
      removePlacePhotoHandler as never,
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: "not_found", message: "Place not found" },
    });
  });
});
