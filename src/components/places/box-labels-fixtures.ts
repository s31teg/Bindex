import type { LabelState } from "@/lib/bags";
import type {
  BoxLabelGroup,
  BoxLabelRow,
} from "@/server/printing/place-labels";
import type { BoxLabelsData } from "./box-labels-model";

/**
 * Plans of Box 07 for the sheet's tests: the sample data of design/screens.md
 * (Box 07 "Cables and cards" with Bag 1 to Bag 4 on Garage / Wall rack) and
 * placeholder addresses. No server, no printer: plain data, as the action
 * answers it.
 */

const none: LabelState = { state: "none", on: null };

export const BOX_ID = "00000000-0000-4000-8000-000000000007";
const BAG_ID = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

const BAG_LINES: [string, string[]][] = [
  ["Bag 1", ["BAG 1", "USB CABLES", ""]],
  ["Bag 2", ["BAG 2", "CHARGERS", ""]],
  ["Bag 3", ["BAG 3", "AUDIO LEADS", ""]],
  ["Bag 4", ["BAG 4", "WALL RACK / BOX 07", "BAG"]],
];

export function boxRow(large: boolean, state: LabelState = none): BoxLabelRow {
  return {
    locationId: BOX_ID,
    name: "Box 07",
    kind: "storage_box",
    size: large ? "50x40" : "35x15",
    lines: {
      "35x15": ["BOX 07", "CABLES AND CARDS", ""],
      ...(large
        ? {
            "50x40": [
              "BOX 07",
              "CABLES AND CARDS",
              "GARAGE /",
              "WALL RACK",
              "STORAGE BOX",
              "4F7HQX",
            ],
          }
        : {}),
    },
    state,
  };
}

export function bagRows(states: LabelState[] = []): BoxLabelRow[] {
  return BAG_LINES.map(([name, lines], index) => ({
    locationId: BAG_ID(index + 1),
    name,
    kind: "bag" as const,
    size: "35x15" as const,
    lines: { "35x15": lines },
    state: states[index] ?? none,
  }));
}

const workshop = { id: "p-workshop", name: "Workshop Zebra" };
const bench = { id: "p-bench", name: "Bench Zebra" };

export const GO_SMALL: BoxLabelGroup = {
  size: "35x15",
  printer: workshop,
  held: null,
};
export const GO_LARGE: BoxLabelGroup = {
  size: "50x40",
  printer: bench,
  held: null,
};

/** The 50 x 40 mm group waits: the one printer has the 35 x 15 mm roll in. */
export const LARGE_WAITS_ONE: BoxLabelGroup = {
  size: "50x40",
  printer: null,
  held: {
    reason: "roll",
    message:
      "Workshop Zebra has the 35 × 15 mm roll in, not the 50 × 40 mm roll.",
    printerId: workshop.id,
    printerName: workshop.name,
    roll: "35x15",
  },
};
/** The 35 x 15 mm group waits: the one printer has the 50 x 40 mm roll in. */
export const SMALL_WAITS_ONE: BoxLabelGroup = {
  size: "35x15",
  printer: null,
  held: {
    reason: "roll",
    message:
      "Workshop Zebra has the 50 × 40 mm roll in, not the 35 × 15 mm roll.",
    printerId: workshop.id,
    printerName: workshop.name,
    roll: "50x40",
  },
};
export const LARGE_WAITS_SEVERAL: BoxLabelGroup = {
  size: "50x40",
  printer: null,
  held: {
    reason: "roll",
    message: "No printer has the 50 × 40 mm roll in.",
    several: true,
  },
};
export const SMALL_WAITS_SEVERAL: BoxLabelGroup = {
  size: "35x15",
  printer: null,
  held: {
    reason: "roll",
    message: "No printer has the 35 × 15 mm roll in.",
    several: true,
  },
};

export function plan(overrides: Partial<BoxLabelsData> = {}): BoxLabelsData {
  const largeOn = overrides.largeOn ?? false;
  return {
    box: { id: BOX_ID, code: "4F7HQX", name: "Box 07" },
    address: true,
    printer: true,
    largeOn,
    rollLine: null,
    rows: [boxRow(largeOn), ...bagRows()],
    groups: largeOn ? [GO_SMALL, GO_LARGE] : [GO_SMALL],
    afterPrint: "close",
    ...overrides,
  };
}
