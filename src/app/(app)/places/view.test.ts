import { describe, expect, it } from "vitest";
import { holdingText } from "@/components/places/model";
import type { ContentRow, TreeNode } from "@/server/services/locations";
import { toPlaceTree } from "./_data";
import {
  type BagRowFacts,
  bagHolds,
  bagRowDetail,
  bagRowLabel,
  bagsHeading,
  bagsMeta,
  barTitle,
  contentsText,
  emptyPlaceWords,
  emptyStateAddsBags,
  firstLine,
  labelLine,
  looseHolders,
  ownListLine,
  plainActionKeys,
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

describe("a storage box's rows (M27)", () => {
  const bag = (extra: Partial<BagRowFacts> = {}): BagRowFacts => ({
    name: "Bag 1",
    description: "USB cables",
    photo: false,
    lines: [],
    itemCount: 0,
    lowCount: 0,
    outCount: 0,
    ...extra,
  });

  it("reads the description, then its first two names and how many more", () => {
    const row = bag({
      lines: ["USB-C cable", "Micro-USB cable", "SD cards", "Card reader"],
    });
    expect(bagRowDetail(row)).toBe(
      "USB cables · USB-C cable, Micro-USB cable and 2 more",
    );
    expect(bagRowLabel(row)).toBe(
      "Bag 1, USB cables: USB-C cable, Micro-USB cable and 2 more",
    );
  });

  it("reads only what it holds when there is no description", () => {
    const row = bag({
      description: null,
      lines: ["Phone charger", "Laptop charger"],
    });
    expect(bagRowDetail(row)).toBe("Phone charger, Laptop charger");
    expect(bagRowLabel(row)).toBe("Bag 1: Phone charger, Laptop charger");
  });

  it("says counted items in words, with low and out", () => {
    expect(bagHolds(bag({ itemCount: 3, lowCount: 1 }))).toBe(
      "3 items · 1 low",
    );
    expect(bagHolds(bag({ itemCount: 2, outCount: 1 }))).toBe(
      "2 items · 1 out",
    );
    // Counted items win over a list: a bag's list is never counted.
    expect(
      bagHolds(bag({ itemCount: 1, lines: ["SD cards", "Card reader"] })),
    ).toBe("1 item");
  });

  it("says 'Photo, no list yet' for a photo and neither, and 'Empty' for nothing", () => {
    expect(bagHolds(bag({ photo: true }))).toBe("Photo, no list yet");
    expect(bagRowDetail(bag({ photo: true }))).toBe(
      "USB cables · Photo, no list yet",
    );
    expect(bagRowDetail(bag({ description: "Audio leads" }))).toBe(
      "Audio leads · Empty",
    );
    expect(bagRowDetail(bag({ description: null, name: "Bag 4" }))).toBe(
      "Empty",
    );
    expect(bagRowLabel(bag({ description: null, name: "Bag 4" }))).toBe(
      "Bag 4: Empty",
    );
  });

  it("a list beats a photo, so the names show", () => {
    expect(bagHolds(bag({ photo: true, lines: ["SD cards"] }))).toBe(
      "SD cards",
    );
  });

  it("counts its bags at the right of the bar: 4 BAGS, 1 BAG, nothing for none", () => {
    expect(bagsMeta(4)).toBe("4 BAGS");
    expect(bagsMeta(1)).toBe("1 BAG");
    expect(bagsMeta(0)).toBeUndefined();
  });

  it("heads the rows 'Bags in Box 07', or 'Inside Box 07' when a place that is not a bag is in it", () => {
    expect(bagsHeading("Box 07", ["bag", "bag"])).toBe("Bags in Box 07");
    expect(bagsHeading("Box 07", ["bag", "other"])).toBe("Inside Box 07");
  });

  it("offers Add bags in the empty state unless the box is archived", () => {
    expect(emptyStateAddsBags({ archived: false })).toBe(true);
    expect(emptyStateAddsBags({ archived: true })).toBe(false);
  });

  it("an empty place says what it is waiting for, and a blocked one only that nothing is here (an archived place, or one inside it, takes nothing)", () => {
    expect(emptyPlaceWords({ storageBox: false, blocked: false })).toEqual({
      title: "Nothing here yet",
      text: "Add a part or a tool to this place, or add a place inside it.",
      addsBags: false,
    });
    expect(emptyPlaceWords({ storageBox: false, blocked: true })).toEqual({
      title: "Nothing here yet",
      text: null,
      addsBags: false,
    });
  });

  it("an empty storage box offers Add bags unless the page is blocked, and a blocked one invites nothing and draws no button", () => {
    expect(emptyPlaceWords({ storageBox: true, blocked: false })).toEqual({
      title: "No bags yet",
      text: "Add the bags this box holds. Each gets a number and a label of its own.",
      addsBags: true,
    });
    expect(emptyPlaceWords({ storageBox: true, blocked: true })).toEqual({
      title: "No bags yet",
      text: null,
      addsBags: false,
    });
  });
});

describe("what a place page offers: the Add sheet's rows and the row of three come from these keys (amendment 50)", () => {
  const page = (
    kind: string,
    extra: Partial<Parameters<typeof plainActionKeys>[0]> = {},
  ) =>
    plainActionKeys({
      kind,
      archived: false,
      bin: false,
      canAddGrid: false,
      ...extra,
    });

  it("a storage box has Add bags in the slot of Add place inside and Print labels in the label slot", () => {
    expect(page("storage_box")).toEqual([
      "add-part",
      "add-tool",
      "add-bags",
      "check",
      "print-set",
      "edit",
    ]);
  });

  it("an archived storage box has no Add bags but keeps Print labels", () => {
    expect(page("storage_box", { archived: true })).toEqual([
      "add-part",
      "add-tool",
      "check",
      "print-set",
      "edit",
    ]);
  });

  it("a storage box never has Add a grid, Add place inside or Add organiser box", () => {
    const keys = page("storage_box", { canAddGrid: true });
    for (const left of ["add-grid", "add-place", "add-box"]) {
      expect(keys).not.toContain(left);
    }
  });

  it("a bag has Print bag label and no add-place actions", () => {
    expect(page("bag")).toEqual([
      "add-part",
      "add-tool",
      "check",
      "print-bag",
      "edit",
    ]);
  });

  it("every other place keeps the order it had", () => {
    expect(page("shelf", { canAddGrid: true })).toEqual([
      "add-part",
      "add-tool",
      "add-place",
      "add-box",
      "add-grid",
      "check",
      "print",
      "edit",
    ]);
    expect(page("drawer")).toEqual([
      "add-part",
      "add-tool",
      "add-place",
      "check",
      "print",
      "edit",
    ]);
    expect(page("box", { bin: true })).toEqual([
      "add-part",
      "add-tool",
      "check",
      "print",
      "edit",
    ]);
  });
});

describe("a bag's label line (M30)", () => {
  it("says where the label stands, in words", () => {
    expect(labelLine({ state: "none", on: null })).toBe(
      "Label: none printed yet.",
    );
    expect(labelLine({ state: "sent", on: "30 Nov 2026" })).toBe(
      "Label: sent 30 Nov 2026.",
    );
    expect(labelLine({ state: "browser", on: "30 Nov 2026" })).toBe(
      "Label: printed from the browser 30 Nov 2026.",
    );
    expect(labelLine({ state: "failed", on: null })).toBe(
      "Label: not sent. It is waiting in Labels.",
    );
    expect(labelLine({ state: "pending", on: null })).toBe(
      "Label: not confirmed. It is waiting in Labels.",
    );
  });
});

describe("a storage box in the Places tree", () => {
  const node = (
    name: string,
    kind: TreeNode["kind"],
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
    }) as unknown as TreeNode;

  it("counts its bags as it counts a drawer's bins, and leaves the bags as rows", () => {
    const [box] = toPlaceTree([
      node("Box 07", "storage_box", [
        node("Bag 1", "bag"),
        node("Bag 2", "bag"),
        node("Tray", "other"),
      ]),
    ]);
    expect(box?.bagCount).toBe(2);
    expect(box?.children.map((c) => c.name)).toEqual([
      "Bag 1",
      "Bag 2",
      "Tray",
    ]);
    expect(box && holdingText(box)).toBe("2 bags · no items");
  });

  it("has no bag count on a bag, on another place or on a box with none", () => {
    const [bag, shelf, empty] = toPlaceTree([
      node("Bag 1", "bag"),
      node("Shelf", "shelf", [node("Bag 9", "bag")]),
      node("Box 08", "storage_box"),
    ]);
    expect(bag && "bagCount" in bag).toBe(false);
    expect(shelf && "bagCount" in shelf).toBe(false);
    expect(empty && "bagCount" in empty).toBe(false);
  });
});
