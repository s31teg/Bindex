"use client";

import { Check, Undo2 } from "lucide-react";
import { ON_OK_BUTTON, SENT_BAR } from "@/components/printing/sent-note";
import { Icon } from "@/components/ui";
import { cx } from "@/components/ui/cx";

/**
 * The green note: what a scanner sheet says when something has just succeeded ("Added 20 to Box 01 / B2.",
 * "Remembered 5012345678900 for this item.", "Removed 1. 4 left.") and its Undo. One rule for every sheet: the same
 * bar as the sent label notice (okFill, onOkFill, radius 4), the Check icon and the words say it, never the colour
 * alone. A refusal, a failure and a plain status are not this note and keep their look.
 *
 * Where a sheet's sentence sits sets its Undo's height (amendment 40): 52 px in a sheet's footer, which acts for the
 * sheet, 44 px on a line inside the sheet's content.
 */
export type DonePlace = "footer" | "line";

/** The region's classes when it holds the note. The caller adds its own margin and keeps its live-region attributes. */
export const DONE_REGION = cx(SENT_BAR, "outline-none");

const UNDO_HEIGHT: Record<DonePlace, string> = {
  footer: "h-13 gap-2",
  line: "h-11 gap-2",
};

/** The inside of the green note, to be put in the sheet's one live region. */
export function DoneNote({
  text,
  undo,
  place,
}: {
  text: string;
  /** Present for a change that can be taken back. */
  undo?: () => void;
  place: DonePlace;
}) {
  return (
    <>
      <Icon icon={Check} size={20} className="flex-none" />
      <p className="type-body-strong m-0 min-w-0 flex-1 break-words">{text}</p>
      {undo && (
        <button
          type="button"
          onClick={undo}
          className={cx(ON_OK_BUTTON, UNDO_HEIGHT[place])}
        >
          <Icon icon={Undo2} size={20} />
          Undo
        </button>
      )}
    </>
  );
}
