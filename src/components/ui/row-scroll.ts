/**
 * Where a sideways-scrolling row must scroll so a chip is whole in view with
 * `gap` px of room beside it, moving no further than that. Positions are in
 * the row's scroll coordinates (the chip's left edge counted from the start of
 * the scrolled content). A chip already in view leaves the row where it is, so
 * the controls beside it (such as "All sizes") are not pushed out of sight.
 */
export function rowScrollLeft({
  chipLeft,
  chipWidth,
  scrollLeft,
  clientWidth,
  scrollWidth,
  gap,
}: {
  chipLeft: number;
  chipWidth: number;
  scrollLeft: number;
  clientWidth: number;
  scrollWidth: number;
  gap: number;
}): number {
  const max = Math.max(0, scrollWidth - clientWidth);
  if (chipLeft - gap < scrollLeft) return Math.max(0, chipLeft - gap);
  if (chipLeft + chipWidth + gap > scrollLeft + clientWidth) {
    // A chip wider than the row shows its start, not its end.
    return Math.min(
      max,
      chipLeft + chipWidth + gap - clientWidth,
      chipLeft - gap,
    );
  }
  return scrollLeft;
}
