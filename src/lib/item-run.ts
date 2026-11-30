import { parseCode } from "@/lib/codes";
import {
  type CrimpType,
  FERRULE_MM2,
  type KindId,
  LEVER_NUMBERS,
} from "@/lib/part-kind/kinds";
import { readPartMemo, specSize } from "@/lib/part-kind/read";
import {
  CRIMP_STUDS,
  CRIMP_TABS,
  FASTENER_THREADS,
  FERRULE_ROWS,
  SCREW_LENGTHS,
} from "@/lib/part-kind/sizes";
import {
  collapseText,
  formatSpec,
  normaliseSpec,
  parseThreadSize,
} from "@/lib/spec";
import {
  type Axis,
  isTablePlace,
  type RunSplit,
  type TablePlace,
  tablePlace,
  variantKey,
  variantShort,
} from "@/lib/variant-table";

/**
 * The pure part of adding a run of sizes: the address of the steps, the tick
 * grid shaped like the variant table, the names and sizes of the new lines
 * (and the proof that each reads back as the variant that was ticked), the
 * choice of a split and a box, the placing of lines in compartments and the
 * request sent to `createRun`. Browser-safe: nothing here touches the server.
 */

// --- The address ---------------------------------------------------------------------

/**
 * The kinds "Add a run" offers, in the order of `KIND_IDS`. The kinds added
 * after these (self-tapping screws, dowel pins, magnets, spring plungers) are
 * not offered: a run adds sizes of one kind to a table of sizes, and those
 * kinds have no such choice yet.
 */
export const RUN_KIND_IDS = [
  "machine-screw",
  "nut",
  "washer",
  "insert",
  "lever-connector",
  "ferrule",
  "crimp-terminal",
] as const satisfies readonly KindId[];
export type RunKindId = (typeof RUN_KIND_IDS)[number];

export type RunStep = "what" | "which" | "where" | "check";
export const RUN_STEPS: readonly RunStep[] = [
  "what",
  "which",
  "where",
  "check",
];
export type RunParams = {
  place: string | null;
  kind: RunKindId | null;
  step: RunStep;
};

/** A run has at most this many lines (the service refuses more). */
export const RUN_LINES_MAX = 48;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function firstOf(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** A place from the address: a short code (canonical) or an id (lower case); null for anything else. */
function placeParam(value: string | undefined): string | null {
  const text = value?.trim();
  if (!text) return null;
  if (UUID.test(text)) return text.toLowerCase();
  return parseCode(text);
}

/** Reads the run's address. A bad kind or step is dropped; place must pass parseCode or be a uuid. */
export function parseRunParams(
  params: Record<string, string | string[] | undefined>,
): RunParams {
  const kind = firstOf(params.kind)?.trim();
  const step = firstOf(params.step)?.trim();
  return {
    place: placeParam(firstOf(params.place)),
    kind: (RUN_KIND_IDS as readonly string[]).includes(kind ?? "")
      ? (kind as RunKindId)
      : null,
    step: (RUN_STEPS as readonly string[]).includes(step ?? "")
      ? (step as RunStep)
      : "what",
  };
}

/** "/inventory/run?place=…&kind=…&step=…", only what is given, in that order; step "what" is left out. */
export function runHref(params: {
  place?: string | null;
  kind?: RunKindId | null;
  step?: RunStep;
}): string {
  const query = new URLSearchParams();
  if (params.place) query.set("place", params.place);
  if (params.kind) query.set("kind", params.kind);
  if (params.step && params.step !== "what") query.set("step", params.step);
  const text = query.toString();
  return text ? `/inventory/run?${text}` : "/inventory/run";
}

/** "/inventory/run/done?added=<code>,<code>&had=<code>&place=<code>&retry=1", only what is given. */
export function doneHref(input: {
  added: readonly string[];
  had: readonly string[];
  place: string | null;
  retry: boolean;
}): string {
  const parts: string[] = [];
  const list = (name: string, codes: readonly string[]) => {
    if (codes.length > 0) {
      parts.push(`${name}=${codes.map(encodeURIComponent).join(",")}`);
    }
  };
  list("added", input.added);
  list("had", input.had);
  if (input.place) parts.push(`place=${encodeURIComponent(input.place)}`);
  if (input.retry) parts.push("retry=1");
  return parts.length > 0
    ? `/inventory/run/done?${parts.join("&")}`
    : "/inventory/run/done";
}

/** What the done page reads from its address: codes that pass `parseCode`, in order, once each, at most 48 per list. */
export function parseDoneParams(
  params: Record<string, string | string[] | undefined>,
): { added: string[]; had: string[]; place: string | null; retry: boolean } {
  const codes = (value: string | string[] | undefined): string[] => {
    const found = new Set<string>();
    for (const part of (firstOf(value) ?? "").split(",")) {
      const code = parseCode(part);
      if (code) found.add(code);
    }
    return [...found].slice(0, RUN_LINES_MAX);
  };
  return {
    added: codes(params.added),
    had: codes(params.had),
    place: placeParam(firstOf(params.place)),
    retry: firstOf(params.retry) === "1",
  };
}

// --- Splits and keys -----------------------------------------------------------------

const FINISHES = ["plain", "black", "brass", "nylon"] as const;
/** The finishes each kind's chips offer (4.10). */
export function finishesOf(kind: RunKindId): readonly string[] {
  switch (kind) {
    case "machine-screw":
      return ["plain", "black", "brass"];
    case "nut":
    case "washer":
      return FINISHES;
    default:
      return [];
  }
}
const CRIMP_TYPES: readonly CrimpType[] = [
  "ring",
  "fork",
  "butt",
  "female",
  "male",
];

/** The split with every part it needs, and nothing it does not: the defaults of 4.10 fill what is missing. */
export function normaliseSplit(
  kind: RunKindId,
  split: RunSplit = {},
): RunSplit {
  const finish = (): string =>
    split.finish !== undefined && finishesOf(kind).includes(split.finish)
      ? split.finish
      : "plain";
  switch (kind) {
    case "machine-screw":
      return {
        thread: parseThreadSize(split.thread) ?? "M3",
        finish: finish(),
      };
    case "nut":
    case "washer":
      return { finish: finish() };
    case "insert":
      return { finish: "plain" };
    case "lever-connector":
      return {};
    case "ferrule":
      return { form: split.form === "bare" ? "bare" : "insulated" };
    case "crimp-terminal":
      return {
        type: CRIMP_TYPES.includes(split.type as CrimpType)
          ? (split.type as CrimpType)
          : "ring",
      };
  }
}

/** The `tableKey` of the table a split names: what `tablePlace` gives the items that sit in it. */
export function tableKeyOf(kind: RunKindId, split: RunSplit = {}): string {
  const s = normaliseSplit(kind, split);
  switch (kind) {
    case "machine-screw":
      return `machine-screw|${s.thread}|${s.finish}`;
    case "nut":
    case "washer":
    case "insert":
      return `${kind}|${s.finish}`;
    case "lever-connector":
      return "lever-connector";
    case "ferrule":
      return `ferrule|${s.form}`;
    case "crimp-terminal":
      return `crimp-terminal|${s.type}`;
  }
}

function placeOf(
  kind: RunKindId,
  split: RunSplit,
  rowKey: string,
  colKey: string,
): TablePlace {
  const s = normaliseSplit(kind, split);
  return { kind, tableKey: tableKeyOf(kind, s), split: s, rowKey, colKey };
}

// --- The axes of the tick grid (the same labels as the table) -------------------------

const capital = (text: string) =>
  text.length > 0 ? (text[0] as string).toUpperCase() + text.slice(1) : text;

const numberIn = (text: string): number => {
  const match = /\d+(?:\.\d+)?/.exec(text);
  return match ? Number(match[0]) : Number.POSITIVE_INFINITY;
};

const HEADS = ["bhcs", "shcs", "fhcs"] as const;
const HEAD_SPOKEN: Record<string, string> = {
  bhcs: "Button head (BHCS)",
  shcs: "Socket head (SHCS)",
  fhcs: "Flat head (FHCS)",
};
const NUT_COLUMNS = [
  "hex",
  "nyloc",
  "square",
  "flange",
  "thin",
  "wing",
  "dome",
] as const;
const WASHER_COLUMNS = ["flat", "spring", "large", "serrated"] as const;
const CRIMP_COLOURS = ["red", "blue", "yellow"] as const;
/** The rows of a lever connector run, in order. */
export const LEVER_RUN_ROWS = ["221-4", "221-6", "222", "none"] as const;
const LEVER_COUNTS = ["2", "3", "5"];

function colAxis(kind: RunKindId, key: string): Axis {
  switch (kind) {
    case "machine-screw":
      return {
        key,
        label: key.toUpperCase(),
        spoken: HEAD_SPOKEN[key] ?? key,
      };
    case "nut":
      return { key, label: capital(key), spoken: `${capital(key)} nut` };
    case "washer":
      return { key, label: capital(key), spoken: `${capital(key)} washer` };
    case "insert":
      return { key, label: "Count", spoken: "Count" };
    case "lever-connector":
      return { key, label: `${key}-way`, spoken: `${key}-way` };
    case "ferrule":
    case "crimp-terminal":
      return { key, label: capital(key), spoken: capital(key) };
  }
}

function rowAxis(
  kind: RunKindId,
  split: RunSplit,
  key: string,
  insertLabel?: string,
): Axis {
  switch (kind) {
    case "machine-screw":
      return { key, label: `×${key}`, spoken: `${key} mm long` };
    case "nut":
    case "washer":
      return { key, label: key, spoken: key };
    case "insert": {
      const label = insertLabel ?? formatSpec(key);
      return { key, label, spoken: label };
    }
    case "lever-connector":
      if (key === "221-4") {
        return { key, label: "221", sub: "4 mm²", spoken: "221, 4 mm²" };
      }
      if (key === "221-6") {
        return { key, label: "221", sub: "6 mm²", spoken: "221, 6 mm²" };
      }
      if (key === "none") {
        return { key, label: "No number", spoken: "No number" };
      }
      return { key, label: key, spoken: key };
    case "ferrule": {
      const label = `${key} mm²`;
      return { key, label, spoken: label };
    }
    case "crimp-terminal": {
      if (split.type === "butt")
        return { key, label: "Splice", spoken: "Splice" };
      if (split.type === "female" || split.type === "male") {
        const label = `${key} mm`;
        return { key, label, spoken: `${label} tab` };
      }
      return { key, label: key, spoken: `${key} stud` };
    }
  }
}

function compareRows(kind: RunKindId, a: string, b: string): number {
  switch (kind) {
    case "insert":
      return (
        numberIn(a) - numberIn(b) || a.localeCompare(b, "en", { numeric: true })
      );
    case "lever-connector":
      return (
        LEVER_RUN_ROWS.indexOf(a as (typeof LEVER_RUN_ROWS)[number]) -
        LEVER_RUN_ROWS.indexOf(b as (typeof LEVER_RUN_ROWS)[number])
      );
    default:
      return numberIn(a) - numberIn(b) || a.localeCompare(b, "en");
  }
}

// --- Adding a row by hand ------------------------------------------------------------

type ParsedRow = {
  /** The row's key in the table. */
  rowKey: string;
  /** What `addRow` gives and `tickGrid` takes back (for an insert, the size as written). */
  entry: string;
  /** The size as written, for an insert's row head. */
  label?: string;
};

function parseRow(
  kind: RunKindId,
  split: RunSplit,
  text: string,
): ParsedRow | { error: string } {
  const typed = text.trim();
  switch (kind) {
    case "machine-screw": {
      const length = /^(\d{1,3})(?:\s?mm)?$/i.exec(typed)?.[1];
      // No screw is shorter than 2 mm for the reader, so a 1 would not read back.
      if (length === undefined || Number(length) < 2 || Number(length) > 300) {
        return { error: "Type a length in mm, such as 14." };
      }
      return { rowKey: String(Number(length)), entry: String(Number(length)) };
    }
    case "nut":
    case "washer": {
      const thread = /^m?\d{1,2}(?:\.\d+)?$/i.test(typed)
        ? parseThreadSize(typed)
        : null;
      if (!thread) return { error: "Type a thread such as M12." };
      return { rowKey: thread, entry: thread };
    }
    case "insert": {
      const error = { error: "Type a size such as M3×5×4." };
      if (typed === "" || !specSize(typed)) return error;
      const reading = readPartMemo({
        kind: "part",
        name: "Heat-set insert",
        spec: formatSpec(typed),
        material: "Brass",
      });
      if (reading?.kind !== "insert" || reading.size === null) return error;
      // Thread, length and outside diameter: M3×5×4. Fewer or more are not a size of an insert.
      if (reading.size.split("×").length !== 3) return error;
      return {
        rowKey: normaliseSpec(reading.size),
        entry: reading.size,
        label: reading.size,
      };
    }
    case "lever-connector":
      return { error: "There is nothing to add here." };
    case "ferrule": {
      const number = /^(\d{1,2}(?:[.,]\d{1,2})?)(?:\s?mm(?:2|²))?$/i.exec(
        typed,
      )?.[1];
      const value =
        number === undefined ? Number.NaN : Number(number.replace(",", "."));
      if (!(FERRULE_MM2 as readonly number[]).includes(value)) {
        return { error: "Type a size such as 0.75." };
      }
      return { rowKey: String(value), entry: String(value) };
    }
    case "crimp-terminal": {
      const type = split.type ?? "ring";
      if (type === "ring" || type === "fork") {
        const stud = /^m?(\d{1,2}(?:\.\d)?)$/i.exec(typed)?.[1];
        if (stud === undefined || Number(stud) <= 0) {
          return { error: "Type a stud such as M4." };
        }
        return {
          rowKey: `M${Number(stud)}`,
          entry: `M${Number(stud)}`,
        };
      }
      if (type === "female" || type === "male") {
        const tab = /^(\d(?:[.,]\d)?)(?:\s?mm)?$/i.exec(typed)?.[1];
        const value =
          tab === undefined ? Number.NaN : Number(tab.replace(",", "."));
        if (![2.8, 4.8, 6.3, 9.5].includes(value)) {
          return { error: "Type a tab width: 2.8, 4.8, 6.3 or 9.5." };
        }
        return { rowKey: String(value), entry: String(value) };
      }
      return { error: "There is nothing to add here." };
    }
  }
}

/**
 * Checks a size typed into "Add a length", "Add a thread", "Add a size",
 * "Add a stud" or "Add a tab". On success `rowKey` is what to keep in the
 * list of added rows and give `tickGrid` again (for an insert it is the size
 * as written; the grid derives the row's key from it). Otherwise `error` is
 * the sentence for the field.
 */
export function addRow(
  kind: RunKindId,
  split: RunSplit,
  text: string,
): { rowKey: string } | { error: string } {
  const parsed = parseRow(kind, normaliseSplit(kind, split), text);
  return "error" in parsed ? parsed : { rowKey: parsed.entry };
}

// --- The tick grid -------------------------------------------------------------------

/** One of the kind's items in the chosen split that sits in a cell (from loadRunGrid). */
export type RunExisting = {
  /** variantKey of the cell */
  key: string;
  rowKey: string;
  colKey: string;
  code: string | null;
  quantity: number;
  name: string;
};
export type TickCell = {
  rowKey: string;
  colKey: string;
  key: string;
  /** free: can be ticked. have: an item is already there (shown as its count). none: this crossing cannot be made. */
  state: "free" | "have" | "none";
  have?: { code: string | null; quantity: number };
};
export type TickGrid = {
  kind: RunKindId;
  split: RunSplit;
  rows: Axis[];
  cols: Axis[];
  cells: TickCell[][];
};

const SIMPLE_NUMBER = /^\d+(?:\.\d+)?$/;

/**
 * Rows and columns as in the table of 4.10: the everyday sizes of the kind,
 * the sizes of the split's items in `existing`, and the rows typed in
 * (`added`, as `addRow` gave them). "none" only for a crossing that cannot be
 * made (a numbered lever row under another count of conductors).
 */
export function tickGrid(
  kind: RunKindId,
  split: RunSplit,
  existing: readonly RunExisting[],
  added: readonly string[],
): TickGrid {
  const s = normaliseSplit(kind, split);
  const tableKey = tableKeyOf(kind, s);
  const mine = existing.filter((e) => e.key.startsWith(`${tableKey}|`));

  // Row keys, with the label an insert shows.
  const rowKeys = new Set<string>();
  const labels = new Map<string, string>();
  const offer = (key: string, label?: string) => {
    rowKeys.add(key);
    if (label !== undefined && !labels.has(key)) labels.set(key, label);
  };
  switch (kind) {
    case "machine-screw":
      for (const n of SCREW_LENGTHS[s.thread ?? ""] ?? []) offer(String(n));
      break;
    case "nut":
    case "washer":
      for (const thread of FASTENER_THREADS) offer(thread);
      break;
    case "lever-connector":
      for (const key of LEVER_RUN_ROWS) offer(key);
      break;
    case "ferrule":
      for (const n of FERRULE_ROWS) offer(String(n));
      break;
    case "crimp-terminal":
      if (s.type === "butt") offer("all");
      else if (s.type === "female" || s.type === "male") {
        for (const n of CRIMP_TABS) offer(String(n));
      } else for (const stud of CRIMP_STUDS) offer(stud);
      break;
    case "insert":
      break;
  }
  for (const item of mine) {
    if (kind === "lever-connector") continue;
    if (kind === "ferrule" && !SIMPLE_NUMBER.test(item.rowKey)) continue;
    offer(item.rowKey);
  }
  for (const text of added) {
    const parsed = parseRow(kind, s, text);
    if (!("error" in parsed)) offer(parsed.rowKey, parsed.label);
  }
  const sortedRows = [...rowKeys].sort((a, b) => compareRows(kind, a, b));
  const rows = sortedRows.map((key) => rowAxis(kind, s, key, labels.get(key)));

  // Columns.
  let colKeys: string[];
  switch (kind) {
    case "machine-screw":
      colKeys = [...HEADS];
      break;
    case "nut":
      colKeys = [...NUT_COLUMNS];
      break;
    case "washer":
      colKeys = [...WASHER_COLUMNS];
      break;
    case "insert":
      colKeys = ["count"];
      break;
    case "lever-connector": {
      const extra = new Set<string>();
      for (const item of mine) {
        if (item.rowKey === "none" && !LEVER_COUNTS.includes(item.colKey)) {
          extra.add(item.colKey);
        }
      }
      colKeys = [
        ...LEVER_COUNTS,
        ...[...extra].sort((a, b) => Number(a) - Number(b)),
      ];
      break;
    }
    case "ferrule":
      colKeys = s.form === "bare" ? ["single"] : ["single", "twin"];
      break;
    case "crimp-terminal":
      colKeys = [...CRIMP_COLOURS];
      break;
  }
  const cols = colKeys.map((key) => colAxis(kind, key));

  const have = new Map<string, RunExisting>();
  for (const item of mine) if (!have.has(item.key)) have.set(item.key, item);

  const cells = sortedRows.map((rowKey) =>
    colKeys.map((colKey): TickCell => {
      const key = variantKey(placeOf(kind, s, rowKey, colKey));
      if (
        kind === "lever-connector" &&
        rowKey !== "none" &&
        !LEVER_COUNTS.includes(colKey)
      ) {
        return { rowKey, colKey, key, state: "none" };
      }
      const found = have.get(key);
      if (found) {
        return {
          rowKey,
          colKey,
          key,
          state: "have",
          have: { code: found.code, quantity: found.quantity },
        };
      }
      return { rowKey, colKey, key, state: "free" };
    }),
  );
  return { kind, split: s, rows, cols, cells };
}

/**
 * What a cell is called, for a screen reader and for the line it would make:
 * "SHCS M4×6", "Wago lever connector 221-415" is not it, the label is the
 * table's own short name of the variant. Every cell a crossing can be made at
 * has one, whether it is free or already there; a crossing that cannot be
 * made (state "none") has none.
 */
export function cellLabels(grid: TickGrid): Map<string, string> {
  const labels = new Map<string, string>();
  grid.cells.forEach((row, r) => {
    const axis = grid.rows[r];
    if (!axis) return;
    for (const cell of row) {
      if (cell.state === "none") continue;
      const short = variantShort(
        placeOf(grid.kind, grid.split, cell.rowKey, cell.colKey),
        axis.label,
      );
      // The item is named "Red female spade", so the cell is spoken as that.
      labels.set(
        cell.key,
        grid.kind === "crimp-terminal" && grid.split.type === "female"
          ? short.replace(/\bfemale blade\b/i, "female spade")
          : short,
      );
    }
  });
  return labels;
}

/** The ticks with one cell flipped. */
export function toggleTick(
  ticked: ReadonlySet<string>,
  key: string,
): Set<string> {
  const next = new Set(ticked);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

/** "All": ticks every free cell of the column, or unticks them all when all are ticked. */
export function toggleColumn(
  grid: TickGrid,
  col: number,
  ticked: ReadonlySet<string>,
): Set<string> {
  const next = new Set(ticked);
  const free = grid.cells.flatMap((row) => {
    const cell = row[col];
    return cell && cell.state === "free" ? [cell.key] : [];
  });
  if (free.length === 0) return next;
  if (free.every((key) => next.has(key))) {
    for (const key of free) next.delete(key);
  } else {
    for (const key of free) next.add(key);
  }
  return next;
}

// --- Names, sizes and materials of the lines ----------------------------------------

const CRIMP_DEFAULT_NAMES: Record<CrimpType, string> = {
  ring: "ring terminal",
  fork: "fork terminal",
  butt: "butt splice",
  female: "female spade",
  male: "male blade",
};

/** The name group of a cell (4.10): the column; "insert" for inserts; "numbered" or "none" for levers. */
export function nameGroupOf(
  kind: RunKindId,
  rowKey: string,
  colKey: string,
): string {
  if (kind === "insert") return "insert";
  if (kind === "lever-connector")
    return rowKey === "none" ? "none" : "numbered";
  return colKey;
}

/** Bindex's usual name for a name group (the table of 4.10). */
export function defaultName(
  kind: RunKindId,
  split: RunSplit,
  group: string,
): string {
  const s = normaliseSplit(kind, split);
  switch (kind) {
    case "machine-screw":
      return `${group.toUpperCase()} Machine Screw`;
    case "nut":
      return `${capital(group)} Nut`;
    case "washer":
      return `${capital(group)} Washer`;
    case "insert":
      return "Heat-set insert";
    case "lever-connector":
      return group === "none" ? "Lever connector" : "Wago lever connector";
    case "ferrule":
      if (group === "twin") return "Twin ferrule";
      return s.form === "bare" ? "Uninsulated ferrule" : "Bootlace ferrule";
    case "crimp-terminal":
      return `${capital(group)} ${CRIMP_DEFAULT_NAMES[s.type ?? "ring"]}`;
  }
}

/** The material written on every line when the field is empty (4.10): the finish's word. */
export function defaultMaterial(
  kind: RunKindId,
  split: RunSplit,
): string | null {
  const s = normaliseSplit(kind, split);
  switch (kind) {
    case "machine-screw":
    case "nut":
    case "washer":
      return s.finish === "black"
        ? "Black oxide"
        : s.finish === "brass"
          ? "Brass"
          : s.finish === "nylon"
            ? "Nylon"
            : null;
    case "insert":
      return "Brass";
    default:
      return null;
  }
}

/** The Size field a line is written with (4.10), or null (a butt splice). `rowLabel` is the row head (an insert's size as written). */
export function lineSpec(
  kind: RunKindId,
  split: RunSplit,
  rowKey: string,
  colKey: string,
  rowLabel: string,
): string | null {
  const s = normaliseSplit(kind, split);
  switch (kind) {
    case "machine-screw":
      return `${s.thread}×${rowKey}`;
    case "nut":
    case "washer":
      return rowKey;
    case "insert":
      return formatSpec(rowLabel);
    case "lever-connector":
      if (rowKey === "none") return `${colKey}-way`;
      return (
        (LEVER_NUMBERS as Record<string, Record<number, string>>)[rowKey]?.[
          Number(colKey)
        ] ?? null
      );
    case "ferrule":
      return colKey === "twin" ? `2 x ${rowKey} mm²` : `${rowKey} mm²`;
    case "crimp-terminal":
      if (s.type === "butt") return null;
      if (s.type === "female" || s.type === "male") return `${rowKey} mm`;
      return rowKey;
  }
}

export type NameSource = "sibling" | "swapped" | "default";
/** Another item of the kind that sits in a cell: its name, split and column. */
export type Sibling = { name: string; split: RunSplit; colKey: string };

export type RunLine = {
  /** variantKey of the cell the line is for */
  key: string;
  kind: "part";
  name: string;
  spec: string | null;
  material: string | null;
  /** "SHCS M4×6" */
  label: string;
  /** "M4×6": the size, or the row when there is none */
  short: string;
};

function buildLine(
  kind: RunKindId,
  split: RunSplit,
  cell: { rowKey: string; colKey: string; key: string },
  rowLabel: string,
  name: string,
  material: string | null,
): RunLine {
  const place = placeOf(kind, split, cell.rowKey, cell.colKey);
  const spec = lineSpec(kind, split, cell.rowKey, cell.colKey, rowLabel);
  return {
    key: cell.key,
    kind: "part",
    name,
    spec,
    material,
    label: variantShort(place, rowLabel),
    short: spec ?? rowLabel,
  };
}

/** True when the line reads back as exactly its variant (readPart → tablePlace → variantKey === line.key). */
export function readsBack(line: RunLine): boolean {
  const reading = readPartMemo({
    kind: line.kind,
    name: line.name,
    spec: line.spec,
    material: line.material,
  });
  if (!reading) return false;
  const place = tablePlace(reading);
  return isTablePlace(place) && variantKey(place) === line.key;
}

const HEAD_WORD = /(?<![a-z0-9])(?:bhcs|shcs|fhcs)(?![a-z0-9])/gi;

/**
 * The most common name with no digit in it, counted without regard to case; a
 * tie goes to the first by `localeCompare`. It is written the way the owner
 * most often wrote it ("Hex Nut" and "hex nut" count as one name, and the
 * commoner spelling is used; a tie of spellings goes to the first in code
 * point order, which puts a capital first).
 */
function commonName(names: readonly string[]): string | null {
  const counts = new Map<
    string,
    { total: number; spellings: Map<string, number> }
  >();
  for (const name of names) {
    if (/\d/.test(name)) continue;
    const folded = name.toLowerCase();
    const entry = counts.get(folded) ?? { total: 0, spellings: new Map() };
    entry.total += 1;
    entry.spellings.set(name, (entry.spellings.get(name) ?? 0) + 1);
    counts.set(folded, entry);
  }
  const best = [...counts.entries()].sort(
    (a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0], "en"),
  )[0]?.[1];
  if (!best) return null;
  return (
    [...best.spellings].sort(
      (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0),
    )[0]?.[0] ?? null
  );
}

/**
 * The name each group of ticked cells gets (4.10), the first rule that
 * applies: the most common name of a sibling in the same column and split,
 * then in the same column of any split, then (machine screws only) a sibling
 * of another column with its head word swapped, then Bindex's usual name. A
 * name is used only when every ticked line of the group reads back with it.
 */
export function proposeNames(
  kind: RunKindId,
  split: RunSplit,
  ticked: readonly TickCell[],
  siblings: readonly Sibling[],
): Record<string, { name: string; source: NameSource; from?: string }> {
  const s = normaliseSplit(kind, split);
  const tableKey = tableKeyOf(kind, s);
  const groups = new Map<string, TickCell[]>();
  for (const cell of ticked) {
    const group = nameGroupOf(kind, cell.rowKey, cell.colKey);
    const list = groups.get(group);
    if (list) list.push(cell);
    else groups.set(group, [cell]);
  }
  const material = defaultMaterial(kind, s);
  const readsAll = (group: string, name: string): boolean =>
    (groups.get(group) ?? []).every((cell) =>
      readsBack(
        buildLine(
          kind,
          s,
          cell,
          rowLabelOf(kind, s, cell.rowKey),
          name,
          material,
        ),
      ),
    );
  const sameSplit = (sibling: Sibling) =>
    tableKeyOf(kind, sibling.split) === tableKey;
  const usesSiblings =
    kind === "machine-screw" ||
    kind === "nut" ||
    kind === "washer" ||
    kind === "insert";

  const result: Record<
    string,
    { name: string; source: NameSource; from?: string }
  > = {};
  for (const group of groups.keys()) {
    const column = (sibling: Sibling) =>
      kind === "insert" || sibling.colKey === group;
    let chosen: { name: string; source: NameSource; from?: string } | null =
      null;
    if (usesSiblings) {
      const same = commonName(
        siblings.filter((x) => column(x) && sameSplit(x)).map((x) => x.name),
      );
      if (same !== null && readsAll(group, same)) {
        chosen = { name: same, source: "sibling" };
      }
      if (chosen === null) {
        const any = commonName(siblings.filter(column).map((x) => x.name));
        if (any !== null && readsAll(group, any)) {
          chosen = { name: any, source: "sibling" };
        }
      }
    }
    if (chosen === null && kind === "machine-screw") {
      const swappable = (sibling: Sibling) =>
        !column(sibling) &&
        !/\d/.test(sibling.name) &&
        (sibling.name.match(HEAD_WORD) ?? []).length === 1;
      for (const pool of [
        siblings.filter((x) => swappable(x) && sameSplit(x)),
        siblings.filter(swappable),
      ]) {
        const from = commonName(pool.map((x) => x.name));
        if (from === null) continue;
        const name = from.replace(HEAD_WORD, group.toUpperCase());
        if (readsAll(group, name)) {
          chosen = { name, source: "swapped", from };
          break;
        }
      }
    }
    result[group] = chosen ?? {
      name: defaultName(kind, s, group),
      source: "default",
    };
  }
  return result;
}

function rowLabelOf(kind: RunKindId, split: RunSplit, rowKey: string): string {
  return rowAxis(kind, split, rowKey).label;
}

/**
 * The lines for the ticked keys, in queue order (column by column, each
 * smallest first). `names` maps a name group to the name to write (a group
 * with none gets Bindex's usual name). `material`, when it has text, is
 * written on every line in place of the finish's word, with its runs of
 * whitespace made one space (so what is stored is clean, and the same request
 * sent again finds it).
 */
export function runLines(
  grid: TickGrid,
  ticked: ReadonlySet<string>,
  names: Record<string, string>,
  material: string | null,
): RunLine[] {
  const typed = collapseText(material);
  const written = typed ?? defaultMaterial(grid.kind, grid.split);
  const lines: RunLine[] = [];
  for (let c = 0; c < grid.cols.length; c++) {
    for (let r = 0; r < grid.rows.length; r++) {
      const cell = grid.cells[r]?.[c];
      const row = grid.rows[r];
      if (!cell || !row || cell.state !== "free" || !ticked.has(cell.key)) {
        continue;
      }
      const group = nameGroupOf(grid.kind, cell.rowKey, cell.colKey);
      const name =
        names[group]?.trim() || defaultName(grid.kind, grid.split, group);
      lines.push(
        buildLine(grid.kind, grid.split, cell, row.label, name, written),
      );
    }
  }
  return lines;
}

// --- Defaults: the split and the box --------------------------------------------------

/** The most common value; a tie goes to the first by `localeCompare` with numbers in order. */
function mostCommon(values: readonly string[]): string | null {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  const best = [...counts].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "en", { numeric: true }),
  )[0];
  return best?.[0] ?? null;
}

/**
 * The split a run opens on (4.10). Machine screws: the most common thread
 * among the kind's items in the chosen box, else among all of them, else M3.
 * The finish is Plain, the crimp type Ring and the ferrule form Insulated.
 */
export function chooseSplit(
  kind: RunKindId,
  siblings: readonly (Sibling & { boxId: string | null })[],
  boxId: string | null,
): RunSplit {
  if (kind !== "machine-screw") return normaliseSplit(kind, {});
  const threads = (list: readonly Sibling[]) =>
    list.flatMap((x) => (x.split.thread ? [x.split.thread] : []));
  const inBox =
    boxId === null ? [] : threads(siblings.filter((x) => x.boxId === boxId));
  const thread = mostCommon(inBox) ?? mostCommon(threads(siblings)) ?? "M3";
  return normaliseSplit(kind, { thread });
}

/** The box with most of the kind's items (a tie goes to the box named first, then the lower id); null when none is in a box. */
export function suggestBox(
  siblings: readonly { boxId: string | null; boxName: string | null }[],
): string | null {
  const boxes = new Map<string, { name: string; count: number }>();
  for (const sibling of siblings) {
    if (sibling.boxId === null) continue;
    const found = boxes.get(sibling.boxId);
    if (found) found.count++;
    else boxes.set(sibling.boxId, { name: sibling.boxName ?? "", count: 1 });
  }
  const best = [...boxes].sort(
    (a, b) =>
      b[1].count - a[1].count ||
      a[1].name.localeCompare(b[1].name, "en") ||
      a[0].localeCompare(b[0], "en"),
  )[0];
  return best?.[0] ?? null;
}

// --- Placing the lines in a box -----------------------------------------------------

export type RunCompartment = {
  id: string;
  name: string;
  rowIdx: number;
  colIdx: number;
  /** Something already lives here. */
  used: boolean;
  /** "BHCS Machine Screw M4×12": what lives here, for the sheet. */
  holds: string | null;
};
export type PlaceStep = {
  type: "place" | "unplace" | "skip";
  key: string;
  locationId?: string;
  share?: boolean;
};
export type Placing = {
  /** The line keys, in queue order. */
  queue: readonly string[];
  /** order is the line's number in the queue, from 1. */
  placed: Readonly<
    Record<string, { locationId: string; share: boolean; order: number }>
  >;
  skipped: ReadonlySet<string>;
  /** A tap on a compartment that holds something, waiting for the answer of the sheet. */
  pending: { key: string; locationId: string; holds: string } | null;
  history: readonly PlaceStep[];
};
export type PlaceAction =
  | { type: "tap"; compartment: RunCompartment }
  | { type: "confirm" }
  | { type: "cancel" }
  | { type: "undo" }
  | { type: "skip" }
  | { type: "fill"; compartments: readonly RunCompartment[] }
  | { type: "reset"; queue: readonly string[] }
  /** Gives one line back to the queue, whichever compartment it is in (the check step's "Choose again"). */
  | { type: "release"; key: string }
  /** Sets one placed line to share its compartment (the check step's "Put it there too"). */
  | { type: "share"; key: string };

export function startPlacing(queue: readonly string[]): Placing {
  return {
    queue,
    placed: {},
    skipped: new Set(),
    pending: null,
    history: [],
  };
}

/** The first line that has neither a place nor been skipped; null when none waits. */
export function nextLine(state: Placing): string | null {
  return (
    state.queue.find((key) => !state.placed[key] && !state.skipped.has(key)) ??
    null
  );
}

function placeLine(
  state: Placing,
  key: string,
  locationId: string,
  share: boolean,
): Placing {
  return {
    ...state,
    placed: {
      ...state.placed,
      [key]: { locationId, share, order: state.queue.indexOf(key) + 1 },
    },
    pending: null,
    history: [...state.history, { type: "place", key, locationId, share }],
  };
}

const byPosition = (a: RunCompartment, b: RunCompartment) =>
  a.rowIdx - b.rowIdx || a.colIdx - b.colIdx;

/**
 * Taps, undo, skip and fill. A tap on a compartment this run placed gives the
 * line (the latest one there) back to the queue; on one that holds something
 * it asks (`pending`) before sharing; on an empty one it places the next
 * waiting line. Taps are ignored while a question is pending, and when no line
 * waits.
 */
export function placeReducer(state: Placing, action: PlaceAction): Placing {
  switch (action.type) {
    case "reset":
      return startPlacing(action.queue);
    case "cancel":
      return state.pending ? { ...state, pending: null } : state;
    case "release": {
      const value = state.placed[action.key];
      if (!value) return state;
      const { [action.key]: _gone, ...rest } = state.placed;
      return {
        ...state,
        placed: rest,
        history: [
          ...state.history,
          {
            type: "unplace",
            key: action.key,
            locationId: value.locationId,
            share: value.share,
          },
        ],
      };
    }
    case "share": {
      const value = state.placed[action.key];
      if (!value || value.share) return state;
      return {
        ...state,
        placed: { ...state.placed, [action.key]: { ...value, share: true } },
      };
    }
    case "confirm": {
      const pending = state.pending;
      if (!pending) return state;
      return placeLine(state, pending.key, pending.locationId, true);
    }
    case "tap": {
      if (state.pending) return state;
      const { compartment } = action;
      const here = Object.entries(state.placed)
        .filter(([, value]) => value.locationId === compartment.id)
        .sort((a, b) => b[1].order - a[1].order)[0];
      if (here) {
        const [key, value] = here;
        const { [key]: _gone, ...rest } = state.placed;
        return {
          ...state,
          placed: rest,
          history: [
            ...state.history,
            {
              type: "unplace",
              key,
              locationId: value.locationId,
              share: value.share,
            },
          ],
        };
      }
      const key = nextLine(state);
      if (key === null) return state;
      if (compartment.used) {
        return {
          ...state,
          pending: {
            key,
            locationId: compartment.id,
            holds: compartment.holds ?? "",
          },
        };
      }
      return placeLine(state, key, compartment.id, false);
    }
    case "skip": {
      if (state.pending) return state;
      const key = nextLine(state);
      if (key === null) return state;
      return {
        ...state,
        skipped: new Set([...state.skipped, key]),
        history: [...state.history, { type: "skip", key }],
      };
    }
    case "undo": {
      if (state.pending) return { ...state, pending: null };
      const step = state.history[state.history.length - 1];
      if (!step) return state;
      const history = state.history.slice(0, -1);
      if (step.type === "skip") {
        const skipped = new Set(state.skipped);
        skipped.delete(step.key);
        return { ...state, skipped, history };
      }
      if (step.type === "place") {
        const { [step.key]: _gone, ...rest } = state.placed;
        return { ...state, placed: rest, history };
      }
      return {
        ...state,
        placed: {
          ...state.placed,
          [step.key]: {
            locationId: step.locationId ?? "",
            share: step.share ?? false,
            order: state.queue.indexOf(step.key) + 1,
          },
        },
        history,
      };
    }
    case "fill": {
      if (state.pending) return state;
      let next = state;
      for (const compartment of fillCandidates(state, action.compartments)) {
        const key = nextLine(next);
        if (key === null) break;
        next = placeLine(next, key, compartment.id, false);
      }
      return next;
    }
  }
}

/**
 * The compartments "Fill" would take, in reading order: the empty ones
 * strictly after the last (in reading order) compartment this run placed.
 */
export function fillCandidates(
  state: Placing,
  compartments: readonly RunCompartment[],
): RunCompartment[] {
  const sorted = [...compartments].sort(byPosition);
  const taken = new Set(
    Object.values(state.placed).map((value) => value.locationId),
  );
  const last = sorted.filter((c) => taken.has(c.id)).pop();
  return sorted.filter(
    (c) => !c.used && !taken.has(c.id) && (!last || byPosition(c, last) > 0),
  );
}

/** The compartments that are empty and not taken by this run. */
export function emptyCount(
  state: Placing,
  compartments: readonly RunCompartment[],
): number {
  const taken = new Set(
    Object.values(state.placed).map((value) => value.locationId),
  );
  return compartments.filter((c) => !c.used && !taken.has(c.id)).length;
}

// --- The request ---------------------------------------------------------------------

/**
 * Why `createRun` refused a line (`ConflictError` details `{ lines: RunIssue[] }`).
 * `place` is the name of the place the line was set for (the path when an
 * ancestor is archived; the id the line carried when the place is gone).
 * `holds` is what lives there now ("Hex Nut M5").
 */
export type RunIssue = {
  index: number;
  code: "now_used" | "place_gone" | "archived" | "twice";
  place: string;
  holds?: string;
};

/** What `createRun` receives. Declared here with no server import; a test holds that the service's schema accepts it. */
export type RunInput = {
  lines: {
    kind: "part" | "tool";
    name: string;
    spec: string | null;
    material: string | null;
    category: string | null;
    placement: { locationId: string; quantity: number; share: boolean } | null;
  }[];
};

function quantityOf(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 0;
  return Math.min(1_000_000_000, Math.max(0, Math.trunc(value)));
}

/**
 * The request for `createRun`. A line has a quantity only with a place; a line
 * with no place (skipped, or still waiting) has none. In a plain place
 * (`isBox` false) every line goes there with `share` true. In a box a line
 * goes where it was placed, with `share` true only for a confirmed share.
 * Every line has category null: a run never types a category.
 */
export function toRunInput(
  lines: readonly RunLine[],
  placing: Placing,
  quantities: Record<string, number>,
  place: { id: string; isBox: boolean } | null,
): RunInput {
  return {
    lines: lines.map((line) => {
      let placement: RunInput["lines"][number]["placement"] = null;
      if (place && !place.isBox) {
        placement = {
          locationId: place.id,
          quantity: quantityOf(quantities[line.key]),
          share: true,
        };
      } else if (place) {
        const placed = placing.placed[line.key];
        if (placed) {
          placement = {
            locationId: placed.locationId,
            quantity: quantityOf(quantities[line.key]),
            share: placed.share,
          };
        }
      }
      return {
        kind: line.kind,
        name: line.name,
        spec: line.spec,
        material: line.material,
        category: null,
        placement,
      };
    }),
  };
}
