"use client";

import { useOptimistic, useState, useTransition } from "react";
import {
  adjustStockAction,
  moveStockAction,
  setCountAction,
  undoMovementAction,
} from "@/app/i/[code]/actions";
import {
  Breadcrumb,
  Button,
  Card,
  Chip,
  Qty,
  QuantityStepper,
  QuickAmounts,
  StockGlyph,
  useToast,
} from "@/components/ui";
import type { ItemKind } from "@/lib/domain";
import type { PlaceOption } from "@/lib/place-options";
import { stockState } from "@/lib/stock-state";
import { makeKey } from "./make-key";
import { MoveSheet } from "./move-sheet";
import {
  applyChange,
  changeMessage,
  countMessage,
  type PlaceStock,
  quickAmounts,
  type StockChange,
  totalQuantity,
} from "./stock-model";

export type ItemStockProps = {
  itemId: string;
  kind: ItemKind;
  unit: string;
  /** The minimum in force: the item's own, or for a part with none the default minimum. */
  minQtyInForce: number | null;
  /** The minimum in force is the default minimum: the low chip says "default" in place of "min". */
  minByDefault: boolean;
  /** The supplier's pack size, for the "+ pack" quick amount. */
  packQty: number | null;
  places: PlaceStock[];
  /** Everywhere it could be moved to. */
  destinations: PlaceOption[];
  /** The item's edit page, where its place is chosen. */
  editHref: string;
  /** "page" draws label cards; "panel" sits inside the desktop detail panel. */
  variant?: "page" | "panel";
  /** Shown between the quantity and the location: the reorder block of a low or out item. */
  children?: React.ReactNode;
};

/**
 * The quantity block and the place rows of an item. Every change updates the
 * number at once (useOptimistic), is sent to the server, and then shows a
 * toast with Undo. An overdraw changes nothing and shows the server's message.
 */
export function ItemStock({
  itemId,
  kind,
  unit,
  minQtyInForce,
  minByDefault,
  packQty,
  places,
  destinations,
  editHref,
  variant = "page",
  children,
}: ItemStockProps) {
  const toast = useToast();
  const [, startTransition] = useTransition();
  const [shown, addChange] = useOptimistic(places, applyChange);
  /** The place whose Move sheet is open. */
  const [moving, setMoving] = useState<string | null>(null);

  const total = totalQuantity(shown);
  const state = stockState(total, minQtyInForce);
  const several = shown.length > 1;
  const amounts = quickAmounts(kind, packQty);
  const unitLabel = kind === "part" ? unit : undefined;

  const failed = (message: string): void => {
    toast.show({ message, kind: "error" });
  };

  function undo(movementId: number, reverse: StockChange[]) {
    startTransition(async () => {
      for (const change of reverse) addChange(change);
      const result = await undoMovementAction({ movementId });
      if (!result.ok) return failed(result.error.message);
      toast.show({
        message:
          result.data.total === null
            ? "Undone."
            : `Undone. ${result.data.total} in stock.`,
      });
    });
  }

  function adjust(place: PlaceStock, delta: number) {
    startTransition(async () => {
      addChange({ locationId: place.locationId, delta });
      const result = await adjustStockAction({
        itemId,
        locationId: place.locationId,
        delta,
        key: makeKey(),
      });
      // The service names the whole path; the screen says "Box 01 / B2".
      if (!result.ok) {
        return failed(result.error.message.replace(place.path, place.label));
      }
      const { movementId, quantity, total: left } = result.data;
      toast.show({
        message: changeMessage({
          delta,
          remaining: several ? quantity : left,
          place: several ? place.label : null,
        }),
        action: {
          label: "Undo",
          onAction: () =>
            undo(movementId, [{ locationId: place.locationId, delta: -delta }]),
        },
      });
    });
  }

  function setExact(place: PlaceStock, count: number) {
    startTransition(async () => {
      addChange({ locationId: place.locationId, set: count });
      const result = await setCountAction({
        itemId,
        locationId: place.locationId,
        quantity: count,
        key: makeKey(),
      });
      if (!result.ok) return failed(result.error.message);
      const { movementId, quantity, difference } = result.data;
      toast.show({
        message: countMessage({
          quantity,
          difference,
          place: several ? place.label : null,
        }),
        action:
          movementId === null
            ? undefined
            : {
                label: "Undo",
                onAction: () =>
                  undo(movementId, [
                    { locationId: place.locationId, delta: -difference },
                  ]),
              },
      });
    });
  }

  function move(from: PlaceStock, to: string, quantity: number) {
    const target = destinations.find((p) => p.id === to);
    startTransition(async () => {
      if (from.quantity > 0) {
        addChange({ locationId: from.locationId, delta: -quantity });
        addChange({ locationId: to, delta: quantity });
      }
      const result = await moveStockAction({
        itemId,
        fromLocationId: from.locationId,
        toLocationId: to,
        quantity,
        key: makeKey(),
      });
      if (!result.ok) return failed(result.error.message);
      const { movementId, moved } = result.data;
      const where = target?.path ?? "the new place";
      toast.show({
        message:
          movementId === null
            ? `Moved to ${where}.`
            : `Moved ${moved} to ${where}.`,
        action:
          movementId === null
            ? undefined
            : {
                label: "Undo",
                onAction: () =>
                  undo(movementId, [
                    { locationId: from.locationId, delta: moved },
                    { locationId: to, delta: -moved },
                  ]),
              },
      });
    });
  }

  const only = shown.length === 1 ? shown[0] : undefined;

  return (
    <>
      <Block variant={variant} eyebrow="Quantity">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <StockGlyph state={state} size={24} />
          <span aria-live="polite" aria-atomic="true">
            <Qty value={total} unit={unitLabel} size="xl" />
          </span>
          {state === "low" && (
            <Chip
              kind="low"
              min={minQtyInForce ?? undefined}
              byDefault={minByDefault}
            />
          )}
          {state === "out" && <Chip kind="out" />}
        </div>
        {shown.length === 0 && (
          <div className="flex flex-col gap-3">
            <p className="type-body text-muted">
              It has no place yet. Choose where it lives to start counting.
            </p>
            <Button href={editHref} variant="secondary" block>
              Choose a place
            </Button>
          </div>
        )}
        {only && (
          <PlaceControls
            place={only}
            amounts={amounts}
            quantityLabel="Count"
            onAdjust={adjust}
            onSet={setExact}
          />
        )}
        {several && (
          <p className="type-small text-muted">
            In {shown.length} places. Each change applies to the place you pick
            below.
          </p>
        )}
      </Block>

      {children}

      {only && (
        <LocationRow
          place={only}
          variant={variant}
          onMove={() => setMoving(only.locationId)}
        />
      )}
      {several &&
        shown.map((place) => (
          <Block key={place.locationId} variant={variant}>
            {/* The same rule as the single-place row: space decides. The path
                and the quantity share a line when the whole path fits beside
                it; otherwise the path takes a line of its own and the quantity
                drops below it. The quantity keeps the right end of the card
                (ml-auto) so it is in the same place at every width, where
                Move, a button, goes to the left. */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Breadcrumb
                items={place.crumbs}
                label={`Location of ${place.label}`}
                className="min-w-0 max-w-full"
              />
              <Qty
                value={place.quantity}
                size="md"
                className="ml-auto flex-none"
              />
            </div>
            <PlaceControls
              place={place}
              amounts={amounts}
              quantityLabel={`Count in ${place.label}`}
              onAdjust={adjust}
              onSet={setExact}
            />
            <Button
              variant="secondary"
              block
              onClick={() => setMoving(place.locationId)}
              aria-label={`Move from ${place.label}`}
            >
              Move
            </Button>
          </Block>
        ))}

      {shown.map((place) => (
        <MoveSheet
          key={place.locationId}
          open={moving === place.locationId}
          place={place}
          destinations={destinations}
          unit={unit}
          onClose={() => setMoving(null)}
          onMove={(to, quantity) => move(place, to, quantity)}
        />
      ))}
    </>
  );
}

/** A label card on the page, a plain stack inside the desktop detail panel. */
function Block({
  variant,
  eyebrow,
  children,
}: {
  variant: "page" | "panel";
  eyebrow?: string;
  children: React.ReactNode;
}) {
  if (variant === "panel") {
    return <div className="flex flex-col gap-3">{children}</div>;
  }
  return <Card eyebrow={eyebrow}>{children}</Card>;
}

function LocationRow({
  place,
  variant,
  onMove,
}: {
  place: PlaceStock;
  variant: "page" | "panel";
  onMove: () => void;
}) {
  return (
    <Block variant={variant} eyebrow="Location">
      {/*
        Space decides, not a width: the path is as wide as its content (at most
        the card's width), so when it fits beside Move they share the line, and
        when it does not it takes a line of its own and Move wraps below it, at
        the left. The path wraps inside itself only when it is wider than the
        card.
      */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <Breadcrumb items={place.crumbs} className="min-w-0 max-w-full" />
        <Button variant="secondary" onClick={onMove}>
          Move
        </Button>
      </div>
    </Block>
  );
}

/** Quick amounts, and a stepper with "Set count" for an exact number, for one place. */
function PlaceControls({
  place,
  amounts,
  quantityLabel,
  onAdjust,
  onSet,
}: {
  place: PlaceStock;
  amounts: number[];
  quantityLabel: string;
  onAdjust: (place: PlaceStock, delta: number) => void;
  onSet: (place: PlaceStock, count: number) => void;
}) {
  // What the stepper shows while it is being edited; null follows the quantity.
  const [draft, setDraft] = useState<number | null>(null);
  const value = draft ?? place.quantity;
  const changed = draft !== null && draft !== place.quantity;
  return (
    <div className="flex flex-col gap-3">
      <QuickAmounts
        amounts={amounts}
        current={place.quantity}
        label={`Quick amounts for ${place.label}`}
        onSelect={(amount) => {
          setDraft(null);
          onAdjust(place, amount);
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-44 flex-1">
          <QuantityStepper
            label={quantityLabel}
            stepLabels={{ down: "Count one less", up: "Count one more" }}
            value={value}
            onChange={setDraft}
          />
        </div>
        <Button
          variant="secondary"
          size="lg"
          className="grow min-[380px]:grow-0"
          disabled={!changed}
          onClick={() => {
            if (draft === null) return;
            setDraft(null);
            onSet(place, draft);
          }}
        >
          Set count
        </Button>
      </div>
    </div>
  );
}
