/**
 * What the Gridfinity screens say when a bin service refuses. The services'
 * sentences are already written for the owner (they name the bins, the units
 * and the way out: design 7), so a refusal shows its own sentence; what this
 * adds is the link out of an open stock check, the words of a refused Undo, and
 * the one sentence that is the screen's (a network failure comes from the
 * runner).
 */

import { type RefusalLine, sentence } from "./refusals";

/** The parts of a refusal these helpers read; a runner's Failure has them. */
export type BinRefusal = {
  message: string;
  code?: string;
  details?: Record<string, unknown>;
};

/**
 * A refused change as a line: the service's sentence, and for an open stock check
 * the way out, a link to the check. ("A stock check of Drawer 2 is open. Finish
 * or abandon it, then move the bin.")
 */
export function binRefusal(refusal: BinRefusal): RefusalLine {
  const checkId = refusal.details?.checkId;
  if (refusal.details?.reason === "open-check" && typeof checkId === "string") {
    return {
      text: sentence(refusal.message),
      link: { href: `/check/${checkId}`, label: "Open the check" },
    };
  }
  return { text: sentence(refusal.message) };
}

/**
 * A refused Undo. Each undo is exact or refused with the sentence that says
 * why ("D4-E5 is taken now, so Bin 4 cannot go back there."), and the line
 * says that it was the undo that was refused.
 */
export function undoBinRefusal(refusal: BinRefusal): RefusalLine {
  const line = binRefusal(refusal);
  return { ...line, text: `Cannot undo: ${line.text}` };
}

/** A refused resize of the grid, in the service's words ("Cannot shrink to 8 × 6: ..."). */
export function gridSizeRefusal(refusal: BinRefusal): string {
  return sentence(refusal.message);
}
