import type { ScanItem } from "./types";

/** The words of "Which item is this?" (M32) and "Which one came in?" (M33), design-spec amendment 45. */

const items = (count: number) => (count === 1 ? "1 item" : `${count} items`);

/** The shown rows of a list that may be longer than what is listed. */
export const WHICH_ROWS_SHOWN = 5;
/** The most rows the search of M32 lists. */
export const FIND_ROWS_SHOWN = 8;

export const FIND_FAILED = "The search did not work. Try again.";
export const findNone = (query: string) => `No item matches "${query.trim()}".`;

export const addItemHref = (text: string) =>
  `/add?barcode=${encodeURIComponent(text)}&back=scan`;
export const addByHandHref = (text: string) =>
  `/inventory/new?barcode=${encodeURIComponent(text)}&back=scan`;

/** The paragraph under the title of M32 for a barcode nothing carries: what it is, split around the code so the code can have its own role. */
export function unknownParagraph(
  text: string,
  rememberable: boolean,
): { before: string; code: string; after: string } {
  return rememberable
    ? {
        before: "Bindex does not know the barcode",
        code: text,
        after:
          "yet. Choose the item it belongs to, and Bindex will remember it.",
      }
    : {
        before: "No Bindex label has the code",
        code: text,
        after:
          ". If it is printed on the packet, Bindex cannot remember it as a barcode, because it reads like a Bindex label code. Find the item to put it away.",
      };
}

/** The paragraph of M32 after a place's label: the items kept there, and that the owner chooses. */
export function placeParagraph(
  place: { short: string },
  count: number,
  text: string,
): { before: string; code: string; after: string } {
  return {
    before: `${place.short} holds ${items(count)}. ${
      count === 1
        ? "Choose it if the barcode"
        : "Choose the one with the barcode"
    }`,
    code: text,
    after: count === 1 ? "is its." : ".",
  };
}

/** The line of M33: "2 items have the barcode 5012345678917." with "Showing 5." for a longer list. */
export function whichOneLine(input: {
  carried: boolean;
  total: number;
  shown: number;
  text: string;
}): { before: string; code: string; after: string } {
  const showing = input.total > input.shown ? ` Showing ${input.shown}.` : "";
  return input.carried
    ? {
        before: `${items(input.total)} ${input.total === 1 ? "has" : "have"} the barcode`,
        code: input.text,
        after: `.${showing}`,
      }
    : {
        before: `${items(input.total)} ${input.total === 1 ? "matches" : "match"}`,
        code: input.text,
        after: `.${showing}`,
      };
}

export const WHICH_ONE_NOTE =
  "The barcode stays on all of them. To take it off one, open that item's page.";

/** The item's name for a row's reason: a photo suggestion says why it is offered. */
export const PHOTO_REASON = "The barcode is in its photo.";

/** How a row chosen in M32 or M33 is found in the sheet that opens: M32 by the barcode, a place's list or a search by name. */
export function chosenBy(
  how: "barcode" | "name",
  text: string,
): { by: "barcode"; text: string } | { by: "name" } {
  return how === "barcode" ? { by: "barcode", text } : { by: "name" };
}

export type Choosable = Pick<ScanItem, "id">;
