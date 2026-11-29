import "server-only";
import { asc, desc } from "drizzle-orm";
import { type LabelSize, sizeWords } from "@/lib/labels/sizes";
import { printers } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import {
  ConflictError,
  RollMismatchError,
  ValidationError,
} from "@/server/errors";
import {
  clearSetting,
  getSetting,
  setSetting,
} from "@/server/services/settings";
import { getDefaultPrinter, getPrinter, type Printer } from "./printers";
import { loadRollState, type RollState, rollOf } from "./roll-state";

export { loadRollState, type RollState, rollOf };

/**
 * Which roll a printer holds, and where a label of a size may go.
 *
 * Nothing is read from the printer to decide a roll: what the owner said is
 * stored per printer in `app_settings` (`labelRolls`), and a printer missing
 * from it holds the 35 x 15 mm roll. While "Print 50 x 40 mm labels too"
 * (`largeLabels`) is off, every printer counts as holding the 35 x 15 mm roll,
 * so a 50 x 40 mm label is never sent. A label is never sent to a roll it does
 * not fit, whichever way it comes (a print, a retry, the API, MCP); a refusal
 * records nothing and sends nothing.
 */

export const LARGE_LABELS_OFF_MESSAGE =
  "50 × 40 mm labels are turned off. Turn them on in Settings, Labels.";

/** A 50 x 40 mm label was asked for while the setting is off. */
export class LargeLabelsOffError extends ValidationError {
  constructor() {
    super(LARGE_LABELS_OFF_MESSAGE, {
      details: { reason: "large-labels-off" },
    });
  }
}

/** The printer to print on when none is named: the default, or an error saying to add one. */
export async function resolvePrinter(
  db: Database,
  printerId?: string,
): Promise<Printer> {
  if (printerId) return getPrinter(db, printerId);
  const printer = await getDefaultPrinter(db);
  if (!printer) {
    throw new ValidationError(
      "No printer is set up. Add one in Settings first.",
    );
  }
  return printer;
}

/** The default printer first, then every other one, oldest first. */
export async function printersInOrder(db: Database): Promise<Printer[]> {
  return db
    .select()
    .from(printers)
    .orderBy(
      desc(printers.isDefault),
      asc(printers.createdAt),
      asc(printers.id),
    );
}

function mismatch(
  size: LabelSize,
  candidates: readonly Printer[],
  state: RollState,
): RollMismatchError {
  const [only] = candidates;
  if (candidates.length === 1 && only) {
    const roll = rollOf(state, only);
    return new RollMismatchError(
      `${only.name} has the ${sizeWords(roll)} roll in, not the ${sizeWords(size)} roll.`,
      {
        details: {
          reason: "roll",
          size,
          printerId: only.id,
          printerName: only.name,
          roll,
        },
      },
    );
  }
  return new RollMismatchError(
    `No printer has the ${sizeWords(size)} roll in.`,
    { details: { reason: "roll", size } },
  );
}

/**
 * The printer a label of `size` goes to.
 *
 * - A 50 x 40 mm label with the setting off is refused.
 * - A 35 x 15 mm label with the setting off goes where it always did (the
 *   named printer, else the default) and nothing is checked.
 * - Otherwise the candidates are the named printer alone, or the default
 *   printer and then every other, oldest first. The first whose roll is
 *   `size` is chosen; if none is, a RollMismatchError (409) names the printer
 *   when there was one candidate.
 */
export async function choosePrinter(
  db: Database,
  input: { size: LabelSize; printerId?: string },
): Promise<Printer> {
  const state = await loadRollState(db);
  if (!state.enabled) {
    if (input.size === "50x40") throw new LargeLabelsOffError();
    return resolvePrinter(db, input.printerId);
  }
  const candidates = input.printerId
    ? [await getPrinter(db, input.printerId)]
    : await printersInOrder(db);
  if (candidates.length === 0) {
    throw new ValidationError(
      "No printer is set up. Add one in Settings first.",
    );
  }
  const fit = candidates.find(
    (printer) => rollOf(state, printer) === input.size,
  );
  if (!fit) throw mismatch(input.size, candidates, state);
  return fit;
}

/**
 * The printer a retried job goes to. The job's own printer is preferred; a
 * printer named explicitly is the only one considered. While the setting is
 * off a 35 x 15 mm job goes exactly where it always did, and a 50 x 40 mm job
 * is refused (it waits, and can be cancelled).
 */
export async function choosePrinterForRetry(
  db: Database,
  input: { size: LabelSize; printerId?: string; jobPrinterId: string | null },
): Promise<Printer> {
  const state = await loadRollState(db);
  if (!state.enabled) {
    if (input.size === "50x40") {
      throw new ConflictError(
        "Not sent: 50 × 40 mm labels are turned off. Turn them on in Settings, Labels, or cancel this label.",
        { details: { reason: "large-labels-off" } },
      );
    }
    return resolvePrinter(
      db,
      input.printerId ?? input.jobPrinterId ?? undefined,
    );
  }
  if (input.printerId) {
    return choosePrinter(db, { size: input.size, printerId: input.printerId });
  }
  if (input.jobPrinterId) {
    try {
      const own = await getPrinter(db, input.jobPrinterId);
      if (rollOf(state, own) === input.size) return own;
    } catch {
      // The job's printer is gone: any printer that fits will do.
    }
  }
  return choosePrinter(db, { size: input.size });
}

/**
 * The last guard before anything is recorded or sent: every label in a batch
 * must fit the roll the printer holds. Throws before a row is written.
 */
export async function assertRollsFit(
  db: Database,
  printer: Printer,
  sizes: Iterable<LabelSize>,
): Promise<void> {
  const state = await loadRollState(db);
  const roll = rollOf(state, printer);
  for (const size of sizes) {
    if (size === "50x40" && !state.enabled) throw new LargeLabelsOffError();
    if (size !== roll) throw mismatch(size, [printer], state);
  }
}

/**
 * Records which roll a printer holds, as the owner said. Printers that no
 * longer exist are dropped from the record. Choosing the 50 x 40 mm roll
 * while the setting is off is refused.
 */
export async function setRoll(
  db: Database,
  printerId: string,
  roll: LabelSize,
): Promise<{ printer: Printer; roll: LabelSize }> {
  const printer = await getPrinter(db, printerId);
  if (roll === "50x40" && !(await loadRollState(db)).enabled) {
    throw new LargeLabelsOffError();
  }
  const [current, all] = await Promise.all([
    getSetting(db, "labelRolls"),
    printersInOrder(db),
  ]);
  const alive = new Set(all.map((row) => row.id));
  const next: Record<string, LabelSize> = {};
  for (const [id, value] of Object.entries(current ?? {})) {
    if (alive.has(id) && id !== printer.id) next[id] = value;
  }
  if (roll === "50x40") next[printer.id] = roll;
  await setSetting(db, "labelRolls", next);
  return { printer, roll };
}

/**
 * Turns "Print 50 x 40 mm labels too" on or off. Turning it off first clears
 * the record of rolls, so every printer is back to the 35 x 15 mm roll and
 * turning it on again starts from there.
 */
export async function setLargeLabels(db: Database, on: boolean): Promise<void> {
  // One transaction: the rolls are never cleared while the setting stays on.
  await db.transaction(async (tx) => {
    if (!on) await clearSetting(tx, "labelRolls");
    await setSetting(tx, "largeLabels", on);
  });
}
