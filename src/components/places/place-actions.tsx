import {
  ClipboardCheck,
  LayoutGrid,
  ListPlus,
  type LucideIcon,
  MapPin,
  Package,
  Pencil,
  Printer,
  ShoppingBag,
  Wrench,
} from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import type { AddIcon } from "./add-place";

/**
 * The actions of a place page, one block for every kind of place (room, shelf,
 * cabinet, drawer, organiser box). Below 640 px they are a two-column grid of
 * equal-width secondary buttons; from 640 px up they wrap at their content
 * width. Every action has its icon, from the published set in design/icons.
 *
 * The order is fixed, on every kind of place (a kind leaves out what does not
 * apply to it): Add a run (an organiser box only), Add part here, Add tool
 * here, Add place inside, Add organiser box here, Add a grid (a drawer, shelf or
 * other place with no grid yet), Start stock check, the label action, Edit. A
 * storage box has "Add bags" in the slot of Add place inside and "Print labels"
 * in the label action's slot; a bag has "Print bag label" there (amendment 44).
 * The
 * screens that show the block (box-screen.tsx, drawer-screen.tsx and
 * _plain-view.tsx) write their buttons in that order, and e2e/19-places.spec.ts checks it in the real pages. The label
 * action says what it prints: "Print box label" on an organiser box (where
 * each part in a compartment has its own "Print label", key `print-box`),
 * "Print place label" on every other place (key `print`).
 */
export type PlaceActionKey =
  | "add-run"
  | "add-part"
  | "add-tool"
  | "add-place"
  | "add-box"
  | "add-bags"
  | "add-grid"
  | "check"
  | "print"
  | "print-box"
  | "print-set"
  | "print-bag"
  | "edit";

/**
 * How much room a label needs in the phone grid. Measured in the real page
 * with Playwright: a button is as wide as its label, its 20 px icon, the 8 px
 * gap, 32 px of padding and a 2 px border. The phone grid has 16 px gutters
 * and an 8 px gap, so a column is 140 px at 320 px and 160 px at 360 px.
 * `half`: it fits one column at 320 px ("Edit", 91 px; "Add bags" 132.0). `wide`: it needs about
 * 161 px ("Add part here" 160.8, "Add tool here" 159.8, "Print labels" 144.2, which
 * is over the 140 px column of a 320 px phone), which a column has
 * from a 360 px phone up (the label may take a pixel of its 16 px padding
 * there), and it spans both columns below that. `full`: it needs more than a
 * column has on any phone, so it spans both ("Print box label" 166.1, "Print
 * bag label" 166.5, "Print place label" 178.9, "Add place inside" 183.3, "Start stock check" 188.5,
 * "Add organiser box here" 232.4). A label is never wrapped or cut: nowrap
 * stays, and a label that cannot fit spans. Check these numbers again when a
 * label changes (e2e/19-places.spec.ts checks 320, 360, 390 and 768 px).
 */
type Fit = "half" | "wide" | "full";

export const PLACE_ACTIONS: Record<
  PlaceActionKey,
  { label: string; icon: LucideIcon; iconName?: AddIcon; fit: Fit }
> = {
  // No iconName: that field is only for the add-place sheet's icons.
  "add-run": { label: "Add a run", icon: ListPlus, fit: "wide" },
  "add-part": { label: "Add part here", icon: Package, fit: "wide" },
  "add-tool": { label: "Add tool here", icon: Wrench, fit: "wide" },
  "add-place": {
    label: "Add place inside",
    icon: MapPin,
    iconName: "map-pin",
    fit: "full",
  },
  "add-box": {
    label: "Add organiser box here",
    icon: LayoutGrid,
    iconName: "layout-grid",
    fit: "full",
  },
  "add-bags": { label: "Add bags", icon: ShoppingBag, fit: "half" },
  "add-grid": { label: "Add a grid", icon: LayoutGrid, fit: "wide" },
  check: { label: "Start stock check", icon: ClipboardCheck, fit: "full" },
  print: { label: "Print place label", icon: Printer, fit: "full" },
  "print-box": { label: "Print box label", icon: Printer, fit: "full" },
  "print-set": { label: "Print labels", icon: Printer, fit: "wide" },
  "print-bag": { label: "Print bag label", icon: Printer, fit: "full" },
  edit: { label: "Edit", icon: Pencil, fit: "half" },
};

// From 640 px the block is a flex row, where a column span does nothing.
const SPAN: Record<Fit, string> = {
  half: "",
  wide: "max-[359px]:col-span-2",
  full: "col-span-2",
};

/**
 * The classes of one action button: it fills its grid cell on a phone, spans
 * two columns when its label needs it, and takes its content width from 640 px.
 */
export function placeActionClass(key: PlaceActionKey): string {
  return cx("w-full min-w-0 sm:w-auto", SPAN[PLACE_ACTIONS[key].fit]);
}

/** The block itself: put the action buttons in it in the fixed order. */
export function PlaceActions({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      data-place-actions=""
      className={cx("grid grid-cols-2 gap-2 sm:flex sm:flex-wrap", className)}
    >
      {children}
    </div>
  );
}

/**
 * The Edit button, last in the block. Its visible label is short ("Edit",
 * then "Done" while the panel is open) so it fits one column at 320 px; its
 * name says the rest ("Edit box", "Edit place", "Done editing") and contains
 * the visible label.
 */
export function PlaceEditButton({
  open,
  onToggle,
  noun,
  panelId,
  pressed = false,
}: {
  open: boolean;
  onToggle: () => void;
  /** "box" or "place". */
  noun: string;
  /** The id of the panel it opens, when it opens one below. */
  panelId?: string;
  /** A toggle button (aria-pressed) rather than a disclosure (aria-expanded). */
  pressed?: boolean;
}) {
  return (
    <Button
      icon={PLACE_ACTIONS.edit.icon}
      className={placeActionClass("edit")}
      aria-label={open ? "Done editing" : `Edit ${noun}`}
      {...(pressed
        ? { "aria-pressed": open }
        : { "aria-expanded": open, "aria-controls": panelId })}
      onClick={onToggle}
    >
      {open ? "Done" : PLACE_ACTIONS.edit.label}
    </Button>
  );
}
