import { describe, expect, it } from "vitest";
import { returnFor } from "./return-for";

const item = { code: "K7M2Q9", id: "00000000-0000-4000-8000-000000000001" };

describe("returnFor", () => {
  it("accepts the item's own page, with its checked from", () => {
    expect(returnFor("/i/K7M2Q9", item)).toBe("/i/K7M2Q9");
    expect(returnFor("/i/K7M2Q9?from=%2Fplaces%2F4BQRA3", item)).toBe(
      "/i/K7M2Q9?from=%2Fplaces%2F4BQRA3",
    );
    expect(
      returnFor("/i/K7M2Q9?from=%2Finventory%3Fq%3Dinsert%26x%3D1", item),
    ).toBe("/i/K7M2Q9?from=%2Finventory%3Fq%3Dinsert");
  });

  it("accepts the Inventory list with this item's panel open", () => {
    expect(returnFor("/inventory?q=m3&item=K7M2Q9", item)).toBe(
      "/inventory?q=m3&item=K7M2Q9",
    );
  });

  it("refuses the Inventory list with another item's panel, or none", () => {
    expect(returnFor("/inventory?item=ZZZZ99", item)).toBe("/i/K7M2Q9");
    expect(returnFor("/inventory?q=m3", item)).toBe("/i/K7M2Q9");
  });

  it("refuses another item", () => {
    expect(returnFor("/i/ZZZZ99", item)).toBe("/i/K7M2Q9");
    expect(returnFor("/i/ZZZZ99?from=%2Fscan", item)).toBe("/i/K7M2Q9");
  });

  it("refuses an /api address, another host, a scheme and a hash", () => {
    for (const bad of [
      "/api/v1/items",
      "//evil.example.com/i/K7M2Q9",
      "https://evil.example.com/i/K7M2Q9",
      "javascript:alert(1)",
      "/i/K7M2Q9#x",
      "/i/K7M2Q9\\@evil.example.com",
      "",
    ]) {
      expect(returnFor(bad, item)).toBe("/i/K7M2Q9");
    }
    expect(returnFor(null, item)).toBe("/i/K7M2Q9");
    expect(returnFor(undefined, item)).toBe("/i/K7M2Q9");
  });

  it("drops a from that names the page itself, or is not an app page", () => {
    expect(returnFor("/i/K7M2Q9?from=%2Fi%2FK7M2Q9", item)).toBe("/i/K7M2Q9");
    expect(returnFor("/i/K7M2Q9?from=%2Fapi%2Fv1%2Fitems", item)).toBe(
      "/i/K7M2Q9",
    );
    expect(returnFor("/i/K7M2Q9?from=%2F%2Fevil.example.com", item)).toBe(
      "/i/K7M2Q9",
    );
  });

  it("an item with no code is reached by its id", () => {
    const bare = { code: null, id: item.id };
    expect(returnFor(`/i/${item.id}?from=%2Fscan`, bare)).toBe(
      `/i/${item.id}?from=%2Fscan`,
    );
  });
});
