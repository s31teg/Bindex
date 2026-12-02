import { rectToCells } from "@/lib/bin-grid";
import type { BinData, BinGridData } from "./bin-model";
import type { CompartmentItem } from "./model";

/** Drawer 2 of design/screens.md as the tests of the Gridfinity screens read it. */
export const tool = (name: string): CompartmentItem => ({
  itemId: `item-${name}`,
  name,
  spec: null,
  material: null,
  pictureChoice: null,
  qty: 1,
  minQty: null,
  minQtyInForce: null,
  state: "ok",
  unit: "pcs",
  kind: "tool",
  href: "/i/X",
});

export function bin(
  id: string,
  name: string,
  col: number,
  row: number,
  across: number,
  deep: number,
  place: string,
  items: CompartmentItem[] = [],
  heightUnits: number | null = null,
): BinData {
  const r = rectToCells({ col, row, across, deep });
  return {
    id,
    code: id.toUpperCase().padEnd(6, "X"),
    name,
    rowIdx: r.rowIdx,
    colIdx: r.colIdx,
    rowSpan: r.rowSpan,
    colSpan: r.colSpan,
    place,
    size: `${across}×${deep}`,
    heightUnits,
    items,
  };
}

export const DRAWER_BINS: BinData[] = [
  bin("b1", "Bin 1", 0, 0, 1, 5, "A1-A5", [tool("2.5 mm hex driver")], 6),
  bin("b2", "Bin 2", 1, 0, 1, 5, "B1-B5", [tool("3 mm hex driver")], 6),
  bin("b3", "Bin 3", 2, 0, 1, 5, "C1-C5", [tool("T10 Torx driver")], 6),
  bin("b4", "Bin 4", 3, 0, 2, 2, "D1-E2", [], 6),
  bin("b5", "Bin 5", 5, 0, 1, 1, "F1", [], 3),
  bin("b6", "Bin 6", 6, 0, 1, 1, "G1", [], 3),
];

export const OFF_GRID: BinData = {
  ...bin("b9", "Bin 9", 0, 0, 2, 2, "", [], null),
  rowIdx: null,
  colIdx: null,
  place: null,
};

export const GRID: BinGridData = {
  id: "00000000-0000-4000-8000-0000000000d2",
  name: "Drawer 2",
  code: "DRAWR2",
  rows: 12,
  cols: 18,
  bins: DRAWER_BINS,
  offGrid: [OFF_GRID],
  newBinHeight: 6,
  nextBinNumber: 10,
};
