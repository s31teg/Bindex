import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { generateCode } from "@/lib/codes";
import { setupTestDb } from "../../../test/helpers/db";
import { makeItem, makeLocation } from "../../../test/helpers/factories";
import { publicCodes } from "../db/schema";
import { ConflictError } from "../errors";
import { allocateCode, getCodeFor, resolveCode } from "./codes";

const t = setupTestDb();

describe("allocateCode", () => {
  it("gives an item a valid code that resolves back to it", async () => {
    const item = await makeItem(t.db);
    const code = await allocateCode(t.db, { itemId: item.id });
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{6}$/);
    expect(await resolveCode(t.db, code)).toEqual({
      code,
      type: "item",
      itemId: item.id,
    });
    expect(await getCodeFor(t.db, { itemId: item.id })).toBe(code);
  });

  it("gives a location a code that resolves back to it", async () => {
    const place = await makeLocation(t.db);
    const code = await allocateCode(t.db, { locationId: place.id });
    expect(await resolveCode(t.db, code)).toEqual({
      code,
      type: "location",
      locationId: place.id,
    });
  });

  it("is idempotent for a target that already has a code", async () => {
    const item = await makeItem(t.db);
    const first = await allocateCode(t.db, { itemId: item.id });
    const second = await allocateCode(
      t.db,
      { itemId: item.id },
      () => "ZZZZZZ",
    );
    expect(second).toBe(first);
  });

  it("gives different targets different codes", async () => {
    const a = await makeItem(t.db);
    const b = await makeItem(t.db);
    const codeA = await allocateCode(t.db, { itemId: a.id });
    const codeB = await allocateCode(t.db, { itemId: b.id });
    expect(codeA).not.toBe(codeB);
  });

  it("retries when a generated code is already taken", async () => {
    const first = await makeItem(t.db);
    const second = await makeItem(t.db);
    const taken = await allocateCode(t.db, { itemId: first.id });
    const attempts: string[] = [];
    const queue = [taken, taken, taken];
    const generate = () => {
      const code = queue.shift() ?? generateCode();
      attempts.push(code);
      return code;
    };
    const code = await allocateCode(t.db, { itemId: second.id }, generate);
    expect(code).not.toBe(taken);
    expect(attempts.slice(0, 3)).toEqual([taken, taken, taken]);
    expect(attempts).toHaveLength(4);
    expect(await resolveCode(t.db, taken)).toMatchObject({ itemId: first.id });
    expect(await resolveCode(t.db, code)).toMatchObject({ itemId: second.id });
  });

  it("gives simultaneous requests for the same target the one code", async () => {
    const item = await makeItem(t.db);
    const place = await makeLocation(t.db);
    // Each call looks up the code (none yet) before any of them inserts.
    const forItem = await Promise.all(
      Array.from({ length: 4 }, () => allocateCode(t.db, { itemId: item.id })),
    );
    const forPlace = await Promise.all(
      Array.from({ length: 3 }, () =>
        allocateCode(t.db, { locationId: place.id }),
      ),
    );
    expect(new Set(forItem).size).toBe(1);
    expect(new Set(forPlace).size).toBe(1);
    expect(await getCodeFor(t.db, { itemId: item.id })).toBe(forItem[0]);
    const rows = await t.db
      .select({ code: publicCodes.code })
      .from(publicCodes)
      .where(eq(publicCodes.itemId, item.id));
    expect(rows).toEqual([{ code: forItem[0] }]);
  });

  it("gives up with a conflict after repeated collisions", async () => {
    const first = await makeItem(t.db);
    const second = await makeItem(t.db);
    const taken = await allocateCode(t.db, { itemId: first.id });
    await expect(
      allocateCode(t.db, { itemId: second.id }, () => taken),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(await getCodeFor(t.db, { itemId: second.id })).toBeNull();
  });

  it("works inside a transaction and rolls back with it", async () => {
    const item = await makeItem(t.db);
    await expect(
      t.db.transaction(async (tx) => {
        await allocateCode(tx, { itemId: item.id });
        throw new Error("abort");
      }),
    ).rejects.toThrow("abort");
    expect(await getCodeFor(t.db, { itemId: item.id })).toBeNull();
    const code = await t.db.transaction((tx) =>
      allocateCode(tx, { itemId: item.id }),
    );
    expect(await getCodeFor(t.db, { itemId: item.id })).toBe(code);
  });

  it("collision retries keep the surrounding transaction usable", async () => {
    const first = await makeItem(t.db);
    const second = await makeItem(t.db);
    const taken = await allocateCode(t.db, { itemId: first.id });
    const queue = [taken];
    const code = await t.db.transaction(async (tx) => {
      const allocated = await allocateCode(
        tx,
        { itemId: second.id },
        () => queue.shift() ?? generateCode(),
      );
      // The transaction must still be usable after the collision.
      await tx
        .select()
        .from(publicCodes)
        .where(eq(publicCodes.code, allocated));
      return allocated;
    });
    expect(code).not.toBe(taken);
  });
});

describe("resolveCode", () => {
  it("accepts sloppy input", async () => {
    const item = await makeItem(t.db);
    const code = await allocateCode(t.db, { itemId: item.id }, () => "AB12CD");
    expect(code).toBe("AB12CD");
    expect(await resolveCode(t.db, "ab-12 cd")).toMatchObject({
      itemId: item.id,
    });
  });

  it("maps look-alike letters", async () => {
    const item = await makeItem(t.db);
    await allocateCode(t.db, { itemId: item.id }, () => "10Q10Q");
    expect(await resolveCode(t.db, "lOq1oq")).toMatchObject({
      itemId: item.id,
    });
  });

  it("returns null for junk and unknown codes", async () => {
    expect(await resolveCode(t.db, "")).toBeNull();
    expect(await resolveCode(t.db, "nope")).toBeNull();
    expect(await resolveCode(t.db, "ZZZZZZ")).toBeNull();
  });
});
