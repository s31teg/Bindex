"use client";

import { Package, Trash2 } from "lucide-react";
import { BottomSheet, Button } from "@/components/ui";
import { promoteHref } from "./loose-model";
import { lineSheetDescription, MAKE_ITEM_HELP } from "./loose-words";

export type LooseLineSheetProps = {
  open: boolean;
  onClose: () => void;
  /** The line the sheet is about; kept while the sheet closes. */
  line: string;
  placeName: string;
  /** The place's short code (its id when it has none): where the item will live. */
  placeCode: string;
  /** "Remove from the list" is on its way. */
  removing: boolean;
  onRemove: () => void;
};

/**
 * M26, the sheet of one line of the list. "Make it an item" is a link to the
 * by-hand form with the name, the place and a count filled in; the line leaves
 * the list when the item is saved there. "Remove from the list" acts at once
 * and offers Undo in its toast. No footer: the sheet's Close is in its header.
 */
export function LooseLineSheet({
  open,
  onClose,
  line,
  placeName,
  placeCode,
  removing,
  onRemove,
}: LooseLineSheetProps) {
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={line}
      description={lineSheetDescription(placeName)}
    >
      <div className="flex flex-col gap-3">
        <Button
          size="lg"
          block
          icon={Package}
          href={promoteHref(placeCode, line)}
        >
          Make it an item
        </Button>
        <p className="type-small m-0 text-muted">{MAKE_ITEM_HELP}</p>
        <Button
          variant="ghost"
          size="lg"
          block
          icon={Trash2}
          busy={removing}
          busyLabel="Removing…"
          onClick={onRemove}
        >
          Remove from the list
        </Button>
      </div>
    </BottomSheet>
  );
}
