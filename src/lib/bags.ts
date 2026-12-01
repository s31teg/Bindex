import { foldLabelLine, truncateText } from "./labels/text";
import { cleanLooseLine } from "./loose";

/**
 * Storage boxes and bags: the pure rules the services, the screens and the
 * tests share. A "bag" here is a place (kind `bag`) that holds mixed things
 * with a label, a photo and a list of its own. It is never the "bagged part",
 * an item whose label states how many pieces its bag holds (`items.label_qty`).
 */

/** Most bags one press of "Add bags" makes. */
export const ADD_BAGS_MAX = 30;

/** Longest description typed in the add sheets (a place's notes may be longer). */
export const DESCRIPTION_MAX = 60;

/** True for the two kinds this feature adds: a storage box and a bag. */
export function isBagOrBox(kind: string): boolean {
  return kind === "storage_box" || kind === "bag";
}

const BAG_NAME = /^bag\s+(\d+)$/i;

/** The n of "Bag n" ("bag  07" is 7) on the trimmed name, else null. */
export function bagNumber(name: string): number | null {
  const match = BAG_NAME.exec(name.trim());
  return match ? Number(match[1]) : null;
}

/** One more than the highest "Bag n" among some names; 1 when there is none. */
export function nextBagNumber(names: Iterable<string>): number {
  let highest = 0;
  for (const name of names) {
    const n = bagNumber(name);
    if (n !== null && n > highest) highest = n;
  }
  return highest + 1;
}

/** `count` names in a row from "Bag <next>": ["Bag 9", "Bag 10", ...]. */
export function bagNames(next: number, count: number): string[] {
  return Array.from(
    { length: Math.max(0, count) },
    (_, i) => `Bag ${next + i}`,
  );
}

/**
 * The toast after "Add bags":
 * "Added Bag 9 to Box 07." · "Added Bags 9 to 16 to Box 07." (consecutive
 * "Bag n") · "Added 3 bags to Box 07." (any other set of names).
 */
export function bagsAddedWords(
  names: readonly string[],
  boxName: string,
): string {
  const [first] = names;
  if (names.length === 1 && first !== undefined) {
    return `Added ${first} to ${boxName}.`;
  }
  const start = first === undefined ? null : bagNumber(first);
  const consecutive =
    start !== null &&
    names.length > 1 &&
    names.every((name, i) => name === `Bag ${start + i}`);
  if (consecutive) {
    return `Added Bags ${start} to ${start + names.length - 1} to ${boxName}.`;
  }
  return `Added ${names.length} bags to ${boxName}.`;
}

/** What is typed as a description: one cleaned line, or null when it is empty. */
export function cleanDescription(text: string): string | null {
  const clean = cleanLooseLine(text);
  return clean === "" ? null : clean;
}

/**
 * The text a label line prints when `text` is cut to `chars` characters (in
 * the label's own upper case, ending in ".."); null when it fits whole.
 */
export function labelLineCut(text: string, chars: number): string | null {
  const cut = truncateText(foldLabelLine(text), chars);
  return cut.truncated ? cut.text : null;
}

/**
 * What the print history says of a place's label: its newest print job that
 * was not cancelled. `on` is the date as the server wrote it ("30 Nov 2026"),
 * for a label that was sent or printed from the browser, else null.
 */
export type LabelState = {
  state: "none" | "sent" | "browser" | "failed" | "pending";
  on: string | null;
};

/**
 * The words of a label state in the box's sheet, whether its row starts
 * ticked, and whether it has a checkbox at all. A label that is waiting in
 * Labels (failed or pending) is sent from there, never from the sheet.
 */
export function labelStateWords(state: LabelState): {
  word: string;
  ticked: boolean;
  tickable: boolean;
} {
  switch (state.state) {
    case "none":
      return { word: "No label yet", ticked: true, tickable: true };
    case "sent":
      return {
        word: state.on ? `Sent ${state.on}` : "Sent",
        ticked: false,
        tickable: true,
      };
    case "browser":
      return {
        word: state.on
          ? `Printed from the browser ${state.on}`
          : "Printed from the browser",
        ticked: false,
        tickable: true,
      };
    case "failed":
      return {
        word: "Not sent: waiting in Labels",
        ticked: false,
        tickable: false,
      };
    case "pending":
      return {
        word: "Not confirmed: waiting in Labels",
        ticked: false,
        tickable: false,
      };
  }
}
