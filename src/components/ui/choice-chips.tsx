import { ChoiceGroup, type ChoiceGroupProps } from "./choice-group";

export type ChoiceChipsProps = ChoiceGroupProps;

/**
 * A row of separate 44 px chips, single-select, for a choice with many values
 * (the Inventory sizes: All sizes, M2, M2.5, M3 ...). Each chip may carry a
 * quieter detail after its label (a count). Under 1024 px the row is one line
 * that scrolls sideways into the page gutter, with the selected chip brought
 * into view; from 1024 px it wraps. The selected chip is ink-filled, never
 * blue. Same item model as FilterChips: links with `href`, buttons with
 * `onChange`.
 */
export function ChoiceChips(props: ChoiceChipsProps) {
  return <ChoiceGroup {...props} layout="separate" />;
}
