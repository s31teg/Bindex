import type { CategoryFact } from "@/lib/category-chips";
import {
  type CrimpType,
  KIND_IDS,
  type KindId,
  LEVER_NUMBERS,
} from "@/lib/part-kind/kinds";
import { type PartReading, readPartMemo } from "@/lib/part-kind/read";
import { itemDrawing, type PictureChoice } from "@/lib/picture-choice/choice";
import { normaliseSpec } from "@/lib/spec";

/**
 * Tables of variants: where a read part sits (which table, row and column),
 * how a category view is planned and how its tables are built. Pure and
 * browser-safe. Rows and columns come only from the members, so the owner
 * never sees a dash for a variant they never had.
 */

/** At most this many items are drawn as table cells in one category view. */
export const TABLE_MEMBERS_MAX = 300;

export type TableMember = {
  id: string;
  code: string | null;
  kind: "part" | "tool";
  name: string;
  spec: string | null;
  material: string | null;
  /** The owner's chosen picture, or null: Bindex decides (`itemDrawing`). */
  pictureChoice: PictureChoice | null;
  quantity: number;
  minQty: number | null;
  state: "ok" | "low" | "out";
  place: { step: string; box: string | null; spoken: string } | null;
  placeCount: number;
};

export type Axis = { key: string; label: string; sub?: string; spoken: string };
export type RunSplit = {
  thread?: string;
  finish?: string;
  type?: CrimpType;
  form?: "insulated" | "bare";
};
export type TablePlace = {
  kind: KindId;
  tableKey: string;
  split: RunSplit;
  rowKey: string;
  colKey: string;
};
export type NotInCell = {
  reason:
    | "no-size"
    | "no-head"
    | "no-style"
    | "no-shape"
    | "half"
    | "no-ways"
    | "no-type"
    | "no-colour"
    | "no-stud"
    | "no-tab"
    | "finish";
};

export function isTablePlace(
  value: TablePlace | NotInCell,
): value is TablePlace {
  return !("reason" in value);
}

/** Where a reading sits in its table, or why it is an ordinary row. */
export function tablePlace(reading: PartReading): TablePlace | NotInCell {
  switch (reading.kind) {
    case "machine-screw": {
      if (reading.head === null) return { reason: "no-head" };
      if (reading.thread === null || reading.length === null) {
        return { reason: "no-size" };
      }
      if (reading.half) return { reason: "half" };
      if (reading.finish === null) return { reason: "finish" };
      return {
        kind: "machine-screw",
        tableKey: `machine-screw|${reading.thread}|${reading.finish}`,
        split: { thread: reading.thread, finish: reading.finish },
        rowKey: String(reading.length),
        colKey: reading.head,
      };
    }
    case "nut": {
      if (reading.style === null) return { reason: "no-style" };
      if (reading.thread === null || !reading.sized) {
        return { reason: "no-size" };
      }
      if (reading.finish === null) return { reason: "finish" };
      return {
        kind: "nut",
        tableKey: `nut|${reading.finish}`,
        split: { finish: reading.finish },
        rowKey: reading.thread,
        colKey: reading.style,
      };
    }
    case "washer": {
      if (reading.style === null) return { reason: "no-style" };
      if (reading.thread === null || !reading.sits) {
        return { reason: "no-size" };
      }
      if (reading.finish === null) return { reason: "finish" };
      return {
        kind: "washer",
        tableKey: `washer|${reading.finish}`,
        split: { finish: reading.finish },
        rowKey: reading.thread,
        colKey: reading.style,
      };
    }
    case "insert": {
      if (reading.thread === null || reading.size === null) {
        return { reason: "no-size" };
      }
      if (reading.finish === null) return { reason: "finish" };
      return {
        kind: "insert",
        tableKey: `insert|${reading.finish}`,
        split: { finish: reading.finish },
        rowKey: normaliseSpec(reading.size),
        colKey: "count",
      };
    }
    case "lever-connector": {
      if (reading.conductors === null) return { reason: "no-ways" };
      return {
        kind: "lever-connector",
        tableKey: "lever-connector",
        split: {},
        rowKey: reading.line ?? "none",
        colKey: String(reading.conductors),
      };
    }
    case "ferrule": {
      let rowKey: string;
      if (reading.mm2 !== null) {
        rowKey =
          reading.pin !== null
            ? `${reading.mm2}|${reading.pin}`
            : String(reading.mm2);
      } else if (reading.awg !== null) {
        rowKey = `awg${reading.awg}`;
      } else {
        return { reason: "no-size" };
      }
      const form = reading.bare ? "bare" : "insulated";
      return {
        kind: "ferrule",
        tableKey: `ferrule|${form}`,
        split: { form },
        rowKey,
        colKey: reading.twin ? "twin" : "single",
      };
    }
    case "crimp-terminal": {
      if (reading.type === null) return { reason: "no-type" };
      let rowKey: string;
      if (reading.type === "ring" || reading.type === "fork") {
        if (reading.stud === null) return { reason: "no-stud" };
        rowKey = reading.stud;
      } else if (reading.type === "female" || reading.type === "male") {
        if (reading.tab === null) return { reason: "no-tab" };
        rowKey = String(reading.tab);
      } else {
        rowKey = "all";
      }
      if (reading.colour === null) return { reason: "no-colour" };
      return {
        kind: "crimp-terminal",
        tableKey: `crimp-terminal|${reading.type}`,
        split: { type: reading.type },
        rowKey,
        colKey: reading.colour,
      };
    }
    case "dowel-pin": {
      if (reading.diameter === null || reading.length === null) {
        return { reason: "no-size" };
      }
      if (reading.finish === null) return { reason: "finish" };
      return {
        kind: "dowel-pin",
        tableKey: `dowel-pin|${reading.finish}`,
        split: { finish: reading.finish },
        rowKey: String(reading.length),
        colKey: String(reading.diameter),
      };
    }
    case "magnet": {
      if (!reading.disc) return { reason: "no-shape" };
      if (reading.diameter === null || reading.thickness === null) {
        return { reason: "no-size" };
      }
      return {
        kind: "magnet",
        tableKey: "magnet",
        split: {},
        rowKey: String(reading.diameter),
        colKey: String(reading.thickness),
      };
    }
    case "spring-plunger": {
      if (!reading.smooth) return { reason: "no-shape" };
      if (reading.diameter === null || reading.length === null) {
        return { reason: "no-size" };
      }
      return {
        kind: "spring-plunger",
        tableKey: "spring-plunger",
        split: {},
        rowKey: `${reading.diameter}x${reading.length}`,
        colKey: "smooth",
      };
    }
    case "self-tapping-screw": {
      if (reading.head === "other") return { reason: "no-head" };
      if (reading.size === null || reading.length === null) {
        return { reason: "no-size" };
      }
      if (reading.finish === null) return { reason: "finish" };
      return {
        kind: "self-tapping-screw",
        tableKey: `self-tapping-screw|${reading.size}|${reading.finish}`,
        split: { thread: reading.size, finish: reading.finish },
        rowKey: String(reading.length),
        colKey: reading.head ?? "none",
      };
    }
  }
}

/** tableKey|rowKey|colKey: names one variant. A ferrule's colour is not part of it. */
export function variantKey(place: TablePlace): string {
  return `${place.tableKey}|${place.rowKey}|${place.colKey}`;
}

// --- Axes: labels, spoken forms and order ---------------------------------------------

const HEAD_COLUMNS: Record<string, { label: string; spoken: string }> = {
  bhcs: { label: "BHCS", spoken: "Button head (BHCS)" },
  shcs: { label: "SHCS", spoken: "Socket head (SHCS)" },
  fhcs: { label: "FHCS", spoken: "Flat head (FHCS)" },
};
/** The columns of a table of self-tapping screws: "none" is the screws whose name speaks of a cap or a head without saying which ("Cap Self Tapping Screw"). */
const TAPPING_COLUMNS: Record<string, { label: string; spoken: string }> = {
  bhcs: { label: "BHCS", spoken: "Button head (BHCS)" },
  shcs: { label: "SHCS", spoken: "Socket head (SHCS)" },
  none: { label: "Unnamed", spoken: "Head not named in the item's name" },
};
/** Under a table that has an Unnamed column. */
export const UNNAMED_HINT =
  "Unnamed: the item's name does not say which head. Add BHCS or SHCS to the name to draw it.";
const NUT_COLUMNS = [
  "hex",
  "nyloc",
  "square",
  "flange",
  "thin",
  "wing",
  "dome",
];
const WASHER_COLUMNS = ["flat", "spring", "large", "serrated"];
const CRIMP_TYPES: readonly CrimpType[] = [
  "ring",
  "fork",
  "butt",
  "female",
  "male",
];
const CRIMP_COLUMNS = ["red", "blue", "yellow"];
const LEVER_ROWS = ["221-4", "221-6", "221", "222", "none"];
const FINISH_ORDER = ["plain", "black", "brass", "nylon"];

const capital = (text: string) =>
  text.length > 0 ? text[0]?.toUpperCase() + text.slice(1) : text;

/** The number in a row key or a stud ("M4", "4.3 mm", "0.75|8"), for sorting. */
const numberIn = (text: string): number => {
  const match = /\d+(?:\.\d+)?/.exec(text);
  return match ? Number(match[0]) : Number.POSITIVE_INFINITY;
};

function finishCompare(a: string, b: string): number {
  const ra = FINISH_ORDER.indexOf(a);
  const rb = FINISH_ORDER.indexOf(b);
  if (ra >= 0 || rb >= 0) {
    return (ra < 0 ? 99 : ra) - (rb < 0 ? 99 : rb);
  }
  return a.localeCompare(b, "en");
}

function rowAxis(place: TablePlace, insertSize: string | null): Axis {
  const key = place.rowKey;
  switch (place.kind) {
    case "machine-screw":
      return { key, label: `×${key}`, spoken: `${key} mm long` };
    case "nut":
    case "washer":
      return { key, label: key, spoken: key };
    case "insert":
      return {
        key,
        label: insertSize ?? key,
        spoken: insertSize ?? key,
      };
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
      if (key.startsWith("awg")) {
        const label = `${key.slice(3)} AWG`;
        return { key, label, spoken: label };
      }
      const [mm2, pin] = key.split("|");
      const label = `${mm2} mm²`;
      return pin
        ? {
            key,
            label,
            sub: `${pin} mm pin`,
            spoken: `${label}, ${pin} mm pin`,
          }
        : { key, label, spoken: label };
    }
    case "dowel-pin":
    case "self-tapping-screw":
      return { key, label: `×${key}`, spoken: `${key} mm long` };
    case "magnet":
      return { key, label: `Ø${key}`, spoken: `${key} mm across` };
    case "spring-plunger": {
      const [d, length] = key.split("x");
      return {
        key,
        label: `${d}×${length} mm`,
        spoken: `${d} by ${length} mm`,
      };
    }
    case "crimp-terminal": {
      const type = place.split.type;
      if (type === "butt") return { key, label: "Splice", spoken: "Splice" };
      if (type === "female" || type === "male") {
        const label = `${key} mm`;
        return { key, label, spoken: `${label} tab` };
      }
      return { key, label: key, spoken: `${key} stud` };
    }
  }
}

function colAxis(kind: KindId, key: string): Axis {
  switch (kind) {
    case "machine-screw": {
      const head = HEAD_COLUMNS[key];
      return { key, label: head?.label ?? key, spoken: head?.spoken ?? key };
    }
    case "nut":
      return { key, label: capital(key), spoken: `${capital(key)} nut` };
    case "washer":
      return { key, label: capital(key), spoken: `${capital(key)} washer` };
    case "insert":
      return { key, label: "Count", spoken: "Count" };
    case "lever-connector":
      return { key, label: `${key}-way`, spoken: `${key}-way` };
    case "ferrule":
      return { key, label: capital(key), spoken: capital(key) };
    case "crimp-terminal":
      return { key, label: capital(key), spoken: capital(key) };
    case "dowel-pin":
      return { key, label: `Ø${key}`, spoken: `${key} mm diameter` };
    case "magnet":
      return { key, label: `×${key}`, spoken: `${key} mm thick` };
    case "spring-plunger":
      return { key, label: "Smooth", spoken: "Smooth body" };
    case "self-tapping-screw": {
      const head = TAPPING_COLUMNS[key];
      return { key, label: head?.label ?? key, spoken: head?.spoken ?? key };
    }
  }
}

function colOrder(kind: KindId): readonly string[] | null {
  switch (kind) {
    case "machine-screw":
      return Object.keys(HEAD_COLUMNS);
    case "nut":
      return NUT_COLUMNS;
    case "washer":
      return WASHER_COLUMNS;
    case "ferrule":
      return ["single", "twin"];
    case "crimp-terminal":
      return CRIMP_COLUMNS;
    case "self-tapping-screw":
      return Object.keys(TAPPING_COLUMNS);
    default:
      return null;
  }
}

function compareRows(kind: KindId, a: string, b: string): number {
  switch (kind) {
    case "machine-screw":
    case "nut":
    case "washer":
      return numberIn(a) - numberIn(b) || a.localeCompare(b, "en");
    case "insert":
      return (
        numberIn(a) - numberIn(b) || a.localeCompare(b, "en", { numeric: true })
      );
    case "lever-connector":
      return LEVER_ROWS.indexOf(a) - LEVER_ROWS.indexOf(b);
    case "ferrule": {
      const awgA = a.startsWith("awg");
      const awgB = b.startsWith("awg");
      if (awgA || awgB) {
        if (awgA && awgB) return numberIn(b) - numberIn(a);
        return awgA ? 1 : -1;
      }
      const [mmA, pinA] = a.split("|");
      const [mmB, pinB] = b.split("|");
      return (
        Number(mmA) - Number(mmB) ||
        (pinA === undefined ? -1 : Number(pinA)) -
          (pinB === undefined ? -1 : Number(pinB))
      );
    }
    case "crimp-terminal":
      return numberIn(a) - numberIn(b) || a.localeCompare(b, "en");
    case "dowel-pin":
    case "magnet":
    case "self-tapping-screw":
      return numberIn(a) - numberIn(b) || a.localeCompare(b, "en");
    case "spring-plunger": {
      const [dA, lA] = a.split("x").map(Number);
      const [dB, lB] = b.split("x").map(Number);
      return (dA ?? 0) - (dB ?? 0) || (lA ?? 0) - (lB ?? 0);
    }
  }
}

function compareSplits(a: TablePlace, b: TablePlace): number {
  const finish = finishCompare(a.split.finish ?? "", b.split.finish ?? "");
  switch (a.kind) {
    case "machine-screw":
      return (
        numberIn(a.split.thread ?? "") - numberIn(b.split.thread ?? "") ||
        finish
      );
    case "ferrule":
      return Number(a.split.form === "bare") - Number(b.split.form === "bare");
    case "crimp-terminal":
      return (
        CRIMP_TYPES.indexOf(a.split.type ?? "ring") -
        CRIMP_TYPES.indexOf(b.split.type ?? "ring")
      );
    case "self-tapping-screw":
      return (
        numberIn(a.split.thread ?? "") - numberIn(b.split.thread ?? "") ||
        finish
      );
    case "lever-connector":
    case "magnet":
    case "spring-plunger":
      return 0;
    default:
      return finish;
  }
}

function titleOf(place: TablePlace): string {
  const finish = place.split.finish;
  const suffix = finish && finish !== "plain" ? `, ${finish}` : "";
  switch (place.kind) {
    case "machine-screw":
      return `${place.split.thread} machine screws${suffix}`;
    case "nut":
      return `Nuts${suffix}`;
    case "washer":
      return `Washers${suffix}`;
    case "insert":
      return `Inserts${suffix}`;
    case "lever-connector":
      return "Lever connectors";
    case "ferrule":
      return place.split.form === "bare" ? "Uninsulated ferrules" : "Ferrules";
    case "crimp-terminal":
      return {
        ring: "Ring terminals",
        fork: "Fork terminals",
        butt: "Butt splices",
        female: "Female blades",
        male: "Male blades",
      }[place.split.type ?? "ring"];
    case "dowel-pin":
      return `Dowel pins${suffix}`;
    case "magnet":
      return "Magnets";
    case "spring-plunger":
      return "Spring plungers";
    case "self-tapping-screw":
      return `${place.split.thread} self-tapping screws${suffix}`;
  }
}

const CRIMP_NAMES: Record<CrimpType, string> = {
  ring: "ring terminal",
  fork: "fork terminal",
  butt: "butt splice",
  female: "female blade",
  male: "male blade",
};

/** The short name of a variant, for spoken names and sentences: "SHCS M3×12", "Hex nut M3". */
export function variantShort(place: TablePlace, rowLabel: string): string {
  const col = place.colKey;
  switch (place.kind) {
    case "machine-screw":
      return `${col.toUpperCase()} ${place.split.thread}${rowLabel}`;
    case "nut":
      return `${capital(col)} nut ${rowLabel}`;
    case "washer":
      return `${capital(col)} washer ${rowLabel}`;
    case "insert":
      return `Insert ${rowLabel}`;
    case "lever-connector": {
      const ways = `${col}-way`;
      if (place.rowKey === "none") return `Lever connector ${ways}`;
      const lines = LEVER_NUMBERS as Record<string, Record<number, string>>;
      const number = lines[place.rowKey]?.[Number(col)];
      if (number) return number;
      return `${place.rowKey === "222" ? "222" : "221"} ${ways}`;
    }
    case "ferrule":
      return `${place.split.form === "bare" ? "Uninsulated ferrule" : "Ferrule"} ${rowLabel}, ${col}`;
    case "crimp-terminal": {
      const type = place.split.type ?? "ring";
      const name = `${capital(col)} ${CRIMP_NAMES[type]}`;
      return type === "butt" ? name : `${name} ${rowLabel}`;
    }
    case "dowel-pin":
      return `Dowel pin ${col}${rowLabel}`;
    case "magnet":
      return `Magnet ${place.rowKey}×${col}`;
    case "spring-plunger":
      return `Spring plunger ${place.rowKey.replace("x", "×")}`;
    case "self-tapping-screw": {
      const size = `${place.split.thread}${rowLabel}`;
      if (col === "none") return `Self-tapping screw ${size}, head not named`;
      return `Self-tapping ${col.toUpperCase()} ${size}`;
    }
  }
}

// --- Planning a category view --------------------------------------------------------

type Located = { id: string; place: TablePlace };

function located(fact: {
  id: string;
  kind: string;
  name: string;
  spec: string | null;
  material: string | null;
}): Located | null {
  const reading = readPartMemo(fact);
  if (!reading) return null;
  const place = tablePlace(reading);
  return isTablePlace(place) ? { id: fact.id, place } : null;
}

/**
 * Which items of a category view are drawn as table cells and which are
 * ordinary rows. A table needs at least two filled cells; above
 * `TABLE_MEMBERS_MAX` table members there are no tables at all and every id
 * is loose.
 */
export function planCategoryView(view: readonly CategoryFact[]): {
  tableIds: string[];
  looseIds: string[];
  tooMany: boolean;
} {
  const byTable = new Map<string, Located[]>();
  for (const fact of view) {
    const found = located(fact);
    if (!found) continue;
    const list = byTable.get(found.place.tableKey);
    if (list) list.push(found);
    else byTable.set(found.place.tableKey, [found]);
  }
  const inTables = new Set<string>();
  for (const list of byTable.values()) {
    if (new Set(list.map((item) => variantKey(item.place))).size < 2) continue;
    for (const item of list) inTables.add(item.id);
  }
  if (inTables.size > TABLE_MEMBERS_MAX) {
    return {
      tableIds: [],
      looseIds: view.map((fact) => fact.id),
      tooMany: true,
    };
  }
  return {
    tableIds: view.filter((fact) => inTables.has(fact.id)).map((f) => f.id),
    looseIds: view.filter((fact) => !inTables.has(fact.id)).map((f) => f.id),
    tooMany: false,
  };
}

/** The variants held by items that are not in the view: a gap for one of them is a dot, not a dash. */
export function elsewhereKeys(
  allFacts: readonly CategoryFact[],
  viewIds: ReadonlySet<string>,
): Set<string> {
  const keys = new Set<string>();
  for (const fact of allFacts) {
    if (viewIds.has(fact.id)) continue;
    const found = located(fact);
    if (found) keys.add(variantKey(found.place));
  }
  return keys;
}

// --- Building the tables --------------------------------------------------------------

export type VariantCell =
  | { type: "items"; members: TableMember[] }
  | { type: "none"; spoken: string }
  | { type: "hidden"; why: "filtered" | "elsewhere"; spoken: string };

export type VariantTable = {
  kind: KindId;
  tableKey: string;
  split: RunSplit;
  /** Includes " · <box>" when every member is in one box. */
  title: string;
  rows: Axis[];
  cols: Axis[];
  /** [row][col] */
  cells: VariantCell[][];
  /**
   * Per column: the first member (in row order) that `itemDrawing` draws, or
   * null. A table of dowel pins takes every column's head from one row (the
   * first in which all columns have a drawn member), since two diameters of
   * one proportion draw the same picture.
   */
  picture: (TableMember | null)[];
  /** A line under the table, or null. */
  hint: string | null;
  majorityBox: string | null;
};

function majority(boxes: readonly string[]): string | null {
  const counts = new Map<string, number>();
  for (const box of boxes) counts.set(box, (counts.get(box) ?? 0) + 1);
  const best = [...counts].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "en"),
  )[0];
  return best?.[0] ?? null;
}

/**
 * The tables of the members, in order: by kind, then by split. Rows and
 * columns are only those some member has. Every empty crossing is a dot when
 * the view is narrowed (a search, or the Low or Out tab), a dot when an item
 * outside the view holds that variant, and a dash otherwise. A member that
 * does not read into a cell is left out.
 */
export function buildTables(
  members: readonly TableMember[],
  options: { narrowed: boolean; elsewhere: ReadonlySet<string> },
): VariantTable[] {
  type Entry = { member: TableMember; reading: PartReading; place: TablePlace };
  const groups = new Map<string, Entry[]>();
  for (const member of members) {
    const reading = readPartMemo(member);
    if (!reading) continue;
    const place = tablePlace(reading);
    if (!isTablePlace(place)) continue;
    const entry = { member, reading, place };
    const list = groups.get(place.tableKey);
    if (list) list.push(entry);
    else groups.set(place.tableKey, [entry]);
  }

  const tables: { first: TablePlace; table: VariantTable }[] = [];
  for (const entries of groups.values()) {
    const first = (entries[0] as Entry).place;
    const kind = first.kind;

    const insertSize = new Map<string, string>();
    for (const { reading, place } of entries) {
      if (
        reading.kind === "insert" &&
        reading.size &&
        !insertSize.has(place.rowKey)
      ) {
        insertSize.set(place.rowKey, reading.size);
      }
    }
    const rowKeys = [...new Set(entries.map((e) => e.place.rowKey))].sort(
      (a, b) => compareRows(kind, a, b),
    );
    const order = colOrder(kind);
    const colKeys = [...new Set(entries.map((e) => e.place.colKey))].sort(
      (a, b) =>
        order
          ? order.indexOf(a) - order.indexOf(b)
          : Number(a) - Number(b) || a.localeCompare(b, "en"),
    );
    const rows = rowKeys.map((key) =>
      rowAxis({ ...first, rowKey: key }, insertSize.get(key) ?? null),
    );
    const cols = colKeys.map((key) => colAxis(kind, key));

    const cells: VariantCell[][] = rows.map((row, r) =>
      cols.map((_col, c) => {
        const here = entries.filter(
          (e) => e.place.rowKey === rowKeys[r] && e.place.colKey === colKeys[c],
        );
        if (here.length > 0) {
          return { type: "items", members: here.map((e) => e.member) };
        }
        const place: TablePlace = {
          ...first,
          rowKey: rowKeys[r] as string,
          colKey: colKeys[c] as string,
        };
        const short = variantShort(place, row.label);
        if (options.narrowed) {
          return {
            type: "hidden",
            why: "filtered",
            spoken: `${short}, not in these results`,
          };
        }
        if (options.elsewhere.has(variantKey(place))) {
          return {
            type: "hidden",
            why: "elsewhere",
            spoken: `${short}, you have it under another category`,
          };
        }
        return { type: "none", spoken: `No ${short} in this table` };
      }),
    );

    const drawnIn = (r: number, c: number): TableMember | null => {
      const cell = cells[r]?.[c];
      if (cell?.type !== "items") return null;
      return cell.members.find((m) => itemDrawing(m) !== null) ?? null;
    };
    const picture = cols.map((_, c) => {
      for (let r = 0; r < rows.length; r++) {
        const drawn = drawnIn(r, c);
        if (drawn) return drawn;
      }
      return null;
    });
    if (kind === "dowel-pin") {
      for (let r = 0; r < rows.length; r++) {
        const row = cols.map((_, c) => drawnIn(r, c));
        if (row.every((member) => member !== null)) {
          picture.splice(0, picture.length, ...row);
          break;
        }
      }
    }

    const boxes = entries.map((e) => e.member.place?.box ?? null);
    const nonNull = boxes.filter((b): b is string => b !== null);
    const tableBox =
      nonNull.length === boxes.length && new Set(nonNull).size === 1
        ? (nonNull[0] ?? null)
        : null;
    const title = titleOf(first);
    tables.push({
      first,
      table: {
        kind,
        tableKey: first.tableKey,
        split: first.split,
        title: tableBox ? `${title} · ${tableBox}` : title,
        rows,
        cols,
        cells,
        picture,
        hint:
          kind === "self-tapping-screw" && colKeys.includes("none")
            ? UNNAMED_HINT
            : null,
        majorityBox: majority(nonNull),
      },
    });
  }
  return tables
    .sort(
      (a, b) =>
        KIND_IDS.indexOf(a.first.kind) - KIND_IDS.indexOf(b.first.kind) ||
        compareSplits(a.first, b.first),
    )
    .map((t) => t.table);
}

/** What a screen reader says for one item in a cell: "BHCS M3×20, 8 left, low, in Box 05 / F1". */
export function cellLabel(
  table: VariantTable,
  row: number,
  col: number,
  member: TableMember,
): string {
  const reading = readPartMemo(member);
  const place = reading ? tablePlace(reading) : null;
  const rowLabel = table.rows[row]?.label ?? "";
  const short =
    place && isTablePlace(place)
      ? variantShort(place, rowLabel)
      : `${table.cols[col]?.label ?? ""} ${rowLabel}`.trim();
  const amount =
    member.state === "out"
      ? "out"
      : member.state === "low"
        ? `${member.quantity} left, low`
        : String(member.quantity);
  let where = "no place";
  if (member.place) {
    where = `in ${member.place.spoken}`;
    const more = member.placeCount - 1;
    if (more > 0)
      where += ` and ${more} more ${more === 1 ? "place" : "places"}`;
  }
  return `${short}, ${amount}, ${where}`;
}

/** The place line of a cell: the step alone, or the box and the step when the box is not the table's most common one. */
export function placeLine(
  member: TableMember,
  table: VariantTable,
): { box: string | null; step: string } {
  if (!member.place) return { box: null, step: "No place" };
  const { box, step } = member.place;
  if (box === null || box === table.majorityBox) return { box: null, step };
  return { box, step };
}
