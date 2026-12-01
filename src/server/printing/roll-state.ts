import "server-only";
import { sizeWords } from "@/lib/labels";
import type { LabelSize } from "@/lib/labels/sizes";
import type { Database } from "@/server/db/types";
import { getSetting } from "@/server/services/settings";

/**
 * The owner's word on rolls, read from `app_settings`. Kept apart from
 * `rolls.ts` so `printers.ts` can read it without importing the rule that
 * itself needs `printers.ts`.
 */

/** The setting and the owner's word on each printer's roll, read once. */
export interface RollState {
  /** "Print 50 x 40 mm labels too". */
  enabled: boolean;
  /** Printer id to the roll the owner said it holds (only 50 x 40 mm is ever stored). */
  rolls: Readonly<Record<string, LabelSize>>;
}

export async function loadRollState(db: Database): Promise<RollState> {
  const [enabled, rolls] = await Promise.all([
    getSetting(db, "largeLabels"),
    getSetting(db, "labelRolls"),
  ]);
  return { enabled: enabled === true, rolls: rolls ?? {} };
}

/** The roll a printer holds: what was said while the setting is on, else the 35 x 15 mm roll. */
export function rollOf(state: RollState, printer: { id: string }): LabelSize {
  return state.enabled ? (state.rolls[printer.id] ?? "35x15") : "35x15";
}

/**
 * The roll line above the print buttons, and which size is the primary button.
 * One printer: "ZD420-203dpi has the 35 × 15 mm roll in." Several: for each
 * size the printer it goes to, or that none has the roll. Null with no printer.
 * Each size goes to the first printer holding its roll, the default first.
 */
export function rollLine(
  state: RollState,
  printers: readonly { id: string; name: string }[],
): { line: string; primary: LabelSize } | null {
  const [first] = printers;
  if (!first) return null;
  const primary = rollOf(state, first);
  if (printers.length === 1) {
    return {
      line: `${first.name} has the ${sizeWords(primary)} roll in.`,
      primary,
    };
  }
  const sizes: LabelSize[] = ["35x15", "50x40"];
  const line = sizes
    .map((size) => {
      const printer = printers.find(
        (candidate) => rollOf(state, candidate) === size,
      );
      return printer
        ? `${sizeWords(size)} prints on ${printer.name}.`
        : `No printer has the ${sizeWords(size)} roll in.`;
    })
    .join(" ");
  return { line, primary };
}
