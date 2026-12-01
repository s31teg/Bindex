import { afterEach, describe, expect, it } from "vitest";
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

describe("signInOff", () => {
  const OWNER = "00000000-0000-4000-8000-000000000001";
  const AUD = "a".repeat(64);
  const network = {
    mode: "network" as const,
    since: "2026-11-29T10:00:00.000Z",
    ownerId: OWNER,
    addresses: ["bindex.example.com", "192.0.2.10"],
  };
  const access = {
    ...network,
    mode: "access" as const,
    access: { teamDomain: "example-team.cloudflareaccess.com", aud: AUD },
  };

  it("accepts a valid network value and a valid access value", async () => {
    expect(await setSetting(t.db, "signInOff", network)).toEqual(network);
    expect(await getSetting(t.db, "signInOff")).toEqual(network);
    expect(await setSetting(t.db, "signInOff", access)).toEqual(access);
    expect(await getSetting(t.db, "signInOff")).toEqual(access);
    await clearSetting(t.db, "signInOff");
    expect(await getSetting(t.db, "signInOff")).toBeUndefined();
  });

  it("refuses 21 addresses, an upper-case address, an unknown key, an access value without access, a network value with access, and a team domain outside cloudflareaccess.com", async () => {
    const bad: unknown[] = [
      {
        ...network,
        addresses: Array.from({ length: 21 }, (_, i) => `h${i}.example.com`),
      },
      { ...network, addresses: ["Bindex.Example.com"] },
      { ...network, addresses: ["bindex.example.com:3060"] },
      { ...network, extra: true },
      { ...access, access: undefined },
      { ...network, access: access.access },
      { ...access, access: { ...access.access, teamDomain: "example.com" } },
      { ...access, access: { ...access.access, aud: "short" } },
      { ...access, access: { ...access.access, extra: 1 } },
      { ...network, ownerId: "not-a-uuid" },
      { ...network, since: "yesterday" },
      { ...network, mode: "off" },
    ];
    for (const value of bad) {
      await expect(
        setSetting(t.db, "signInOff", value as never),
        JSON.stringify(value),
      ).rejects.toBeInstanceOf(ValidationError);
    }
    expect(await getSetting(t.db, "signInOff")).toBeUndefined();
  });

  it("accepts twenty addresses", async () => {
    const twenty = Array.from({ length: 20 }, (_, i) => `h${i}.example.com`);
    await setSetting(t.db, "signInOff", { ...network, addresses: twenty });
    expect((await getSetting(t.db, "signInOff"))?.addresses).toHaveLength(20);
    await clearSetting(t.db, "signInOff");
  });
});

describe("visionCreditProblemAt", () => {
  it("accepts an ISO datetime and refuses other text", async () => {
    const at = "2026-11-03T10:12:00.000Z";
    expect(await setSetting(t.db, "visionCreditProblemAt", at)).toBe(at);
    expect(await getSetting(t.db, "visionCreditProblemAt")).toBe(at);
    for (const bad of ["", "yesterday", "2026-11-03", "12345"]) {
      await expect(
        setSetting(t.db, "visionCreditProblemAt", bad),
      ).rejects.toBeInstanceOf(ValidationError);
    }
    expect(await getSetting(t.db, "visionCreditProblemAt")).toBe(at);
    await clearSetting(t.db, "visionCreditProblemAt");
    expect(await getSetting(t.db, "visionCreditProblemAt")).toBeUndefined();
  });
});

describe("defaultMinQty", () => {
  afterEach(async () => {
    await clearSetting(t.db, "defaultMinQty");
  });

  it("is unset until written, stores a number, reads it back and clears", async () => {
    expect(await getSetting(t.db, "defaultMinQty")).toBeUndefined();
    expect(await setSetting(t.db, "defaultMinQty", 10)).toBe(10);
    expect(await getSetting(t.db, "defaultMinQty")).toBe(10);
    await setSetting(t.db, "defaultMinQty", 1_000_000_000);
    expect(await getSetting(t.db, "defaultMinQty")).toBe(1_000_000_000);
    await clearSetting(t.db, "defaultMinQty");
    expect(await getSetting(t.db, "defaultMinQty")).toBeUndefined();
  });

  it("refuses 0, a fraction, a number past the bound and text, and keeps the old value", async () => {
    await setSetting(t.db, "defaultMinQty", 7);
    for (const bad of [0, -1, 1.5, 1_000_000_001, "10"]) {
      await expect(
        setSetting(t.db, "defaultMinQty", bad as never),
      ).rejects.toBeInstanceOf(ValidationError);
    }
    expect(await getSetting(t.db, "defaultMinQty")).toBe(7);
  });
});
