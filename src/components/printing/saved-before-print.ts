import type { Note } from "./note";

/** What the print buttons need from the saver of the bag quantity. */
type QuantitySaver = {
  flush(): Promise<Note | null>;
};

/**
 * The note for a print that did not happen because the bag quantity could not
 * be saved. It says both things: the quantity was not saved, and nothing was
 * printed.
 */
export const NOT_SAVED_NOT_PRINTED: Note = {
  tone: "fail",
  text: "The quantity in the bag was not saved, so nothing was printed. Try again.",
};

/**
 * Saves what was typed (and tries a value whose save failed again) and waits
 * until it is in, so the print job and the print page read the latest quantity.
 * Null means printing may go on; a note means it may not, and says so.
 */
export async function savedBeforePrint(
  saver: QuantitySaver,
): Promise<Note | null> {
  const result = await saver.flush();
  return result?.tone === "fail" ? NOT_SAVED_NOT_PRINTED : null;
}
