import { barcodeKey, barcodeRefusalText } from "@/lib/barcode";
import type { BarcodeSource } from "@/lib/domain";

/**
 * The rules of the Barcodes card (design-spec amendment 45) apart from React,
 * so they can be tested: the words of a row, and what adding, removing and
 * undoing a removal say and change. The actions are given in, so a test passes
 * fakes. Nothing here reads the clock: the server writes each date and sends
 * it inside `came`.
 */

/** One remembered barcode as the card shows it; the server wrote every word. */
export type BarcodeRow = {
  id: string;
  /** As remembered: the digits or characters under the bars. */
  text: string;
  source: BarcodeSource;
  /** How it came and when: "Remembered in Put away, 30 Nov 2026". */
  came: string;
  /** The other live items that carry the same barcode, each a link. */
  alsoOn: { name: string; href: string }[];
};

const HOW: Record<BarcodeSource, string> = {
  scan: "Remembered in Put away",
  photo: "Read from its photo when it was added",
  typed: "Typed in",
  api: "Added through the API",
};

/** "Remembered in Put away, 30 Nov 2026". `when` is the date text the server wrote. */
export function cameWords(source: BarcodeSource, when: string): string {
  return `${HOW[source]}, ${when}`;
}

/** The card when it holds nothing, and when it can hold nothing more. */
export const NO_BARCODES =
  "No barcodes yet. Scan one of its packets in Put away, or add one here.";
export const NO_BARCODES_ARCHIVED = "No barcodes.";

export const BARCODE_HELP =
  "Type the digits under the bars, or scan them with a hand-held reader. Bindex never looks a barcode up anywhere.";

/** What the card says when the server did not answer at all. */
export const NO_ANSWER =
  "Bindex did not answer. Check the connection and try again.";

/** The sentence of a toast, as the contract words them. */
export const rememberedSentence = (text: string, name: string) =>
  `Remembered ${text} for ${name}.`;
export const alreadySentence = (text: string, name: string) =>
  `${name} already has ${text}.`;
export const removedSentence = (text: string, name: string) =>
  `Removed barcode ${text} from ${name}.`;

// --- What the server's actions answer ---------------------------------------------------------

type Answer<T> =
  | { ok: true; data: T }
  | { ok: false; error: { message: string } };

export type RememberAnswer = {
  /** False when the item already had this barcode (nothing changed). */
  added: boolean;
  barcodeId: string;
  /** The text as kept. */
  text: string;
  /** The item's name and size, for the sentence. */
  name: string;
  rows: BarcodeRow[];
};

export type ForgetAnswer = {
  removed: { id: string; text: string; source: BarcodeSource };
  name: string;
  rows: BarcodeRow[];
};

export type BarcodeActions = {
  remember: (input: {
    itemId: string;
    text: string;
    source: BarcodeSource;
  }) => Promise<Answer<RememberAnswer>>;
  forget: (input: {
    itemId: string;
    barcodeId: string;
  }) => Promise<Answer<ForgetAnswer>>;
};

// --- Adding -----------------------------------------------------------------------------------

export type AddOutcome =
  /** `added` is false for "already has": the card's rows are unchanged. */
  | {
      kind: "added" | "already";
      rows: BarcodeRow[];
      toast: { message: string; kind: "success" | "info" };
    }
  | { kind: "refused"; message: string };

async function call<T>(
  run: () => Promise<Answer<T>>,
): Promise<Answer<T> | null> {
  try {
    return await run();
  } catch {
    return null;
  }
}

/**
 * Adds a typed barcode. A text `barcodeKey` refuses is answered with its
 * sentence at once, without asking the server (the server checks again).
 */
export async function addFlow(
  actions: Pick<BarcodeActions, "remember">,
  itemId: string,
  text: string,
  source: BarcodeSource = "typed",
): Promise<AddOutcome> {
  const checked = barcodeKey(text);
  if (!checked.ok) {
    return { kind: "refused", message: barcodeRefusalText(checked.reason) };
  }
  const result = await call(() =>
    actions.remember({ itemId, text: checked.text, source }),
  );
  if (!result) return { kind: "refused", message: NO_ANSWER };
  if (!result.ok) return { kind: "refused", message: result.error.message };
  const { added, text: kept, name, rows } = result.data;
  return added
    ? {
        kind: "added",
        rows,
        toast: { message: rememberedSentence(kept, name), kind: "success" },
      }
    : {
        kind: "already",
        rows,
        toast: { message: alreadySentence(kept, name), kind: "info" },
      };
}

// --- Removing and putting back ----------------------------------------------------------------

export type RemoveOutcome =
  | {
      kind: "removed";
      rows: BarcodeRow[];
      toast: { message: string };
      /** What the Undo remembers again: the removed row's own text and source. */
      undo: { text: string; source: BarcodeSource };
    }
  | { kind: "refused"; message: string };

export async function removeFlow(
  actions: Pick<BarcodeActions, "forget">,
  itemId: string,
  barcodeId: string,
): Promise<RemoveOutcome> {
  const result = await call(() => actions.forget({ itemId, barcodeId }));
  if (!result) return { kind: "refused", message: NO_ANSWER };
  if (!result.ok) return { kind: "refused", message: result.error.message };
  const { removed, name, rows } = result.data;
  return {
    kind: "removed",
    rows,
    toast: { message: removedSentence(removed.text, name) },
    undo: { text: removed.text, source: removed.source },
  };
}

/** The Undo of a removal: the barcode is remembered again with its own text and source. */
export function undoRemoveFlow(
  actions: Pick<BarcodeActions, "remember">,
  itemId: string,
  undo: { text: string; source: BarcodeSource },
): Promise<AddOutcome> {
  return addFlow(actions, itemId, undo.text, undo.source);
}
