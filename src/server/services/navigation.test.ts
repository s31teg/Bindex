import { describe, expect, it } from "vitest";
import { setupTestDb } from "../../../test/helpers/db";
import { makeItem, makeLocation } from "../../../test/helpers/factories";
import { allocateCode } from "./codes";
import { describeFrom } from "./navigation";

const t = setupTestDb();

describe("describeFrom", () => {
  it("gives fixed words to the pages that name no record", async () => {
    const cases: Array<[string, string]> = [
      ["/inventory?q=m3&filter=parts", "Inventory"],
      ["/inventory?item=ABCD", "Inventory"],
      ["/places", "Places"],
      ["/scan?mode=put-away", "Scan"],
      ["/reorder?show=links", "Reorder"],
      ["/labels", "Labels"],
      ["/inventory/run/done?added=3", "Run added"],
      ["/add?place=ABCD234&back=scan", "Add item"],
    ];
    for (const [from, words] of cases) {
      expect(await describeFrom(t.db, from)).toEqual({ href: from, to: words });
    }
  });

  it("names a place by its name, by code", async () => {
    const place = await makeLocation(t.db, { name: "Box 05" });
    const code = await allocateCode(t.db, { locationId: place.id });
    expect(await describeFrom(t.db, `/places/${code}?cell=${code}`)).toEqual({
      href: `/places/${code}?cell=${code}`,
      to: "Box 05",
    });
  });

  it("names an item by its name and size, by code or by id", async () => {
    const item = await makeItem(t.db, {
      name: "Heat-set insert",
      spec: "M3×5×4",
    });
    const code = await allocateCode(t.db, { itemId: item.id });
    expect(await describeFrom(t.db, `/i/${code}`)).toEqual({
      href: `/i/${code}`,
      to: "Heat-set insert M3×5×4",
    });
    expect((await describeFrom(t.db, `/i/${item.id}`))?.to).toBe(
      "Heat-set insert M3×5×4",
    );
  });

  it("leaves the size out of an item that has none", async () => {
    const item = await makeItem(t.db, { name: "Hex key", spec: "" });
    const code = await allocateCode(t.db, { itemId: item.id });
    expect((await describeFrom(t.db, `/i/${code}`))?.to).toBe("Hex key");
  });

  it("keeps the nested from of an item reached from another", async () => {
    const item = await makeItem(t.db, { name: "Hex key" });
    const code = await allocateCode(t.db, { itemId: item.id });
    const from = `/i/${code}?from=%2Finventory`;
    expect(await describeFrom(t.db, from)).toEqual({
      href: from,
      to: "Hex key",
    });
  });

  it("answers null for a place or an item that does not exist", async () => {
    expect(await describeFrom(t.db, "/places/ZZZZ234")).toBeNull();
    expect(await describeFrom(t.db, "/i/ZZZZ234")).toBeNull();
    expect(
      await describeFrom(t.db, "/i/00000000-0000-4000-8000-000000000000"),
    ).toBeNull();
  });

  it("answers null for a value the allow-list refuses", async () => {
    expect(await describeFrom(t.db, "//evil.example.com")).toBeNull();
    expect(await describeFrom(t.db, "/api/v1/items")).toBeNull();
    expect(await describeFrom(t.db, undefined)).toBeNull();
    expect(await describeFrom(t.db, null)).toBeNull();
  });
});
