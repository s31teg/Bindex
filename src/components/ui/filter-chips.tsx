import { ChoiceGroup, type ChoiceGroupProps } from "./choice-group";

export type FilterChipsProps = ChoiceGroupProps;

/**
 * The inventory filters: one row of equal-width segments in a 1 px wall frame
 * (All, Parts, Tools, Low n, Out n), never wrapped onto a second line, at 320
 * px too. Five segments, one more than the four a phone's segmented control
 * otherwise holds, so the padding is tighter. Single-select; the selected one
 * is ink-filled. Same item model as SegmentedControl: links with `href`,
 * buttons with `onChange`.
 */
export function FilterChips(props: FilterChipsProps) {
  return <ChoiceGroup {...props} layout="joined" dense />;
}
