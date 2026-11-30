/**
 * The short month names the app writes in a date ("12 Nov", "29 Sep 2026"),
 * one table for every screen. They are written out here, not taken from
 * `Intl` or `toLocaleDateString`, because each machine's own language data
 * names some months differently (September is "Sept" in newer data and "Sep"
 * in older), so a server and a phone could write different text.
 */
export const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;
