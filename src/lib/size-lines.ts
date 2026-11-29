/**
 * How a size ("M2×3.5×4", "0.75 mm²", "1/4-20×1") is set on the lines of a
 * compartment-map cell (design-spec amendment 27(b)). The size is monospace,
 * so its width is its length: one character of the cell's size text is 0.6 em.
 *
 * A size breaks only between its parts: before a × ("M2×3.5" / "×4"), at a
 * space ("0.75" / "mm²", the space dropped) and after a hyphen ("221-" /
 * "413", the hyphen kept). It never breaks inside a part, so "M10" and "M2.5"
 * are never split.
 */

/** One character of the size at 12 px (type-code, Martian Mono at 75%): 0.6 em. */
export const SIZE_CHAR_PX = 7.2;
/** One character of the size at 10 px (type-code-small): 0.6 em. */
export const SIZE_CHAR_PX_SMALL = 6;

type Part = {
  text: string /** What joins it to the part before on one line. */;
  join: "" | " ";
};

/**
 * The parts of a size, in order, with the break opportunities between them.
 * `fine` also breaks a part between letters and digits ("SN74HC" / "595N",
 * "1N" / "4148", "M" / "2.5"), which keeps every number whole. It is the
 * last resort for a code too long for the narrowest cell.
 */
export function sizeParts(size: string, fine = false): Part[] {
  const text = size.trim().replace(/\s+/gu, " ");
  const parts: Part[] = [];
  let current = "";
  let join: Part["join"] = "";
  const chars = [...text];
  chars.forEach((ch, index) => {
    if (ch === " ") {
      if (current) parts.push({ text: current, join });
      current = "";
      join = " ";
      return;
    }
    if (ch === "×" && current) {
      parts.push({ text: current, join });
      current = "";
      join = "";
    }
    current += ch;
    const next = chars[index + 1];
    if (
      ch === "-" &&
      current.length > 1 &&
      next !== undefined &&
      next !== " "
    ) {
      parts.push({ text: current, join });
      current = "";
      join = "";
    }
  });
  if (current) parts.push({ text: current, join });
  return fine ? parts.flatMap(splitAtLetters) : parts;
}

/** A part broken between a letter and a digit, never inside a number. */
function splitAtLetters(part: Part): Part[] {
  return part.text
    .split(/(?<=\p{L})(?=\d)|(?<=\d)(?=\p{L})/u)
    .map((text, index) => ({ text, join: index === 0 ? part.join : "" }));
}

function length(text: string): number {
  return [...text].length;
}

/**
 * The size on lines of at most `maxChars` characters, each line taking as
 * many whole parts as fit after the one before ("M2×3.5" / "×4" at six
 * characters, "M2" / "×3.5" / "×4" at four). Null when one part alone is
 * longer than a line.
 */
export function fillLines(
  size: string,
  maxChars: number,
  fine = false,
): string[] | null {
  const lines: string[] = [];
  let line = "";
  for (const part of sizeParts(size, fine)) {
    const joined = line ? line + part.join + part.text : part.text;
    if (length(joined) <= maxChars) {
      line = joined;
      continue;
    }
    if (length(part.text) > maxChars) return null;
    lines.push(line);
    line = part.text;
  }
  if (line) lines.push(line);
  return lines;
}

/** One way to set the size: its lines and the characters of the longest. */
export type SizeLayout = { lines: string[]; chars: number };

/**
 * Every way the size is set as its cell narrows, widest first: one line, then
 * each narrower filling, down to three lines. A size of one part has one way;
 * "M3×8" two; "M2×3.5×4" three ("M2×3.5×4", "M2×3.5" / "×4", "M2" / "×3.5" /
 * "×4").
 */
export function sizeLayouts(size: string, fine = false): SizeLayout[] {
  const layouts: SizeLayout[] = [];
  for (let max = length(size.trim()); max >= 1; max -= 1) {
    const lines = fillLines(size, max, fine);
    if (!lines || lines.length > 3) break;
    const chars = Math.max(...lines.map(length));
    const before = layouts.at(-1);
    if (!before || chars < before.chars) layouts.push({ lines, chars });
  }
  return layouts;
}

/** The narrowest inside of a map cell: 44 px less 4 px of border and padding a side. */
export const CELL_MIN_INNER_PX = 36;

/**
 * The inner widths a cell's size switches at: every whole number of
 * characters at 12 px (7.2 px each) and at 10 px (6 px each) above the
 * narrowest cell, up to 180 px. The component has one container-query class
 * for each (Tailwind only generates classes it finds in the source).
 */
export const SIZE_STEPS_PX: readonly number[] = (() => {
  const all = new Set<number>();
  for (let n = 1; n * SIZE_CHAR_PX <= 180; n += 1) {
    all.add(Math.round(n * SIZE_CHAR_PX * 10) / 10);
  }
  for (let n = 1; n * SIZE_CHAR_PX_SMALL <= 180; n += 1) {
    all.add(n * SIZE_CHAR_PX_SMALL);
  }
  return [...all].filter((px) => px > CELL_MIN_INNER_PX).sort((a, b) => a - b);
})();

/**
 * The step a line of `needPx` shows from: 0 when every cell holds it, else the
 * smallest step at or above it, or null when no cell does.
 */
export function sizeStepPx(needPx: number): number | null {
  if (needPx <= CELL_MIN_INNER_PX + 0.001) return 0;
  return SIZE_STEPS_PX.find((px) => px + 0.001 >= needPx) ?? null;
}

/** code: 12/16. stack: 12/12, three lines. small: 10/12. */
export type SizeRole = "code" | "stack" | "small";

export type SizeLevel = {
  lines: string[];
  role: SizeRole;
  /** The cell's inner width from which this level shows (0: always). */
  fromPx: number;
};

const ROLE_CHAR_PX: Record<SizeRole, number> = {
  code: SIZE_CHAR_PX,
  stack: SIZE_CHAR_PX,
  small: SIZE_CHAR_PX_SMALL,
};

/**
 * The room a "+n" takes beside the first line: in the size's own type, with
 * 2 px before it at 12 px and none at 10 px.
 */
export function besidePx(beside: string, role: SizeRole): number {
  if (!beside) return 0;
  return role === "small"
    ? length(beside) * SIZE_CHAR_PX_SMALL
    : length(beside) * SIZE_CHAR_PX + 2;
}

/** The width a set of lines needs: its widest line, the first with what sits beside it. */
function needPx(
  lines: readonly string[],
  role: SizeRole,
  beside: string,
): number {
  return Math.max(
    0,
    ...lines.map(
      (line, index) =>
        length(line) * ROLE_CHAR_PX[role] +
        (index === 0 ? besidePx(beside, role) : 0),
    ),
  );
}

/**
 * The ways a size is set in a cell, in order of preference, each with the
 * inner width it needs: the layouts of sizeLayouts at 12 px (one or two
 * lines at 12/16, three at 12/12), then the same at 10/12. If no cell holds
 * any of those, the layouts that also break between letters and digits follow
 * ("SN74HC" / "595N": two lines at 12 px, then 10 px, then three lines at
 * 12 px). `beside` is room taken beside the
 * size on its first line (a "+1"), so it counts on that line only. The list
 * ends at the first level every cell holds; when none does, `sizeCut` says
 * what the narrowest cells show.
 */
export function sizeLevels(size: string, beside = ""): SizeLevel[] {
  const levels: SizeLevel[] = [];
  for (const fine of [false, true]) {
    const layouts = sizeLayouts(size, fine);
    const at12 = layouts.map(({ lines }) => ({
      lines,
      role: (lines.length === 3 ? "stack" : "code") as SizeRole,
    }));
    const at10 = layouts.map(({ lines }) => ({
      lines,
      role: "small" as SizeRole,
    }));
    // A code broken inside is better small than stacked on three lines.
    const wanted = fine
      ? [
          ...at12.filter((l) => l.role === "code"),
          ...at10,
          ...at12.filter((l) => l.role === "stack"),
        ]
      : [...at12, ...at10];
    for (const level of wanted) {
      const fromPx = sizeStepPx(needPx(level.lines, level.role, beside));
      if (fromPx === null) continue;
      const before = levels.at(-1);
      if (before && fromPx >= before.fromPx) continue;
      levels.push({ ...level, fromPx });
      if (fromPx === 0) return levels;
    }
  }
  return levels;
}

/**
 * A size no level holds in the narrowest cells: the most lines at 10 px, each
 * shown only while every line before it fits, so the first line that does
 * not fit is cut at its end with "…" and nothing after it shows. Null when
 * every cell holds the size whole.
 */
export function sizeCut(
  size: string,
  beside = "",
): { line: string; fromPx: number }[] | null {
  const levels = sizeLevels(size, beside);
  if (levels.at(-1)?.fromPx === 0) return null;
  const deep = sizeLayouts(size).at(-1);
  if (!deep) return null;
  let need = 0;
  return deep.lines.map((line, index) => {
    const fromPx =
      index === 0 ? 0 : (sizeStepPx(need) ?? Number.POSITIVE_INFINITY);
    need = Math.max(need, needPx([line], "small", index === 0 ? beside : ""));
    return { line, fromPx };
  });
}

/**
 * A line cut to `room` characters at 10 px: whole parts first, so "M3×5.7"
 * becomes "M3…", never "M3×5…". Only a first part longer than the room is cut
 * inside ("SN74HC…"), and then never inside a number ("0.75" with no room is
 * "…", not "0.…").
 */
export function cutLine(line: string, room: number): string {
  if (length(line) <= room) return line;
  let kept = "";
  for (const part of sizeParts(line)) {
    const next = kept ? kept + part.join + part.text : part.text;
    if (length(next) + 1 > room) break;
    kept = next;
  }
  if (kept) return `${kept}…`;
  // A first part longer than the room: cut inside it, but never inside a number.
  const chars = [...line];
  let end = Math.max(0, room - 1);
  const digit = /[\d.]/u;
  while (
    end > 0 &&
    digit.test(chars[end - 1] ?? "") &&
    digit.test(chars[end] ?? "")
  ) {
    end -= 1;
  }
  return `${chars.slice(0, end).join("")}…`;
}

/**
 * The texts a cut line takes as the cell widens, each from the inner width it
 * shows from (0 for the narrowest): the line cut to one more character at
 * each 6 px step (plus the room of a "+n" on the first line), until it is
 * whole. Texts that do not change from one step to the next are one.
 */
export function cutVariants(
  line: string,
  beside = "",
): { text: string; fromPx: number }[] {
  const bp = besidePx(beside, "small");
  const first = Math.floor(
    (CELL_MIN_INNER_PX - bp) / SIZE_CHAR_PX_SMALL + 0.001,
  );
  const variants: { text: string; fromPx: number }[] = [];
  for (let room = Math.max(0, first); ; room += 1) {
    const text = cutLine(line, room);
    const fromPx = variants.length === 0 ? 0 : room * SIZE_CHAR_PX_SMALL + bp;
    if (text !== variants.at(-1)?.text) variants.push({ text, fromPx });
    if (text === line || room * SIZE_CHAR_PX_SMALL + bp >= 180) break;
  }
  return variants;
}

/** What a cell `innerPx` wide shows of a size: the lines, their role, and whether the last is cut. */
export function sizeAt(
  size: string,
  innerPx: number,
  beside = "",
): { lines: string[]; role: SizeRole; cut: boolean } {
  const level = sizeLevels(size, beside).find(
    (l) => innerPx + 0.001 >= l.fromPx,
  );
  if (level) return { lines: level.lines, role: level.role, cut: false };
  const cut = sizeCut(size, beside) ?? [];
  const shown = cut.filter((l) => innerPx + 0.001 >= l.fromPx);
  const lines = shown.map((l, index) =>
    cutLine(
      l.line,
      Math.floor(
        (innerPx - (index === 0 ? besidePx(beside, "small") : 0)) /
          SIZE_CHAR_PX_SMALL +
          0.001,
      ),
    ),
  );
  return { lines, role: "small", cut: true };
}
