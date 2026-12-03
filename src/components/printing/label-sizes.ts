import { type LabelSize, sizeWords } from "@/lib/labels/sizes";
import { withFrom } from "@/lib/navigation/from";

/** The sizes in the order the buttons, the previews and the browser row have them. */
export const SIZES_IN_ORDER: readonly LabelSize[] = ["35x15", "50x40"];

/** "Print 35 × 15 mm": the button's text and its accessible name. */
export function printWords(size: LabelSize): string {
  return `Print ${sizeWords(size)}`;
}

/** "Print in browser, 35 × 15 mm": the name of a browser button when no printer is set up, and of the browser row's buttons. */
export function browserWords(size: LabelSize): string {
  return `Print in browser, ${sizeWords(size)}`;
}

/**
 * The warnings of both sizes as one list. A warning that is the same for both
 * (the QR code ones) appears once, with no prefix; any other is prefixed with
 * its size: "50 × 40 mm: Line 1 is too long and was shortened to …".
 */
export function mergeWarnings(
  small: readonly string[],
  large: readonly string[],
): string[] {
  const shared = small.filter((warning) => large.includes(warning));
  return [
    ...shared,
    ...small
      .filter((warning) => !shared.includes(warning))
      .map((warning) => `${sizeWords("35x15")}: ${warning}`),
    ...large
      .filter((warning) => !shared.includes(warning))
      .map((warning) => `${sizeWords("50x40")}: ${warning}`),
  ];
}

/**
 * The address of Print in browser. With one size it is exactly what it always
 * was; with two it names the size. `from` is the page the block is drawn on,
 * when that is not the label's own page: the print page's Back returns there.
 */
export function browserHref(
  kind: "item" | "place",
  code: string,
  copies: number,
  size: LabelSize | null,
  from?: string | null,
): string {
  const base = `/labels/print?${kind}=${encodeURIComponent(code)}&copies=${copies}`;
  return withFrom(size === null ? base : `${base}&size=${size}`, from);
}

/**
 * Where a size's print button sits and how it looks, for a block that offers
 * two sizes. `primary` is the size of the roll in the default printer (the
 * screen's one primary button when the screen says so); on a phone the bar
 * carries the primary size, so the card hides that one below 1024 px.
 */
export function sizeButtonRole(
  size: LabelSize,
  primarySize: LabelSize,
  screenHasPrimary: boolean,
): "primary" | "secondary" {
  return screenHasPrimary && size === primarySize ? "primary" : "secondary";
}
