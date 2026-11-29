import "server-only";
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
