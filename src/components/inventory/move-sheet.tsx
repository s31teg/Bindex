"use client";

import { useId, useState } from "react";
import { PlacePicker } from "@/components/places/place-picker";
import { BottomSheet, Button, QuantityStepper } from "@/components/ui";
import { isMapSpace, type PlaceOption } from "@/lib/place-options";
import type { PlaceStock } from "./stock-model";

export type MoveSheetProps = {
  open: boolean;
  /** Where it moves from. */
  place: PlaceStock;
  /** Every place it could move to. */
  destinations: readonly PlaceOption[];
  unit: string;
  onClose: () => void;
  /** Called with the chosen place and how many to move. */
  onMove: (toLocationId: string, quantity: number) => void;
};

/** The primary of the sheet: "Move", or "Move to Bin 4" when the destination is a bin chosen on a drawer's map. */
export function moveLabel(destination: PlaceOption | undefined): string {
  return destination && destination.kind === "box" && isMapSpace(destination)
    ? `Move to ${destination.name}`
    : "Move";
}

/**
 * "Move": choose a destination and how many. A place that holds none has
 * nothing to count, so only the destination is asked for and the item's home
 * moves.
 */
export function MoveSheet(props: MoveSheetProps) {
  // A new key after each close gives the next opening a fresh form.
  const [round, setRound] = useState(0);
  return (
    <MoveForm
      key={round}
      {...props}
      onClose={() => {
        props.onClose();
        setRound((n) => n + 1);
      }}
    />
  );
}

function MoveForm({
  open,
  place,
  destinations,
  unit,
  onClose,
  onMove,
}: MoveSheetProps) {
  const formId = useId();
  const [quantity, setQuantity] = useState(place.quantity);
  const [errors, setErrors] = useState<{ place?: string; quantity?: string }>(
    {},
  );
  const empty = place.quantity === 0;
  const [chosenId, setChosenId] = useState("");
  const primary = moveLabel(destinations.find((o) => o.id === chosenId));

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const to = String(
      new FormData(event.currentTarget).get("toLocationId") ?? "",
    );
    const next = {
      place: !to
        ? "Choose where it goes."
        : to === place.locationId
          ? "Choose a different place from this one."
          : undefined,
      quantity:
        empty || quantity >= 1 ? undefined : "Enter how many to move, like 5.",
    };
    setErrors(next);
    if (next.place || next.quantity) return;
    onMove(to, quantity);
    onClose();
  }

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Move"
      description={
        empty
          ? `None in ${place.label}. This moves where it lives.`
          : `From ${place.label}, where ${place.quantity} ${unit} ${place.quantity === 1 ? "is" : "are"}.`
      }
      footer={
        <>
          <Button variant="ghost" size="lg" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary" size="lg">
            {primary}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={submit}
        className="flex flex-col gap-4"
        noValidate
      >
        <PlacePicker
          name="toLocationId"
          label="Move to"
          places={destinations}
          error={errors.place}
          onChange={setChosenId}
          required
        />
        {!empty && (
          <div className="flex flex-col gap-2">
            <span className="type-small-strong">How many</span>
            <QuantityStepper
              label="How many to move"
              value={quantity}
              onChange={setQuantity}
              max={place.quantity}
            />
            {errors.quantity && (
              <p className="type-caption font-semibold text-danger-text">
                {errors.quantity}
              </p>
            )}
          </div>
        )}
      </form>
    </BottomSheet>
  );
}
