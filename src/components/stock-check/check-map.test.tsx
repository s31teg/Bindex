import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CheckMap } from "./check-map";
import type { CheckBoxView, CheckLineView } from "./types";

function line(
  locationId: string,
  itemId: string,
  expectedQty: number,
  countedQty: number | null,
): CheckLineView {
  return {
    key: `${locationId}.${itemId}`,
    itemId,
    locationId,
    itemName: `Item ${itemId}`,
    itemSpec: null,
    itemCode: null,
    unit: "pcs",
    place: `Drawer 2 / ${locationId}`,
    placeName: locationId,
    expectedQty,
    countedQty,
    currentQty: expectedQty,
    movedSinceCount: 0,
    commitQty: countedQty === null ? null : countedQty,
    photoSrc: null,
    itemPictureChoice: null,
  };
}

const box: CheckBoxView = {
  id: "box",
  name: "Box 01",
  rows: 1,
  cols: 2,
  cells: [
    { id: "A1", rowIdx: 0, colIdx: 0, rowSpan: 1, colSpan: 1, name: "A1" },
    { id: "B1", rowIdx: 0, colIdx: 1, rowSpan: 1, colSpan: 1, name: "B1" },
  ],
};

describe("CheckMap of a drawer's bins", () => {
  const cell = (
    id: string,
    name: string,
    col: number,
    row: number,
    across: number,
    deep: number,
  ) => ({
    id,
    name,
    rowIdx: row * 2,
    colIdx: col * 2,
    rowSpan: deep * 2,
    colSpan: across * 2,
  });
  const drawer: CheckBoxView = {
    id: "drawer",
    name: "Drawer 2",
    gridKind: "bins",
    rows: 12,
    cols: 18,
    cells: [
      cell("b1", "Bin 1", 0, 0, 1, 5),
      cell("b2", "Bin 2", 1, 0, 1, 5),
      cell("b3", "Bin 3", 2, 0, 1, 5),
      // a half bin: the right half of F3
      {
        id: "b14",
        name: "Bin 14",
        rowIdx: 4,
        colIdx: 11,
        rowSpan: 2,
        colSpan: 1,
      },
    ],
  };
  const lines = [
    line("b1", "a", 1, 1),
    line("b2", "b", 1, null),
    line("b3", "c", 1, null),
  ];
  const html = renderToStaticMarkup(
    <CheckMap box={drawer} lines={lines} currentId="b2" onSelect={() => {}} />,
  );

  it("says each bin's state in words, with its name", () => {
    expect(html).toContain('aria-label="Bin 1, counted"');
    expect(html).toContain('aria-label="Bin 2, current, not counted"');
    expect(html).toContain('aria-label="Bin 14, nothing to count"');
    expect(html).toContain(">now<");
  });

  it("draws free units dashed and inert, a split unit for the half bin, and Front under it", () => {
    expect(html).toContain('aria-label="D1, free unit"');
    expect(html).toContain("border-dashed");
    expect(html).toContain("F3, left half, free");
    expect(html).toContain(">Front<");
    expect(html).toContain("Free unit");
    // only bins with something to count are buttons
    expect(html.match(/<button/g)).toHaveLength(3);
  });

  it("labels the units, not the cells: nine letters, six numbers", () => {
    for (const letter of ["A", "I"]) expect(html).toContain(`>${letter}<`);
    expect(html).not.toContain(">J<");
    expect(html).toContain(">6<");
    expect(html).not.toContain(">7<");
  });

  it("draws the organiser box's map with no Front and no free unit in its key", () => {
    const organiser = renderToStaticMarkup(
      <CheckMap box={box} lines={[]} currentId={null} onSelect={() => {}} />,
    );
    expect(organiser).not.toContain("Front");
    expect(organiser).not.toContain("Free unit");
  });
});
