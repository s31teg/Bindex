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
 * Merging cells that have been used. "A1 and B1 have both held stock, so they
 * cannot be merged. Merge only one of them." Anything else is the service's
 * message, ending in a full stop.
 */
export function mergeRefusal(refusal: Refusal): string {
  const cells = usedCells(refusal);
  const names = namesOf(cells);
  if (cells.length >= 2 && names.length === cells.length) {
    return `${listNames(names)} ${usedWords(cells)}, so they cannot be merged. Merge only one of them.`;
  }
  return sentence(refusal.message);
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
