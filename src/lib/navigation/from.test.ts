import { describe, expect, it } from "vitest";
import { fromKind, fromOfHref, readFrom, withFrom } from "./from";

describe("readFrom: what is accepted, rebuilt from its parts", () => {
  it.each([
    ["/inventory", "/inventory"],
    [
      "/inventory?q=insert&filter=parts&size=M3&category=inserts&pages=2&item=ABCD",
      "/inventory?q=insert&filter=parts&size=M3&category=inserts&pages=2&item=ABCD",
    ],
    ["/places", "/places"],
    ["/places/4BQRA3", "/places/4BQRA3"],
    ["/places/4BQRA3?cell=AG78K6&bin=B2", "/places/4BQRA3?cell=AG78K6&bin=B2"],
    ["/scan", "/scan"],
    ["/scan?mode=put-away", "/scan?mode=put-away"],
    ["/reorder", "/reorder"],
    ["/reorder?show=links", "/reorder?show=links"],
    ["/labels", "/labels"],
    ["/i/7K2Q9X", "/i/7K2Q9X"],
    [
      "/i/0f8fad5b-d9cb-469f-a165-70867728950e",
      "/i/0f8fad5b-d9cb-469f-a165-70867728950e",
    ],
    [
      "/inventory/run/done?added=3&had=1&place=4BQRA3&retry=x",
      "/inventory/run/done?added=3&had=1&place=4BQRA3&retry=x",
    ],
    ["/add", "/add"],
    ["/add?place=4BQRA3&back=scan", "/add?place=4BQRA3&back=scan"],
  ])("%s", (raw, rebuilt) => {
    expect(readFrom(raw)).toBe(rebuilt);
  });

  it("drops unknown parameters, keeps the order, drops empty values", () => {
    expect(readFrom("/inventory?x=1&q=m3&filter=&y=2&size=M3")).toBe(
      "/inventory?q=m3&size=M3",
    );
    expect(readFrom("/add?place=X1234&back=scan&q=1")).toBe(
      "/add?place=X1234&back=scan",
    );
    expect(readFrom("/places?x=1")).toBe("/places");
  });

  it("takes the first value of an array", () => {
    expect(readFrom(["/scan", "/inventory"])).toBe("/scan");
    expect(readFrom([])).toBeNull();
  });

  it("keeps one level of a from inside an item's from, and drops a second", () => {
    expect(readFrom("/i/7K2Q9X?from=%2Finventory")).toBe(
      "/i/7K2Q9X?from=%2Finventory",
    );
    expect(readFrom("/i/AAAA1?from=/i/BBBB2?from=/inventory")).toBe(
      "/i/AAAA1?from=%2Fi%2FBBBB2",
    );
    expect(readFrom("/i/AAAA1?from=//evil.example.com")).toBe("/i/AAAA1");
    expect(readFrom("/i/AAAA1?from=/api/v1/items")).toBe("/i/AAAA1");
  });

  it("refuses the page itself when it says so (D15)", () => {
    expect(readFrom("/i/ABCD", { not: ["/i/ABCD"] })).toBeNull();
    expect(readFrom("/i/ABCD?from=%2Fscan", { not: ["/i/WXYZ"] })).toBe(
      "/i/ABCD?from=%2Fscan",
    );
    expect(readFrom("/inventory?q=a", { not: ["/inventory"] })).toBeNull();
  });

  it("refuses the page itself by identity, not by spelling: another case, with or without hyphens, I and L read as 1, O as 0", () => {
    const own = ["/i/AB12CD"];
    for (const spelt of [
      "/i/ab12cd",
      "/i/AB12-CD",
      "/i/ab-12-cd",
      "/i/abl2cd",
      "/i/ABI2CD",
    ]) {
      expect(readFrom(spelt, { not: own }), spelt).toBeNull();
    }
    expect(readFrom("/i/AB0000", { not: ["/i/ABOOOO"] })).toBeNull();
    // The item page's own id (a UUID) the same way.
    expect(
      readFrom("/i/0B9F6D1E-1F3C-4A58-9D9C-3D5A1D2F7A10", {
        not: ["/i/0b9f6d1e1f3c4a589d9c3d5a1d2f7a10"],
      }),
    ).toBeNull();
    // Another item is not the page itself.
    expect(readFrom("/i/AB12CE", { not: own })).toBe("/i/AB12CE");
  });

  it.each([
    "//evil.example.com",
    "https://evil.example.com",
    "/\\evil.example.com",
    "javascript:alert(1)",
    "/%2F%2Fevil.example.com",
    "/api/v1/items",
    "/mcp",
    "/media/x/full.jpg",
    "/wasm/x.wasm",
    "/_next/static/x.js",
    "/login",
    "/setup",
    "/enter?next=/",
    "/I/7K2Q9X",
    "/dev/ui",
    "/check/start?place=X",
    "/check",
    "/i/X",
    "/i/7K2Q9X/edit",
    "/i/7K2Q9X/movements",
    "/inventory/new",
    "/inventory/run",
    "/add/0f8fad5b-d9cb-469f-a165-70867728950e",
    "/labels/print?item=X",
    "/settings/labels",
    "/places/7K2Q9X/grid",
    "/places/7K2Q9X/bins",
    "/inventory#top",
    "/inventory?q=a\nb",
    "/inventory?q=a\u0000",
    "inventory",
    "",
    "/",
    `/inventory?q=${"a".repeat(1100)}`,
  ])("refuses %j", (raw) => {
    expect(readFrom(raw)).toBeNull();
  });

  it("refuses what is not a string", () => {
    expect(readFrom(undefined)).toBeNull();
    expect(readFrom(null)).toBeNull();
  });

  it("turns a dot segment into the page it really is, then judges that", () => {
    expect(readFrom("/inventory/../api/v1/items")).toBeNull();
    expect(readFrom("/places/../scan")).toBe("/scan");
  });
});

describe("withFrom", () => {
  it("adds ? or &, encoded", () => {
    expect(withFrom("/i/ABCD", "/places/4BQRA3")).toBe(
      "/i/ABCD?from=%2Fplaces%2F4BQRA3",
    );
    expect(withFrom("/i/ABCD/movements?pages=2", "/inventory?q=m3")).toBe(
      "/i/ABCD/movements?pages=2&from=%2Finventory%3Fq%3Dm3",
    );
  });

  it("puts it before a hash", () => {
    expect(withFrom("/i/ABCD#reorder", "/reorder")).toBe(
      "/i/ABCD?from=%2Freorder#reorder",
    );
  });

  it("leaves the address alone for null, undefined, the omitted value and a refused value", () => {
    expect(withFrom("/i/ABCD", null)).toBe("/i/ABCD");
    expect(withFrom("/i/ABCD", undefined)).toBe("/i/ABCD");
    expect(withFrom("/i/ABCD", "/inventory", "/inventory")).toBe("/i/ABCD");
    expect(withFrom("/i/ABCD", "//evil.example.com")).toBe("/i/ABCD");
    expect(withFrom("/i/ABCD", "/api/v1/items")).toBe("/i/ABCD");
  });

  it("writes the canonical value", () => {
    expect(withFrom("/i/ABCD", "/inventory?x=1&q=a")).toBe(
      "/i/ABCD?from=%2Finventory%3Fq%3Da",
    );
  });
});

describe("fromKind and fromOfHref", () => {
  it("names the kind", () => {
    expect(fromKind("/inventory?q=a")).toBe("inventory");
    expect(fromKind("/places")).toBe("places");
    expect(fromKind("/places/4BQRA3")).toBe("place");
    expect(fromKind("/scan")).toBe("scan");
    expect(fromKind("/reorder")).toBe("reorder");
    expect(fromKind("/labels")).toBe("labels");
    expect(fromKind("/i/7K2Q9X")).toBe("item");
    expect(fromKind("/inventory/run/done")).toBe("run-done");
    expect(fromKind("/add")).toBe("add");
  });

  it("reads the from of an item's address", () => {
    expect(fromOfHref("/i/ABCD?from=%2Fplaces%2F4BQRA3")).toBe(
      "/places/4BQRA3",
    );
    expect(fromOfHref("/i/ABCD")).toBeNull();
    expect(fromOfHref("/i/ABCD?from=%2Fapi%2Fx")).toBeNull();
  });
});
