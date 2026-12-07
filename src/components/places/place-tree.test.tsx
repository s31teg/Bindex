import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PlaceTreeNode } from "./model";
import { PlaceTree } from "./place-tree";

vi.mock("next/navigation", () => ({
  useSelectedLayoutSegment: () => null,
}));

const node = (
  name: string,
  kind: PlaceTreeNode["kind"],
  extra: Partial<PlaceTreeNode> = {},
): PlaceTreeNode => ({
  id: name,
  code: name.replace(/\W/g, "").toUpperCase().padEnd(6, "X").slice(0, 6),
  kind,
  name,
  description: null,
  itemCount: 0,
  lowCount: 0,
  outCount: 0,
  children: [],
  ...extra,
});

describe("PlaceTree with a Gridfinity drawer", () => {
  const html = renderToStaticMarkup(
    <PlaceTree
      nodes={[
        node("Garage", "room", {
          children: [
            node("Drawer 2", "drawer", {
              gridKind: "bins",
              binCount: 12,
              itemCount: 3,
              lowCount: 1,
              children: [],
            }),
            node("Drawer 3", "drawer", { gridKind: "bins" }),
          ],
        }),
      ]}
    />,
  );

  it("says how many bins the drawer has in its summary", () => {
    expect(html).toContain("12 bins · 3 items · 1 low");
  });

  it("has no row for a bin and no chevron for a drawer with only bins", () => {
    expect(html).not.toContain("Bin 1");
    expect(html).not.toContain("Show places inside Drawer 2");
    // a drawer with a grid and no bin says what it said before
    expect(html).toContain("Empty");
  });
});

describe("PlaceTree with loose contents", () => {
  const html = renderToStaticMarkup(
    <PlaceTree
      nodes={[
        node("Garage", "room", {
          hasLoose: true,
          children: [
            node("Drawer 2", "drawer", {
              gridKind: "bins",
              binCount: 12,
              hasLoose: true,
            }),
            node("Drawer 3", "drawer", { gridKind: "bins", binCount: 4 }),
            node("Shelf", "shelf", { hasLoose: true }),
            node("Cabinet", "cabinet", {
              itemCount: 2,
              lowCount: 1,
              hasLoose: true,
            }),
            node("Bench", "other"),
          ],
        }),
      ]}
    />,
  );

  it("says loose contents where a place with a bin grid said no items", () => {
    expect(html).toContain("12 bins · loose contents");
    expect(html).toContain("4 bins · no items");
  });

  it("says Loose contents where a place said Empty, and keeps Empty for one with none", () => {
    expect(html).toContain(">Loose contents<");
    expect(html).toContain(">Empty<");
  });

  it("leaves a place with counted items as it was", () => {
    expect(html).toContain("2 items · 1 low");
    expect(html).not.toContain("2 items · loose");
  });
});

describe("PlaceTree as columns (D16)", () => {
  const tree = [
    node("Box 05", "box"),
    node("Office", "room", {
      children: [
        node("Shelf A", "shelf", { children: [node("Box 01", "box")] }),
      ],
    }),
    node("Bag 9", "bag"),
    node("Garage", "room", {
      children: [
        node("Tool cabinet", "cabinet", {
          children: [node("Drawer 1", "drawer")],
        }),
      ],
    }),
  ];
  const html = renderToStaticMarkup(<PlaceTree nodes={tree} columns />);
  const at = html.indexOf("data-place-columns");
  const list = html.slice(0, html.lastIndexOf("<nav", at));
  const columns = html.slice(html.lastIndexOf("<nav", at));

  it("draws one column per top-level place, rooms first", () => {
    expect(html.match(/data-place-columns/g)).toHaveLength(1);
    expect(html.match(/data-place-column=/g)).toHaveLength(4);
    const order = ["OFFICE", "GARAGE", "BOX05X", "BAG9XX"].map((code) =>
      columns.indexOf(`href="/places/${code}"`),
    );
    expect(order.every((n) => n > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("makes each column's top row an h2 and no other row", () => {
    expect(columns).toMatch(/<h2[^>]*><a[^>]*aria-label="Room Office, /);
    expect(html.match(/<h2/g)).toHaveLength(4);
    expect(list).not.toContain("<h2");
  });

  it("hides the list from 1024 px and shows the columns from it", () => {
    expect(list).toContain("lg:hidden");
    expect(list).toContain("Shelf A");
    expect(columns).toContain("hidden lg:block");
  });

  it("uses auto-fill with items at the start, never auto-fit", () => {
    expect(columns).toContain(
      "grid-cols-[repeat(auto-fill,minmax(18rem,1fr))]",
    );
    expect(columns).toContain("items-start");
    expect(columns).not.toContain("auto-fit");
  });

  it("gives 1, 2, 5 and 12 rooms 1, 2, 5 and 12 columns", () => {
    for (const n of [1, 2, 5, 12]) {
      const rooms = Array.from({ length: n }, (_, i) =>
        node(`Room ${i}`, "room"),
      );
      const out = renderToStaticMarkup(<PlaceTree nodes={rooms} columns />);
      expect(out.match(/data-place-column=/g)).toHaveLength(n);
      expect(out.match(/<h2/g)).toHaveLength(n);
    }
  });

  it("draws every row open, in both renderings", () => {
    expect(html.split("Hide places inside Office")).toHaveLength(3);
    expect(html.split("Hide places inside Shelf A")).toHaveLength(3);
    expect(html).not.toContain("Show places inside");
  });

  it("marks no row", () => {
    expect(html).not.toContain("aria-current");
  });

  it("draws the empty state once and no columns without places", () => {
    const empty = renderToStaticMarkup(<PlaceTree nodes={[]} columns />);
    expect(empty.match(/No places yet/g)).toHaveLength(1);
    expect(empty).not.toContain("data-place-columns");
  });

  it("changes nothing without columns", () => {
    const plain = renderToStaticMarkup(<PlaceTree nodes={tree} />);
    expect(plain).not.toContain("data-place-columns");
    expect(plain).not.toContain("<h2");
    expect(plain).not.toContain("lg:hidden");
  });
});
