import { describe, expect, it } from "vitest";
import { holdingText } from "@/components/places/model";
import type { ContentRow, TreeNode } from "@/server/services/locations";
import { toPlaceTree } from "./_data";
import {
  barTitle,
  contentsText,
  firstLine,
  looseHolders,
  ownListLine,
} from "./_view";

const step = (name: string) => ({ id: name, code: null, name, kind: "shelf" });

describe("barTitle", () => {
  it("names the place and where it is", () => {
    expect(
      barTitle({
        name: "Box 01",
        ancestors: [step("Office"), step("Shelf A")] as never,
      }),
    ).toBe("Box 01 · Office / Shelf A");
  });

  it("is the name alone at the top level", () => {
    expect(barTitle({ name: "Garage", ancestors: [] })).toBe("Garage");
  });
});

describe("contentsText", () => {
  const row = (
    itemId: string,
    locationId: string,
    state: ContentRow["state"],
  ) => ({ itemId, locationId, state }) as ContentRow;

  it("counts an item low and kept in two places once", () => {
    const rows = [
      row("nut", "a", "low"),
      row("nut", "b", "low"),
      row("bolt", "a", "ok"),
    ];
    expect(contentsText(rows)).toBe("2 items · 1 low");
  });

  it("counts an item that is out and kept in two places once", () => {
    const rows = [row("washer", "a", "out"), row("washer", "b", "out")];
    expect(contentsText(rows)).toBe("1 item · 1 out");
  });

  it("is Empty without rows and lists low before out", () => {
    expect(contentsText([])).toBe("Empty");
    expect(
      contentsText([
        row("a", "x", "low"),
        row("b", "x", "out"),
        row("c", "x", "ok"),
      ]),
    ).toBe("3 items · 1 low · 1 out");
  });
});

describe("firstLine", () => {
  it("is the first line of a note, trimmed", () => {
    expect(firstLine("Screws & Nuts\nmore")).toBe("Screws & Nuts");
    expect(firstLine("  Hex & Torx  ")).toBe("Hex & Torx");
  });

  it("is null for no note, a blank one, or a blank first line", () => {
    expect(firstLine(null)).toBeNull();
    expect(firstLine(undefined)).toBeNull();
    expect(firstLine("   ")).toBeNull();
    expect(firstLine("  \nSecond")).toBeNull();
  });
});

describe("toPlaceTree", () => {
  const treeNode = (
    name: string,
    notes: string | null,
    children: TreeNode[] = [],
    kind: TreeNode["kind"] = "box",
  ) =>
    ({
      id: name,
      parentId: null,
      kind,
      name,
      code: null,
      notes,
      itemCount: 0,
      lowOrOutCount: 0,
      outCount: 0,
      children,
    }) as unknown as TreeNode;

  it("gives each place the first trimmed line of its notes as its description", () => {
    const tree = toPlaceTree([
      treeNode("Office", "Screws & Nuts\nmore", [], "room"),
      treeNode("Wall", "  \nSecond", [], "shelf"),
      treeNode("Bench", null, [treeNode("Box 01", "Inserts", [])], "other"),
    ]);
    expect(tree.map((n) => n.description)).toEqual([
      "Screws & Nuts",
      null,
      null,
    ]);
    expect(tree[2]?.children[0]?.description).toBe("Inserts");
  });
});

describe("toPlaceTree with a drawer's grid", () => {
  const node = (
    name: string,
    kind: TreeNode["kind"],
    extra: Partial<TreeNode> = {},
    children: TreeNode[] = [],
  ) =>
    ({
      id: name,
      parentId: null,
      kind,
      name,
      code: null,
      notes: null,
      itemCount: 0,
      lowOrOutCount: 0,
      outCount: 0,
      gridRows: null,
      gridCols: null,
      rowIdx: null,
      colIdx: null,
      rowSpan: 1,
      colSpan: 1,
      children,
      ...extra,
    }) as unknown as TreeNode;

  it("leaves a drawer's bins out as rows and counts them, on the grid or off it", () => {
    const drawer = node("Drawer 2", "drawer", { gridRows: 12, gridCols: 18 }, [
      node("Bin 1", "box", { rowIdx: 0, colIdx: 0 }),
      node("Bin 2", "box", { rowIdx: 0, colIdx: 2 }),
      node("Bin 3", "box"),
      node("Tray", "other"),
    ]);
    const [out] = toPlaceTree([drawer]);
    expect(out?.binCount).toBe(3);
    expect(out?.gridKind).toBe("bins");
    expect(out?.children.map((c) => c.name)).toEqual(["Tray"]);
  });

  it("keeps an organiser box placed in a drawer, a box in a plain place and a drawer with no grid as they were", () => {
    const drawer = node("Drawer 2", "drawer", { gridRows: 12, gridCols: 18 }, [
      node("Box 01", "box", { gridRows: 2, gridCols: 2 }),
    ]);
    const shelf = node("Shelf", "shelf", {}, [node("Box 02", "box")]);
    const [one, two] = toPlaceTree([drawer, shelf]);
    expect(one?.children.map((c) => c.name)).toEqual(["Box 01"]);
    expect(one?.binCount).toBeUndefined();
    expect(two?.children.map((c) => c.name)).toEqual(["Box 02"]);
    expect(two?.binCount).toBeUndefined();
  });
});

describe("loose contents in the holding lines", () => {
  const node = (
    name: string,
    kind: TreeNode["kind"],
    children: TreeNode[] = [],
    extra: Partial<TreeNode> = {},
  ) =>
    ({
      id: name,
      parentId: null,
      kind,
      name,
      code: null,
      notes: null,
      itemCount: 0,
      lowOrOutCount: 0,
      outCount: 0,
      gridRows: null,
      gridCols: null,
      rowIdx: null,
      colIdx: null,
      rowSpan: 1,
      colSpan: 1,
      children,
      ...extra,
    }) as unknown as TreeNode;

  it("marks a place with its own list or photo and every place above it, not its siblings", () => {
    const tree = [
      node("Garage", "room", [
        node("Drawer 2", "drawer", [
          node("Bin 1", "box"),
          node("Bin 4", "box"),
        ]),
        node("Cabinet", "cabinet"),
      ]),
    ];
    expect([...looseHolders(tree, new Set(["Bin 4"]))].sort()).toEqual([
      "Bin 4",
      "Drawer 2",
      "Garage",
    ]);
    expect(looseHolders(tree, new Set()).size).toBe(0);
  });

  it("gives the Places tree hasLoose only on the places that hold some, and lets a drawer's bins count for it", () => {
    const drawer = node(
      "Drawer 2",
      "drawer",
      [node("Bin 1", "box", [], { rowIdx: 0, colIdx: 0 })],
      { gridRows: 12, gridCols: 18 },
    );
    const shelf = node("Shelf", "shelf");
    const holders = looseHolders([drawer, shelf], new Set(["Bin 1"]));
    const [out, plain] = toPlaceTree([drawer, shelf], null, holders);
    expect(out?.hasLoose).toBe(true);
    expect(out?.binCount).toBe(1);
    expect(plain && "hasLoose" in plain).toBe(false);
    expect(out && holdingText(out)).toBe("1 bin · loose contents");
    expect(plain && holdingText(plain)).toBe("Empty");
  });

  it("leaves the tree as it was when nothing holds loose contents", () => {
    const [out] = toPlaceTree([node("Shelf", "shelf")]);
    expect(out && "hasLoose" in out).toBe(false);
  });

  it("reads Loose contents for a place with no counted item and the counts for one that has some", () => {
    expect(contentsText([], { hasLoose: true })).toBe("Loose contents");
    expect(contentsText([])).toBe("Empty");
    const row = { itemId: "a", locationId: "x", state: "ok" } as ContentRow;
    expect(contentsText([row], { hasLoose: true })).toBe("1 item");
  });

  it("names a child's own list by its first two names, only with no counted item", () => {
    const list = ["Power bank", "USB sticks", "SD cards", "Card reader"];
    expect(ownListLine(list, 0)).toBe("Power bank, USB sticks and 2 more");
    expect(ownListLine(["Cables", "Chargers", "Adapters"], 0)).toBe(
      "Cables, Chargers and 1 more",
    );
    expect(ownListLine(["Cables", "Chargers"], 0)).toBe("Cables, Chargers");
    expect(ownListLine(list, 2)).toBeNull();
    expect(ownListLine([], 0)).toBeNull();
    expect(ownListLine(undefined, 0)).toBeNull();
  });
});
