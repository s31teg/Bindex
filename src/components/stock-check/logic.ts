import type { CheckLineView } from "./types";

export const lineKey = (locationId: string, itemId: string) =>
  `${locationId}.${itemId}`;

/**
 * The number a count is compared with: what the system holds now. It is the
 * snapshot taken when the check began, unless stock moved since (a take-out
 * during the check), when counting against the snapshot would mislead.
 */
export const expectedNow = (line: CheckLineView) => line.currentQty;

export const isCounted = (line: CheckLineView) => line.countedQty !== null;

/** How a count compares with what was expected, in words and as a signed number. */
export function describeDifference(
  counted: number,
  expected: number,
): { text: string; signed: string; kind: "fewer" | "more" | "match" } {
  const difference = counted - expected;
  if (difference === 0) {
    return { text: "Matches what was expected", signed: "0", kind: "match" };
  }
  const amount = Math.abs(difference);
  return difference < 0
    ? {
        text: `${amount} fewer than expected`,
        signed: `−${amount}`,
        kind: "fewer",
      }
    : {
        text: `${amount} more than expected`,
        signed: `+${amount}`,
        kind: "more",
      };
}

/**
 * The next line to count after `fromKey`, wrapping round, skipping counted
 * lines (and the line itself unless it is the only one left). Null when
 * nothing else is left to count.
 */
export function nextUncounted(
  lines: readonly CheckLineView[],
  fromKey: string | null,
  /** Keys to treat as counted already (the line just saved, before the page refreshes). */
  alsoCounted: readonly string[] = [],
): CheckLineView | null {
  if (lines.length === 0) return null;
  const start = Math.max(
    0,
    lines.findIndex((line) => line.key === fromKey),
  );
  for (let step = 1; step <= lines.length; step++) {
    const line = lines[(start + step) % lines.length];
    if (!line) continue;
    if (line.key === fromKey && alsoCounted.includes(line.key)) continue;
    if (!isCounted(line) && !alsoCounted.includes(line.key)) return line;
  }
  return null;
}

/** The line that opens first: the one asked for, else the first not yet counted, else the first. */
export function openingLine(
  lines: readonly CheckLineView[],
  want: { line?: string | null; place?: string | null },
): CheckLineView | null {
  const exact = want.line ? lines.find((line) => line.key === want.line) : null;
  if (exact) return exact;
  const here = want.place
    ? lines.filter((line) => line.locationId === want.place)
    : [];
  const inPlace = here.find((line) => !isCounted(line)) ?? here[0];
  if (inPlace) return inPlace;
  return lines.find((line) => !isCounted(line)) ?? lines[0] ?? null;
}

export type CellProgress = "counted" | "remaining" | "partial" | "none";

/** Where a compartment stands: counted, still to count, partly counted, or nothing to count there. */
export function cellProgress(
  lines: readonly CheckLineView[],
  locationId: string,
): CellProgress {
  const here = lines.filter((line) => line.locationId === locationId);
  if (here.length === 0) return "none";
  const done = here.filter(isCounted).length;
  if (done === here.length) return "counted";
  return done === 0 ? "remaining" : "partial";
}

/** The first line to show when a cell is chosen: the first not yet counted, else the first. */
export function lineForCell(
  lines: readonly CheckLineView[],
  locationId: string,
): CheckLineView | null {
  const here = lines.filter((line) => line.locationId === locationId);
  return here.find((line) => !isCounted(line)) ?? here[0] ?? null;
}

export type ReviewRow = {
  line: CheckLineView;
  /** What Finish will set the line to: the server's commitQty, or 0 for a line treated as zero. */
  target: number;
  /** True for a line the person did not count and chose to treat as zero. */
  assumedZero: boolean;
  /**
   * The count against the stock when the line was counted, in words ("4 fewer
   * than expected"); `signed` is the change Finish makes: target minus the stock now.
   */
  difference: ReturnType<typeof describeDifference>;
  /** A short note that makes the numbers add up when stock moved after the count, else null. */
  sinceCount: string | null;
};

export type Review = {
  rows: ReviewRow[];
  uncounted: number;
  /** Lines whose stock will change when the check is finished (the rows listed). */
  willChange: number;
};

/**
 * "2 taken out since you counted 125" or "5 added since you counted 20": the
 * movements recorded after a count, which Finish keeps on top of it.
 */
export function sinceCountText(
  movedSinceCount: number,
  countedQty: number,
): string | null {
  if (movedSinceCount === 0) return null;
  return movedSinceCount < 0
    ? `${-movedSinceCount} taken out since you counted ${countedQty}`
    : `${movedSinceCount} added since you counted ${countedQty}`;
}

/**
 * What finishing would do, as the server worked it out. A line is listed when
 * its commit quantity (`commitQty`, or 0 for a line treated as zero) is not
 * the stock now: exactly the lines that get a movement. A count that matched
 * the stock when it was made, with stock moving only afterwards, is not listed.
 * The words compare the count with the stock when the line was counted.
 */
export function reviewOf(
  lines: readonly CheckLineView[],
  treatUncountedAsZero: boolean,
): Review {
  const rows: ReviewRow[] = [];
  let uncounted = 0;
  for (const line of lines) {
    const counted = line.countedQty;
    if (counted === null) uncounted += 1;
    if (counted === null && !treatUncountedAsZero) continue;
    const target = counted === null ? 0 : (line.commitQty ?? counted);
    if (target === line.currentQty) continue;
    const words = describeDifference(
      counted ?? 0,
      line.currentQty - line.movedSinceCount,
    );
    const change = target - line.currentQty;
    rows.push({
      line,
      target,
      assumedZero: counted === null,
      difference: {
        ...words,
        signed: change < 0 ? `−${-change}` : `+${change}`,
      },
      sinceCount:
        counted === null ? null : sinceCountText(line.movedSinceCount, counted),
    });
  }
  return { rows, uncounted, willChange: rows.length };
}
