import { beforeEach, describe, expect, it } from "vitest";
import { printLabels } from "@/server/printing/jobs";
import { setLargeLabels, setRoll } from "@/server/printing/rolls";
import {
  getPublicBaseUrl,
  getSetting,
  setSetting,
} from "@/server/services/settings";
import { resetData, setupTestDb } from "../../../../../test/helpers/db";
import { makeItem, makePrinter } from "../../../../../test/helpers/factories";
import { readCopies } from "./copies";
import {
  saveAfterPrintHandler,
  saveBaseUrlHandler,
  saveCopiesHandler,
  saveLargeLabelsHandler,
} from "./handlers";
import {
  saveAfterPrintSchema,
  saveBaseUrlSchema,
  saveCopiesSchema,
  saveLargeLabelsSchema,
} from "./schemas";

const t = setupTestDb();
const ctx = () => ({ db: t.db });
beforeEach(() => resetData(t.db));
const stored = () => getPublicBaseUrl(t.db, {});

describe("label address", () => {
  it("sets it the first time without a confirmation", async () => {
    const note = await saveBaseUrlHandler(
      saveBaseUrlSchema.parse({
        baseUrl: "https://Bindex.example.com/",
        confirmChange: false,
      }),
      ctx(),
    );
    expect(note.tone).toBe("ok");
    expect(await stored()).toBe("https://bindex.example.com");
  });

  it("changing it needs a confirmation and warns that printed labels keep the old one", async () => {
    await setSetting(t.db, "publicBaseUrl", "https://bindex.example.com");
    await expect(
      saveBaseUrlHandler(
        saveBaseUrlSchema.parse({
          baseUrl: "https://labels.example.com",
          confirmChange: false,
        }),
        ctx(),
      ),
    ).rejects.toThrow(/already printed keep the old address/);
    expect(await stored()).toBe("https://bindex.example.com");
    const note = await saveBaseUrlHandler(
      saveBaseUrlSchema.parse({
        baseUrl: "https://labels.example.com",
        confirmChange: true,
      }),
      ctx(),
    );
    expect(note.details?.join(" ")).toContain("https://bindex.example.com");
    expect(await stored()).toBe("https://labels.example.com");
  });

  it("saving the same address changes nothing", async () => {
    await setSetting(t.db, "publicBaseUrl", "https://bindex.example.com");
    const note = await saveBaseUrlHandler(
      saveBaseUrlSchema.parse({
        baseUrl: "https://bindex.example.com",
        confirmChange: false,
      }),
      ctx(),
    );
    expect(note.text).toContain("already");
  });

  it("refuses an address whose QR code cannot fit", async () => {
    const long = `https://${"a".repeat(60)}.example.com`;
    await expect(
      saveBaseUrlHandler(
        saveBaseUrlSchema.parse({ baseUrl: long, confirmChange: false }),
        ctx(),
      ),
    ).rejects.toThrow(/Too long/);
    expect(await stored()).toBeNull();
  });

  it("warns about an address that needs the smaller QR", async () => {
    const note = await saveBaseUrlHandler(
      saveBaseUrlSchema.parse({
        baseUrl: "https://workshop-inventory.example.com",
        confirmChange: false,
      }),
      ctx(),
    );
    expect(note.tone).toBe("warn");
  });

  it("rejects text that is not an address", () => {
    expect(
      saveBaseUrlSchema.safeParse({ baseUrl: "bindex", confirmChange: false })
        .success,
    ).toBe(false);
    expect(
      saveBaseUrlSchema.safeParse({
        baseUrl: "https://bindex.example.com/path",
        confirmChange: false,
      }).success,
    ).toBe(false);
  });
});

describe("default copies", () => {
  it("keeps the value through the cookie setter", async () => {
    let saved = 0;
    const note = await saveCopiesHandler(
      saveCopiesSchema.parse({ copies: 3 }),
      async (n) => {
        saved = n;
      },
    );
    expect(saved).toBe(3);
    expect(note.text).toContain("3 copies");
  });

  it("validates and reads back safely", () => {
    expect(saveCopiesSchema.safeParse({ copies: 0 }).success).toBe(false);
    expect(saveCopiesSchema.safeParse({ copies: 101 }).success).toBe(false);
    expect(readCopies("4")).toBe(4);
    expect(readCopies("zero")).toBe(1);
    expect(readCopies(undefined)).toBe(1);
    expect(readCopies("500")).toBe(1);
  });
});

describe("label sizes", () => {
  it("turning it on saves and says Saved.", async () => {
    const note = await saveLargeLabelsHandler(
      saveLargeLabelsSchema.parse({ largeLabels: true }),
      ctx(),
    );
    expect(note).toEqual({ tone: "ok", text: "Saved." });
    expect(await getSetting(t.db, "largeLabels")).toBe(true);
  });

  it("turning it off clears the rolls and says every printer is back to 35 × 15 mm", async () => {
    const printer = await makePrinter(t.db);
    await setLargeLabels(t.db, true);
    await setRoll(t.db, printer.id, "50x40");
    const note = await saveLargeLabelsHandler({ largeLabels: false }, ctx());
    expect(note).toEqual({
      tone: "ok",
      text: "Saved. Every printer is set to the 35 × 15 mm roll.",
    });
    expect(await getSetting(t.db, "largeLabels")).toBe(false);
    expect(await getSetting(t.db, "labelRolls")).toBeUndefined();
  });

  it("turning it off with 50 × 40 mm labels waiting says so, and links to them", async () => {
    // A printer nothing listens on: the labels fail and wait.
    const printer = await makePrinter(t.db, {
      port: 1,
      useStoredFormats: false,
    });
    await setSetting(t.db, "publicBaseUrl", "https://bindex.example.com");
    await setLargeLabels(t.db, true);
    await setRoll(t.db, printer.id, "50x40");
    const item = await makeItem(t.db, { name: "Waiting" });
    for (let count = 0; count < 2; count++) {
      await printLabels(t.db, {
        targets: [{ itemId: item.id }],
        size: "50x40",
        actor: "user:test",
      });
    }
    const note = await saveLargeLabelsHandler({ largeLabels: false }, ctx());
    expect(note.text).toBe(
      "Saved. Every printer is set to the 35 × 15 mm roll.",
    );
    expect(note.details).toEqual([
      "2 labels of 50 × 40 mm are waiting. They are not sent while this is off: cancel them in Labels, or turn this on again.",
    ]);
    expect(note.link).toEqual({
      href: "/labels",
      label: "Open waiting labels",
    });
  });

  it("the schema takes only a boolean", () => {
    expect(
      saveLargeLabelsSchema.safeParse({ largeLabels: "yes" }).success,
    ).toBe(false);
  });
});

describe("after printing", () => {
  it("saves close or stay, and rejects anything else", async () => {
    expect(await getSetting(t.db, "labelSheetAfterPrint")).toBeUndefined();
    const note = await saveAfterPrintHandler(
      saveAfterPrintSchema.parse({ afterPrint: "stay" }),
      ctx(),
    );
    expect(note).toEqual({ tone: "ok", text: "Saved." });
    expect(await getSetting(t.db, "labelSheetAfterPrint")).toBe("stay");
    await saveAfterPrintHandler({ afterPrint: "close" }, ctx());
    expect(await getSetting(t.db, "labelSheetAfterPrint")).toBe("close");
    expect(saveAfterPrintSchema.safeParse({ afterPrint: "open" }).success).toBe(
      false,
    );
  });

  it("is independent of the size setting", async () => {
    await saveAfterPrintHandler({ afterPrint: "stay" }, ctx());
    expect(await getSetting(t.db, "largeLabels")).toBeUndefined();
  });
});
