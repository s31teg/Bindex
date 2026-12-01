import { readdir, rm } from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import { makeLocation } from "../../../test/helpers/factories";
import { intakes, items, photos, supplierLinks } from "../db/schema";
import { resetEnvCache } from "../env";
import { ValidationError } from "../errors";
import { listBarcodes } from "./barcodes";
import {
  collectProductCodes,
  commitIntake,
  createIntake,
  getIntake,
  updateIntakeDraft,
} from "./intake";
import { storePhoto } from "./media";
import { makeMediaDir, makePlainPhoto } from "./media.fixtures";

/** Barcodes in Add from a photo and by hand: the service side (design-spec amendment 45, section 7.6). Every number is made up. */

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
  for (const entry of await readdir(mediaDir)) {
    await rm(path.join(mediaDir, entry), { recursive: true, force: true });
  }
});

const EAN13 = "5012345678900";
const EAN13_B = "5012345678917";
const UPCA_PRINTED = "012345678905";
const UPCA_CAMERA = "0012345678905";
const CODE128 = "BX-4417-M3";

let counter = 0;
/** A photo of the draft whose decoded codes are what the camera or the server read. */
async function photoShowing(
  intakeId: string,
  decoded: { format: string; text: string }[],
) {
  counter += 1;
  const stored = await storePhoto(t.db, {
    bytes: await makePlainPhoto(700 + counter, 500),
    intakeId,
  });
  await t.db.update(photos).set({ decoded }).where(eq(photos.id, stored.id));
  return stored;
}

async function draft(patch: Record<string, unknown> = {}) {
  const place = await makeLocation(t.db, { kind: "shelf", name: "Shelf A" });
  const view = await createIntake(t.db, {
    name: "Heat-set insert",
    spec: "M3×5×4",
    quantity: 20,
    locationId: place.id,
    ...patch,
  });
  return { id: view.id, place };
}

const remembered = async (itemId: string) =>
  (await listBarcodes(t.db, itemId)).map((b) => ({
    text: b.text,
    source: b.source,
  }));

describe("the draft's barcode fields", () => {
  it("a fresh draft carries none and has no choices", async () => {
    const view = await createIntake(t.db);
    expect(view.draft.barcodes).toEqual([]);
    expect(view.draft.barcodeChoices).toEqual({});
  });

  it("keeps carried barcodes and stores each choice under its key, however it was written", async () => {
    const { id } = await draft({
      barcodes: [EAN13],
      barcodeChoices: { [UPCA_PRINTED]: true, [CODE128.toLowerCase()]: false },
    });
    const view = await getIntake(t.db, id);
    expect(view.draft.barcodes).toEqual([EAN13]);
    expect(view.draft.barcodeChoices).toEqual({
      "00012345678905": true,
      "BX-4417-M3": false,
    });
  });

  it("a patch replaces the whole map of choices, as every draft field is replaced", async () => {
    const { id } = await draft({ barcodeChoices: { [EAN13]: false } });
    const view = await updateIntakeDraft(t.db, id, {
      barcodeChoices: { [EAN13_B]: true },
    });
    expect(view.draft.barcodeChoices).toEqual({ "05012345678917": true });
    const kept = await updateIntakeDraft(t.db, id, { name: "Other" });
    expect(kept.draft.barcodeChoices).toEqual({ "05012345678917": true });
  });

  it("refuses a carried text that cannot be a barcode, with its sentence", async () => {
    const error = await createIntake(t.db, { barcodes: ["7K2Q9X"] }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ValidationError);
    expect(JSON.stringify((error as ValidationError).details)).toContain(
      "That reads as a Bindex code, so a scan would take it for a label. Bindex cannot remember it as a barcode.",
    );
    expect(await t.db.select().from(intakes)).toHaveLength(0);
  });

  it("refuses a choice whose text cannot be a barcode, at the patch", async () => {
    const { id } = await draft();
    const error = await updateIntakeDraft(t.db, id, {
      barcodeChoices: { "heat insert": true },
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect(JSON.stringify((error as ValidationError).details)).toContain(
      "That reads as words, not a barcode.",
    );
  });

  it("takes at most 20 carried barcodes and 40 choices", async () => {
    const many = Array.from({ length: 21 }, (_, i) => `PK-${1000 + i}-X`);
    await expect(createIntake(t.db, { barcodes: many })).rejects.toBeInstanceOf(
      ValidationError,
    );
    const choices = Object.fromEntries(
      Array.from({ length: 41 }, (_, i) => [`PK-${2000 + i}-X`, true]),
    );
    await expect(
      createIntake(t.db, { barcodeChoices: choices }),
    ).rejects.toBeInstanceOf(ValidationError);
    const forty = Object.fromEntries(
      Array.from({ length: 40 }, (_, i) => [`PK-${2000 + i}-X`, true]),
    );
    await expect(
      createIntake(t.db, { barcodeChoices: forty }),
    ).resolves.toBeDefined();
  });
});

describe("commitIntake remembers the ticked barcodes in its transaction", () => {
  it("with no choices: the carried barcode (source as asked, api by default) and the photos' retail numbers (source photo), not a Code 128", async () => {
    const { id } = await draft({ barcodes: [EAN13_B] });
    await photoShowing(id, [
      { format: "EAN13", text: EAN13 },
      { format: "Code128", text: CODE128 },
    ]);
    const item = await commitIntake(t.db, id, "user:test");
    expect(await remembered(item.id)).toEqual([
      { text: "5012345678917", source: "api" },
      { text: "5012345678900", source: "photo" },
    ]);
    expect(item.barcodes.map((b) => b.text)).toEqual([
      "5012345678917",
      "5012345678900",
    ]);
  });

  it("the Add screen's save names its carried source scan", async () => {
    const { id } = await draft({ barcodes: [EAN13_B] });
    const item = await commitIntake(t.db, id, "user:test", {
      carriedSource: "scan",
    });
    expect(await remembered(item.id)).toEqual([
      { text: "5012345678917", source: "scan" },
    ]);
  });

  it("a barcode both carried and in a photo is remembered once, as carried", async () => {
    const { id } = await draft({ barcodes: [EAN13] });
    await photoShowing(id, [{ format: "EAN13", text: EAN13 }]);
    const item = await commitIntake(t.db, id, "user:test", {
      carriedSource: "scan",
    });
    expect(await remembered(item.id)).toEqual([
      { text: "5012345678900", source: "scan" },
    ]);
  });

  it("a choice ticks the Code 128 and another unticks a retail number, each given in another written form", async () => {
    const { id } = await draft({
      barcodeChoices: { [CODE128.toLowerCase()]: true, [UPCA_PRINTED]: false },
    });
    await photoShowing(id, [
      { format: "EAN13", text: UPCA_CAMERA },
      { format: "EAN13", text: EAN13 },
      { format: "Code128", text: CODE128 },
    ]);
    const item = await commitIntake(t.db, id, "user:test");
    expect(await remembered(item.id)).toEqual([
      { text: "5012345678900", source: "photo" },
      { text: CODE128, source: "photo" },
    ]);
  });

  it("a photo added after a choice has its retail number ticked, and a tick the owner set stays set", async () => {
    const { id } = await draft({ barcodeChoices: { [EAN13]: false } });
    await photoShowing(id, [{ format: "EAN13", text: EAN13 }]);
    await photoShowing(id, [{ format: "EAN13", text: EAN13_B }]);
    const item = await commitIntake(t.db, id, "user:test");
    expect(await remembered(item.id)).toEqual([
      { text: "5012345678917", source: "photo" },
    ]);
  });

  it("a choice for a code no longer offered is ignored", async () => {
    const { id } = await draft({ barcodeChoices: { [CODE128]: true } });
    await photoShowing(id, [{ format: "EAN13", text: EAN13 }]);
    const item = await commitIntake(t.db, id, "user:test");
    expect(await remembered(item.id)).toEqual([
      { text: "5012345678900", source: "photo" },
    ]);
  });

  it("a QR web address and a Bindex label in a photo are never offered", async () => {
    const { id } = await draft();
    await photoShowing(id, [
      { format: "QRCode", text: "https://shop.example.com/products/insert" },
      { format: "QRCode", text: "https://bindex.example.com/I/7K2Q9X" },
    ]);
    const item = await commitIntake(t.db, id, "user:test");
    expect(await remembered(item.id)).toEqual([]);
  });

  it("more than 20 ticked refuses the commit with the sentence and saves nothing", async () => {
    const carried = Array.from({ length: 21 }, (_, i) => `PK-${1000 + i}-X`);
    const { id } = await draft();
    // The patch takes at most 20 carried; the 21st is a retail number in a photo.
    await updateIntakeDraft(t.db, id, { barcodes: carried.slice(0, 20) });
    await photoShowing(id, [{ format: "EAN13", text: EAN13 }]);
    const error = await commitIntake(t.db, id, "user:test").catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as Error).message).toBe(
      "An item keeps at most 20 barcodes. Untick some before saving.",
    );
    expect(await t.db.select().from(items)).toHaveLength(0);
    const [row] = await t.db.select().from(intakes).where(eq(intakes.id, id));
    expect(row?.status).toBe("draft");
    // Unticked, it saves.
    await updateIntakeDraft(t.db, id, { barcodeChoices: { [EAN13]: false } });
    const item = await commitIntake(t.db, id, "user:test");
    expect(item.barcodes).toHaveLength(20);
  });

  it("copies nothing into a supplier link, and the store lookup's codes never include a barcode's digits", async () => {
    const { id } = await draft({ barcodes: [EAN13] });
    await photoShowing(id, [{ format: "EAN13", text: EAN13_B }]);
    const item = await commitIntake(t.db, id, "user:test");
    expect(
      await t.db
        .select()
        .from(supplierLinks)
        .where(eq(supplierLinks.itemId, item.id)),
    ).toEqual([]);
    expect(
      collectProductCodes([{ format: "EAN13", text: EAN13 }], null),
    ).toEqual([]);
  });
});
