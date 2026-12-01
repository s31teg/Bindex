import "server-only";
import { and, desc, inArray, ne } from "drizzle-orm";
import type { LabelState } from "@/lib/bags";
import type { LocationKind } from "@/lib/domain";
import { LABEL_SIZES, type LabelSize } from "@/lib/labels/sizes";
import { formatLooseDate } from "@/lib/loose";
import { labelPrintJobs, locations } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import {
  ConflictError,
  NotFoundError,
  RollMismatchError,
  ValidationError,
} from "@/server/errors";
import { getLocation, listChildren } from "@/server/services/locations";
import { MAX_TARGETS, type PrintJob, previewFor, printLabels } from "./jobs";
import { requireBaseUrl } from "./printers";
import { loadRollState, rollLine } from "./roll-state";
import { choosePrinter, LargeLabelsOffError, printersInOrder } from "./rolls";

/**
 * The labels of a storage box and its places, from the print history: the
 * state of each label, the plan the sheet "Labels for Box 07" shows when it
 * opens, and the press of its print button.
 *
 * Nothing here sends a label by itself. The plan only reads (a place that has
 * no short code yet is given one, as the label popup's preview does), and the
 * press hands each size to `printLabels`, which alone chooses the printer and
 * refuses a roll the label does not fit before anything is recorded. This
 * file never changes, cancels or retries a row of `label_print_jobs` it did
 * not create: a label that waits in Labels (failed, or not confirmed) is sent
 * from Labels, which claims a row before sending it.
 */

/** The most ids `labelStates` takes in one call. */
const MAX_STATE_IDS = 500;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The sizes in the order a sheet shows them: 35 x 15 mm first. */
const SIZE_ORDER: readonly LabelSize[] = LABEL_SIZES;

const sizeRank = (size: LabelSize): number => SIZE_ORDER.indexOf(size);

// --- Label state -----------------------------------------------------------------

/**
 * What the print history says of each place's label: its newest print job (by
 * id) that was not cancelled, unless a job of it is still waiting in Labels. A
 * place with a failed or pending job is "failed" or "pending" (that job's
 * status, the newest such) even when a newer job was sent: Labels sends every
 * waiting job, so a place with one has no checkbox and is not printed from
 * here, whatever happened after. A place with no job is "none". `on` is the
 * date of a label that was sent or printed from the browser, written here on
 * the server. At most 500 ids. Reads only.
 */
export async function labelStates(
  db: Database,
  locationIds: readonly string[],
): Promise<Map<string, LabelState>> {
  if (locationIds.length > MAX_STATE_IDS) {
    throw new ValidationError(
      `Ask for at most ${MAX_STATE_IDS} labels at a time.`,
    );
  }
  const states = new Map<string, LabelState>(
    locationIds.map((id) => [id, { state: "none", on: null }]),
  );
  if (locationIds.length === 0) return states;
  const rows = await db
    .selectDistinctOn([labelPrintJobs.locationId], {
      locationId: labelPrintJobs.locationId,
      status: labelPrintJobs.status,
      sentAt: labelPrintJobs.sentAt,
      createdAt: labelPrintJobs.createdAt,
    })
    .from(labelPrintJobs)
    .where(
      and(
        inArray(labelPrintJobs.locationId, [...locationIds]),
        ne(labelPrintJobs.status, "cancelled"),
      ),
    )
    .orderBy(labelPrintJobs.locationId, desc(labelPrintJobs.id));
  for (const row of rows) {
    if (row.locationId === null || row.status === "cancelled") continue;
    states.set(row.locationId, {
      state: row.status,
      on:
        row.status === "sent" || row.status === "browser"
          ? formatLooseDate(row.sentAt ?? row.createdAt)
          : null,
    });
  }
  // A job that waits in Labels is sent from there, once: it wins over a newer
  // job that was sent (a label printed from the place's own page, say).
  const waiting = await db
    .selectDistinctOn([labelPrintJobs.locationId], {
      locationId: labelPrintJobs.locationId,
      status: labelPrintJobs.status,
    })
    .from(labelPrintJobs)
    .where(
      and(
        inArray(labelPrintJobs.locationId, [...locationIds]),
        inArray(labelPrintJobs.status, ["failed", "pending"]),
      ),
    )
    .orderBy(labelPrintJobs.locationId, desc(labelPrintJobs.id));
  for (const row of waiting) {
    if (row.locationId === null) continue;
    if (row.status === "failed" || row.status === "pending") {
      states.set(row.locationId, { state: row.status, on: null });
    }
  }
  return states;
}

// --- The plan --------------------------------------------------------------------

export type BoxLabelRow = {
  locationId: string;
  name: string;
  kind: LocationKind;
  /** The default size of the row: the box 50 x 40 mm while large labels are on, every other row 35 x 15 mm. */
  size: LabelSize;
  /** The fitted lines as they will print; "50x40" only on the box while large labels are on. */
  lines: { "35x15": string[]; "50x40"?: string[] };
  state: LabelState;
};

export type BoxLabelGroup = {
  size: LabelSize;
  /** The printer this size goes to now. */
  printer: { id: string; name: string } | null;
  held: null | {
    reason: "roll";
    /** RollMismatchError's own sentence. */
    message: string;
    printerId?: string;
    printerName?: string;
    roll?: LabelSize;
    several?: boolean;
  };
};

export type BoxLabelPlan = {
  box: { id: string; code: string | null; name: string };
  /** False: no public address is set, and nothing else is filled. */
  address: boolean;
  /** False: no printer is set up. */
  printer: boolean;
  largeOn: boolean;
  /** The label block's roll line while large labels are on and a printer is set up. */
  rollLine: string | null;
  /** The box first, then its live places in sibling order. */
  rows: BoxLabelRow[];
  /**
   * The sizes that have rows, 35 x 15 mm first. 35 x 15 mm is always there:
   * the box can be printed small instead, whatever the other rows are.
   */
  groups: BoxLabelGroup[];
};

const notAStorageBox = (name: string) =>
  new ValidationError(
    `Labels for a box are printed from a storage box; "${name}" is not one.`,
    { details: { field: "boxId" } },
  );

async function findStorageBox(db: Database, boxIdOrCode: string) {
  const box = await getLocation(db, boxIdOrCode);
  if (!box) {
    throw new NotFoundError("Place not found", {
      details: { location: boxIdOrCode },
    });
  }
  if (box.kind !== "storage_box") throw notAStorageBox(box.name);
  return box;
}

/** The box's live places, in sibling order (archived ones have no label here). */
async function placesOf(db: Database, boxId: string) {
  return listChildren(db, boxId);
}

async function statesOf(
  db: Database,
  ids: readonly string[],
): Promise<Map<string, LabelState>> {
  const all = new Map<string, LabelState>();
  for (let from = 0; from < ids.length; from += MAX_STATE_IDS) {
    for (const [id, state] of await labelStates(
      db,
      ids.slice(from, from + MAX_STATE_IDS),
    )) {
      all.set(id, state);
    }
  }
  return all;
}

type Choice = Pick<BoxLabelGroup, "printer" | "held">;

/** The printer a size goes to now, or why it waits. Reads only. */
async function choiceFor(
  db: Database,
  size: LabelSize,
  hasPrinter: boolean,
): Promise<Choice> {
  if (!hasPrinter) return { printer: null, held: null };
  try {
    const printer = await choosePrinter(db, { size });
    return { printer: { id: printer.id, name: printer.name }, held: null };
  } catch (error) {
    if (!(error instanceof RollMismatchError)) throw error;
    const details = error.details ?? {};
    const printerId =
      typeof details.printerId === "string" ? details.printerId : undefined;
    const printerName =
      typeof details.printerName === "string" ? details.printerName : undefined;
    const roll =
      details.roll === "50x40"
        ? "50x40"
        : details.roll === "35x15"
          ? "35x15"
          : undefined;
    return {
      printer: null,
      held: {
        reason: "roll",
        message: error.message,
        ...(printerId !== undefined && printerName !== undefined
          ? { printerId, printerName, ...(roll ? { roll } : {}) }
          : { several: true }),
      },
    };
  }
}

/**
 * What the sheet "Labels for Box 07" shows when it opens: every label of the
 * box and its live places with the exact text it will print and its state, and,
 * for each size that has a label, the printer it goes to now or why it waits.
 * Nothing is sent and nothing is recorded.
 */
export async function boxLabelPlan(
  db: Database,
  boxIdOrCode: string,
): Promise<BoxLabelPlan> {
  const box = await findStorageBox(db, boxIdOrCode);
  const boxRef = { id: box.id, code: box.code ?? null, name: box.name };
  try {
    await requireBaseUrl(db);
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    return {
      box: boxRef,
      address: false,
      printer: false,
      largeOn: false,
      rollLine: null,
      rows: [],
      groups: [],
    };
  }

  const rolls = await loadRollState(db);
  const printerList = await printersInOrder(db);
  const hasPrinter = printerList.length > 0;
  const places = await placesOf(db, box.id);
  const ids = [box.id, ...places.map((place) => place.id)];
  const states = await statesOf(db, ids);

  const members = [
    {
      id: box.id,
      name: box.name,
      kind: box.kind as LocationKind,
      size: (rolls.enabled ? "50x40" : "35x15") as LabelSize,
    },
    ...places.map((place) => ({
      id: place.id,
      name: place.name,
      kind: place.kind as LocationKind,
      size: "35x15" as LabelSize,
    })),
  ];

  const choices = new Map<LabelSize, Choice>();
  for (const size of SIZE_ORDER) {
    if (size === "50x40" && !rolls.enabled) continue;
    choices.set(size, await choiceFor(db, size, hasPrinter));
  }

  const linesOf = async (
    locationId: string,
    size: LabelSize,
  ): Promise<string[]> => {
    const printerId = choices.get(size)?.printer?.id;
    const preview = await previewFor(
      db,
      { locationId },
      { size, ...(printerId ? { printerId } : {}) },
    );
    return [...preview.lines];
  };

  const rows: BoxLabelRow[] = [];
  for (const member of members) {
    const lines: BoxLabelRow["lines"] = {
      "35x15": await linesOf(member.id, "35x15"),
    };
    if (member.size === "50x40") {
      lines["50x40"] = await linesOf(member.id, "50x40");
    }
    rows.push({
      locationId: member.id,
      name: member.name,
      kind: member.kind,
      size: member.size,
      lines,
      state: states.get(member.id) ?? { state: "none", on: null },
    });
  }

  // The sizes that have a row, and always 35 x 15 mm: the box's label can be
  // printed small instead, and then the sheet needs to know where that goes.
  const sizesWithRows = SIZE_ORDER.filter(
    (size) => size === "35x15" || rows.some((row) => row.size === size),
  );
  // Building the rows may have given the box its short code.
  const fresh = await getLocation(db, box.id);
  return {
    box: { ...boxRef, code: fresh?.code ?? boxRef.code },
    address: true,
    printer: hasPrinter,
    largeOn: rolls.enabled,
    rollLine:
      rolls.enabled && hasPrinter
        ? (rollLine(rolls, printerList)?.line ?? null)
        : null,
    rows,
    groups: sizesWithRows.map((size) => ({
      size,
      printer: choices.get(size)?.printer ?? null,
      held: choices.get(size)?.held ?? null,
    })),
  };
}

// --- The press -------------------------------------------------------------------

export type BoxPrintTarget = { locationId: string; size: LabelSize };

export type BoxGroupResult = {
  size: LabelSize;
  count: number;
  outcome: "sent" | "failed" | "partial" | "held" | "off" | "error";
  printerId: string | null;
  jobs: PrintJob[];
  held?: BoxLabelGroup["held"];
  error?: { message: string };
};

/**
 * Prints the ticked labels of a storage box and its places: one write per
 * size, 35 x 15 mm first, one copy of each. Every size goes through
 * `printLabels`, which chooses the printer and throws before anything is
 * recorded when no printer holds the roll, so a label never reaches a roll it
 * does not fit, whatever the plan said when the sheet opened.
 *
 * Refused before anything is recorded: a place that is not a storage box, no
 * targets, a place named at two sizes, a bag at 50 x 40 mm, a target that is neither the box nor one of its live places, a
 * target whose label is waiting in Labels, and more than 200 targets of one
 * size.
 */
export async function printPlaceLabels(
  db: Database,
  input: {
    boxId: string;
    targets: readonly BoxPrintTarget[];
    actor: string;
  },
): Promise<{ groups: BoxGroupResult[] }> {
  const box = await findStorageBox(db, input.boxId);
  if (input.targets.length === 0) {
    throw new ValidationError("Tick a label to print it.", {
      details: { field: "targets" },
    });
  }
  const places = await placesOf(db, box.id);
  const order = [box.id, ...places.map((place) => place.id)];
  const rank = new Map(order.map((id, index) => [id, index]));

  // The same label twice in one press would print it twice.
  const seen = new Set<string>();
  const targets = input.targets.filter((target) => {
    const key = `${target.size}:${target.locationId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  // One press never prints a label twice, and this sheet never prints a bag
  // large: only the box has a 50 x 40 mm label here.
  const sizeOf = new Map<string, LabelSize>();
  for (const target of targets) {
    const named = sizeOf.get(target.locationId);
    if (named !== undefined && named !== target.size) {
      throw new ValidationError(
        "A label is printed once at a time: name each place at one size.",
        { details: { field: "targets", locationId: target.locationId } },
      );
    }
    sizeOf.set(target.locationId, target.size);
    if (target.size === "50x40" && target.locationId !== box.id) {
      throw new ValidationError(
        "Only the box's label is printed at 50 × 40 mm from this sheet.",
        { details: { field: "targets", locationId: target.locationId } },
      );
    }
  }

  for (const target of targets) {
    if (!UUID.test(target.locationId) || !rank.has(target.locationId)) {
      const [known] = UUID.test(target.locationId)
        ? await db
            .select({ name: locations.name })
            .from(locations)
            .where(inArray(locations.id, [target.locationId]))
        : [];
      throw new ValidationError(
        `${known?.name ?? "A place"} is no longer in ${box.name}. Close this and open it again.`,
        { details: { field: "targets", locationId: target.locationId } },
      );
    }
  }
  const states = await statesOf(db, [
    ...new Set(targets.map((target) => target.locationId)),
  ]);
  for (const target of targets) {
    const state = states.get(target.locationId)?.state;
    if (state === "failed" || state === "pending") {
      const name =
        target.locationId === box.id
          ? box.name
          : (places.find((place) => place.id === target.locationId)?.name ??
            "A place");
      throw new ConflictError(
        `${name}'s label is waiting in Labels: send it from there. Close this and open it again.`,
        {
          details: {
            field: "targets",
            locationId: target.locationId,
            state,
          },
        },
      );
    }
  }
  const bySize = new Map<LabelSize, string[]>();
  for (const target of targets) {
    const list = bySize.get(target.size) ?? [];
    list.push(target.locationId);
    bySize.set(target.size, list);
  }
  for (const list of bySize.values()) {
    if (list.length > MAX_TARGETS) {
      throw new ValidationError(
        `Tick at most ${MAX_TARGETS} labels of one size at a time.`,
        { details: { field: "targets" } },
      );
    }
  }

  const sizes = [...bySize.keys()].sort((a, b) => sizeRank(a) - sizeRank(b));
  const groups: BoxGroupResult[] = [];
  for (const [index, size] of sizes.entries()) {
    const ids = (bySize.get(size) ?? [])
      .slice()
      .sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));
    try {
      const result = await printLabels(db, {
        targets: ids.map((locationId) => ({ locationId, copies: 1 })),
        size,
        actor: input.actor,
      });
      const sent = result.jobs.filter((job) => job.status === "sent").length;
      groups.push({
        size,
        count: ids.length,
        outcome:
          sent === result.jobs.length
            ? "sent"
            : sent === 0
              ? "failed"
              : "partial",
        printerId: result.printerId,
        jobs: result.jobs,
      });
    } catch (error) {
      if (error instanceof RollMismatchError) {
        const details = error.details ?? {};
        groups.push({
          size,
          count: ids.length,
          outcome: "held",
          printerId:
            typeof details.printerId === "string" ? details.printerId : null,
          jobs: [],
          held: {
            reason: "roll",
            message: error.message,
            ...(typeof details.printerId === "string" &&
            typeof details.printerName === "string"
              ? {
                  printerId: details.printerId,
                  printerName: details.printerName,
                  roll: details.roll === "50x40" ? "50x40" : "35x15",
                }
              : { several: true }),
          },
        });
        continue;
      }
      if (error instanceof LargeLabelsOffError) {
        groups.push({
          size,
          count: ids.length,
          outcome: "off",
          printerId: null,
          jobs: [],
        });
        continue;
      }
      // Nothing was recorded for the first group, so the error is the press's.
      if (index === 0) throw error;
      groups.push({
        size,
        count: ids.length,
        outcome: "error",
        printerId: null,
        jobs: [],
        error: {
          message: error instanceof Error ? error.message : "Not sent.",
        },
      });
    }
  }
  return { groups };
}
