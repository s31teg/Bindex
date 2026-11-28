// @ts-check
/**
 * The scoop insert's parameters, their limits, and the check that turns a set
 * of typed values into either clean numbers or a list of plain sentences that
 * say which value to change. No imports: this runs in the page and in Node.
 *
 * Axes (millimetres): X side to side, centred on 0. Y from the bin's front
 * wall (0) towards the back. Z up from the bin's floor (0).
 */

/**
 * @typedef {Object} ParameterDef
 * @property {string} name        Field name, the owner's own.
 * @property {string} label       Short words for a form label.
 * @property {number} default     The owner's default.
 * @property {"mm"} unit
 * @property {string} meaning     The owner's own comment.
 * @property {number} min         Lowest value the field accepts.
 * @property {number} max         Highest value the field accepts.
 * @property {number} step        Step for a number input.
 * @property {boolean} [referenceOnly]  True when the mesh does not use it.
 */

/**
 * The sixteen values, in the owner's order.
 * @type {ParameterDef[]}
 */
export const PARAMETERS = [
  {
    name: "box_in_w",
    label: "Bin inside width",
    default: 54,
    unit: "mm",
    meaning: "Container inside width, side to side, measured near the floor",
    min: 10,
    max: 300,
    step: 0.1,
  },
  {
    name: "box_in_d",
    label: "Bin inside depth",
    default: 54,
    unit: "mm",
    meaning:
      "Container inside depth, front to back (reference only: the insert does not use it, but it must fit inside it)",
    min: 10,
    max: 300,
    step: 0.1,
  },
  {
    name: "box_in_h",
    label: "Bin inside height",
    default: 40,
    unit: "mm",
    meaning: "Container inside height, floor to rim",
    min: 10,
    max: 200,
    step: 0.1,
  },
  {
    name: "fit_clear",
    label: "Gap each side",
    default: 0.3,
    unit: "mm",
    meaning: "Gap each side between insert and container walls",
    min: 0,
    max: 3,
    step: 0.05,
  },
  {
    name: "top_drop",
    label: "Label face below the rim",
    default: 0.5,
    unit: "mm",
    meaning: "Label face sits this far below the rim",
    min: 0,
    max: 10,
    step: 0.1,
  },
  {
    name: "label_w",
    label: "Label width",
    default: 35,
    unit: "mm",
    meaning: "Label width",
    min: 5,
    max: 250,
    step: 0.1,
  },
  {
    name: "label_h",
    label: "Label height",
    default: 15,
    unit: "mm",
    meaning: "Label height",
    min: 3,
    max: 100,
    step: 0.1,
  },
  {
    name: "label_clear",
    label: "Pocket oversize",
    default: 0.3,
    unit: "mm",
    meaning: "Label pocket oversize each side",
    min: 0,
    max: 2,
    step: 0.05,
  },
  {
    name: "label_margin",
    label: "Border round the pocket",
    default: 1.5,
    unit: "mm",
    meaning: "Border in front of and behind the label pocket",
    min: 1,
    max: 10,
    step: 0.1,
  },
  {
    name: "label_recess",
    label: "Pocket depth",
    default: 0.4,
    unit: "mm",
    meaning: "Label pocket depth",
    min: 0,
    max: 5,
    step: 0.05,
  },
  {
    name: "label_corner_r",
    label: "Pocket corner radius",
    default: 1,
    unit: "mm",
    meaning: "Label pocket corner radius",
    min: 0,
    max: 10,
    step: 0.1,
  },
  {
    name: "scoop_r",
    label: "Scoop radius",
    default: 18,
    unit: "mm",
    meaning: "Scoop radius where it meets the floor; must be less than ins_h",
    min: 5,
    max: 150,
    step: 0.5,
  },
  {
    name: "corner_r",
    label: "Front corner radius",
    default: 2.5,
    unit: "mm",
    meaning: "Rounding on the front vertical corners, clears moulded corners",
    min: 0,
    max: 50,
    step: 0.1,
  },
  {
    name: "base_chamfer",
    label: "Base chamfer",
    default: 1,
    unit: "mm",
    meaning: "Chamfer on the bottom edges, clears the container floor fillet",
    min: 0,
    max: 5,
    step: 0.1,
  },
  {
    name: "top_fillet",
    label: "Shelf back edge rounding",
    default: 0.8,
    unit: "mm",
    meaning: "Rounding on the back edge of the label shelf",
    min: 0,
    max: 5,
    step: 0.1,
  },
  {
    name: "ref_wall",
    label: "Bin wall thickness",
    default: 1.5,
    unit: "mm",
    meaning:
      "Container wall thickness, reference body only (for drawing the bin around the insert)",
    min: 0,
    max: 10,
    step: 0.1,
    referenceOnly: true,
  },
];

/**
 * The three derived values, in the owner's order. The meaning is the owner's.
 * @type {{ name: "ins_w" | "ins_h" | "shelf_d"; label: string; unit: "mm"; meaning: string; formula: string }[]}
 */
export const DERIVED = [
  {
    name: "ins_w",
    label: "Insert width",
    unit: "mm",
    meaning: "Insert width (derived)",
    formula: "box_in_w - 2 * fit_clear",
  },
  {
    name: "ins_h",
    label: "Insert height",
    unit: "mm",
    meaning: "Insert height (derived)",
    formula: "box_in_h - top_drop",
  },
  {
    name: "shelf_d",
    label: "Label shelf depth",
    unit: "mm",
    meaning: "Label shelf depth (derived)",
    formula: "label_h + 2 * label_clear + 2 * label_margin",
  },
];

/**
 * The sixteen numbers.
 * @typedef {Object} InsertValues
 * @property {number} box_in_w
 * @property {number} box_in_d
 * @property {number} box_in_h
 * @property {number} fit_clear
 * @property {number} top_drop
 * @property {number} label_w
 * @property {number} label_h
 * @property {number} label_clear
 * @property {number} label_margin
 * @property {number} label_recess
 * @property {number} label_corner_r
 * @property {number} scoop_r
 * @property {number} corner_r
 * @property {number} base_chamfer
 * @property {number} top_fillet
 * @property {number} ref_wall
 */

/**
 * The sixteen numbers and the three derived ones.
 * @typedef {InsertValues & { ins_w: number; ins_h: number; shelf_d: number }} CleanValues
 */

/**
 * @typedef {Object} Problem
 * @property {string} field  The value to change.
 * @property {string} rule   A short stable name for the rule that was broken.
 * @property {string} message  A plain sentence saying what to change.
 */

/**
 * @typedef {{ ok: true; values: CleanValues; problems: [] } | { ok: false; values: null; problems: Problem[] }} CheckResult
 */

/** The smallest wall left round the label pocket, millimetres. */
export const MIN_WALL = 1;
/** The least height of the straight drop behind the shelf, millimetres. */
export const MIN_DROP = 0.5;
/** The least material under the pocket's floor, above the chamfer, millimetres. */
export const MIN_FLOOR = 2;
/** The least insert width and height the checker accepts, millimetres. */
export const MIN_INSERT_WIDTH = 10;
export const MIN_INSERT_HEIGHT = 8;
/** The least width of flat base left between the two side chamfers, millimetres. */
export const MIN_BASE = 5;
/** Room for floating point when a value sits exactly on a limit. */
const EPS = 1e-9;

/** @type {Record<string, ParameterDef>} */
const BY_NAME = Object.fromEntries(PARAMETERS.map((p) => [p.name, p]));

/**
 * The owner's defaults.
 * @returns {InsertValues}
 */
export function defaultValues() {
  return /** @type {InsertValues} */ (
    Object.fromEntries(PARAMETERS.map((p) => [p.name, p.default]))
  );
}

/**
 * The three derived values for a set of the sixteen.
 * @param {InsertValues} v
 * @returns {{ ins_w: number; ins_h: number; shelf_d: number }}
 */
export function deriveValues(v) {
  return {
    ins_w: v.box_in_w - 2 * v.fit_clear,
    ins_h: v.box_in_h - v.top_drop,
    shelf_d: v.label_h + 2 * v.label_clear + 2 * v.label_margin,
  };
}

/**
 * A number for a sentence: at most two decimals, no trailing zeros.
 * @param {number} n
 */
export function fmt(n) {
  return String(Math.round(n * 100) / 100);
}

/**
 * Largest two-decimal number not above n (so a stated limit is accepted).
 * @param {number} n
 */
function fmtDown(n) {
  return fmt(Math.floor((n + EPS) * 100) / 100);
}

/**
 * Smallest two-decimal number not below n.
 * @param {number} n
 */
function fmtUp(n) {
  return fmt(Math.ceil((n - EPS) * 100) / 100);
}

/**
 * The words for a size, as used in file names and headers: "53.4 x 36.6 x 39.5 mm".
 * @param {InsertValues | CleanValues} v
 */
export function dimensionsText(v) {
  const d = deriveValues(v);
  return `${fmt(d.ins_w)} x ${fmt(d.shelf_d + v.scoop_r)} x ${fmt(d.ins_h)} mm`;
}

/**
 * Parse one typed value. Numbers pass; strings are trimmed (a comma counts as
 * a decimal point); anything else, or a blank, is not a number.
 * @param {unknown} raw
 * @returns {number}
 */
function toNumber(raw) {
  if (typeof raw === "number") return raw;
  if (typeof raw === "string") {
    const text = raw.trim().replace(",", ".");
    if (text === "" || !/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(text)) {
      return Number.NaN;
    }
    return Number(text);
  }
  return Number.NaN;
}

/**
 * Distance inward from the footprint's outline at a point (the outline is the
 * front edge, the two sides and the two rounded front corners; the back is
 * not part of it). Used by the checker to see whether the label pocket stays
 * clear of the rounded corners.
 * @param {number} halfW  Half the insert's width.
 * @param {number} r      Front corner radius.
 * @param {number} ax     Distance of the point from the centre line (>= 0).
 * @param {number} y      Distance of the point behind the front wall.
 */
export function insideDistance(halfW, r, ax, y) {
  const cx = halfW - r;
  if (r > 0 && ax > cx && y < r) {
    return Math.max(0, r - Math.hypot(ax - cx, y - r));
  }
  return Math.max(0, Math.min(y, halfW - ax));
}

/**
 * Check a whole set of values. Fields left out take the owner's default. The
 * result is either `{ ok: true, values }` with every value a number and the
 * three derived values added, or `{ ok: false, problems }` with one plain
 * sentence per broken rule, each naming the field to change.
 *
 * Every accepted set makes a closed mesh whose faces do not cross each other
 * (the tests sweep this).
 *
 * @param {Record<string, unknown>} [input]
 * @returns {CheckResult}
 */
export function checkValues(input = {}) {
  /** @type {Problem[]} */
  const problems = [];
  /** @type {Record<string, number>} */
  const n = {};

  for (const key of Object.keys(input)) {
    // The derived values are always worked out again, so a set that carries
    // them (the result of an earlier check) is accepted and they are ignored.
    if (!Object.hasOwn(BY_NAME, key) && !DERIVED.some((d) => d.name === key)) {
      problems.push({
        field: key,
        rule: "unknown",
        message: `"${key}" is not one of the insert's values.`,
      });
    }
  }

  for (const p of PARAMETERS) {
    const raw = input[p.name] === undefined ? p.default : input[p.name];
    const value = toNumber(raw);
    if (!Number.isFinite(value)) {
      problems.push({
        field: p.name,
        rule: "number",
        message: `${p.name} needs a number in millimetres (${p.label}); type a value between ${fmt(p.min)} and ${fmt(p.max)}.`,
      });
      continue;
    }
    n[p.name] = value;
    if (value < p.min - EPS || value > p.max + EPS) {
      problems.push({
        field: p.name,
        rule: "range",
        message: `${p.name} (${p.label}) must be between ${fmt(p.min)} and ${fmt(p.max)} mm; it is ${fmt(value)} mm.`,
      });
    }
  }
  if (problems.length > 0) return { ok: false, values: null, problems };

  const v = /** @type {InsertValues} */ (/** @type {unknown} */ (n));
  const { ins_w, ins_h, shelf_d } = deriveValues(v);
  const depth = shelf_d + v.scoop_r;
  const pw = v.label_w + 2 * v.label_clear;
  const ph = v.label_h + 2 * v.label_clear;

  /** @param {string} field @param {string} rule @param {string} message */
  const fail = (field, rule, message) =>
    problems.push({ field, rule, message });

  const widthOk = ins_w >= MIN_INSERT_WIDTH - EPS;
  const heightOk = ins_h >= MIN_INSERT_HEIGHT - EPS;

  if (!widthOk) {
    fail(
      "box_in_w",
      "insert-width",
      `The insert would be only ${fmt(ins_w)} mm wide (box_in_w minus the gap each side); it must be at least ${MIN_INSERT_WIDTH} mm. Make box_in_w larger or fit_clear smaller.`,
    );
  }
  if (!heightOk) {
    fail(
      "box_in_h",
      "insert-height",
      `The insert would be only ${fmt(ins_h)} mm tall (box_in_h minus top_drop); it must be at least ${MIN_INSERT_HEIGHT} mm. Make box_in_h larger or top_drop smaller.`,
    );
  }

  if (depth > v.box_in_d + EPS) {
    const minScoop = BY_NAME.scoop_r.min;
    const room = v.box_in_d - shelf_d;
    if (room < minScoop - EPS) {
      // Even the smallest scoop would not fit: advise on box_in_d, with the
      // depth that keeps the scoop as it is, and on the label.
      fail(
        "box_in_d",
        "fits-depth",
        `The label shelf alone is ${fmt(shelf_d)} mm deep (label_h + 2 x label_clear + 2 x label_margin), so even with the smallest scoop (${fmt(minScoop)} mm) the bin would have to be ${fmtUp(shelf_d + minScoop)} mm deep, and it is only ${fmt(v.box_in_d)} mm deep. Make box_in_d at least ${fmtUp(depth)} mm to keep scoop_r at ${fmt(v.scoop_r)} mm, or shrink the label or its border.`,
      );
    } else {
      fail(
        "box_in_d",
        "fits-depth",
        `The insert is ${fmt(depth)} mm deep (the label shelf, ${fmt(shelf_d)} mm, plus the scoop radius) but the bin is only ${fmt(v.box_in_d)} mm deep. Make scoop_r at most ${fmtDown(room)} mm, shrink the label, or make box_in_d larger.`,
      );
    }
  }

  if (heightOk) {
    const maxScoop = ins_h - v.top_fillet - MIN_DROP;
    if (v.scoop_r > maxScoop + EPS) {
      fail(
        "scoop_r",
        "scoop-height",
        `The scoop radius (${fmt(v.scoop_r)} mm) must be smaller than the insert's height (${fmt(ins_h)} mm) minus the top rounding (${fmt(v.top_fillet)} mm), with at least ${MIN_DROP} mm to spare: make scoop_r at most ${fmtDown(maxScoop)} mm, make the bin taller, or make top_fillet smaller.`,
      );
    }
    const maxRecess = ins_h - v.base_chamfer - MIN_FLOOR;
    if (v.label_recess > maxRecess + EPS) {
      fail(
        "label_recess",
        "recess-depth",
        `The label pocket (${fmt(v.label_recess)} mm deep) would leave less than ${MIN_FLOOR} mm of material under it. Make label_recess at most ${fmtDown(maxRecess)} mm.`,
      );
    }
  }

  if (v.base_chamfer > v.scoop_r - 1 + EPS) {
    fail(
      "base_chamfer",
      "chamfer-scoop",
      `The base chamfer (${fmt(v.base_chamfer)} mm) must be at least 1 mm smaller than the scoop radius (${fmt(v.scoop_r)} mm). Make base_chamfer at most ${fmtDown(v.scoop_r - 1)} mm or scoop_r larger.`,
    );
  }

  if (widthOk) {
    const maxChamfer = (ins_w - MIN_BASE) / 2;
    if (v.base_chamfer > maxChamfer + EPS) {
      fail(
        "base_chamfer",
        "chamfer-width",
        `The base chamfer (${fmt(v.base_chamfer)} mm) on both sides would leave a flat base only ${fmt(Math.max(0, ins_w - 2 * v.base_chamfer))} mm wide on the ${fmt(ins_w)} mm insert, and it needs at least ${MIN_BASE} mm to print flat. Make base_chamfer at most ${fmtDown(Math.max(0, maxChamfer))} mm or make the bin wider.`,
      );
    }
  }

  // The rounded front corners pull the front face back; it must stay in front
  // of where the rounding of the shelf's back edge begins, or the section
  // folds over itself.
  const cornerGap = Math.max(MIN_WALL, v.top_fillet + 0.5);
  const maxCorner = shelf_d - cornerGap;
  const cornerShelfOk = v.corner_r <= maxCorner + EPS;
  if (!cornerShelfOk) {
    const because =
      cornerGap > MIN_WALL
        ? `, because the shelf's back edge is rounded by top_fillet (${fmt(v.top_fillet)} mm)`
        : "";
    fail(
      "corner_r",
      "corner-shelf",
      `The front corner radius (${fmt(v.corner_r)} mm) must be at least ${fmt(cornerGap)} mm smaller than the label shelf's depth (${fmt(shelf_d)} mm)${because}. Make corner_r at most ${fmtDown(maxCorner)} mm${cornerGap > MIN_WALL ? " or top_fillet smaller" : ""}.`,
    );
  }
  if (widthOk && v.corner_r > ins_w / 2 + EPS) {
    fail(
      "corner_r",
      "corner-width",
      `The front corner radius (${fmt(v.corner_r)} mm) cannot be more than half the insert's width (${fmt(ins_w / 2)} mm). Make corner_r at most ${fmtDown(ins_w / 2)} mm.`,
    );
  }

  if (v.label_margin - v.top_fillet < 0.5 - EPS) {
    fail(
      "label_margin",
      "margin-fillet",
      `The border behind the label (label_margin, ${fmt(v.label_margin)} mm) must be at least 0.5 mm larger than the rounding of the shelf's back edge (top_fillet, ${fmt(v.top_fillet)} mm), or the rounding cuts into the pocket. Make label_margin at least ${fmtUp(v.top_fillet + 0.5)} mm or top_fillet smaller.`,
    );
  }

  if (v.label_corner_r > Math.min(pw, ph) / 2 + EPS) {
    fail(
      "label_corner_r",
      "pocket-corner",
      `The pocket's corner radius (${fmt(v.label_corner_r)} mm) cannot be more than half of the pocket's shorter side (${fmt(Math.min(pw, ph) / 2)} mm). Make label_corner_r at most ${fmtDown(Math.min(pw, ph) / 2)} mm.`,
    );
  }

  if (widthOk) {
    const sideWall = (ins_w - pw) / 2;
    const roundable = v.corner_r <= ins_w / 2 + EPS;
    /** Wall left at the pocket's front corner for a pocket width. */
    const wallFor = (/** @type {number} */ width) =>
      insideDistance(
        ins_w / 2,
        roundable ? v.corner_r : 0,
        width / 2,
        v.label_margin,
      );
    // The widest pocket that keeps the wall, found by halving (the wall only shrinks as the pocket widens).
    let lo = 0;
    let hi = ins_w;
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      if (wallFor(mid) >= MIN_WALL) lo = mid;
      else hi = mid;
    }
    const maxLabelW = fmtDown(lo - 2 * v.label_clear);
    if (sideWall < MIN_WALL - EPS) {
      fail(
        "label_w",
        "pocket-width",
        `The label pocket (${fmt(pw)} mm wide) must fit on the shelf with at least ${MIN_WALL} mm of wall each side of the ${fmt(ins_w)} mm insert (it leaves ${fmt(Math.max(0, sideWall))} mm). Make label_w at most ${maxLabelW} mm, or make the bin wider.`,
      );
    } else if (roundable && cornerShelfOk) {
      // Between the rounded corners: the pocket's front corner must keep a wall.
      const wall = wallFor(pw);
      if (wall < MIN_WALL - EPS) {
        fail(
          "label_w",
          "pocket-corners",
          `The label pocket reaches into the rounded front corners and would leave only ${fmt(wall)} mm of wall there (at least ${MIN_WALL} mm is needed). Make label_w at most ${maxLabelW} mm, make label_margin larger, or make corner_r smaller.`,
        );
      }
    }
  }

  if (problems.length > 0) return { ok: false, values: null, problems };
  return {
    ok: true,
    values: { ...v, ins_w, ins_h, shelf_d },
    problems: [],
  };
}
