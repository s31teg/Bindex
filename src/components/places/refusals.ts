/**
 * What the places screens say when a service refuses. The services' own
 * messages are written for logs and the API (long, technical, with the reason
 * and the remedy run together). On screen each refusal is one or two short
 * sentences that name the places and say the one thing to do.
 */

/** The parts of a refusal these helpers read; a runner's Failure has them. */
export type Refusal = {
  message: string;
  code?: string;
  details?: Record<string, unknown>;
};

type UsedCell = {
  name?: unknown;
  stock?: unknown;
  history?: unknown;
  check?: unknown;
};

/** "A1", "A1 and B1", "A1, B1 and C2". */
export function listNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** A message that always ends in a full stop (or other final mark). */
export function sentence(text: string): string {
  const trimmed = text.trim();
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

function usedCells(refusal: Refusal): UsedCell[] {
  const cells = refusal.details?.compartments;
  return Array.isArray(cells) ? (cells as UsedCell[]) : [];
}

function namesOf(cells: readonly UsedCell[]): string[] {
  return cells.map((c) => String(c.name ?? "")).filter(Boolean);
}

/** Why a cell cannot go: it held stock, or it has been used in another way. */
function usedWords(cells: readonly UsedCell[]): string {
  const both = cells.length === 2 ? "both" : "all";
  const held = cells.every((c) => c.stock || c.history);
  return held ? `have ${both} held stock` : `have ${both} been used`;
}

/**
 * Whether a refusal's sentence names compartments as they are now, so the map
 * on a page that is out of date should be read again to show them: an Undo of
 * a merge refused because a part changed ("placements"), and a resize or its
 * question refused with the used compartments listed. A "resize-changed"
 * refusal has its own effects, so it is false here.
 */
export function rereadsBox(refusal: Refusal): boolean {
  if (refusal.details?.reason === "placements") return true;
  const cells = refusal.details?.compartments;
  return Array.isArray(cells) && cells.length > 0;
}

/** A refusal as the grid page shows it: a sentence and, sometimes, the one way out as a link. */
export type RefusalLine = {
  text: string;
  link?: { href: string; label: string };
};

function detailNames(refusal: Refusal): string[] {
  const names = refusal.details?.names;
  return Array.isArray(names) ? names.map(String) : [];
}

/**
 * A refused merge or split, in the grid page's words (design/design-spec.md,
 * amendment 36). A check that is open names itself and links to it; a
 * compartment that reaches outside the choice says to choose all of it; a cell
 * with no compartment says how to add it. Anything else is the service's own
 * message, ending in a full stop.
 */
export function gridRefusal(refusal: Refusal): RefusalLine {
  const reason = refusal.details?.reason;
  const names = detailNames(refusal);
  if (reason === "open-check" && typeof refusal.details?.checkId === "string") {
    return {
      text: sentence(refusal.message),
      link: {
        href: `/check/${refusal.details.checkId}`,
        label: "Open the check",
      },
    };
  }
  if (reason === "straddles" && names.length > 0) {
    return {
      text:
        names.length === 1
          ? `${names[0]} reaches outside your choice. Choose all of it, or split it first.`
          : `${listNames(names)} reach outside your choice. Choose all of them, or split them first.`,
    };
  }
  if (reason === "uncovered" && names.length > 0) {
    return {
      text:
        names.length === 1
          ? `${names[0]} has no compartment. Choose it alone and press Add compartment ${names[0]}.`
          : `${String(refusal.details?.range ?? listNames(names))} has cells with no compartment. Add them first, or choose others.`,
    };
  }
  return { text: sentence(refusal.message) };
}

/**
 * The line the grid page shows on arrival for an archived box, or one inside an
 * archived place, with its way out: the page of the archived place, where it
 * can be unarchived. The words are the service's own, so the page and a
 * refused merge say the same.
 */
export function archivedLine(archived: {
  name: string;
  href: string;
}): RefusalLine {
  return {
    text: `${archived.name} is archived. Unarchive it before changing its compartments.`,
    link: { href: archived.href, label: `Open ${archived.name}` },
  };
}

/** The text of `gridRefusal`, for places that show no link. */
export function mergeRefusal(refusal: Refusal): string {
  return gridRefusal(refusal).text;
}

/**
 * A refused Undo. A part that changed since the merge is named: "Cannot undo:
 * Heat-set insert M3×5×4 changed in B1-B2 since the merge. Split B1-B2 to
 * choose where each part goes." Nothing half-happened, and the line says why.
 */
export function undoRefusal(refusal: Refusal): RefusalLine {
  if (refusal.details?.reason === "placements") {
    const part = String(refusal.details.itemName ?? "A part");
    const where = String(refusal.details.compartment ?? "the compartment");
    return {
      text: `Cannot undo: ${part} changed in ${where} since the merge. Split ${where} to choose where each part goes.`,
    };
  }
  return gridRefusal(refusal);
}

/** A split whose sheet was open while its compartment changed. */
export function splitSheetRefusal(refusal: Refusal): RefusalLine {
  if (refusal.details?.reason === "placements") {
    const where = String(refusal.details.compartment ?? "The compartment");
    return {
      text: `${where} changed while the sheet was open. Close it and try again.`,
    };
  }
  return gridRefusal(refusal);
}

/**
 * Shrinking the grid past cells that have been used. "C4 and D4 have both held
 * stock, so they cannot be removed. Keep the grid at least this big."
 */
export function resizeRefusal(refusal: Refusal): string {
  const cells = usedCells(refusal);
  const names = namesOf(cells);
  if (cells.length >= 1 && names.length === cells.length) {
    const verb =
      cells.length === 1
        ? `${names[0]} has been used`
        : `${listNames(names)} ${usedWords(cells)}`;
    return `${verb}, so ${cells.length === 1 ? "it" : "they"} cannot be removed. Keep the grid big enough to hold ${cells.length === 1 ? "it" : "them"}.`;
  }
  return sentence(refusal.message);
}

/**
 * A refused archive or delete, in the service's own words. Those messages are
 * built from the same data as the "Archive or delete" card (getRemovalState),
 * so they name what really blocks the place, with the one step that works.
 */
export function removalRefusal(refusal: Refusal): string {
  return sentence(refusal.message);
}

/** After a refused delete, whether the service says archiving the place would work. */
export function archiveWouldWork(refusal: Refusal): boolean {
  return refusal.details?.archive === true;
}
