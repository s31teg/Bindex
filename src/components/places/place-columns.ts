/**
 * The grid of /places from 1024 px (design-spec amendment 55): one column per
 * top-level place. `auto-fill` (never `auto-fit`) keeps empty tracks, so one
 * place is one column at the left and is never stretched across the page; the
 * 18rem minimum is the width of the tree column's card, so a row is never
 * narrower than it is in the tree. The track minimum is a length, so a long
 * unbroken name cannot widen the grid.
 */
export const PLACE_COLUMNS_GRID =
  "grid grid-cols-[repeat(auto-fill,minmax(18rem,1fr))] items-start gap-4";
