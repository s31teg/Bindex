"use client";

import { InventoryRow } from "@/components/inventory-row";
import { RowList } from "@/components/row-list";
import { BottomSheet, Button } from "@/components/ui";
import type { ScanItem } from "./types";
import { WHICH_ONE_NOTE, whichOneLine } from "./which-model";

export type WhichOneState = {
  text: string;
  /** They all carry the text; else they match it by words. */
  carried: boolean;
  items: ScanItem[];
  total: number;
};

export type WhichOneSheetProps = {
  state: WhichOneState;
  onChoose: (item: ScanItem) => void;
  /** "None of these": M32 for the same text. Only for a barcode several items carry. */
  onNone: () => void;
  onClose: () => void;
};

/**
 * M33, "Which one came in?": a barcode several items carry. The choice is not
 * remembered: a barcode on several items is a real case, and remembering a
 * favourite would be a hidden rule that makes the next scan silently wrong for
 * the other item. For words (not a barcode) the rows and Close only.
 */
export function WhichOneSheet({
  state,
  onChoose,
  onNone,
  onClose,
}: WhichOneSheetProps) {
  const line = whichOneLine({
    carried: state.carried,
    total: state.total,
    shown: state.items.length,
    text: state.text,
  });
  return (
    <BottomSheet open onClose={onClose} title="Which one came in?">
      <div className="flex flex-col gap-4">
        <p className="type-body m-0 text-muted">
          {line.before} <span className="type-code text-ink">{line.code}</span>
          {line.after}
        </p>
        <RowList label="Items">
          {state.items.map((item) => (
            <InventoryRow
              key={item.id}
              onSelect={() => onChoose(item)}
              name={item.name}
              kind={item.kind}
              spec={item.spec}
              material={item.material}
              pictureChoice={item.pictureChoice}
              location={item.location}
              quantity={item.quantity}
              min={item.min}
              minByDefault={item.minByDefault}
              state={item.state}
              photo={{ src: item.photoSrc }}
            />
          ))}
        </RowList>
        {state.carried && (
          <>
            <p className="type-small m-0 text-muted">{WHICH_ONE_NOTE}</p>
            <Button size="lg" block onClick={onNone}>
              None of these
            </Button>
          </>
        )}
      </div>
    </BottomSheet>
  );
}
