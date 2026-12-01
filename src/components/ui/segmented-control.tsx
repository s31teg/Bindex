import { ChoiceGroup, type ChoiceGroupProps } from "./choice-group";

export type SegmentedControlProps = ChoiceGroupProps & {
  /** Tighter padding (4 px at the sides), for a row of four on a 320 px phone. */
  dense?: boolean;
  /** No label breaks in two: each segment is at least as wide as its label. */
  nowrap?: boolean;
};

/**
 * One row of equal-width choices inside a 1 px wall frame (All / Parts /
 * Tools / Low 3). Single-select; the selected segment is ink-filled, not
 * blue. At most 4 segments on a phone. Items work as links (give `href`) or
 * as buttons (give `onChange`). `dense` narrows the padding of every segment.
 */
export function SegmentedControl(props: SegmentedControlProps) {
  return <ChoiceGroup {...props} layout="joined" />;
}
