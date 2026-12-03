import { describe, expect, it } from "vitest";
import {
  backDistance,
  createPressGuard,
  IDENTITY_PARAMS,
  isPointerClick,
  navigationMissing,
  panelOfItem,
  runBefore,
  withoutPanel,
} from "./back";

const ORIGIN = "https://bindex.example.com";
const e = (path: string | null) => ({
  url: path === null ? null : `${ORIGIN}${path}`,
});

/** `paths` oldest first, the last one current; Back names `target`. */
function distance(paths: string[], target: string, maxSteps?: number) {
  return backDistance(paths.map(e), paths.length - 1, target, ORIGIN, maxSteps);
}

describe("backDistance: the worked cases", () => {
  it("the previous entry is the list: 1", () => {
    expect(
      distance(
        ["/inventory?q=m3", "/i/A?from=%2Finventory"],
        "/inventory?q=m3",
      ),
    ).toBe(1);
  });

  it("Close details: the list before the panel", () => {
    expect(distance(["/inventory", "/inventory?item=A"], "/inventory")).toBe(1);
  });

  it("Close details after Load more: the panel is still open in the entry before, so a link", () => {
    expect(
      distance(
        ["/inventory", "/inventory?item=A", "/inventory?pages=2&item=A"],
        "/inventory?pages=2",
      ),
    ).toBe(0);
  });

  it("an item opened from a panel goes back to that panel", () => {
    expect(
      distance(
        [
          "/inventory?pages=2&item=A",
          "/i/A?from=%2Finventory%3Fpages%3D2%26item%3DA",
        ],
        "/inventory?pages=2&item=A",
      ),
    ).toBe(1);
  });

  it("steps over an earlier state of Movements (Load more)", () => {
    expect(
      distance(["/i/A", "/i/A/movements", "/i/A/movements?pages=2"], "/i/A"),
    ).toBe(2);
  });

  it("steps over a mode chip of Reorder", () => {
    expect(
      distance(
        ["/scan", "/reorder?from=%2Fscan", "/reorder?show=links&from=%2Fscan"],
        "/scan",
      ),
    ).toBe(2);
  });

  it("steps over a form a Save left behind", () => {
    expect(distance(["/places/G", "/inventory/new", "/i/N"], "/places/G")).toBe(
      2,
    );
  });

  it("another row of the panel replaced the entry: the list is the previous one", () => {
    expect(distance(["/inventory", "/inventory?item=B"], "/inventory")).toBe(1);
  });

  it("the top level has no Back: the previous entry is another page", () => {
    expect(distance(["/more", "/inventory"], "/inventory")).toBe(0);
  });
});

describe("backDistance: the other rules", () => {
  it("the same path with another query is the page", () => {
    expect(distance(["/inventory?q=a", "/i/A"], "/inventory?q=b")).toBe(1);
    expect(distance(["/places/G?cell=AG78K6", "/i/A"], "/places/G")).toBe(1);
  });

  it("compares the item of the Inventory list", () => {
    expect(distance(["/inventory?item=A", "/i/A"], "/inventory?pages=2")).toBe(
      0,
    );
    expect(distance(["/inventory?item=A", "/i/A"], "/inventory?item=A")).toBe(
      1,
    );
    expect(distance(["/inventory?item=A", "/i/A"], "/inventory?item=B")).toBe(
      0,
    );
    expect(IDENTITY_PARAMS["/inventory"]).toEqual(["item"]);
  });

  it("another path before it is a link", () => {
    expect(distance(["/places/G", "/i/A"], "/inventory")).toBe(0);
  });

  it("steps over /add and /add/<id>", () => {
    expect(distance(["/inventory/new", "/i/A"], "/places/G")).toBe(0);
    expect(distance(["/places/G", "/inventory/new", "/i/A"], "/places/G")).toBe(
      2,
    );
    expect(distance(["/scan", "/add", "/add/d1234", "/i/A"], "/scan")).toBe(3);
  });

  it("steps over Edit, and over the item page it was opened from", () => {
    expect(
      distance(["/inventory", "/i/A", "/i/A/edit", "/i/A"], "/inventory"),
    ).toBe(3);
    expect(distance(["/places/G", "/i/A/edit", "/i/B"], "/places/G")).toBe(2);
  });

  it("walks back over every earlier state of the current page", () => {
    expect(
      distance(
        [
          "/i/A",
          "/i/A/movements",
          "/i/A/movements?pages=2",
          "/i/A/movements?pages=3",
        ],
        "/i/A",
      ),
    ).toBe(3);
  });

  it("does not step over earlier states of the page when the page is the target's path", () => {
    expect(
      distance(
        ["/inventory?item=A", "/inventory?item=B"],
        "/inventory?pages=2",
      ),
    ).toBe(0);
  });

  it("gives up after six steps", () => {
    const forms = Array.from({ length: 6 }, () => "/inventory/new");
    expect(
      distance(["/places/G", ...forms.slice(0, 5), "/i/A"], "/places/G"),
    ).toBe(6);
    expect(distance(["/places/G", ...forms, "/i/A"], "/places/G")).toBe(0);
    expect(distance(["/places/G", ...forms, "/i/A"], "/places/G", 7)).toBe(7);
  });

  it("a page of another path between the two is a link", () => {
    expect(
      distance(["/places/G", "/scan", "/inventory/new", "/i/A"], "/places/G"),
    ).toBe(0);
  });

  it("another origin, a missing url, an address that does not parse", () => {
    expect(
      backDistance(
        [{ url: "https://evil.example.com/inventory" }, e("/i/A")],
        1,
        "/inventory",
        ORIGIN,
      ),
    ).toBe(0);
    expect(distance([null as unknown as string, "/i/A"], "/inventory")).toBe(0);
    expect(
      backDistance([{ url: null }, e("/i/A")], 1, "/inventory", ORIGIN),
    ).toBe(0);
    expect(
      backDistance(
        [{ url: "http://[bad" }, e("/i/A")],
        1,
        "/inventory",
        ORIGIN,
      ),
    ).toBe(0);
    expect(
      backDistance(
        [e("/inventory"), { url: "http://[bad" }],
        1,
        "/inventory",
        ORIGIN,
      ),
    ).toBe(0);
    expect(distance(["/inventory", "/i/A"], "http://[bad")).toBe(0);
    expect(
      distance(["/inventory", "/i/A"], "https://evil.example.com/inventory"),
    ).toBe(0);
  });

  it("the first entry has nothing before it", () => {
    expect(backDistance([e("/i/A")], 0, "/inventory", ORIGIN)).toBe(0);
    expect(backDistance([e("/i/A")], -1, "/inventory", ORIGIN)).toBe(0);
    expect(backDistance([e("/i/A")], 5, "/inventory", ORIGIN)).toBe(0);
  });

  it("paths are compared exactly, case included", () => {
    expect(distance(["/i/3k540k", "/i/3K540K/movements"], "/i/3K540K")).toBe(0);
    expect(distance(["/i/3K540K", "/i/3K540K/movements"], "/i/3K540K")).toBe(1);
  });
});

describe("createPressGuard", () => {
  it("goes, ignores a second press inside a second, goes after it", () => {
    const guard = createPressGuard();
    expect(guard.press(0)).toBe("go");
    expect(guard.press(150)).toBe("ignore");
    expect(guard.press(999)).toBe("ignore");
    expect(guard.press(1000)).toBe("go");
  });

  it("goes again as soon as the first press landed", () => {
    const guard = createPressGuard();
    expect(guard.press(100)).toBe("go");
    guard.landed();
    expect(guard.press(200)).toBe("go");
  });
});

describe("navigationMissing", () => {
  it("is true only where window.navigation is absent", () => {
    expect(navigationMissing(undefined)).toBe(true);
    expect(navigationMissing(null)).toBe(true);
    expect(navigationMissing({})).toBe(false);
    expect(navigationMissing({ entries: () => [] })).toBe(false);
  });
});

describe("isPointerClick", () => {
  it("a mouse, a touch and a pen click is a pointer's", () => {
    expect(isPointerClick({ detail: 1, pointerType: "mouse" })).toBe(true);
    expect(isPointerClick({ detail: 1, pointerType: "touch" })).toBe(true);
    expect(isPointerClick({ detail: 1, pointerType: "pen" })).toBe(true);
  });

  it("either sign is enough", () => {
    expect(isPointerClick({ detail: 2 })).toBe(true);
    expect(isPointerClick({ detail: 0, pointerType: "touch" })).toBe(true);
    expect(isPointerClick({ pointerType: "mouse" })).toBe(true);
  });

  it("a key's click is not: Enter or Space on a control, a form's Enter, a reader's Enter", () => {
    expect(isPointerClick({ detail: 0, pointerType: "" })).toBe(false);
  });

  it("a script's click is not", () => {
    expect(isPointerClick({ detail: 0 })).toBe(false);
    expect(isPointerClick({})).toBe(false);
  });
});

describe("the panel of a deleted item", () => {
  const item = { code: "7K2Q9X", id: "11111111-1111-4111-8111-111111111111" };
  const isPanel = (address: URL) => panelOfItem(address, item);
  const list = (paths: string[], target: string) =>
    backDistance(
      paths.map(e),
      paths.length - 1,
      target,
      ORIGIN,
      undefined,
      isPanel,
    );

  it("panelOfItem: the Inventory list with this item's code or id in `item`, nothing else", () => {
    const at = (path: string) => new URL(path, ORIGIN);
    expect(panelOfItem(at("/inventory?item=7K2Q9X"), item)).toBe(true);
    expect(panelOfItem(at(`/inventory?q=m3&item=${item.id}`), item)).toBe(true);
    expect(panelOfItem(at("/inventory?item=OTHER1"), item)).toBe(false);
    expect(panelOfItem(at("/inventory"), item)).toBe(false);
    expect(panelOfItem(at("/places?item=7K2Q9X"), item)).toBe(false);
    expect(
      panelOfItem(at("/inventory?item=7K2Q9X"), { code: null, id: "x" }),
    ).toBe(false);
  });

  it("withoutPanel drops `item` and keeps the rest of the list's address", () => {
    expect(withoutPanel("/inventory?q=m3&item=7K2Q9X&filter=parts")).toBe(
      "/inventory?q=m3&filter=parts",
    );
    expect(withoutPanel("/inventory?item=7K2Q9X")).toBe("/inventory");
    expect(withoutPanel("/inventory?pages=2")).toBe("/inventory?pages=2");
  });

  it("backDistance steps over this item's panel entries to the list before them", () => {
    expect(
      list(
        ["/inventory?q=m3", "/inventory?q=m3&item=7K2Q9X", "/i/7K2Q9X"],
        "/inventory?q=m3",
      ),
    ).toBe(2);
    expect(
      list(
        [
          "/inventory",
          "/inventory?item=7K2Q9X",
          "/inventory?pages=2&item=7K2Q9X",
          "/i/7K2Q9X",
        ],
        "/inventory",
      ),
    ).toBe(3);
  });

  it("without stepOver, the panel entry is another page of the list (D2) and the distance is 0", () => {
    expect(
      distance(
        ["/inventory", "/inventory?item=7K2Q9X", "/i/7K2Q9X"],
        "/inventory",
      ),
    ).toBe(0);
  });

  it("another item's panel is not stepped over, and only panel entries are: another page between stops the walk", () => {
    expect(
      list(["/inventory", "/inventory?item=OTHER1", "/i/7K2Q9X"], "/inventory"),
    ).toBe(0);
    expect(
      list(
        ["/inventory", "/more", "/inventory?item=7K2Q9X", "/i/7K2Q9X"],
        "/inventory",
      ),
    ).toBe(0);
  });

  it("runBefore counts the entries just before the current one that match, nearest first", () => {
    const run = (paths: string[]) =>
      runBefore(paths.map(e), paths.length - 1, ORIGIN, isPanel);
    expect(run(["/more", "/inventory?item=7K2Q9X", "/i/7K2Q9X"])).toBe(1);
    expect(
      run([
        "/inventory?item=7K2Q9X",
        "/inventory?pages=2&item=7K2Q9X",
        "/i/7K2Q9X",
      ]),
    ).toBe(2);
    expect(run(["/inventory", "/i/7K2Q9X"])).toBe(0);
    expect(run(["/i/7K2Q9X"])).toBe(0);
    expect(runBefore([e(null), e("/i/7K2Q9X")], 1, ORIGIN, () => true)).toBe(0);
  });
});
