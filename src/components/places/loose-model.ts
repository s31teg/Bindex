import {
  LOOSE_LINE_MAX,
  LOOSE_LINES_MAX,
  type LooseNote,
  looseKey,
  markFound,
  splitTypedLines,
  stripCount,
} from "@/lib/loose";
import {
  CAPTION_NEW,
  CAPTION_NOT_SEEN,
  CAPTION_TYPED,
  type UploadStage,
} from "./loose-words";

/**
 * The pure state of the Loose contents card and its checklist sheet (design-spec
 * amendment 42): which of the twelve states of design/screens.md M23 the card is
 * in, which buttons it shows, the rows of the editor and the rules that count
 * them. No React, no browser: the components only draw what this says.
 */

/** Whether and how photos are read on this server (`visionState`). */
export type VisionState = "off" | "on" | "no-credit";

/** A place's loose contents as the screen gets them: the dates already written on the server. */
export type LooseCardData = {
  locationId: string;
  lines: string[];
  rev: number;
  linesUpdatedAt: string | null;
  /** "3 Nov 2026" as the server wrote it, or null before the list was ever saved. */
  linesUpdatedOn: string | null;
  photo: {
    id: string;
    url: string;
    thumbUrl: string;
    width: number;
    height: number;
    addedAt: string;
    addedOn: string;
  } | null;
  suggestion: {
    names: string[];
    note: LooseNote | null;
    photoId: string;
    at: string;
    on: string;
  } | null;
  reading: { startedAt: string } | null;
  editable: boolean;
  /**
   * For a place that is archived or inside an archived place: the name of the
   * nearest archived place, the one to unarchive ("Unarchive Crate to change
   * its photo or list."). Null when the place is editable.
   */
  archivedName?: string | null;
};

/** What the browser itself is doing on the card, apart from what the server holds. */
export type Transient =
  | { kind: "idle" }
  | {
      kind: "uploading";
      stage: UploadStage;
      fraction: number;
      /** An object address of the chosen file, so the picture shows at once. */
      preview: string | null;
    }
  | {
      kind: "upload-failed";
      failure: UploadFailure;
    }
  | { kind: "reading" }
  | { kind: "read-failed"; failure: ReadFailure }
  /** The server said another device or tab is reading this photo. */
  | { kind: "read-elsewhere" };

export type UploadFailure = {
  message: string;
  /** "Try again" can help: the network or the server, not the photo. */
  retryable: boolean;
  /** The same picture is already another place's photo. */
  duplicate: boolean;
};

export type ReadFailure = {
  message: string;
  /** Anthropic said the key's account has no credit. */
  credit: boolean;
  /** The model declined the photo: reading it again cannot help. */
  refusal: boolean;
};

export type LooseState =
  | "nothing" // 1
  | "uploading" // 2
  | "upload-failed" // 3
  | "photo-on" // 4
  | "photo-off" // 5
  | "photo-no-credit" // 6
  | "reading" // 7
  | "suggestion" // 8
  | "read-failed" // 9
  | "list-only" // 10
  | "photo-and-list" // 11
  | "archived"; // 12

/** Something is kept here (a photo, a list, a suggestion or a reading): the card goes near the top. */
export function hasLoose(
  contents: Pick<LooseCardData, "photo" | "lines" | "suggestion" | "reading">,
): boolean {
  return (
    contents.photo !== null ||
    contents.lines.length > 0 ||
    contents.suggestion !== null ||
    contents.reading !== null
  );
}

/** The photo was added after the list was last saved. */
export function photoIsNewer(
  contents: Pick<LooseCardData, "photo" | "linesUpdatedAt">,
): boolean {
  if (!contents.photo) return false;
  if (contents.linesUpdatedAt === null) return true;
  return contents.photo.addedAt > contents.linesUpdatedAt;
}

/** The state the server's data alone puts the card in (no upload, no reading in this browser). */
export function dataState(
  contents: LooseCardData,
  vision: VisionState,
): LooseState {
  if (!contents.editable) return "archived";
  if (contents.reading) return "reading";
  if (contents.suggestion) return "suggestion";
  const hasList = contents.lines.length > 0;
  if (contents.photo && hasList) return "photo-and-list";
  if (hasList) return "list-only";
  if (contents.photo) {
    return vision === "on"
      ? "photo-on"
      : vision === "off"
        ? "photo-off"
        : "photo-no-credit";
  }
  return "nothing";
}

/** Which of the twelve states the card is in, from the server's data and what this browser is doing. */
export function looseState(
  contents: LooseCardData,
  vision: VisionState,
  transient: Transient,
): LooseState {
  if (transient.kind === "uploading") return "uploading";
  if (transient.kind === "upload-failed") return "upload-failed";
  if (!contents.editable) return "archived";
  if (transient.kind === "reading" || transient.kind === "read-elsewhere") {
    return "reading";
  }
  if (transient.kind === "read-failed") return "read-failed";
  return dataState(contents, vision);
}

export type ButtonId =
  | "take"
  | "type"
  | "edit"
  | "read"
  | "read-again"
  | "reading"
  | "review"
  | "dismiss"
  | "try-again"
  | "cancel"
  | "check-again";
export type LinkId = "choose" | "retake";

export type ButtonSpec = {
  id: ButtonId;
  variant: "primary" | "secondary" | "ghost";
};

/** The buttons of a state, in order, and its link-style actions. */
export type Controls = { buttons: ButtonSpec[]; links: LinkId[] };

/**
 * What the card offers in a state. `contents` and `vision` decide the parts the
 * state shares (Type a list or Edit list, Read primary or secondary); the bin
 * card makes every button secondary (`allSecondary`). A state with a transient
 * part (uploading) shows the buttons of the state underneath, which the card
 * then disables.
 */
export function controlsFor(
  state: LooseState,
  contents: LooseCardData,
  vision: VisionState,
  options: {
    allSecondary?: boolean;
    /**
     * The card leads its page and is empty (a bag's page, amendment 44): "Take
     * photo" is the page's one primary in the state `nothing`. Other states are
     * as they were; `allSecondary` still wins.
     */
    lead?: boolean;
    transient?: Transient;
  } = {},
): Controls {
  const hasList = contents.lines.length > 0;
  const write: ButtonId = hasList ? "edit" : "type";
  const make = (id: ButtonId, variant: ButtonSpec["variant"]): ButtonSpec => ({
    id,
    variant:
      options.allSecondary && variant === "primary" ? "secondary" : variant,
  });
  const transient = options.transient ?? { kind: "idle" };
  switch (state) {
    case "nothing":
      return {
        buttons: [
          make("take", options.lead ? "primary" : "secondary"),
          make("type", "secondary"),
        ],
        links: ["choose"],
      };
    case "uploading": {
      const under = dataState(contents, vision);
      return under === "uploading"
        ? { buttons: [], links: [] }
        : controlsFor(under, contents, vision, options);
    }
    case "upload-failed": {
      const failure =
        transient.kind === "upload-failed" ? transient.failure : null;
      return {
        buttons: [
          ...(failure?.retryable === false
            ? []
            : [make("try-again", "secondary")]),
          make("cancel", "ghost"),
        ],
        links: [],
      };
    }
    case "photo-on":
      return {
        buttons: [make("read", "primary"), make(write, "secondary")],
        links: ["retake"],
      };
    case "photo-off":
      return { buttons: [make(write, "primary")], links: ["retake"] };
    case "photo-no-credit":
      return {
        buttons: [make(write, "primary"), make("read", "secondary")],
        links: ["retake"],
      };
    case "reading":
      return {
        buttons: [
          transient.kind === "read-elsewhere"
            ? make("check-again", "secondary")
            : make("reading", "primary"),
          make(write, "secondary"),
        ],
        links: [],
      };
    case "suggestion": {
      const zero = (contents.suggestion?.names.length ?? 0) === 0;
      return {
        buttons: zero
          ? [make(write, "primary"), make("dismiss", "ghost")]
          : [make("review", "primary"), make("dismiss", "ghost")],
        links: [],
      };
    }
    case "read-failed": {
      const refused =
        transient.kind === "read-failed" && transient.failure.refusal;
      return {
        buttons: refused
          ? [make(write, "primary")]
          : [make("read-again", "secondary"), make(write, "primary")],
        links: [],
      };
    }
    case "list-only":
      return {
        buttons: [make("edit", "secondary"), make("take", "secondary")],
        links: ["choose"],
      };
    case "photo-and-list":
      if (vision === "off") {
        return { buttons: [make("edit", "secondary")], links: ["retake"] };
      }
      return {
        buttons: [
          make("edit", "secondary"),
          make(
            "read",
            vision === "on" && photoIsNewer(contents) ? "primary" : "secondary",
          ),
        ],
        links: ["retake"],
      };
    case "archived":
      return { buttons: [], links: [] };
  }
}

/** Whether the sentence about sending the photo to Anthropic shows with the buttons. */
export function showsReadSentence(controls: Controls): boolean {
  return controls.buttons.some((b) => b.id === "read" || b.id === "read-again");
}

/** The most lines shown before "Show all n". */
export const LIST_ROWS_SHOWN = 8;

/** The lines to draw and how many are held back behind "Show all n". */
export function visibleLines(
  lines: readonly string[],
  expanded: boolean,
): { shown: string[]; hidden: number } {
  if (expanded || lines.length <= LIST_ROWS_SHOWN) {
    return { shown: [...lines], hidden: 0 };
  }
  return {
    shown: lines.slice(0, LIST_ROWS_SHOWN),
    hidden: lines.length - LIST_ROWS_SHOWN,
  };
}

/** The lines a search found, by index; every line is false without a query. */
export function foundIndexes(
  lines: readonly string[],
  find: string | undefined,
): boolean[] {
  if (!find || find.trim() === "") return lines.map(() => false);
  return markFound(lines, find);
}

/**
 * The by-hand form with a line's name filled in: a part with its count when the
 * line ends in one ("USB sticks ×6"), a tool of 1 otherwise. `loose` carries
 * the line as it is, so the form can take it off the list when the item is saved.
 */
export function promoteHref(placeCode: string, line: string): string {
  const { name, count } = stripCount(line);
  const parts = [
    `kind=${count === null ? "tool" : "part"}`,
    `place=${encodeURIComponent(placeCode)}`,
    `name=${encodeURIComponent(name)}`,
    ...(count === null ? [] : [`qty=${count}`]),
    `loose=${encodeURIComponent(line)}`,
  ];
  return `/inventory/new?${parts.join("&")}`;
}

// --- The checklist sheet (M24) -------------------------------------------------------------------------------

export type EditorRow = {
  /** The `looseKey` of the text: what rows are compared by. */
  key: string;
  text: string;
  ticked: boolean;
  caption: string | null;
};

/**
 * The rows of the checklist: the saved lines first, in their order, then the
 * suggestion's names that are not on the list, in its order. A saved line the
 * suggestion also named has no caption; one it did not name is "Not seen in the
 * photo" (only while a suggestion is shown); a suggested name not on the list
 * is "New". Everything starts ticked.
 */
export function editorRows(
  lines: readonly string[],
  suggestion: { names: readonly string[] } | null,
): EditorRow[] {
  const named = new Set((suggestion?.names ?? []).map(looseKey));
  const rows: EditorRow[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    const key = looseKey(line);
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({
      key,
      text: line,
      ticked: true,
      caption: suggestion && !named.has(key) ? CAPTION_NOT_SEEN : null,
    });
  }
  for (const name of suggestion?.names ?? []) {
    const key = looseKey(name);
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({ key, text: name, ticked: true, caption: CAPTION_NEW });
  }
  return rows;
}

export function tickedCount(rows: readonly EditorRow[]): number {
  return rows.filter((row) => row.ticked).length;
}

/** The ticked rows' text, in order: what Save list sends. */
export function tickedLines(rows: readonly EditorRow[]): string[] {
  return rows.filter((row) => row.ticked).map((row) => row.text);
}

/** How many ticked rows are over the 50 a list holds (0 when it fits). */
export function overLimit(rows: readonly EditorRow[]): number {
  return Math.max(0, tickedCount(rows) - LOOSE_LINES_MAX);
}

export function toggleRow(
  rows: readonly EditorRow[],
  key: string,
): EditorRow[] {
  return rows.map((row) =>
    row.key === key ? { ...row, ticked: !row.ticked } : row,
  );
}

export type AddResult = {
  rows: EditorRow[];
  /** A typed name was already a row: it is ticked instead of added twice. */
  already: boolean;
  /** A name did not fit: 50 are ticked already. */
  full: boolean;
  /** The first typed name over 80 characters, which was left out; null when none. */
  tooLong: string | null;
};

/**
 * "Add a thing": the text split on commas and new lines. A name equal to a row
 * (by `looseKey`) ticks that row; a new name goes at the end, ticked and
 * captioned "Typed", unless 50 are ticked already.
 */
export function addTyped(rows: readonly EditorRow[], text: string): AddResult {
  let next = [...rows];
  let already = false;
  let full = false;
  let tooLong: string | null = null;
  for (const name of splitTypedLines(text)) {
    if (name.length > LOOSE_LINE_MAX) {
      tooLong ??= name;
      continue;
    }
    const key = looseKey(name);
    const at = next.findIndex((row) => row.key === key);
    if (at >= 0) {
      already = true;
      next = next.map((row, index) =>
        index === at ? { ...row, ticked: true } : row,
      );
      continue;
    }
    if (tickedCount(next) >= LOOSE_LINES_MAX) {
      full = true;
      continue;
    }
    next.push({ key, text: name, ticked: true, caption: CAPTION_TYPED });
  }
  return { rows: next, already, full, tooLong };
}
