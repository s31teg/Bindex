"use client";

import { takeOut, undoTakeOut } from "@/app/(app)/places/actions";
import { PartPicture, PictureRoom } from "@/components/part-picture";
import { Button, Chip, Qty, StockGlyph, useToast } from "@/components/ui";
import { isDefaultMinimum } from "@/lib/stock-state";
import { ItemLabelSheet } from "./item-label-sheet";
import type { CompartmentItem } from "./model";
import { FormError, useRunner } from "./use-runner";

export type ItemLineProps = {
  item: CompartmentItem;
  /** The place the stock is in: the compartment, or the box itself. */
  locationId: string;
  /** Where it was, for the toast: "B2". */
  placeName: string;
  /**
   * Another item in the same list has a picture: an item with none keeps the
   * picture's 40 px empty, so the names of the list line up (amendment 30).
   */
  alignPictures?: boolean;
};

/**
 * The unit shown beside an item's count: none for a tool (its count is just a
 * number, as everywhere else), the item's own unit for a part, "pcs" when it has none.
 */
export function unitOf(item: {
  kind: string;
  unit: string | null;
}): string | undefined {
  return item.kind === "tool" ? undefined : item.unit || "pcs";
}

/**
 * One item in a place: name, spec, quantity with its state in words, "Open"
 * and a quick "Take out 1" that can be undone from the toast, and "Print label"
 * for the item's own label (a part or tool label, not the box's).
 */
export function ItemLine({
  item,
  locationId,
  placeName,
  alignPictures = false,
}: ItemLineProps) {
  const toast = useToast();
  const { run, pending, failure } = useRunner();

  function takeOneOut() {
    run(
      () => takeOut({ itemId: item.itemId, locationId, amount: 1 }),
      (result) => {
        toast.show({
          message: `Removed 1 from ${placeName}. ${result.quantity} left.`,
          action: {
            label: "Undo",
            onAction: () => {
              void undoTakeOut({ movementId: result.movementId }).then(
                (undone) =>
                  toast.show(
                    undone.ok
                      ? { message: `Put 1 back. ${result.quantity + 1} left.` }
                      : { kind: "error", message: undone.error.message },
                  ),
              );
            },
          },
        });
      },
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <PartPicture
          name={item.name}
          spec={item.spec}
          material={item.material}
          kind={item.kind}
          pictureChoice={item.pictureChoice}
          slot={{ width: 40, height: 40 }}
          fallback={alignPictures && <PictureRoom />}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <p className="type-body-strong m-0">{item.name}</p>
          {item.spec && <p className="type-spec m-0 text-muted">{item.spec}</p>}
        </div>
        <div className="flex flex-none flex-col items-end gap-1">
          <span className="flex items-center gap-2">
            <StockGlyph state={item.state} size={20} />
            <Qty value={item.qty} unit={unitOf(item)} />
          </span>
          {item.state === "low" && (
            <Chip
              kind="low"
              min={item.minQtyInForce ?? undefined}
              byDefault={isDefaultMinimum(item)}
            />
          )}
          {item.state === "out" && <Chip kind="out" />}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button href={item.href} block>
          Open
          <span className="sr-only">
            {" "}
            {item.name}
            {item.spec ? ` ${item.spec}` : ""}
          </span>
        </Button>
        <Button
          block
          onClick={takeOneOut}
          disabled={item.qty < 1}
          busy={pending}
          busyLabel="Taking out…"
        >
          Take out 1
        </Button>
      </div>
      <ItemLabelSheet item={item} />
      <FormError failure={failure} />
    </div>
  );
}
