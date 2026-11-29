import { describe, expect, it } from "vitest";
import { setupTestDb } from "../../../test/helpers/db";
import { appSettings } from "../db/schema";
import { resetEnvCache } from "../env";
import { ValidationError } from "../errors";
import {
  clearSetting,
  getPublicBaseUrl,
  getSetting,
  setSetting,
} from "./settings";

const t = setupTestDb();

describe("settings", () => {
  it("is unset until written", async () => {
    expect(await getSetting(t.db, "publicBaseUrl")).toBeUndefined();
  });

  it("stores and reads back a canonical value", async () => {
    const stored = await setSetting(
      t.db,
      "publicBaseUrl",
      "  HTTPS://Bindex.Example.com/ ",
    );
    expect(stored).toBe("https://bindex.example.com");
    expect(await getSetting(t.db, "publicBaseUrl")).toBe(
      "https://bindex.example.com",
    );
  });

  it("overwrites and clears", async () => {
    await setSetting(t.db, "publicBaseUrl", "https://one.example.com");
    await setSetting(t.db, "publicBaseUrl", "http://192.0.2.10:3060");
    expect(await getSetting(t.db, "publicBaseUrl")).toBe(
      "http://192.0.2.10:3060",
    );
    const rows = await t.db.select().from(appSettings);
    expect(rows.filter((row) => row.key === "publicBaseUrl")).toHaveLength(1);
    await clearSetting(t.db, "publicBaseUrl");
    expect(await getSetting(t.db, "publicBaseUrl")).toBeUndefined();
  });

  it("rejects invalid values with a validation error and keeps the old one", async () => {
    await setSetting(t.db, "publicBaseUrl", "https://keep.example.com");
    for (const bad of [
      "",
      "not a url",
      "ftp://bindex.example.com",
      "https://bindex.example.com/app",
      "https://bindex.example.com/?a=1",
      "https://user:pw@bindex.example.com",
    ]) {
      await expect(
        setSetting(t.db, "publicBaseUrl", bad),
      ).rejects.toBeInstanceOf(ValidationError);
    }
    expect(await getSetting(t.db, "publicBaseUrl")).toBe(
      "https://keep.example.com",
    );
  });

  it("treats a stored value that is no longer valid as unset", async () => {
    await t.db
      .insert(appSettings)
      .values({ key: "publicBaseUrl", value: 42 })
      .onConflictDoUpdate({ target: appSettings.key, set: { value: 42 } });
    expect(await getSetting(t.db, "publicBaseUrl")).toBeUndefined();
    await clearSetting(t.db, "publicBaseUrl");
  });
});

describe("getPublicBaseUrl", () => {
  it("prefers the stored setting, then the environment, then null", async () => {
    await clearSetting(t.db, "publicBaseUrl");
    expect(await getPublicBaseUrl(t.db, {})).toBeNull();
    expect(
      await getPublicBaseUrl(t.db, {
        PUBLIC_BASE_URL: "https://env.example.com",
      }),
    ).toBe("https://env.example.com");
    await setSetting(t.db, "publicBaseUrl", "https://stored.example.com");
    expect(
      await getPublicBaseUrl(t.db, {
        PUBLIC_BASE_URL: "https://env.example.com",
      }),
    ).toBe("https://stored.example.com");
    await clearSetting(t.db, "publicBaseUrl");
  });

  it("reads PUBLIC_BASE_URL through the validated environment by default", async () => {
    const previous = { ...process.env };
    try {
      process.env.DATABASE_URL = "postgres://bindex@127.0.0.1:5432/bindex";
      process.env.PUBLIC_BASE_URL = "https://env.example.com/";
      resetEnvCache();
      // env.ts canonicalises it to the origin, so there is one validator.
      expect(await getPublicBaseUrl(t.db)).toBe("https://env.example.com");
      process.env.PUBLIC_BASE_URL = "https://env.example.com/app";
      resetEnvCache();
      await expect(getPublicBaseUrl(t.db)).rejects.toThrow(/PUBLIC_BASE_URL/);
    } finally {
      process.env = previous;
      resetEnvCache();
    }
  });
});

describe("the label settings", () => {
  const PRINTER = "6f1f5f0e-8a3b-4a52-9d57-0f6f4f3d2a11";

  it("default to off, close and no rolls when unset", async () => {
    expect(await getSetting(t.db, "largeLabels")).toBeUndefined();
    expect(await getSetting(t.db, "labelSheetAfterPrint")).toBeUndefined();
    expect(await getSetting(t.db, "labelRolls")).toBeUndefined();
  });

  it("save and read back", async () => {
    expect(await setSetting(t.db, "largeLabels", true)).toBe(true);
    expect(await getSetting(t.db, "largeLabels")).toBe(true);
    expect(await setSetting(t.db, "labelSheetAfterPrint", "stay")).toBe("stay");
    expect(await getSetting(t.db, "labelSheetAfterPrint")).toBe("stay");
    const rolls = { [PRINTER]: "50x40" as const };
    expect(await setSetting(t.db, "labelRolls", rolls)).toEqual(rolls);
    expect(await getSetting(t.db, "labelRolls")).toEqual(rolls);
    await clearSetting(t.db, "largeLabels");
    await clearSetting(t.db, "labelSheetAfterPrint");
    await clearSetting(t.db, "labelRolls");
  });

  it("reject bad values and keep the old one", async () => {
    await setSetting(t.db, "labelSheetAfterPrint", "close");
    await setSetting(t.db, "labelRolls", { [PRINTER]: "50x40" });
    await expect(
      setSetting(t.db, "largeLabels", "yes" as never),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      setSetting(t.db, "labelSheetAfterPrint", "open" as never),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      setSetting(t.db, "labelRolls", { [PRINTER]: "60x60" } as never),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      setSetting(t.db, "labelRolls", { "not-a-printer": "50x40" } as never),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(await getSetting(t.db, "labelSheetAfterPrint")).toBe("close");
    expect(await getSetting(t.db, "labelRolls")).toEqual({
      [PRINTER]: "50x40",
    });
    await clearSetting(t.db, "labelSheetAfterPrint");
    await clearSetting(t.db, "labelRolls");
  });
});
