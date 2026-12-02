import { runHref } from "@/lib/item-run";
import type { PlaceActionKey } from "./place-actions";

/**
 * What a place can take, and with which words (design-spec amendment 50). One
 * place says it: the rows of the sheet "Add to <place>", their words, icons,
 * groups and order; the variant of the "Add here" button; what an archived
 * place says instead of rows; and the small state the page keeps while the
 * sheet, a sub-sheet or the Edit panel is open. Pure data and pure functions:
 * server views and client components import it alike, and the manual's test
 * reads the words from here.
 */

export type AddRowKey =
  | "add-part"
  | "add-tool"
  | "add-run"
  | "put-here"
  | "add-place"
  | "add-box"
  | "add-grid"
  | "add-bags";

/** The sheets a row can hand over to. */
export type PlaceSheetKey =
  | "put-here"
  | "add-place"
  | "add-box"
  | "add-grid"
  | "add-bags";

/** An icon by name: rows cross from server components to the client sheet. */
export type AddRowIcon =
  | "package"
  | "wrench"
  | "list-plus"
  | "map-pin"
  | "layout-grid"
  | "shopping-bag";

export type AddRow = {
  key: AddRowKey;
  /** The noun; the row's accessible name. */
  label: string;
  /** A few words: what it is for, or why it cannot act yet. The row's description. */
  hint: string;
  icon: AddRowIcon;
  group: "items" | "places";
  /** A link row (part, tool, run of sizes). */
  href?: string;
  /** A row that hands over to that sheet. */
  sheet?: PlaceSheetKey;
  /** A row that cannot act yet: it says why, and a press moves focus there. */
  blocked?: "map" | "edit";
};

export const ADD_HERE = "Add here";
export const ADD_HERE_GROUP = "Add to this place";

/** The sheet's title: "Add to Wall rack". */
export function addSheetTitle(placeName: string): string {
  return `Add to ${placeName}`;
}

/** Every row's words, in one table: `addHereRows` reads them from here. */
export const ADD_ROW_WORDS: Readonly<
  Record<AddRowKey, { label: string; hint: string }>
> = {
  "add-part": {
    label: "Part",
    hint: "Screws, nuts and other parts you count",
  },
  "add-tool": { label: "Tool", hint: "A tool that lives here" },
  "add-run": {
    label: "Run of sizes",
    hint: "Several sizes of one part, one to a compartment",
  },
  // The row's label is `${label} ${compartment}`: "Something in B2".
  "put-here": {
    label: "Something in",
    hint: "Find an item, or add a new one there",
  },
  "add-place": {
    label: "Place inside",
    hint: "A shelf, drawer or other place in this one",
  },
  "add-box": { label: "Organiser box", hint: "A box with compartments" },
  "add-grid": {
    label: "Grid",
    hint: "A Gridfinity baseplate that bins stand on",
  },
  "add-bags": {
    label: "Bags",
    hint: "Numbered bags, each with a label of its own",
  },
};

/** An organiser box with no compartment to put something in yet. */
export const BLOCKED_LABEL = "Something in one compartment";
export const BLOCKED_HINTS: Readonly<Record<"map" | "edit", string>> = {
  map: "Tap its compartment on the map first",
  edit: "Add compartments first: Edit the box",
};

/** The order of the rows in the sheet, on every kind of place. */
export const ADD_ROW_ORDER: readonly AddRowKey[] = [
  "add-part",
  "add-tool",
  "add-run",
  "put-here",
  "add-place",
  "add-box",
  "add-grid",
  "add-bags",
];

const ROW_FACTS: Readonly<
  Record<
    AddRowKey,
    { icon: AddRowIcon; group: "items" | "places"; sheet?: PlaceSheetKey }
  >
> = {
  "add-part": { icon: "package", group: "items" },
  "add-tool": { icon: "wrench", group: "items" },
  "add-run": { icon: "list-plus", group: "items" },
  "put-here": { icon: "package", group: "items", sheet: "put-here" },
  "add-place": { icon: "map-pin", group: "places", sheet: "add-place" },
  // Organiser box and Grid both keep layout-grid: the set has no free icon that fits a baseplate better (amendment 50 (g)).
  "add-box": { icon: "layout-grid", group: "places", sheet: "add-box" },
  "add-grid": { icon: "layout-grid", group: "places", sheet: "add-grid" },
  "add-bags": { icon: "shopping-bag", group: "places", sheet: "add-bags" },
};

/** The add keys among a place's action keys (`plainActionKeys`), in the sheet's order. */
export function addKeysOf(keys: readonly PlaceActionKey[]): AddRowKey[] {
  const present: readonly string[] = keys;
  return ADD_ROW_ORDER.filter((key) => present.includes(key));
}

/**
 * The rows for the keys given, in `ADD_ROW_ORDER`, with the words of
 * amendment 50. An organiser box's "put-here" row names the chosen compartment
 * (`compartment.name`, already kept together), or cannot act yet: it says to
 * tap one on the map, or, in a box with no compartments, to edit the box.
 */
export function addHereRows(input: {
  keys: readonly AddRowKey[];
  /** The place's short code, or its id when it has none. */
  code: string;
  compartment?: { name: string } | null;
  compartments?: number;
}): AddRow[] {
  const place = encodeURIComponent(input.code);
  return ADD_ROW_ORDER.filter((key) => input.keys.includes(key)).map(
    (key): AddRow => {
      const facts = ROW_FACTS[key];
      const words = ADD_ROW_WORDS[key];
      const base = { key, icon: facts.icon, group: facts.group };
      switch (key) {
        case "add-part":
          return {
            ...base,
            ...words,
            href: `/inventory/new?kind=part&place=${place}`,
          };
        case "add-tool":
          return {
            ...base,
            ...words,
            href: `/inventory/new?kind=tool&place=${place}`,
          };
        case "add-run":
          return { ...base, ...words, href: runHref({ place: input.code }) };
        case "put-here":
          if (input.compartment) {
            return {
              ...base,
              label: `${words.label} ${input.compartment.name}`,
              hint: words.hint,
              sheet: "put-here",
            };
          }
          return {
            ...base,
            label: BLOCKED_LABEL,
            hint:
              input.compartments === 0 ? BLOCKED_HINTS.edit : BLOCKED_HINTS.map,
            blocked: input.compartments === 0 ? "edit" : "map",
          };
        default:
          return { ...base, ...words, sheet: facts.sheet };
      }
    },
  );
}

export type AddRowGroup = {
  name: "Items" | "Places";
  /** A caption is shown only when both groups have rows. */
  caption: boolean;
  rows: AddRow[];
};

/** The rows as the sheet draws them: empty groups left out, captions only when both groups are there. */
export function addRowGroups(rows: readonly AddRow[]): AddRowGroup[] {
  const items = rows.filter((row) => row.group === "items");
  const places = rows.filter((row) => row.group === "places");
  const caption = items.length > 0 && places.length > 0;
  const groups: AddRowGroup[] = [
    { name: "Items", caption, rows: items },
    { name: "Places", caption, rows: places },
  ];
  return groups.filter((group) => group.rows.length > 0);
}

/**
 * Primary, unless the page's own empty state holds the page's one primary (a
 * bag whose Loose contents card is empty and can be changed; a storage box
 * with no bags and an "Add bags" button), or the place is archived and
 * nothing can be added (the button stays, secondary, and says why).
 */
export function addHereVariant(page: {
  bagCardLeads: boolean;
  emptyBoxAddsBags: boolean;
  /** The nearest archived place, when this place is archived or inside one. */
  archivedName?: string | null;
}): "primary" | "secondary" {
  return page.bagCardLeads || page.emptyBoxAddsBags || page.archivedName
    ? "secondary"
    : "primary";
}

/** The button that takes the person to the archived place's own "Unarchive": it opens Edit on the place's own page. */
export const SHOW_UNARCHIVE = "Show Unarchive";

/** The link that takes the person from a place inside an archived place to the archived place's own page. */
export function openArchivedLabel(archivedName: string): string {
  return `Open ${archivedName}`;
}

/** The sheet's warning on an archived place. `archivedName` is not always the page's own place. */
export function archivedAddWords(archivedName: string): string {
  return `${archivedName} is archived, so nothing can be added here. Unarchive it first.`;
}

/** The small warning dialog the row's Check opens on an archived place. */
export function archivedCheckWords(archivedName: string): string {
  return `${archivedName} is archived, so its stock cannot be checked. Unarchive it first.`;
}

/**
 * The archived place a page answers to: the nearest archived place, which is
 * the page's own place or one above it (the same fact the Loose contents card
 * names). `code` is the short code of that place, or its id when it has none.
 */
export type ArchivedPlace = {
  name: string;
  /** True on the archived place's own page, where Edit has its Unarchive. */
  own: boolean;
  code: string;
};

/**
 * What the Add sheet and the Check dialog show on an archived place instead of
 * their usual content (amendment 43: a blocked action keeps its button and
 * says why). On the archived place's own page `show` is "Show Unarchive": it
 * opens Edit and puts focus on Unarchive. On a place inside an archived one
 * there is nothing to unarchive on this page: `open` is a link to the archived
 * place's own page. Exactly one of the two is set.
 */
export type AddHereBlock = {
  archivedName: string;
  warning: string;
  /** The words of the Check dialog. */
  checkWarning: string;
  show: typeof SHOW_UNARCHIVE | null;
  open: { href: string; label: string } | null;
};

/** The blocked state of a page whose nearest archived place is `archived`; null when nothing is archived. */
export function addHereBlock(
  archived: ArchivedPlace | null | undefined,
): AddHereBlock | null {
  if (!archived?.name) return null;
  return {
    archivedName: archived.name,
    warning: archivedAddWords(archived.name),
    checkWarning: archivedCheckWords(archived.name),
    show: archived.own ? SHOW_UNARCHIVE : null,
    open: archived.own
      ? null
      : {
          href: `/places/${encodeURIComponent(archived.code)}`,
          label: openArchivedLabel(archived.name),
        },
  };
}

/** What a view needs to draw "Add here": its rows, its variant and whether the place is blocked. */
export type AddHerePage = {
  rows: AddRow[];
  variant: "primary" | "secondary";
  blocked: AddHereBlock | null;
  /** Whether the bar, the header's button and the sheet are drawn at all: never a button that opens nothing. */
  shown: boolean;
};

/**
 * The one call a view makes. An archived place (or a place inside one) has no
 * rows at all, whatever its keys: no add address is linked from its page.
 */
export function addHerePage(input: {
  keys: readonly AddRowKey[];
  code: string;
  compartment?: { name: string } | null;
  compartments?: number;
  bagCardLeads?: boolean;
  emptyBoxAddsBags?: boolean;
  archived?: ArchivedPlace | null;
}): AddHerePage {
  const blocked = addHereBlock(input.archived);
  const rows = blocked ? [] : addHereRows(input);
  return {
    rows,
    blocked,
    variant: addHereVariant({
      bagCardLeads: input.bagCardLeads ?? false,
      emptyBoxAddsBags: input.emptyBoxAddsBags ?? false,
      archivedName: input.archived?.name,
    }),
    shown: blocked !== null || rows.length > 0,
  };
}

/**
 * The address that starts a stock check for a place, or null where the page
 * cannot check it (archived, or inside an archived place): a page that cannot
 * act carries no address that would, not even as a property of a component
 * that is not drawn as a link (the response text is what a link checker, a
 * crawler or a curious person reads).
 */
export function checkStartHref(
  code: string,
  blocked: AddHereBlock | null | undefined,
): string | null {
  return blocked ? null : `/check/start?place=${encodeURIComponent(code)}`;
}

/**
 * A finger that taps "Add here" twice in a row lands the second tap on
 * whatever the sheet has put under it: the sheet's rows open exactly where the
 * bar's button is, and a phone delivers both taps as clicks. So a touch press
 * on a row that arrives this soon after the sheet opened is the second half of
 * a double tap, not a choice.
 */
export const OPEN_TAP_GUARD_MS = 350;

/**
 * Whether a press came from a finger (or a pen). The pointerdown that began
 * the press is the witness: WebKit reports a finger's pointerdown as "touch"
 * and then delivers the click as a mouse click, so the click's own type cannot
 * be trusted. The click's type is used only when no pointerdown was seen, and
 * the coarse-pointer test only when neither says. A keyboard click (a click
 * count of zero) and a mouse are never a touch.
 */
export function pressedByTouch(input: {
  /** The pointer type of the last pointerdown (or "touch" for a touchstart), null when none was seen. */
  downType: string | null;
  /** The pointer type the click event itself reports, undefined where it has none. */
  clickType: string | undefined;
  /** The click's count: 0 for a keyboard-made click. */
  detail: number;
  /** `(pointer: coarse)` matches. */
  coarse: boolean;
}): boolean {
  if (input.detail <= 0) return false;
  const type = input.downType || input.clickType;
  if (!type) return input.coarse;
  return type === "touch" || type === "pen";
}

/**
 * Whether a press on the sheet's row, `at` this time, is too soon after the
 * sheet opened (`openedAt`, the opening press's own time) to be a choice. Only
 * a touch can double tap: a keyboard (Enter on Add here, then Enter on a row)
 * and a mouse are never held back.
 */
export function tapTooSoon(input: {
  openedAt: number | null;
  at: number;
  touch: boolean;
}): boolean {
  if (!input.touch || input.openedAt === null) return false;
  const since = input.at - input.openedAt;
  return since >= 0 && since < OPEN_TAP_GUARD_MS;
}

/**
 * Runs `next` once the dialog's native `close` event has fired, then closes
 * it. A listener added now runs after the shell's own (the shell registered
 * its listener when the dialog mounted, and it returns focus to the opener),
 * so the hand-over to the next sheet, or the move of focus, is ordered by the
 * dialog itself: no timer and no animation frame.
 */
export function afterDialogClose(
  dialog: Pick<EventTarget, "addEventListener">,
  close: () => void,
  next: () => void,
): void {
  dialog.addEventListener("close", next, { once: true });
  close();
}

/** What `focusAfterClose` needs to know of an element: whether it is in the document. */
type Focusable = { isConnected: boolean };

/** An element that may take focus, and whether it is drawn now (an element with `display: none` cannot take focus). */
type Candidate<T> = { element: T; visible: boolean };

/**
 * Where focus goes when the Add sheet closes, or a sheet it handed over to
 * closes back to it. The shell gives focus back to the element that was
 * focused when the dialog opened. The page behind a sheet can change while it
 * is open: it is drawn again (a grid was added, a place changed) and the button
 * that opened the sheet is then a new element, the old one having left the
 * document; or the window is resized across 1024 px and the opener is no longer
 * drawn. Focus then falls to the page's body. The rule is: the opener, if it is
 * still in the document and drawn; otherwise the "Add here" that is in view now
 * (the bar's below 1024 px, the header's from it); otherwise null, and focus is
 * left to the shell. `addHere` lists every "Add here" control of the page.
 */
export function focusAfterClose<T extends Focusable>(input: {
  opener: Candidate<T> | null;
  addHere: readonly Candidate<T>[];
}): T | null {
  const usable = (candidate: Candidate<T>) =>
    candidate.visible && candidate.element.isConnected;
  if (input.opener && usable(input.opener)) return input.opener.element;
  return input.addHere.find(usable)?.element ?? null;
}

/** The state the page keeps: whether the Add sheet is open, which sub-sheet is open, whether the Edit panel is open. */
export type PlaceActionsState = {
  add: boolean;
  sheet: PlaceSheetKey | null;
  editing: boolean;
};

export const PLACE_ACTIONS_START: PlaceActionsState = {
  add: false,
  sheet: null,
  editing: false,
};

export type PlaceActionsEvent =
  | { type: "open-add" }
  | { type: "close-add" }
  | { type: "open-sheet"; sheet: PlaceSheetKey }
  | { type: "close-sheet"; sheet: PlaceSheetKey }
  | { type: "set-editing"; editing: boolean };

/** Never two sheets at once: a sheet that opens closes the Add sheet; the Add sheet does not open over a sheet. */
export function nextPlaceActions(
  state: PlaceActionsState,
  event: PlaceActionsEvent,
): PlaceActionsState {
  switch (event.type) {
    case "open-add":
      return state.sheet === null && !state.add
        ? { ...state, add: true }
        : state;
    case "close-add":
      return state.add ? { ...state, add: false } : state;
    case "open-sheet":
      return { ...state, add: false, sheet: event.sheet };
    case "close-sheet":
      return state.sheet === event.sheet ? { ...state, sheet: null } : state;
    case "set-editing":
      return { add: false, sheet: null, editing: event.editing };
  }
}

/** The phone's bar is not shown while the Edit panel is open (its buttons are all secondary, so the page then has no primary). */
export function barShown(state: PlaceActionsState): boolean {
  return !state.editing;
}
