import { ChoiceGroup, type ChoiceGroupProps } from "./choice-group";

export type SegmentedControlProps = ChoiceGroupProps;

/**
 * One row of equal-width choices inside a 1 px wall frame (All / Parts /
 * Tools / Low 3). Single-select; the selected segment is ink-filled, not
 * blue. At most 4 segments on a phone. Items work as links (give `href`) or
 * as buttons (give `onChange`).
 */
export function SegmentedControl(props: SegmentedControlProps) {
  return <ChoiceGroup {...props} layout="joined" />;
}
