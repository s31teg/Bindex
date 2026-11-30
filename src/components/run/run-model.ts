import {
  defaultMaterial,
  defaultName,
  lineSpec,
  nameGroupOf,
  type PlaceAction,
  type Placing,
  placeReducer,
  RUN_LINES_MAX,
  type RunIssue,
  type RunKindId,
  type RunLine,
  readsBack,
  runLines,
  startPlacing,
  type TickGrid,
  toggleColumn,
  toggleTick,
} from "@/lib/item-run";
import { KIND_LABELS } from "@/lib/part-kind/kinds";
import { FASTENER_THREADS } from "@/lib/part-kind/sizes";
import { partDrawing } from "@/lib/part-picture/drawing";
import type { RunSplit } from "@/lib/variant-table";

/**
 * The state of a run on its screens, and the words and checks that go with it,
 * apart from React so they can be tested. Everything here is pure.
 */

// --- The chips that choose a split ------------------------------------------------------

export type SplitControlId = "thread" | "finish" | "form" | "type";
export type SplitControl = {
  id: SplitControlId;
  /** The legend of the chips ("Thread"). */
  label: string;
  value: string;
  options: { value: string; label: string }[];
};

const FINISH_LABELS: Record<string, string> = {
  plain: "Plain",
  black: "Black",
  brass: "Brass",
  nylon: "Nylon",
};
const TYPE_LABELS: Record<string, string> = {
  ring: "Ring",
  fork: "Fork",
  butt: "Butt splice",
  female: "Female blade",
  male: "Male blade",
};
const FORM_LABELS: Record<string, string> = {
  insulated: "Insulated",
  bare: "Uninsulated",
};

const byNumber = (a: string, b: string) =>
  Number(a.replace(/^M/i, "")) - Number(b.replace(/^M/i, ""));

/**
 * The rows of chips for a kind, with the split's value selected: machine
 * screws have Thread (the everyday threads and the owner's own) and Finish;
 * nuts and washers Finish; ferrules Form; crimp terminals Type; the others none.
 */
export function splitControls(
  kind: RunKindId,
  split: RunSplit,
  ownThreads: readonly string[] = [],
): SplitControl[] {
  const finishes = (list: readonly string[]): SplitControl => ({
    id: "finish",
    label: "Finish",
    value: split.finish ?? "plain",
    options: list.map((value) => ({
      value,
      label: FINISH_LABELS[value] ?? value,
    })),
  });
  switch (kind) {
    case "machine-screw": {
      const threads = [...new Set([...FASTENER_THREADS, ...ownThreads])].sort(
        byNumber,
      );
      return [
        {
          id: "thread",
          label: "Thread",
          value: split.thread ?? "M3",
          options: threads.map((value) => ({ value, label: value })),
        },
        finishes(["plain", "black", "brass"]),
      ];
    }
    case "nut":
    case "washer":
      return [finishes(["plain", "black", "brass", "nylon"])];
    case "ferrule":
      return [
        {
          id: "form",
          label: "Form",
          value: split.form ?? "insulated",
          options: ["insulated", "bare"].map((value) => ({
            value,
            label: FORM_LABELS[value] as string,
          })),
        },
      ];
    case "crimp-terminal":
      return [
        {
          id: "type",
          label: "Type",
          value: split.type ?? "ring",
          options: ["ring", "fork", "butt", "female", "male"].map((value) => ({
            value,
            label: TYPE_LABELS[value] as string,
          })),
        },
      ];
    default:
      return [];
  }
}

/** The split with one chip changed. The caller normalises it (the server does, in `runGrid`). */
export function changeSplit(
  split: RunSplit,
  id: SplitControlId,
  value: string,
): RunSplit {
  switch (id) {
    case "thread":
      return { ...split, thread: value };
    case "finish":
      return { ...split, finish: value };
    case "form":
      return { ...split, form: value === "bare" ? "bare" : "insulated" };
    case "type":
      return { ...split, type: value as RunSplit["type"] };
  }
}

/** The sheet that asks before a chip clears the ticks: "Change to M5?" and "The 8 ticked sizes are cleared." */
export function changeQuestion(
  label: string,
  ticked: number,
): { title: string; description: string } {
  return {
    title: `Change to ${label}?`,
    description:
      ticked === 1
        ? "The 1 ticked size is cleared."
        : `The ${ticked} ticked sizes are cleared.`,
  };
}

// --- The tick grid -----------------------------------------------------------------------

/**
 * The ticks after a change, never more than a run holds. When the change would
 * go over, what was ticked stays and the new ticks are taken in grid order
 * until the run is full.
 */
export function capTicks(
  before: ReadonlySet<string>,
  after: ReadonlySet<string>,
  order: readonly string[],
  max: number = RUN_LINES_MAX,
): Set<string> {
  if (after.size <= max) return new Set(after);
  const next = new Set([...order].filter((key) => before.has(key)));
  for (const key of order) {
    if (next.size >= max) break;
    if (after.has(key)) next.add(key);
  }
  return next;
}

/** The keys of the grid's cells, in the order of the lines (column by column, each smallest first). */
export function gridOrder(grid: TickGrid): string[] {
  const keys: string[] = [];
  for (let c = 0; c < grid.cols.length; c++) {
    for (let r = 0; r < grid.rows.length; r++) {
      const cell = grid.cells[r]?.[c];
      if (cell) keys.push(cell.key);
    }
  }
  return keys;
}

/** The text of the line above the action bar when the run is full. */
export const RUN_FULL = "A run holds at most 48 sizes.";

// --- The head of a column ----------------------------------------------------------------

/** The part a column head is drawn from: its name, size and material as the run would make it. */
export type ColumnSample = {
  name: string;
  spec: string | null;
  material: string | null;
};

/**
 * The part that stands for a column in the tick grid: the first row, from the
 * top, whose part has a picture (the Nyloc column starts at M3, because the
 * nylon-insert nut is drawn from M3). When no row of the column draws, the
 * first row's part, which has no picture.
 */
export function columnSample(grid: TickGrid, col: number): ColumnSample {
  const axis = grid.cols[col];
  const sampleOf = (row: TickGrid["rows"][number] | undefined) => ({
    name: defaultName(
      grid.kind,
      grid.split,
      nameGroupOf(grid.kind, row?.key ?? "", axis?.key ?? ""),
    ),
    spec:
      row && axis
        ? lineSpec(grid.kind, grid.split, row.key, axis.key, row.label)
        : null,
    material: defaultMaterial(grid.kind, grid.split),
  });
  for (const row of grid.rows) {
    const sample = sampleOf(row);
    if (partDrawing({ ...sample, kind: "part" }) !== null) return sample;
  }
  return sampleOf(grid.rows[0]);
}

// --- Names -------------------------------------------------------------------------------

/** What a name group is called in the Names list: the column, "Insert", "Numbered" or "No number". */
export function groupLabel(grid: TickGrid, group: string): string {
  if (grid.kind === "insert") return "Insert";
  if (grid.kind === "lever-connector") {
    return group === "none" ? "No number" : "Numbered";
  }
  return grid.cols.find((col) => col.key === group)?.label ?? group;
}

/** The name groups of the ticked lines, in the order the lines come. */
export function groupsOf(
  grid: TickGrid,
  ticked: ReadonlySet<string>,
): string[] {
  const groups: string[] = [];
  for (let c = 0; c < grid.cols.length; c++) {
    for (let r = 0; r < grid.rows.length; r++) {
      const cell = grid.cells[r]?.[c];
      if (!cell || cell.state !== "free" || !ticked.has(cell.key)) continue;
      const group = nameGroupOf(grid.kind, cell.rowKey, cell.colKey);
      if (!groups.includes(group)) groups.push(group);
    }
  }
  return groups;
}

/** The sentence under a group's name. Nothing once the owner has typed a name of their own. */
export function sourceLine(
  proposed: {
    name: string;
    source: "sibling" | "swapped" | "default";
    from?: string;
  },
  edited: boolean,
): string | null {
  if (edited) return null;
  if (proposed.source === "sibling") {
    return `They follow your ${proposed.name} items.`;
  }
  if (proposed.source === "swapped") {
    return `Made from your ${proposed.from ?? proposed.name} items.`;
  }
  return "Bindex's usual name for these.";
}

/** The longest name and material an item takes (the item form's own limit). */
export const TEXT_MAX = 200;

export type LineProblems = {
  lines: RunLine[];
  /** By group: the name typed or proposed, and the short label of the first ticked line that would not read back with it (or `tooLong`: the name has more than 200 characters). */
  names: Record<string, { name: string; label: string; tooLong?: boolean }>;
  /** The typed material that makes a line read as another variant, and the lines' words for it. */
  material: { typed: string; sentence: string } | null;
};

/** The label of the finish chosen, lower case ("plain"), or the kind's own words for a kind with no finish chips. */
function finishWords(kind: RunKindId, split: RunSplit): string {
  if (kind === "machine-screw" || kind === "nut" || kind === "washer") {
    return (FINISH_LABELS[split.finish ?? "plain"] ?? "plain").toLowerCase();
  }
  return KIND_LABELS[kind].toLowerCase();
}

/**
 * The lines of the ticked sizes with the names and material in force, and
 * every reason one would not read back as the size that was ticked. A line
 * that fails is blamed on its name unless it reads back with the finish's own
 * material, in which case the typed material is to blame.
 */
export function checkLines(
  grid: TickGrid,
  ticked: ReadonlySet<string>,
  names: Record<string, string>,
  material: string,
): LineProblems {
  const typed = material.trim();
  const lines = runLines(grid, ticked, names, typed === "" ? null : typed);
  const groupOfKey = new Map<string, string>();
  for (const row of grid.cells) {
    for (const cell of row) {
      groupOfKey.set(
        cell.key,
        nameGroupOf(grid.kind, cell.rowKey, cell.colKey),
      );
    }
  }
  const usual = defaultMaterial(grid.kind, grid.split);
  const problems: LineProblems = { lines, names: {}, material: null };
  if (lines.length > 0 && typed.length > TEXT_MAX) {
    problems.material = {
      typed,
      sentence: `The material is longer than ${TEXT_MAX} characters. Shorten it.`,
    };
  }
  for (const line of lines) {
    const group = groupOfKey.get(line.key) ?? "";
    if (line.name.trim().length > TEXT_MAX) {
      problems.names[group] ??= {
        name: line.name,
        label: line.label,
        tooLong: true,
      };
      continue;
    }
    if (readsBack(line)) continue;
    if (typed !== "" && readsBack({ ...line, material: usual })) {
      problems.material ??= {
        typed,
        sentence: `With “${typed}” these would not be read as ${finishWords(grid.kind, grid.split)}. Clear the material${
          grid.kind === "machine-screw" ||
          grid.kind === "nut" ||
          grid.kind === "washer"
            ? ", or choose the finish it names above."
            : "."
        }`,
      };
      continue;
    }
    problems.names[group] ??= { name: line.name, label: line.label };
  }
  return problems;
}

/** "“Socket M4” would not be read as SHCS M4×6. Change the name or untick those sizes." */
export function nameProblem(problem: {
  name: string;
  label: string;
  tooLong?: boolean;
}): string {
  if (problem.tooLong) {
    return `This name is longer than ${TEXT_MAX} characters. Shorten it.`;
  }
  return `“${problem.name}” would not be read as ${problem.label}. Change the name or untick those sizes.`;
}

// --- The state of the run ----------------------------------------------------------------

export type LineIssue = { key: string; issue: RunIssue };

export type RunState = {
  kind: RunKindId | null;
  /** The split the owner chose with the chips; undefined until then (the grid's own default applies). */
  split: RunSplit | undefined;
  ticked: ReadonlySet<string>;
  /** Rows typed into "Add a length" and the like, as `addRow` gave them. */
  added: readonly string[];
  /** The names the owner typed, by group. */
  nameEdits: Readonly<Record<string, string>>;
  material: string;
  /** undefined: not chosen yet, so the address's place, else the suggested box, else none. */
  placeId: string | null | undefined;
  placing: Placing;
  /** What was typed in each line's quantity field, by line key. */
  quantities: Readonly<Record<string, string>>;
  /** What the server refused, by line key. */
  issues: readonly LineIssue[];
  /** A field error of the server, by line key. */
  fieldErrors: Readonly<Record<string, string>>;
  /** A refusal that names no line. */
  note: string | null;
  /** An earlier press of Add got no answer, so the next one is a second try. */
  retried: boolean;
  /**
   * The places the server refused because they are archived, by id. The answer
   * of the server is what tells the run: from the refusal on, such a place is
   * never offered and never the run's place again. It lasts as long as the page
   * does, across a kind chosen again on step 1 (a reload starts clean).
   */
  refusedPlaces: readonly string[];
  /** Names of compartments seen on a map, by id (a gone compartment is named from here). */
  compartmentNames: Readonly<Record<string, string>>;
};

export function initialRunState(kind: RunKindId | null): RunState {
  return {
    kind,
    split: undefined,
    ticked: new Set(),
    added: [],
    nameEdits: {},
    material: "",
    placeId: undefined,
    placing: startPlacing([]),
    quantities: {},
    issues: [],
    fieldErrors: {},
    note: null,
    retried: false,
    refusedPlaces: [],
    compartmentNames: {},
  };
}

/** The placing for these lines: the one kept when its queue is the same, else a fresh one. */
export function placingFor(
  placing: Placing,
  queue: readonly string[],
): Placing {
  return placing.queue.length === queue.length &&
    placing.queue.every((key, index) => key === queue[index])
    ? placing
    : startPlacing(queue);
}

export type RunAction =
  | { type: "kind"; kind: RunKindId | null }
  | { type: "split"; split: RunSplit }
  | { type: "tick"; key: string; grid: TickGrid }
  | { type: "tick-column"; col: number; grid: TickGrid }
  | { type: "add-row"; rowKey: string }
  | { type: "name"; group: string; text: string }
  | { type: "material"; text: string }
  | { type: "place"; placeId: string | null; queue: readonly string[] }
  | { type: "placing"; action: PlaceAction; queue: readonly string[] }
  | { type: "seen"; names: Readonly<Record<string, string>> }
  | { type: "quantity"; key: string; text: string }
  | { type: "quantity-all"; keys: readonly string[]; text: string }
  | {
      type: "refused";
      issues: readonly LineIssue[];
      fieldErrors: Readonly<Record<string, string>>;
      note: string | null;
      /** The place the server refused as archived, when it did. */
      archivedPlaceId?: string | null;
    }
  | { type: "fixed"; key: string }
  | { type: "retried" };

/** The digits of what was typed in a quantity field. */
export function quantityText(text: string): string {
  return text
    .replace(/\D/g, "")
    .replace(/^0+(?=\d)/, "")
    .slice(0, 10);
}

/** The whole number a quantity field holds: empty means 0, and no more than 1,000,000,000. */
export function quantityValue(text: string | undefined): number {
  const digits = quantityText(text ?? "");
  return digits === "" ? 0 : Math.min(1_000_000_000, Number(digits));
}

/** The actions that change what the run makes. After a lost answer they are ignored (RETRIED_NOTE). */
const EDITS: ReadonlySet<RunAction["type"]> = new Set([
  "split",
  "tick",
  "tick-column",
  "add-row",
  "name",
  "material",
]);

export function runReducer(state: RunState, action: RunAction): RunState {
  if (state.retried && EDITS.has(action.type)) return state;
  switch (action.type) {
    case "kind":
      // A new run, with nothing of the old one but the places the server
      // refused: an archived box is still archived when the kind is chosen
      // again. After a refusal the new run starts on "No place yet", so that it
      // never starts on the place it was opened for when that one was refused.
      return {
        ...initialRunState(action.kind),
        refusedPlaces: state.refusedPlaces,
        ...(state.refusedPlaces.length > 0 ? { placeId: null } : {}),
      };
    case "split":
      return {
        ...state,
        split: action.split,
        ticked: new Set(),
        added: [],
        nameEdits: {},
        placing: startPlacing([]),
        issues: [],
        fieldErrors: {},
        note: null,
      };
    case "tick":
      return {
        ...state,
        ticked: capTicks(
          state.ticked,
          toggleTick(state.ticked, action.key),
          gridOrder(action.grid),
        ),
      };
    case "tick-column":
      return {
        ...state,
        ticked: capTicks(
          state.ticked,
          toggleColumn(action.grid, action.col, state.ticked),
          gridOrder(action.grid),
        ),
      };
    case "add-row":
      return state.added.includes(action.rowKey)
        ? state
        : { ...state, added: [...state.added, action.rowKey] };
    case "name":
      return {
        ...state,
        nameEdits: { ...state.nameEdits, [action.group]: action.text },
      };
    case "material":
      return { ...state, material: action.text };
    case "place":
      return {
        ...state,
        placeId: action.placeId,
        placing: startPlacing(action.queue),
        issues: [],
        fieldErrors: {},
        note: null,
      };
    case "placing":
      return {
        ...state,
        placing: placeReducer(
          placingFor(state.placing, action.queue),
          action.action,
        ),
      };
    case "seen":
      return {
        ...state,
        compartmentNames: { ...state.compartmentNames, ...action.names },
      };
    case "quantity":
      return {
        ...state,
        quantities: {
          ...state.quantities,
          [action.key]: quantityText(action.text),
        },
      };
    case "quantity-all": {
      const quantities = { ...state.quantities };
      for (const key of action.keys)
        quantities[key] = quantityText(action.text);
      return { ...state, quantities };
    }
    case "refused":
      return {
        ...state,
        issues: action.issues,
        fieldErrors: action.fieldErrors,
        note: action.note,
        refusedPlaces:
          action.archivedPlaceId &&
          !state.refusedPlaces.includes(action.archivedPlaceId)
            ? [...state.refusedPlaces, action.archivedPlaceId]
            : state.refusedPlaces,
      };
    case "fixed":
      return {
        ...state,
        issues: state.issues.filter((entry) => entry.key !== action.key),
        fieldErrors: Object.fromEntries(
          Object.entries(state.fieldErrors).filter(
            ([key]) => key !== action.key,
          ),
        ),
      };
    case "retried":
      return { ...state, retried: true };
  }
}

// --- What the server refused -------------------------------------------------------------

/** The sentence on a line the server refused (4.12). `place` names the compartment or place; a gone one is named from the map seen before. */
export function issueSentence(issue: RunIssue, placeName: string): string {
  switch (issue.code) {
    case "now_used":
      return `${placeName} now holds ${issue.holds ?? "something"}.`;
    case "place_gone":
      return `Compartment ${placeName} is no longer in this box.`;
    case "archived":
      return `${placeName} is archived; unarchive it before putting stock in it.`;
    case "twice":
      return `Two lines are set for ${placeName}. Share it or choose another.`;
  }
}

/** The ways out of a refused line: "Put it there too" only where sharing can help. */
export function issueCanShare(issue: RunIssue): boolean {
  return issue.code === "now_used" || issue.code === "twice";
}

/**
 * The first refused line that has no "Put it there too" (an archived place, a
 * compartment that is gone), or null. While there is one, Add stays disabled:
 * the place the owner chose is not usable, so pressing Add again could only
 * fail or, worse, make the items with no place. The ways on are "Choose
 * again" and Back.
 */
export function blockingIssue(issues: readonly LineIssue[]): LineIssue | null {
  return issues.find((entry) => !issueCanShare(entry.issue)) ?? null;
}

/**
 * The choices of places the owner is offered: the list the page loaded with,
 * without the places the server refused as archived (the run knows that from
 * the server's answer, not from reading the list again).
 */
export function offeredPlaces<T extends { id: string }>(
  places: readonly T[],
  refused: readonly string[],
): T[] {
  return refused.length === 0
    ? [...places]
    : places.filter((option) => !refused.includes(option.id));
}

/**
 * The place the run is for. A place that was chosen and has since left the
 * choices (it was archived while the owner was on step 4) is `stale`: it stays
 * as it was, by the name it was shown with, so the screen and the refused
 * lines still name it and the screen never turns into "no place yet". A place never seen is simply none.
 */
export function resolvePlace<T extends { id: string }>(
  placeId: string | null,
  places: readonly T[],
  known: ReadonlyMap<string, T>,
): { place: T | null; stale: boolean } {
  if (placeId === null) return { place: null, stale: false };
  const found = places.find((option) => option.id === placeId);
  if (found) return { place: found, stale: false };
  const kept = known.get(placeId);
  return kept ? { place: kept, stale: true } : { place: null, stale: false };
}

/** The server's own sentence for a line in the run twice, which is plain enough to show as it is. */
const TWICE_MESSAGE = "This line is in the run twice.";

/** What a field error says on its line, in plain words: the server's message is zod's English and is not shown. */
function fieldSentence(field: string, message: string): string {
  if (message === TWICE_MESSAGE) return message;
  switch (field) {
    case "name":
      return `The name is not accepted: it needs 1 to ${TEXT_MAX} characters. Change it on step 2.`;
    case "spec":
      return "The size is not accepted. Change it on step 2.";
    case "material":
      return `The material is not accepted: it can have at most ${TEXT_MAX} characters. Change it on step 2.`;
    default:
      return "Bindex did not accept this line. Change it on step 2.";
  }
}

/** "lines.3.name": by line index, as a plain sentence; the rest are not about one line. */
export function splitFieldErrors(fields: Record<string, string> | undefined): {
  byIndex: Record<number, string>;
  other: string[];
} {
  const byIndex: Record<number, string> = {};
  const other: string[] = [];
  for (const [path, message] of Object.entries(fields ?? {})) {
    const match = /^lines\.(\d+)(?:\.([^.]+))?/.exec(path);
    if (match) {
      byIndex[Number(match[1])] ??= fieldSentence(match[2] ?? "", message);
    } else other.push(message);
  }
  return { byIndex, other };
}

export const REFUSED_NOTE =
  "Something changed while you were choosing. Fix the marked lines.";
/** Under the lines when the server did not accept what was typed, and nothing changed meanwhile. */
export const FIELD_NOTE = "Some lines were not accepted. Fix the marked lines.";
/** On step 2 once an Add got no answer: the sizes and names stay as they were, so a second press cannot make a size twice. */
export const RETRIED_NOTE =
  "Your last press of Add may have got through. The sizes, names and material stay as they were, so nothing is added twice. Go on to Check and add and press Add again.";
export const NO_ANSWER =
  "Could not reach Bindex. Press Add again: nothing is added twice.";

// --- The check step's words --------------------------------------------------------------

const items = (n: number) => `${n} ${n === 1 ? "item" : "items"}`;

/**
 * The first line of the check step: "8 new items in Box 06." With no place,
 * "8 new items, with no place yet." Once any line has a place it goes on:
 * "Type how many you have; 0 means it lives there, empty, and shows as Out."
 */
export function checkIntro(
  count: number,
  placeName: string | null,
  anyPlaced: boolean,
): string {
  const head =
    placeName === null
      ? `${items(count).replace("item", "new item")}, with no place yet.`
      : `${items(count).replace("item", "new item")} in ${placeName}.`;
  return anyPlaced
    ? `${head} Type how many you have; 0 means it lives there, empty, and shows as Out.`
    : head;
}

export const NO_PLACE_LINE = "No place, so it starts at 0.";

// --- The done page's words ---------------------------------------------------------------

export type DoneWords = {
  title: string;
  sentence: string;
  /** The label of the first list ("Added" or "Already in your inventory"). */
  listLabel: string;
  /** The list of the items that were already there is a section of its own. */
  hadSection: { heading: string; sentence: string } | null;
  /** Which items the first list holds. */
  firstList: "added" | "had";
};

/**
 * The title, the sentence and the list names of the done page (4.13).
 * `placed` is how many of the added items have a place; `zero` says every
 * added item has quantity 0.
 */
export function doneWords(input: {
  added: number;
  had: number;
  retry: boolean;
  placeName: string | null;
  placed: number;
  zero: boolean;
}): DoneWords {
  const { added, had, retry, placeName, placed, zero } = input;
  if (added > 0) {
    let sentence: string;
    if (placeName === null || placed === 0) {
      sentence = `${items(added)} added, with no place yet.`;
    } else if (placed === added) {
      sentence = `${items(added)} now ${added === 1 ? "lives" : "live"} in ${placeName}.`;
    } else {
      sentence = `${placed} of ${items(added)} now ${placed === 1 ? "lives" : "live"} in ${placeName}. The other ${added - placed} ${added - placed === 1 ? "has" : "have"} no place yet.`;
    }
    if (zero && placed > 0) {
      sentence +=
        added === 1 ? " It starts empty (0)." : " They start empty (0).";
    }
    return {
      title: `Added ${items(added)}`,
      sentence,
      listLabel: "Added",
      hadSection:
        had > 0
          ? {
              heading: "Already in your inventory",
              sentence:
                "These were already there, so they were not added again.",
            }
          : null,
      firstList: "added",
    };
  }
  if (had > 0 && retry) {
    return {
      title: `Added ${items(had)}`,
      sentence: "Your first press got through. Nothing was added twice.",
      listLabel: "Added",
      hadSection: null,
      firstList: "had",
    };
  }
  if (had > 0) {
    return {
      title: "Already in your inventory",
      sentence: `You already had ${had === 1 ? "it" : `all ${had}`}, so nothing was added.`,
      listLabel: "Already in your inventory",
      hadSection: null,
      firstList: "had",
    };
  }
  return {
    title: "Nothing was added",
    sentence: "There is nothing to show for this address.",
    listLabel: "Added",
    hadSection: null,
    firstList: "added",
  };
}
