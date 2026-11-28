// @ts-check
/**
 * What goes in the page's address and in the names of the files. The address
 * holds the values that differ from the defaults, so a link reproduces an
 * insert and the plain address is the default one. No imports but params.js.
 */
import { fmt, PARAMETERS } from "./params.js";

/**
 * The typed text of every value a query string names. Names the page does not
 * know are left out; a value that is present but empty stays empty, so a link
 * to a form with a blank field shows the blank field.
 * @param {string} search  A query string, with or without the "?".
 * @returns {Record<string, string>}
 */
export function readAddress(search) {
  const params = new URLSearchParams(search);
  /** @type {Record<string, string>} */
  const texts = {};
  for (const p of PARAMETERS) {
    const text = params.get(p.name);
    if (text !== null) texts[p.name] = text;
  }
  return texts;
}

/**
 * Whether typed text is the default number.
 * @param {string} text @param {number} fallback
 */
function isDefault(text, fallback) {
  const t = text.trim().replace(",", ".");
  return t !== "" && Number(t) === fallback;
}

/**
 * The query string for the typed texts: only values that are not the
 * default, in the owner's order. "" when every value is a default.
 * @param {Record<string, string>} texts
 * @returns {string}
 */
export function writeAddress(texts) {
  const params = new URLSearchParams();
  for (const p of PARAMETERS) {
    const text = texts[p.name];
    if (text === undefined || isDefault(text, p.default)) continue;
    params.set(p.name, text.trim());
  }
  const query = params.toString();
  return query === "" ? "" : `?${query}`;
}

/**
 * The name of a file for a bin, without its extension: the bin it is made
 * for, "bindex-scoop-insert-54x54x40".
 * @param {{ box_in_w: number; box_in_d: number; box_in_h: number }} v
 */
export function fileStem(v) {
  return `bindex-scoop-insert-${fmt(v.box_in_w)}x${fmt(v.box_in_d)}x${fmt(v.box_in_h)}`;
}
