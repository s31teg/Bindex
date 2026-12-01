import type { Note } from "@/components/printing/note";
import { type LabelState, labelStateWords } from "@/lib/bags";
import { type LabelSize, sizeWords } from "@/lib/labels/sizes";
import type {
  BoxLabelGroup,
  BoxLabelPlan,
  BoxLabelRow,
} from "@/server/printing/place-labels";

/**
 * The sheet "Labels for Box 07" as plain data: which rows have a checkbox,
 * what is ticked, what each section says, what the print button says and what
 * it sends. No React and no clock: the dates in a row's state are text the
 * server wrote. The sheet (`box-labels-sheet.tsx`) only draws what this says.
 */

/** What the sheet loads: the plan, and the "After printing" setting it closes by. */
export type BoxLabelsData = BoxLabelPlan & { afterPrint: "close" | "stay" };

/**
 * What the owner has done in the sheet since it opened, kept across a reload
 * of the plan: the tick of each row, the state each tick was made against and
 * the rows moved to 35 x 15 mm ("Print it at 35 x 15 mm instead").
 */
export type SheetMemory = {
  ticks: Record<string, boolean>;
  /** The state key of each row when its tick was last set. */
  seen: Record<string, string>;
  /** Rows the owner moved to the small size during this visit. */
  small: Record<string, true>;
};

export const EMPTY_MEMORY: SheetMemory = { ticks: {}, seen: {}, small: {} };

const stateKey = (state: LabelState): string => `${state.state}|${state.on}`;

/** A row has a checkbox only when a printer is set up and its label is not waiting in Labels. */
export function hasCheckbox(plan: BoxLabelPlan, row: BoxLabelRow): boolean {
  return plan.printer && labelStateWords(row.state).tickable;
}

/** A row starts ticked only when it has a checkbox and no label yet. */
export function defaultTick(plan: BoxLabelPlan, row: BoxLabelRow): boolean {
  return hasCheckbox(plan, row) && labelStateWords(row.state).ticked;
}

/**
 * The memory after a (re)load. A row whose state did not change keeps the
 * owner's tick and the size "instead" gave it; a row whose state changed (or
 * that is new) takes its default.
 */
export function reconcile(
  previous: SheetMemory | null,
  plan: BoxLabelPlan,
): SheetMemory {
  const next: SheetMemory = { ticks: {}, seen: {}, small: {} };
  for (const row of plan.rows) {
    const key = stateKey(row.state);
    const kept =
      previous !== null &&
      previous.seen[row.locationId] === key &&
      row.locationId in previous.ticks;
    next.seen[row.locationId] = key;
    next.ticks[row.locationId] = kept
      ? hasCheckbox(plan, row) && (previous.ticks[row.locationId] ?? false)
      : defaultTick(plan, row);
    if (kept && previous.small[row.locationId]) {
      next.small[row.locationId] = true;
    }
  }
  return next;
}

/** One row as the sheet draws it, at the size it will print. */
export type SheetRow = {
  locationId: string;
  name: string;
  size: LabelSize;
  /** The lines it will print, empty ones left out, joined by " · ". */
  text: string;
  /** The same lines for the checkbox's description: joined by ", ". */
  spoken: string;
  stateWord: string;
  checkbox: boolean;
  ticked: boolean;
  /** The box's row while it prints 50 x 40 mm. */
  isBox: boolean;
};

const nonEmpty = (lines: readonly string[]): string[] =>
  lines.map((line) => line.trim()).filter((line) => line !== "");

/** The size a row prints at now: the plan's, or 35 x 15 mm when the owner chose "instead" for it. */
export function sizeOf(row: BoxLabelRow, memory: SheetMemory): LabelSize {
  return memory.small[row.locationId] ? "35x15" : row.size;
}

export function sheetRows(plan: BoxLabelPlan, memory: SheetMemory): SheetRow[] {
  return plan.rows.map((row) => {
    const size = sizeOf(row, memory);
    const lines = nonEmpty(
      size === "50x40"
        ? (row.lines["50x40"] ?? row.lines["35x15"])
        : row.lines["35x15"],
    );
    const checkbox = hasCheckbox(plan, row);
    return {
      locationId: row.locationId,
      name: row.name,
      size,
      text: lines.join(" · "),
      spoken: lines.join(", "),
      stateWord: labelStateWords(row.state).word,
      checkbox,
      ticked: checkbox && (memory.ticks[row.locationId] ?? false),
      isBox: row.locationId === plan.box.id,
    };
  });
}

/** What a held section says and offers, drawn as a `Note` with its own `roll`. */
export type HeldNote = Note & {
  roll: NonNullable<Note["roll"]>;
};

export type SheetSection = {
  size: LabelSize;
  /** "35 × 15 mm · 4 labels": every row of the section, ticked or not. */
  heading: string;
  rows: SheetRow[];
  ticked: number;
  /** The printer this size goes to now; null when it waits or none is set up. */
  group: BoxLabelGroup | null;
  /** The section's held note, while it waits and one of its rows is ticked. */
  held: HeldNote | null;
  /** The box's row sits in a waiting 50 x 40 mm section: "Print it at 35 × 15 mm instead" is offered. */
  instead: boolean;
  /** Large labels are off: the line and the link to the switch ("Turn on 50 × 40 mm labels"). */
  largeOffLine: string | null;
};

const count = (n: number): string => `${n} ${n === 1 ? "label" : "labels"}`;

/** The section's "waits" sentence and, with it, the roll refusal's data. */
function heldNote(group: BoxLabelGroup, ticked: number): HeldNote | null {
  const held = group.held;
  if (!held || ticked === 0) return null;
  const lead =
    ticked === 1 ? "This label waits" : `These ${ticked} labels wait`;
  if (held.printerId && held.printerName && !held.several) {
    const roll = held.roll ?? "35x15";
    return {
      tone: "warn",
      text: `${lead}: ${held.printerName} has the ${sizeWords(roll)} roll in.`,
      roll: {
        printerId: held.printerId,
        printerName: held.printerName,
        load: group.size,
      },
    };
  }
  return {
    tone: "warn",
    text: `${lead}: no printer has the ${sizeWords(group.size)} roll in.`,
    link: { href: "/settings/printer", label: "Printer settings" },
    roll: { load: group.size, several: true },
  };
}

export const LARGE_OFF_LINE = (box: string): string =>
  `50 × 40 mm labels are turned off in Settings, Labels, so ${box}'s label is 35 × 15 mm too.`;

/** One section per size that has a row, 35 x 15 mm first. */
export function sections(
  plan: BoxLabelPlan,
  memory: SheetMemory,
): SheetSection[] {
  const rows = sheetRows(plan, memory);
  const out: SheetSection[] = [];
  for (const size of ["35x15", "50x40"] as const) {
    const mine = rows.filter((row) => row.size === size);
    if (mine.length === 0) continue;
    const group = plan.groups.find((entry) => entry.size === size) ?? null;
    const ticked = mine.filter((row) => row.ticked).length;
    out.push({
      size,
      heading: `${sizeWords(size)} · ${count(mine.length)}`,
      rows: mine,
      ticked,
      group,
      held: group ? heldNote(group, ticked) : null,
      instead:
        size === "50x40" &&
        group?.held != null &&
        mine.some((row) => row.isBox),
      largeOffLine:
        size === "35x15" && !plan.largeOn && mine.some((row) => row.isBox)
          ? LARGE_OFF_LINE(plan.box.name)
          : null,
    });
  }
  return out;
}

/** "Print it at 35 x 15 mm instead": the box's row moves to the small size for this visit. */
export function printSmallInstead(
  memory: SheetMemory,
  plan: BoxLabelPlan,
): SheetMemory {
  return {
    ...memory,
    small: { ...memory.small, [plan.box.id]: true },
  };
}

export function tick(
  memory: SheetMemory,
  locationId: string,
  on: boolean,
): SheetMemory {
  return { ...memory, ticks: { ...memory.ticks, [locationId]: on } };
}

/** What one press of the sheet's print button answers (`printBoxLabelsHandler`). */
export type PressAnswer = {
  note: Note;
  /** Every group of the press was sent. */
  allSent: boolean;
  /**
   * The places this press recorded a job for, sent or failed: not "the places
   * whose label really came out". The sheet unticks them: a label printed again
   * on the day it was first printed has the same state before and after, so the
   * state alone cannot say its tick was used.
   */
  recorded: string[];
};

/**
 * Clears the tick of labels that a press just wrote. A label printed again on
 * the day it was first printed reads the same before and after ("Sent 30 Nov
 * 2026"), so `reconcile` would keep its tick and the sheet would offer the same
 * label again and never close by itself.
 */
export function untick(
  memory: SheetMemory,
  locationIds: readonly string[],
): SheetMemory {
  if (locationIds.length === 0) return memory;
  const ticks = { ...memory.ticks };
  for (const id of locationIds) ticks[id] = false;
  return { ...memory, ticks };
}

// --- The footer ------------------------------------------------------------------

export type Footer = {
  /** No print button at all: no printer is set up, or no address. */
  button: null | {
    label: string;
    variant: "primary" | "secondary";
    disabled: boolean;
  };
  /** The labels a press sends, in the rows' order. */
  targets: { locationId: string; size: LabelSize }[];
  /** N: ticked labels whose size can go now. */
  now: number;
  /** W: ticked labels whose size waits. */
  waiting: number;
};

/** Whether a size can be sent now: it has no held note and a printer is set up. */
function canGo(plan: BoxLabelPlan, size: LabelSize): boolean {
  const group = plan.groups.find((entry) => entry.size === size);
  return plan.printer && !(group?.held != null);
}

/**
 * The print button (11.2). N is the ticked labels whose size can go now and W
 * the ticked labels whose size waits; a row with no checkbox is in neither.
 * A press sends the N labels, or, when N is 0, the W labels (the press checks
 * again and says what it finds).
 */
export function footerFor(
  plan: BoxLabelPlan,
  memory: SheetMemory,
  busy = false,
): Footer {
  if (!plan.address || !plan.printer) {
    return { button: null, targets: [], now: 0, waiting: 0 };
  }
  const rows = sheetRows(plan, memory).filter((row) => row.ticked);
  const now = rows.filter((row) => canGo(plan, row.size));
  const waiting = rows.filter((row) => !canGo(plan, row.size));
  const send = now.length > 0 ? now : waiting;
  const targets = send.map((row) => ({
    locationId: row.locationId,
    size: row.size,
  }));
  const base = { targets, now: now.length, waiting: waiting.length };
  if (busy) {
    return {
      ...base,
      button: { label: "Sending…", variant: "primary", disabled: true },
    };
  }
  if (rows.length === 0) {
    return {
      ...base,
      button: { label: "Print labels", variant: "primary", disabled: true },
    };
  }
  if (now.length > 0 && waiting.length === 0) {
    return {
      ...base,
      button: {
        label: `Print ${count(now.length)}`,
        variant: "primary",
        disabled: false,
      },
    };
  }
  const size = send[0]?.size ?? "35x15";
  return {
    ...base,
    button: {
      label: `Print ${count(send.length)} of ${sizeWords(size)}`,
      variant: now.length > 0 ? "primary" : "secondary",
      disabled: false,
    },
  };
}

/** The ticked labels there are, whatever their size. */
export function tickedCount(plan: BoxLabelPlan, memory: SheetMemory): number {
  return sheetRows(plan, memory).filter((row) => row.ticked).length;
}

/**
 * Whether the sheet may close by itself after a press: every group of the
 * press was sent and nothing ticked is left once the plan has been loaded
 * again.
 */
export function mayClose(
  allSent: boolean,
  plan: BoxLabelPlan,
  memory: SheetMemory,
): boolean {
  return allSent && tickedCount(plan, memory) === 0;
}

/** The text of "The 50 × 40 mm roll is in" without its step for a button this sheet does not have. */
export function savedRollWords(text: string): string {
  const saved = /^Saved: .*? roll in\./.exec(text);
  return saved ? saved[0] : text;
}

/** The checkbox's description: "Prints BAG 1, USB CABLES. No label yet." */
export function describeRow(row: SheetRow): string {
  return `Prints ${row.spoken}. ${row.stateWord}.`;
}
