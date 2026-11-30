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
