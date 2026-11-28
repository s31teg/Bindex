/** The default number of copies is kept per device in a cookie, so the label block can read it on the server. */
export const COPIES_COOKIE = "bindex_label_copies";

export const MAX_COPIES = 100;

/** A cookie value as copies: a whole number from 1 to 100, else 1. */
export function readCopies(value: string | undefined): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= MAX_COPIES ? n : 1;
}
