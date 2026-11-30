import { beforeEach, describe, expect, it } from "vitest";
import type { LooseHit } from "@/server/services/loose-contents";
import {
  removeLooseLine,
  saveLooseLines,
} from "@/server/services/loose-contents";
import { resetData, setupTestDb } from "../../../../test/helpers/db";
import { makeLocation } from "../../../../test/helpers/factories";
import {
  hitRow,
  loadLooseHits,
  looseLineOf,
  searchesLoose,
} from "./loose-results";
import { parseInventoryQuery } from "./query";

const t = setupTestDb();

beforeEach(async () => {
  await resetData(t.db);
});

describe("searchesLoose", () => {
  it("is true for a search with text on All, with no size and no category", () => {
    expect(searchesLoose(parseInventoryQuery({ q: "power bank" }))).toBe(true);
  });

  it("is false without text", () => {
    expect(searchesLoose(parseInventoryQuery({}))).toBe(false);
    expect(searchesLoose(parseInventoryQuery({ q: "   " }))).toBe(false);
  });

  it("is false on every narrower view", () => {
    for (const filter of ["parts", "tools", "low", "out"]) {
      expect(searchesLoose(parseInventoryQuery({ q: "power", filter }))).toBe(
        false,
      );
    }
    expect(searchesLoose(parseInventoryQuery({ q: "power", size: "M3" }))).toBe(
      false,
    );
    expect(
      searchesLoose(parseInventoryQuery({ q: "power", category: "adhesive" })),
    ).toBe(false);
  });
});

describe("loadLooseHits", () => {
  async function bin(name: string, lines: string[]) {
    const drawer = await makeLocation(t.db, {
      name: `Drawer for ${name}`,
      kind: "drawer",
    });
    const place = await makeLocation(t.db, {
      name,
      kind: "box",
      parentId: drawer.id,
    });
    await saveLooseLines(t.db, place.id, { lines, rev: 0 });
    return place;
  }

  it("finds the places whose list has the line and no other", async () => {
    const found = await bin("Bin 4", ["Power bank", "USB sticks", "Wallet"]);
    await bin("Bin 5", ["Hand cream"]);
    const hits = await loadLooseHits(
      t.db,
      parseInventoryQuery({ q: "power bank" }),
    );
    expect(hits.map((h) => h.location.id)).toEqual([found.id]);
    expect(hits[0]?.matched).toEqual(["Power bank"]);
    expect(hits[0]?.lineCount).toBe(3);
  });

  it("asks for nothing on a narrowed view", async () => {
    await bin("Bin 4", ["Power bank"]);
    for (const params of [
      { q: "power", filter: "parts" },
      { q: "power", size: "M3" },
      { q: "power", category: "adhesive" },
      {},
    ]) {
      expect(await loadLooseHits(t.db, parseInventoryQuery(params))).toEqual(
        [],
      );
    }
  });
});

describe("looseLineOf", () => {
  async function place(lines: string[]) {
    const place = await makeLocation(t.db, { name: "Bin 4", kind: "box" });
    await saveLooseLines(t.db, place.id, { lines, rev: 0 });
    return place;
  }

  it("gives the line as the list spells it while it is on the list", async () => {
    const bin = await place(["Power bank", "USB sticks"]);
    expect(await looseLineOf(t.db, bin.id, "Power bank")).toEqual({
      placeId: bin.id,
      line: "Power bank",
    });
  });

  it("finds a line whatever its case, spacing or hidden characters", async () => {
    const bin = await place(["Power bank"]);
    for (const asked of ["power BANK", "  Power   bank ", "Power\u200bbank"]) {
      expect(await looseLineOf(t.db, bin.id, asked), asked).toEqual({
        placeId: bin.id,
        line: "Power bank",
      });
    }
  });

  it("is null for a line that is not on the list, one that was removed, no line, and no place", async () => {
    const bin = await place(["Power bank"]);
    expect(await looseLineOf(t.db, bin.id, "Gone thing")).toBeNull();
    expect(await looseLineOf(t.db, bin.id, "   ")).toBeNull();
    expect(await looseLineOf(t.db, null, "Power bank")).toBeNull();
    expect(
      await looseLineOf(
        t.db,
        "00000000-0000-4000-8000-000000000000",
        "Power bank",
      ),
    ).toBeNull();
    await removeLooseLine(t.db, bin.id, "Power bank");
    expect(await looseLineOf(t.db, bin.id, "Power bank")).toBeNull();
  });
});

describe("hitRow", () => {
  const hit = (over: Partial<LooseHit> = {}): LooseHit => ({
    location: {
      id: "id-1",
      code: "B4B4B4",
      name: "Bin 4",
      kind: "box",
      path: ["Garage", "Drawer 2", "Bin 4"],
      pathText: "Garage / Drawer 2 / Bin 4",
      shortPath: "Drawer 2 / Bin 4",
    },
    matched: ["Power bank"],
    lineCount: 5,
    photo: null,
    match: "text",
    ...over,
  });

  it("gives the short path, the matched lines and how many more", () => {
    const row = hitRow(hit(), "power bank");
    expect(row.title).toBe("Drawer 2 / Bin 4");
    expect(row.detail).toBe("Power bank");
    expect(row.more).toBe("4 more");
    expect(row.tile).toBe("B4");
    expect(row.photo).toBeNull();
    expect(row.label).toBe("Drawer 2 / Bin 4: Power bank, and 4 more things");
  });

  it("joins several matched lines with a dot", () => {
    const row = hitRow(
      hit({ matched: ["Power bank", "Power adapter"], lineCount: 3 }),
      "power",
    );
    expect(row.detail).toBe("Power bank · Power adapter");
    expect(row.more).toBe("1 more");
    expect(row.label).toBe(
      "Drawer 2 / Bin 4: Power bank, Power adapter, and 1 more thing",
    );
  });

  it("says nothing more when the list has no other line", () => {
    const row = hitRow(hit({ lineCount: 1 }), "power bank");
    expect(row.more).toBeUndefined();
    expect(row.label).toBe("Drawer 2 / Bin 4: Power bank");
  });

  it("opens the place at its card with the search to mark the found lines", () => {
    expect(hitRow(hit(), "power bank").href).toBe(
      "/places/B4B4B4?find=power%20bank#loose",
    );
    expect(
      hitRow(hit({ location: { ...hit().location, code: null } }), "x").href,
    ).toBe("/places/id-1?find=x#loose");
  });

  it("carries the place's photo thumbnail when it has one", () => {
    const row = hitRow(
      hit({
        photo: {
          id: "p1",
          url: "/media/p1/full.jpg",
          thumbUrl: "/media/p1/thumb.webp",
          addedAt: "2026-11-03T10:00:00.000Z",
        },
      }),
      "power",
    );
    expect(row.photo).toEqual({ thumbUrl: "/media/p1/thumb.webp" });
  });
});
