// @ts-check
/**
 * The Gridfinity bin's values, their limits, and the check that turns a set
 * of typed values into either clean values or a list of plain sentences that
 * say which value to change. No imports: this runs in the page and in Node.
 *
 * Axes (millimetres): X side to side and Y front to back, both centred on 0
 * (the front is the side with the smaller Y). Z up from the surface the bin
 * stands on (0).
 */

/** The grid's pitch: one unit is 42 mm square. */
export const PITCH = 42;
/** A bin is this much smaller than its units, in all, so that bins sit side by side. */
export const CLEARANCE = 0.5;
/** One height unit. */
export const HEIGHT_UNIT = 7;
/** The radius of a bin's outside corners. */
export const OUTER_RADIUS = 3.75;
/** The height of the feet under the bin. */
export const BASE_HEIGHT = 4.75;
/** The top of the bin's floor: one height unit. */
export const FLOOR_Z = 7;
/** The height of the stacking lip above the bin's body. */
export const LIP_HEIGHT = 4.4;
/** How far the stacking lip reaches in from the bin's outside. */
export const LIP_REACH = 2.6;
/** The least opening left beside the label shelf, for fingers and parts. */
export const MIN_OPENING = 10;
/** The least room under an overhanging shelf. */
export const MIN_UNDER_SHELF = 5;

/**
 * @typedef {Object} NumberDef
 * @property {"number"} kind
 * @property {string} name
 * @property {string} label
 * @property {number} default
 * @property {"mm" | "units"} unit
 * @property {string} meaning
 * @property {number} min
 * @property {number} max
 * @property {number} step
 * @property {boolean} [whole]   True when only whole numbers are accepted.
 *
 * @typedef {Object} ChoiceDef
 * @property {"choice"} kind
 * @property {string} name
 * @property {string} label
 * @property {string} default
 * @property {string} meaning
 * @property {{ value: string; label: string }[]} options
 *
 * @typedef {NumberDef | ChoiceDef} ParameterDef
 */

/** @type {ParameterDef[]} */
export const PARAMETERS = [
  {
    kind: "number",
    name: "grid_x",
    label: "Units wide",
    default: 2,
    unit: "units",
    meaning: "Grid units side to side; one unit is 42 mm",
    min: 1,
    max: 8,
    step: 1,
    whole: true,
  },
  {
    kind: "number",
    name: "grid_y",
    label: "Units deep",
    default: 1,
    unit: "units",
    meaning: "Grid units front to back; one unit is 42 mm",
    min: 1,
    max: 8,
    step: 1,
    whole: true,
  },
  {
    kind: "number",
    name: "height_u",
    label: "Units high",
    default: 6,
    unit: "units",
    meaning:
      "Height units of 7 mm, feet and floor included; the stacking lip is on top of this",
    min: 2,
    max: 20,
    step: 1,
    whole: true,
  },
  {
    kind: "choice",
    name: "lip",
    label: "Stacking lip",
    default: "yes",
    meaning: "A lip round the top so that another bin can stand on this one",
    options: [
      { value: "yes", label: "With a stacking lip" },
      { value: "no", label: "No lip" },
    ],
  },
  {
    kind: "number",
    name: "wall",
    label: "Wall thickness",
    default: 0.95,
    unit: "mm",
    meaning: "Thickness of the bin's walls",
    min: 0.8,
    max: 2,
    step: 0.05,
  },
  {
    kind: "choice",
    name: "label_edge",
    label: "Label edge",
    default: "front",
    meaning: "The edge of the bin the label shelf runs along",
    options: [
      { value: "front", label: "Front" },
      { value: "back", label: "Back" },
      { value: "left", label: "Left" },
      { value: "right", label: "Right" },
    ],
  },
  {
    kind: "choice",
    name: "shelf_width",
    label: "Shelf width",
    default: "full",
    meaning:
      "The shelf runs the whole edge, or is only as wide as the label and its margin, with the bin open beside it",
    options: [
      { value: "full", label: "Full edge" },
      { value: "label", label: "Label only" },
    ],
  },
  {
    kind: "choice",
    name: "label_align",
    label: "Label position",
    default: "middle",
    meaning:
      "Where the label is along its edge; left and right are as you face that edge from outside the bin",
    options: [
      { value: "middle", label: "Middle" },
      { value: "left", label: "Left" },
      { value: "right", label: "Right" },
    ],
  },
  {
    kind: "choice",
    name: "label_style",
    label: "Under the label",
    default: "slope",
    meaning:
      "A slope runs from the shelf's edge down to the wall and prints with no supports; an overhang is a thin shelf with the bin open under it, which needs supports or a bridge; a scoop is a solid block that drops straight from the shelf's edge and curves forward into the floor, so parts slide up it",
    options: [
      { value: "slope", label: "Slope down to the wall" },
      { value: "overhang", label: "Overhang" },
      { value: "scoop", label: "Scoop" },
    ],
  },
  {
    kind: "number",
    name: "scoop_r",
    label: "Scoop radius",
    default: 8,
    unit: "mm",
    meaning:
      "Radius of the scoop's curve into the floor; used by the scoop only",
    min: 0,
    max: 100,
    step: 0.5,
  },
  {
    kind: "number",
    name: "label_w",
    label: "Label width",
    default: 35,
    unit: "mm",
    meaning: "The label's size along the edge",
    min: 5,
    max: 330,
    step: 0.5,
  },
  {
    kind: "number",
    name: "label_d",
    label: "Label depth",
    default: 15,
    unit: "mm",
    meaning: "The label's size from the edge towards the middle of the bin",
    min: 5,
    max: 100,
    step: 0.5,
  },
  {
    kind: "number",
    name: "label_margin",
    label: "Margin round the label",
    default: 1.8,
    unit: "mm",
    meaning: "Free shelf on each side of the label",
    min: 0,
    max: 10,
    step: 0.5,
  },
  {
    kind: "number",
    name: "shelf_thick",
    label: "Shelf thickness",
    default: 1.2,
    unit: "mm",
    meaning:
      "Thickness of the shelf at its free edge; the scoop is solid and does not use it",
    min: 0.6,
    max: 5,
    step: 0.1,
  },
  {
    kind: "choice",
    name: "label_pocket",
    label: "Label pocket",
    default: "yes",
    meaning: "A shallow pocket in the shelf that the label sits in",
    options: [
      { value: "yes", label: "With a pocket" },
      { value: "no", label: "Flat shelf" },
    ],
  },
  {
    kind: "number",
    name: "pocket_clear",
    label: "Gap round the label",
    default: 0.3,
    unit: "mm",
    meaning: "How much larger than the label the pocket is, on each side",
    min: 0,
    max: 2,
    step: 0.05,
  },
  {
    kind: "number",
    name: "pocket_depth",
    label: "Pocket depth",
    default: 0.4,
    unit: "mm",
    meaning: "How far the pocket is sunk into the shelf",
    min: 0.2,
    max: 2,
    step: 0.1,
  },
  {
    kind: "number",
    name: "pocket_r",
    label: "Pocket corner radius",
    default: 1,
    unit: "mm",
    meaning: "Rounding of the pocket's corners; zero means square",
    min: 0,
    max: 10,
    step: 0.5,
  },
  {
    kind: "choice",
    name: "grooves",
    label: "Divider grooves",
    default: "no",
    meaning:
      "Grooves on the inside walls at each grid line that is clear of the label, and a divider for each, slotted where two cross. The grooves round the corners at the walls like the bin's own",
    options: [
      { value: "no", label: "No grooves" },
      { value: "yes", label: "Grooves and dividers" },
    ],
  },
  {
    kind: "number",
    name: "divider_thick",
    label: "Divider thickness",
    default: 1.2,
    unit: "mm",
    meaning: "Thickness of the divider plate that goes in a groove",
    min: 0.8,
    max: 3,
    step: 0.1,
  },
  {
    kind: "number",
    name: "groove_fit",
    label: "Groove play",
    default: 0.2,
    unit: "mm",
    meaning: "How much wider than the divider a groove is, on each side",
    min: 0,
    max: 1,
    step: 0.05,
  },
];

/** How far a groove's ribs hold a divider's end, past the stacking lip. */
export const GROOVE_HOLD = 1.5;
/** The width of each of a groove's two ribs, where there is no room to round it into the wall. */
export const RIB_WIDTH = 1.2;
/** The narrowest a square rib is made, where the label's shelf is close. */
export const RIB_MIN = 0.5;
/** The flat tip of a rib that is rounded into the wall. */
export const RIB_TIP = 0.8;
/** Straight pieces in a rib's rounding. */
export const RIB_STEPS = 6;
/** The least room between a groove and the label's shelf. */
export const GROOVE_GAP = 0.4;
/** How much shorter and lower than its place a divider is, at each end. */
export const DIVIDER_PLAY = 0.25;

/** A shelf that ends this close to a side wall's rounded corner runs up to the wall. */
export const FLUSH_WITHIN = 1;
/** The least shelf left round a pocket, and under it. */
export const MIN_LAND = 0.4;

/** @type {Record<string, ParameterDef>} */
const BY_NAME = Object.fromEntries(PARAMETERS.map((p) => [p.name, p]));

/** The sizes worked out from the values, as the page shows them. */
export const DERIVED = [
  { name: "out_w", label: "Outside width" },
  { name: "out_d", label: "Outside depth" },
  { name: "out_h", label: "Height" },
  { name: "shelf_d", label: "Label shelf depth" },
];

/**
 * @typedef {Object} BinValues
 * @property {number} grid_x
 * @property {number} grid_y
 * @property {number} height_u
 * @property {"yes" | "no"} lip
 * @property {number} wall
 * @property {"front" | "back" | "left" | "right"} label_edge
 * @property {"full" | "label"} shelf_width
 * @property {"middle" | "left" | "right"} label_align
 * @property {"slope" | "overhang" | "scoop"} label_style
 * @property {number} scoop_r
 * @property {number} label_w
 * @property {number} label_d
 * @property {number} label_margin
 * @property {number} shelf_thick
 * @property {"yes" | "no"} label_pocket
 * @property {number} pocket_clear
 * @property {number} pocket_depth
 * @property {number} pocket_r
 * @property {"yes" | "no"} grooves
 * @property {number} divider_thick
 * @property {number} groove_fit
 *
 * @typedef {{ field: string; rule: string; message: string }} Problem
 * @typedef {{ ok: true; values: BinValues } | { ok: false; problems: Problem[] }} CheckResult
 */

/** @returns {Record<string, number | string>} */
export function defaultValues() {
  return Object.fromEntries(PARAMETERS.map((p) => [p.name, p.default]));
}

/**
 * A number for a sentence: at most two decimals, no trailing zeros.
 * @param {number} n
 */
export function fmt(n) {
  return String(Math.round(n * 100) / 100);
}

/**
 * The largest two-decimal number not above n, for a stated limit (never
 * below zero).
 * @param {number} n
 */
function down(n) {
  return fmt(Math.max(0, Math.floor(n * 100 + 1e-6) / 100));
}

/**
 * The sizes that follow from the values.
 * @param {BinValues} v
 */
export function deriveValues(v) {
  const lip = v.lip === "yes";
  const out_w = v.grid_x * PITCH - CLEARANCE;
  const out_d = v.grid_y * PITCH - CLEARANCE;
  const body_h = v.height_u * HEIGHT_UNIT;
  const across = v.label_edge === "front" || v.label_edge === "back";
  // The lip reaches in over the wall, and a label cannot go under it.
  const under_lip = lip ? Math.max(0, LIP_REACH - v.wall) : 0;
  const edge_in = (across ? out_w : out_d) - 2 * v.wall;
  const r_in = Math.max(OUTER_RADIUS - v.wall, 0.5);
  const pocket_w = v.label_w + 2 * v.pocket_clear;
  // Along the edge, measured from the inside of the wall on the left.
  const reach = v.label_w / 2 + v.label_margin;
  const label_c =
    v.label_align === "left"
      ? reach
      : v.label_align === "right"
        ? edge_in - reach
        : edge_in / 2;
  let tab_from = v.shelf_width === "full" ? 0 : Math.max(0, label_c - reach);
  let tab_to =
    v.shelf_width === "full" ? edge_in : Math.min(edge_in, label_c + reach);
  // A shelf that ends within a whisker of a side wall runs up to it.
  const flush_l = tab_from <= r_in + FLUSH_WITHIN;
  const flush_r = edge_in - tab_to <= r_in + FLUSH_WITHIN;
  if (flush_l) tab_from = 0;
  if (flush_r) tab_to = edge_in;
  const reach_in = (across ? out_d : out_w) - 2 * v.wall;
  const shelf_d = under_lip + v.label_d + 2 * v.label_margin;
  // The grooves: on each grid line, where the line is clear of the shelf and
  // of what is under it. A line along the label's edge crosses the bin from
  // side wall to side wall; a line away from it runs from the label's wall
  // to the far wall.
  const groove_half = v.divider_thick / 2 + v.groove_fit + RIB_WIDTH;
  // Next to the shelf a rib may be narrower, down to RIB_MIN.
  const groove_least = groove_half - RIB_WIDTH + RIB_MIN;
  const shelf_reach = shelf_d + (v.label_style === "scoop" ? v.scoop_r : 0);
  const lines = (/** @type {number} */ n) =>
    Array.from(
      { length: n - 1 },
      (_, i) => (i + 1) * PITCH - CLEARANCE / 2 - v.wall,
    );
  const on = v.grooves === "yes";
  const grooves_along = on
    ? lines(across ? v.grid_y : v.grid_x).filter(
        (a) => a - groove_least >= shelf_reach + GROOVE_GAP - 1e-9,
      )
    : [];
  const grooves_away = on
    ? lines(across ? v.grid_x : v.grid_y).filter(
        (e) =>
          e + groove_least <= tab_from - GROOVE_GAP + 1e-9 ||
          e - groove_least >= tab_to + GROOVE_GAP - 1e-9,
      )
    : [];
  // The ribs stand out past the lip, and at least by the radius of the
  // bin's inside corners: they round each compartment's corners the same.
  const rib_out = Math.max(under_lip + GROOVE_HOLD, r_in);
  return {
    /** Each groove's place: for a line along the label's edge, its distance from the label's wall (inside face); for a line away from it, its distance from the left wall. */
    grooves_along,
    grooves_away,
    /** How far a groove's ribs stand out from the wall, and half a groove's whole width. */
    rib_out,
    groove_half,
    /** How far the shelf and what is under it reach in from the label's wall. */
    shelf_reach,
    /** The dividers: the length of one along the label's edge and of one away from it, and their height. */
    divider_along: edge_in - 2 * under_lip - 2 * DIVIDER_PLAY,
    divider_away: reach_in - 2 * under_lip - 2 * DIVIDER_PLAY,
    divider_h: body_h - under_lip - FLOOR_Z - DIVIDER_PLAY,
    /** The slot where two dividers cross: its width, and its depth from a divider's top or bottom. */
    slot_w: v.divider_thick + 2 * v.groove_fit,
    slot_d: (body_h - under_lip - FLOOR_Z - DIVIDER_PLAY) / 2 + DIVIDER_PLAY,
    out_w,
    out_d,
    out_h: body_h + (lip ? LIP_HEIGHT : 0),
    body_h,
    /** The inside length of the label's edge. */
    edge_in,
    /** The inside size of the bin away from the label's edge. */
    reach_in,
    under_lip,
    /** The shelf, from the wall's inside face to the shelf's free edge. */
    shelf_d,
    /** The top of the shelf: under the lip when there is one, else the rim. */
    shelf_z: body_h - under_lip,
    /** The inside corners' radius. */
    r_in,
    /** The middle of the label along its edge, from the left wall's inside. */
    label_c,
    /** The shelf along its edge, from the left wall's inside, and whether it runs up to each side wall. */
    tab_from,
    tab_to,
    flush_l,
    flush_r,
    /** The pocket: from the wall's inside face to its near and far sides, and its length along the edge. */
    pocket_near: under_lip + v.label_margin - v.pocket_clear,
    pocket_far: under_lip + v.label_margin + v.label_d + v.pocket_clear,
    pocket_w,
  };
}

/** The words for a bin's size: "2 x 1 x 6 units". @param {BinValues} v */
export function dimensionsText(v) {
  return `${v.grid_x} x ${v.grid_y} x ${v.height_u} units`;
}

/** The outside size in millimetres: "83.5 x 41.5 x 46.4 mm". @param {BinValues} v */
export function millimetresText(v) {
  const d = deriveValues(v);
  return `${fmt(d.out_w)} x ${fmt(d.out_d)} x ${fmt(d.out_h)} mm`;
}

/** The name of a file, without its extension. @param {BinValues} v */
export function fileStem(v) {
  const where = v.label_align === "middle" ? "" : `-${v.label_align}`;
  const tab = v.shelf_width === "label" ? "-tab" : "";
  const pocket = v.label_pocket === "yes" ? "-pocket" : "";
  const grooves = v.grooves === "yes" ? "-grooves" : "";
  return `bindex-gridfinity-bin-${v.grid_x}x${v.grid_y}x${v.height_u}-label-${v.label_edge}-${v.label_style}${tab}${where}${pocket}${grooves}`;
}

/** @param {unknown} raw */
function toNumber(raw) {
  if (typeof raw === "number") return raw;
  if (typeof raw !== "string") return Number.NaN;
  const text = raw.trim().replace(",", ".");
  if (text === "" || !/^-?\d*\.?\d+$|^-?\d+\.$/.test(text)) return Number.NaN;
  return Number(text);
}

/**
 * Check a set of values (typed text or numbers; a missing one is its
 * default). Either the clean values, or every problem as a sentence.
 * @param {Record<string, unknown>} [input]
 * @returns {CheckResult}
 */
export function checkValues(input = {}) {
  /** @type {Problem[]} */
  const problems = [];
  /** @type {Record<string, number | string>} */
  const clean = {};

  for (const key of Object.keys(input)) {
    if (!Object.hasOwn(BY_NAME, key)) {
      problems.push({
        field: key,
        rule: "unknown",
        message: `"${key}" is not one of the bin's values.`,
      });
    }
  }

  for (const p of PARAMETERS) {
    const raw = input[p.name] === undefined ? p.default : input[p.name];
    if (p.kind === "choice") {
      const text = typeof raw === "string" ? raw.trim() : "";
      if (p.options.some((o) => o.value === text)) clean[p.name] = text;
      else {
        problems.push({
          field: p.name,
          rule: "choice",
          message: `${p.label} must be one of: ${p.options.map((o) => o.label).join(", ")}.`,
        });
      }
      continue;
    }
    const value = toNumber(raw);
    const unit = p.unit === "mm" ? " mm" : "";
    if (!Number.isFinite(value)) {
      problems.push({
        field: p.name,
        rule: "number",
        message: `${p.label} must be a number.`,
      });
    } else if (p.whole && !Number.isInteger(value)) {
      problems.push({
        field: p.name,
        rule: "whole",
        message: `${p.label} must be a whole number.`,
      });
    } else if (value < p.min || value > p.max) {
      problems.push({
        field: p.name,
        rule: "range",
        message: `${p.label} must be from ${fmt(p.min)} to ${fmt(p.max)}${unit}.`,
      });
    } else clean[p.name] = value;
  }
  if (problems.length > 0) return { ok: false, problems };

  const v = /** @type {BinValues} */ (/** @type {unknown} */ (clean));
  const d = deriveValues(v);
  const edgeName = v.label_edge;
  const across = edgeName === "front" || edgeName === "back";
  const edgeUnits = across ? "Units wide" : "Units deep";
  const reachUnits = across ? "Units deep" : "Units wide";

  const widest = d.edge_in - 2 - 2 * v.label_margin;
  if (v.label_w > widest + 1e-9) {
    problems.push({
      field: "label_w",
      rule: "label-fits-edge",
      message: `The label is ${fmt(v.label_w)} mm wide, but the ${edgeName} edge has room for ${down(widest)} mm. Make "${edgeUnits}" larger, or the label or its margin smaller.`,
    });
  }
  const deepest = d.reach_in - MIN_OPENING - d.under_lip - 2 * v.label_margin;
  if (v.label_d > deepest + 1e-9) {
    problems.push({
      field: "label_d",
      rule: "opening",
      message: `The shelf would leave less than ${MIN_OPENING} mm of the bin open. The label can be ${down(deepest)} mm deep here. Make "${reachUnits}" larger, or the label or its margin smaller.`,
    });
  }
  const under = d.shelf_z - v.shelf_thick - FLOOR_Z;
  if (v.label_style === "scoop") {
    const drop = d.shelf_z - FLOOR_Z;
    const room = d.reach_in - d.shelf_d - MIN_OPENING;
    if (v.scoop_r > drop - 1 + 1e-9) {
      problems.push({
        field: "scoop_r",
        rule: "scoop-height",
        message: `The scoop's curve is taller than the block under the shelf. It can be ${down(drop - 1)} mm here. Make "Units high" larger or the radius smaller.`,
      });
    } else if (problems.length === 0 && v.scoop_r > room + 1e-9) {
      problems.push({
        field: "scoop_r",
        rule: "scoop-opening",
        message: `The scoop would leave less than ${MIN_OPENING} mm of the floor open. Its radius can be ${down(room)} mm here. Make "${reachUnits}" larger, or the radius or the label smaller.`,
      });
    }
  } else if (v.label_style === "overhang" && under < MIN_UNDER_SHELF - 1e-9) {
    problems.push({
      field: "height_u",
      rule: "room-under-shelf",
      message: `An overhanging shelf needs ${MIN_UNDER_SHELF} mm of room under it, and this bin leaves ${fmt(Math.max(0, under))} mm. Make "Units high" larger, the shelf thinner, or choose the slope.`,
    });
  } else if (under < 1 - 1e-9) {
    problems.push({
      field: "shelf_thick",
      rule: "shelf-above-floor",
      message: `The shelf would reach the bin's floor. Make "Units high" larger or the shelf thinner.`,
    });
  }

  if (v.label_pocket === "yes") {
    if (v.label_margin < v.pocket_clear + MIN_LAND - 1e-9) {
      problems.push({
        field: "label_margin",
        rule: "pocket-land",
        message: `With a pocket, the margin must be at least ${fmt(v.pocket_clear + MIN_LAND)} mm: the gap round the label and ${MIN_LAND} mm of shelf round the pocket.`,
      });
    }
    const most = Math.min(d.pocket_w, d.pocket_far - d.pocket_near) / 2;
    if (v.pocket_r > most + 1e-9) {
      problems.push({
        field: "pocket_r",
        rule: "pocket-radius",
        message: `The pocket's corners can be rounded by ${down(most)} mm at most, half its shorter side.`,
      });
    }
    if (
      v.label_style !== "scoop" &&
      v.pocket_depth > v.shelf_thick - MIN_LAND + 1e-9
    ) {
      problems.push({
        field: "pocket_depth",
        rule: "pocket-floor",
        message: `The pocket would leave less than ${MIN_LAND} mm of shelf under the label. Make the shelf thicker or the pocket shallower.`,
      });
    }
    // The pocket's corners by the wall must clear the bin's rounded corners.
    const ends = [
      d.label_c - d.pocket_w / 2,
      d.edge_in - d.label_c - d.pocket_w / 2,
    ];
    if (
      problems.length === 0 &&
      d.pocket_near < d.r_in &&
      ends.some(
        (side) =>
          side < d.r_in &&
          Math.hypot(d.r_in - side, d.r_in - d.pocket_near) >
            d.r_in - MIN_LAND + 1e-9,
      )
    ) {
      problems.push({
        field: "label_w",
        rule: "pocket-corner",
        message: `The pocket's corners would cut into the bin's rounded corners. Make "${edgeUnits}" or the margin larger, the label narrower, or choose the flat shelf.`,
      });
    }
  }

  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, values: v };
}

/**
 * The typed text of every value a query string names.
 * @param {string} search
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
 * The query string for the typed texts: only values that are not the default.
 * @param {Record<string, string>} texts
 */
export function writeAddress(texts) {
  const params = new URLSearchParams();
  for (const p of PARAMETERS) {
    const text = texts[p.name];
    if (text === undefined) continue;
    const t = text.trim();
    const same =
      p.kind === "choice"
        ? t === p.default
        : t !== "" && Number(t.replace(",", ".")) === p.default;
    if (!same) params.set(p.name, t);
  }
  const query = params.toString();
  return query === "" ? "" : `?${query}`;
}
