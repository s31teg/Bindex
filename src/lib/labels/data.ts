import { TOOL_TEMPLATE } from "./templates";
import { tidy, upperCase, wrapLines, wrapTwoLines } from "./text";

/**
 * The text of a label before fitting: one string per text field, in field
 * order (FN2, FN3, FN4), upper-cased, not yet folded or truncated.
 */
export interface LabelText {
  kind: "part" | "place" | "tool";
  lines: readonly [string, string, string];
  /**
   * The end of the last line that fitting must keep whole: a bagged part's
   * quantity ("20 PCS"). When the line is too long, what stands before it
   * gives way instead.
   */
  keepTail?: string;
}

const clean = (text: string | null | undefined): string =>
  upperCase(tidy(text ?? ""));

/**
 * A consumable part. The hero line is the spec, the second the name, the third
 * the material alone. The quantity ("BRASS  20 PCS", two spaces) is appended
 * only when labelQty is set: a part kept loose carries no quantity. The
 * quantity is marked as the tail to keep, so a long material is shortened
 * around it. A part without a spec promotes its name to the hero line.
 */
export function partLabel(input: {
  spec?: string | null;
  name: string;
  material?: string | null;
  labelQty?: number | null;
}): LabelText {
  const spec = clean(input.spec);
  const name = clean(input.name);
  const material = clean(input.material);
  const qty =
    input.labelQty !== null &&
    input.labelQty !== undefined &&
    input.labelQty > 0
      ? `${Math.floor(input.labelQty)} PCS`
      : "";
  const third = material && qty ? `${material}  ${qty}` : material || qty;
  return {
    kind: "part",
    lines: spec ? [spec, name, third] : [name, "", third],
    ...(qty ? { keepTail: qty } : {}),
  };
}

/** A box, drawer, shelf or cabinet: name, the tail of its path, and what it is. */
export function placeLabel(input: {
  name: string;
  pathTail?: string | null;
  kindText?: string | null;
}): LabelText {
  return {
    kind: "place",
    lines: [clean(input.name), clean(input.pathTail), clean(input.kindText)],
  };
}

/**
 * An individual tool: the name wraps onto two lines at a word boundary. With
 * no brand or category to put on the third line, the name flows onto it too,
 * so a size that tells two tools apart ("150 MM") is not dropped.
 */
export function toolLabel(input: {
  name: string;
  meta?: string | null;
}): LabelText {
  const budgets = TOOL_TEMPLATE.fields.map(
    (field) => field.sizes[0]?.maxChars ?? 11,
  );
  const meta = clean(input.meta);
  if (meta === "") {
    const [first = "", second = "", third = ""] = wrapLines(
      clean(input.name),
      budgets,
    );
    return { kind: "tool", lines: [first, second, third] };
  }
  const [first, second] = wrapTwoLines(clean(input.name), budgets[0] ?? 11);
  return { kind: "tool", lines: [first, second, meta] };
}
