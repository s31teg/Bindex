import { withFrom } from "@/lib/navigation/from";

/**
 * The two lists the Reorder page can show, and the words that name them. One
 * place, so the control, the summary line and the empty state use the same
 * name. The control's labels are short on purpose: both sit on one line in a
 * half-width segment at 320 px.
 */
export const REORDER_MODES = {
  low: {
    label: "Low and out",
    href: "/reorder",
    /** After the count: "3 items low or out"; low or out is the name of the control. */
    summary: " low or out",
  },
  links: {
    label: "All with a link",
    href: "/reorder?show=links",
    /** After the count: "12 items with a link". */
    summary: " with a link",
  },
} as const;

export type ReorderMode = keyof typeof REORDER_MODES;

/** The empty low list offers the other one by its name. */
export const SHOW_LINKS_ACTION = `Show ${REORDER_MODES.links.label.toLowerCase()}`;

/**
 * A mode's address, keeping where the page was reached from (the scanner's
 * Reorder link): the chips and the empty state's link carry the page's own
 * `from`, so Back still names that page after one.
 */
export function modeHref(mode: ReorderMode, from: string | null): string {
  return withFrom(REORDER_MODES[mode].href, from);
}
