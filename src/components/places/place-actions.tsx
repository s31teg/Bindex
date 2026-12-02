import { ClipboardCheck, type LucideIcon, Pencil, Printer } from "lucide-react";
import type { ReactNode } from "react";
import { Button, Icon } from "@/components/ui";
import { cx } from "@/components/ui/cx";

/**
 * The foot of a place page: one row of three equal secondary buttons, the label
 * action, the stock check and Edit (design-spec amendment 50, recipe 7.42).
 * What a place can take sits behind the page's one "Add here" (add-here.tsx).
 *
 * The row measures its own width, not the window's. Narrower than 31rem it is a
 * grid of three equal columns with the short words "Print", "Check" and "Edit"
 * ("Done" while the Edit panel is open) and their icons; from 31rem it is one
 * line at content width with the full words; narrower than 17.5rem (a 320 px
 * phone with its text at 130 %) the icons go and the words stay. Nothing in it
 * spans, wraps or stands alone. The widest full row is 474.4 px ("Print place
 * label" 178.9, "Start stock check" 188.5, "Edit" 91 and two 8 px gaps), so
 * 31rem (496 px) keeps it on one line.
 *
 * A button's accessible name is always its full name ("Print place label",
 * "Start stock check", "Edit place"); the short visible word is the start of
 * it. The label action says what it prints: "Print box label" on an organiser
 * box (where each part in a compartment has its own "Print label", key
 * `print-box`), "Print bin label" on a bin, "Print labels" on a storage box,
 * "Print bag label" on a bag and "Print place label" on every other place (key
 * `print`). The screens that draw the row (box-screen.tsx, drawer-screen.tsx and
 * _plain-view.tsx) write its buttons in that order, and e2e/19-places.spec.ts
 * checks it in the real pages.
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

/** The keys of the row's buttons. */
export type RowKey =
  | "check"
  | "print"
  | "print-box"
  | "print-set"
  | "print-bag"
  | "edit";

export const PLACE_ACTIONS: Record<
  RowKey,
  { label: string; short: string; icon: LucideIcon }
> = {
  check: { label: "Start stock check", short: "Check", icon: ClipboardCheck },
  print: { label: "Print place label", short: "Print", icon: Printer },
  "print-box": { label: "Print box label", short: "Print", icon: Printer },
  "print-set": { label: "Print labels", short: "Print", icon: Printer },
  "print-bag": { label: "Print bag label", short: "Print", icon: Printer },
  edit: { label: "Edit", short: "Edit", icon: Pencil },
};

/** A bin's label action, in the slot of "print". */
export const BIN_LABEL_ACTION = "Print bin label";

const ROW_KEYS: readonly string[] = [
  "print",
  "print-box",
  "print-set",
  "print-bag",
];

/** The row's keys among a place's action keys: its label action, then "check", then "edit". */
export function rowKeysOf(keys: readonly PlaceActionKey[]): RowKey[] {
  const label = keys.find((key) => ROW_KEYS.includes(key)) as
    | RowKey
    | undefined;
  return [...(label ? [label] : []), "check", "edit"];
}

/**
 * The classes of a row button. A class given to a `Button` never overrides one
 * the `Button` sets itself unless it carries a variant (Tailwind orders two
 * utilities of one property by its own order, not by the class string): a
 * plain `px-1.5` loses to the Button's `px-4`. So below 31rem the padding and
 * the icon-to-word gap are 6 px through container variants, and from 31rem the
 * Button's own 16 px and 8 px apply.
 */
export const ROW_BUTTON_CLASS =
  "w-full @max-[31rem]:gap-1.5 @max-[31rem]:px-1.5 @[31rem]:w-auto";

/** What a row button says: its icon (gone under 17.5rem), the short word below 31rem and the long one from it. */
export function RowLabel({
  icon,
  short,
  long,
}: {
  icon: LucideIcon;
  short: string;
  long: string;
}) {
  return (
    <>
      <Icon icon={icon} size={20} className="@max-[17.5rem]:hidden" />
      <span className="@[31rem]:hidden">{short}</span>
      <span className="@max-[31rem]:hidden">{long}</span>
    </>
  );
}

/** The row itself: put the label action, Check and Edit in it, in that order. */
export function PlaceActions({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx("@container", className)}>
      <div
        data-place-actions=""
        className="grid grid-cols-3 gap-2 @[31rem]:flex"
      >
        {children}
      </div>
    </div>
  );
}

/**
 * The Edit button, last in the row. Its visible word is short ("Edit", then
 * "Done" while the panel is open); its name says the rest ("Edit box", "Edit
 * place", "Done editing") and begins with the visible word.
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
      className={ROW_BUTTON_CLASS}
      aria-label={open ? "Done editing" : `Edit ${noun}`}
      data-place-edit=""
      {...(pressed
        ? { "aria-pressed": open }
        : { "aria-expanded": open, "aria-controls": panelId })}
      onClick={onToggle}
    >
      <Icon
        icon={PLACE_ACTIONS.edit.icon}
        size={20}
        className="@max-[17.5rem]:hidden"
      />
      {open ? "Done" : PLACE_ACTIONS.edit.label}
    </Button>
  );
}
