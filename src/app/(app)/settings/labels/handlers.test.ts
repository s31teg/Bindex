import { beforeEach, describe, expect, it } from "vitest";
import { getPublicBaseUrl, setSetting } from "@/server/services/settings";
import { resetData, setupTestDb } from "../../../../../test/helpers/db";
import { readCopies } from "./copies";
import { saveBaseUrlHandler, saveCopiesHandler } from "./handlers";
import { saveBaseUrlSchema, saveCopiesSchema } from "./schemas";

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
