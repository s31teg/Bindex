/**
 * The place as it is said aloud and shown in chips: the last two steps of the
 * path ("Office / Shelf A / Box 01 / B2" becomes "Box 01 / B2"); a top-level
 * place stays as it is.
 */
export function shortPlace(path: string | null | undefined): string {
  if (!path) return "";
  const steps = path.split(" / ");
  return steps.slice(-2).join(" / ");
}
