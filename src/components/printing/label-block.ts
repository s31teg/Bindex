import type { LabelControlsProps, LabelSizesProps } from "./label-controls";

/**
 * What the label block (the preview, the bag quantity, the copies and the
 * print buttons) is made of, as plain data. One server function builds it for
 * a target; the server component on a page and the server action behind the
 * part-label sheet both return it, so they cannot drift apart.
 */
export type LabelBlockData =
  /** No label address is set: printing is refused until it is. */
  | { status: "no-address" }
  /** The QR code cannot be made, so nothing can be printed. Says why. */
  | { status: "unmakeable"; warnings: string[] }
  /** Everything LabelControls needs. */
  | { status: "ready"; controls: LabelBlockControls }
  /** A service refused: its message, in words. */
  | { status: "error"; message: string }
  /** The item or place does not exist (any more). */
  | { status: "not-found" };

/**
 * LabelControls without what the screen decides (where it sits and what it
 * calls), and with what the two label sizes add. With "Print 50 x 40 mm labels
 * too" off, `large` and `roll` are null and the rest is what it always was.
 */
export type LabelBlockControls = Omit<
  LabelControlsProps,
  | "primary"
  | "barLead"
  | "printAction"
  | "saveQtyAction"
  | "saveDelayMs"
  | "rollActions"
  | keyof LabelSizesProps
> &
  LabelSizesProps;
