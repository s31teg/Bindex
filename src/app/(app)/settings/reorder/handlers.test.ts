import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_MIN_QTY_ERROR,
  lowCountWith,
  previewSentence,
  savedSentence,
} from "@/lib/default-minimum";
import { countsByState, searchItems } from "@/server/services/items";
import { getDefaultMinQty, lowStockPreview } from "@/server/services/minimum";
import { clearSetting } from "@/server/services/settings";
import { resetData, setupTestDb } from "../../../../../test/helpers/db";
import {
  makeItem,
  makeLocation,
  makeMovement,
  makeUser,
} from "../../../../../test/helpers/factories";
import {
  networkRow,
  writeSignInRow,
} from "../../../../../test/helpers/sign-in";
import { saveDefaultMinimumHandler } from "./handlers";
import { saveDefaultMinimumSchema } from "./schemas";

const t = setupTestDb();
const ctx = () => ({ db: t.db });
const save = (defaultMinQty: unknown) =>
  saveDefaultMinimumSchema.parse({ defaultMinQty });

beforeEach(() => resetData(t.db));
afterEach(() => clearSetting(t.db, "defaultMinQty"));

/** Parts with no minimum at 5, 9, 9 and 10, one at 12, an empty one, and a part low by its own minimum. */
async function stockTheShelf() {
  const place = await makeLocation(t.db, { kind: "box", name: "Box 05" });
  for (const [name, qty, minQty] of [
    ["Insert M4×6×5", 5, null],
    ["FHCS M3×30", 9, null],
    ["BHCS M4×12", 9, null],
    ["FHCS M3×25", 10, null],
    ["Spacer M3×8", 12, null],
    ["Empty washer", 0, null],
    ["Button head M3×12", 3, 20],
  ] as const) {
    const item = await makeItem(t.db, { name, minQty });
    if (qty > 0) await makeMovement(t.db, item.id, place.id, qty);
  }
}

describe("saving the default minimum", () => {
  it("stores the number and says so, with a link to what is low", async () => {
    const note = await saveDefaultMinimumHandler(save(10), ctx());
    expect(await getDefaultMinQty(t.db)).toBe(10);
    expect(note).toEqual({
      tone: "ok",
      text: "Saved. Parts with no minimum of their own are low at or below 10.",
      link: { href: "/inventory?filter=low", label: "Show what is low" },
    });
  });

  it("takes a new number over the old one", async () => {
    await saveDefaultMinimumHandler(save(10), ctx());
    await saveDefaultMinimumHandler(save(4), ctx());
    expect(await getDefaultMinQty(t.db)).toBe(4);
  });

  it("removes the default when it is saved empty, and offers no link", async () => {
    await saveDefaultMinimumHandler(save(10), ctx());
    const note = await saveDefaultMinimumHandler(save(null), ctx());
    expect(await getDefaultMinQty(t.db)).toBeNull();
    expect(note.text).toBe(
      "Saved. No default minimum: a part with no minimum of its own is never low.",
    );
    expect(note.text).toBe(savedSentence(null));
    expect(note.link).toBeUndefined();
  });

  it("refuses 0, a fraction, a number too large and a word, with the one sentence, and stores nothing", async () => {
    for (const bad of [0, 1.5, -1, 1_000_000_001, "10"]) {
      const parsed = saveDefaultMinimumSchema.safeParse({ defaultMinQty: bad });
      expect(parsed.success).toBe(false);
      if (parsed.success) continue;
      expect(parsed.error.issues.map((issue) => issue.message)).toEqual([
        DEFAULT_MIN_QTY_ERROR,
      ]);
    }
    expect(await getDefaultMinQty(t.db)).toBeNull();
  });

  it("accepts the two ends of the range", () => {
    expect(save(1).defaultMinQty).toBe(1);
    expect(save(1_000_000_000).defaultMinQty).toBe(1_000_000_000);
  });

  it("D8: needs no password while sign-in is off: it opens nothing", async () => {
    const user = await makeUser(t.db);
    await writeSignInRow(t.db, networkRow(user.id));
    const note = await saveDefaultMinimumHandler(save(10), ctx());
    expect(note.tone).toBe("ok");
    expect(await getDefaultMinQty(t.db)).toBe(10);
  });
});

describe("what the page says before it saves is what Inventory shows after", () => {
  it("the count for the typed number is the Low count after saving it, and the sentences agree", async () => {
    await stockTheShelf();
    const before = await lowStockPreview(t.db);
    const lowNow = (await countsByState(t.db)).low;
    expect(lowCountWith(before, null)).toBe(lowNow);
    expect(lowNow).toBe(1);

    // The sentence the browser works out from what the server sent.
    expect(previewSentence(before, null, { value: 10 })).toBe(
      "With 10, 5 items would be low, against 1 now.",
    );
    expect(lowCountWith(before, 10)).toBe(5);

    await saveDefaultMinimumHandler(save(10), ctx());

    expect((await countsByState(t.db)).low).toBe(5);
    expect((await searchItems(t.db, { state: "low" })).total).toBe(5);
    const after = await lowStockPreview(t.db);
    expect(lowCountWith(after, 10)).toBe(5);
    expect(previewSentence(after, 10, { value: 10 })).toBe(
      "5 items low now, 4 by the default.",
    );

    // Emptied: back to what it was, and the page said so before the save.
    expect(previewSentence(after, 10, { value: null })).toBe(
      "With no default, 1 item would be low, against 5 now.",
    );
    await saveDefaultMinimumHandler(save(null), ctx());
    expect((await countsByState(t.db)).low).toBe(1);
  });

  it("holds for every number a person might try, not only the one tried above", async () => {
    await stockTheShelf();
    for (const n of [1, 5, 9, 10, 11, 12, 1_000_000_000]) {
      const preview = await lowStockPreview(t.db);
      const promised = lowCountWith(preview, n);
      await saveDefaultMinimumHandler(save(n), ctx());
      expect((await countsByState(t.db)).low, `with ${n}`).toBe(promised);
    }
  });
});
