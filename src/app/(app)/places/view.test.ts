import { describe, expect, it } from "vitest";
import type { ContentRow, TreeNode } from "@/server/services/locations";
import { toPlaceTree } from "./_data";
import { barTitle, contentsText, firstLine } from "./_view";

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
