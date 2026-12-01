"use client";

import { useActionState, useRef, useState } from "react";
import { ActionBar } from "@/components/action-bar";
import { carriedBarcodeSentence } from "@/components/intake/place-links";
import { PlacePicker } from "@/components/places/place-picker";
import {
  Button,
  Card,
  QuantityStepper,
  SegmentedControl,
  SpecField,
  TextArea,
  TextField,
  Toggle,
} from "@/components/ui";
import { minimumHelp } from "@/lib/default-minimum";
import type { ItemKind } from "@/lib/domain";
import type { PlaceOption } from "@/lib/place-options";
import { formatSpec } from "@/lib/spec";
import {
  bagLabelQty,
  type FormValues,
  fillFromMatch,
  IDLE,
  type ItemFormState,
  type MatchFilled,
  matchFilledAfter,
  startQuantityFromMatch,
} from "./form-state";
import { StoreLinkCard } from "./store-link-card";

export type ItemFormProps = {
  /** Saves the form: the create or the update action. */
  action: (
    previous: ItemFormState,
    formData: FormData,
  ) => Promise<ItemFormState>;
  /** What the fields start with. */
  defaults: FormValues;
  places: PlaceOption[];
  /** The default minimum, so the Minimum field can say what empty means. */
  defaultMinQty: number | null;
  mode: "create" | "edit";
  /** Where Cancel goes. */
  cancelHref: string;
  /** The code of the place's page the form was opened from; the save comes back to it. */
  fromPlace?: string;
  /**
   * The line of a place's loose contents this item is made from: the save then
   * takes the line off that place's list, in the same transaction.
   */
  fromLoose?: { placeId: string; line: string };
  /**
   * Set when the item lives in several places: the picker is replaced by this
   * sentence, because moving stock between places is done from the item page.
   */
  placesNote?: string;
  /**
   * "scan" when the form was opened from Put away's "Add it to Bindex": the
   * save then goes back to the scanner. The packet's barcode is in the
   * `barcode` field of `defaults`, and the form says so above its fields.
   */
  back?: "scan";
};

/**
 * One form to add an item and to edit one: kind, name, spec, material,
 * category, minimum, notes, where it lives, the starting quantity (new items
 * only), the bag toggle with its label quantity, and the optional store link.
 */
export function ItemForm({
  action,
  defaults,
  places,
  defaultMinQty,
  mode,
  cancelHref,
  fromPlace,
  fromLoose,
  placesNote,
  back,
}: ItemFormProps) {
  const [state, formAction, pending] = useActionState(action, IDLE);
  const error = state.status === "error" ? state : null;
  // After a failed save the fields start with what was typed.
  const values = error?.values ?? defaults;
  const fieldError = (name: keyof FormValues) => error?.fields[name];

  const [kind, setKind] = useState<ItemKind>(
    values.kind === "tool" ? "tool" : "part",
  );
  const [bagged, setBagged] = useState(values.bagged === "on");
  // The bag quantity starts from the starting quantity until it is typed over.
  const [startQty, setStartQty] = useState(Number(values.quantity) || 0);
  // The Name and Spec the last Find wrote: a later Find may replace them, text typed over them stays.
  const matchFilled = useRef<MatchFilled>({});
  const [labelQty, setLabelQty] = useState(values.labelQty);
  const labelQtyTyped = useRef(values.labelQty.trim() !== "");
  const part = kind === "part";
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <form
      ref={formRef}
      action={formAction}
      className="flex flex-col gap-4"
      // The server checks everything; a native "required" bubble would hide its words.
      noValidate
    >
      {values.itemId && (
        <input type="hidden" name="itemId" value={values.itemId} />
      )}
      <input type="hidden" name="kind" value={kind} />
      {fromPlace && <input type="hidden" name="fromPlace" value={fromPlace} />}
      {back === "scan" && <input type="hidden" name="back" value="scan" />}
      {mode === "create" && values.barcode && (
        <>
          <input type="hidden" name="barcode" value={values.barcode} />
          <div className="flex flex-col gap-2">
            <p className="type-body m-0">
              {carriedBarcodeSentence(values.barcode)}
            </p>
            {fieldError("barcode") && (
              <p
                role="alert"
                className="type-caption m-0 flex items-center gap-1 font-semibold text-danger-text"
              >
                {fieldError("barcode")}
              </p>
            )}
          </div>
        </>
      )}
      {fromLoose && (
        <>
          <input
            type="hidden"
            name="fromLoosePlace"
            value={fromLoose.placeId}
          />
          <input type="hidden" name="fromLooseLine" value={fromLoose.line} />
        </>
      )}

      <Card eyebrow="Item">
        <SegmentedControl
          label="Kind"
          value={kind}
          onChange={(next) => setKind(next === "tool" ? "tool" : "part")}
          items={[
            { value: "part", label: "Part" },
            { value: "tool", label: "Tool" },
          ]}
        />
        <TextField
          label="Name"
          name="name"
          defaultValue={values.name}
          error={fieldError("name")}
          autoComplete="off"
          enterKeyHint="next"
          required
        />
        <SpecField
          label="Spec"
          name="spec"
          defaultValue={values.spec}
          error={fieldError("spec")}
          help="The size, written like M3×5×4 or 6×3 mm."
          onBlur={(event) => {
            // Show the multiplication sign now, so the person sees what is saved.
            event.currentTarget.value = formatSpec(event.currentTarget.value);
          }}
        />
        <TextField
          label="Material"
          name="material"
          defaultValue={values.material}
          error={fieldError("material")}
          autoComplete="off"
        />
        <TextField
          label="Category"
          name="category"
          defaultValue={values.category}
          error={fieldError("category")}
          autoComplete="off"
        />
        {part && (
          <TextField
            label="Minimum"
            name="minQty"
            inputMode="numeric"
            defaultValue={values.minQty}
            error={fieldError("minQty")}
            help={minimumHelp(
              "At or below this it shows as low and joins the reorder list.",
              defaultMinQty,
            )}
            autoComplete="off"
          />
        )}
        <TextArea
          label="Notes"
          name="notes"
          defaultValue={values.notes}
          error={fieldError("notes")}
          rows={3}
        />
      </Card>

      <Card eyebrow="Where it lives">
        {placesNote ? (
          <p className="type-body m-0 text-muted">{placesNote}</p>
        ) : (
          <PlacePicker
            name="locationId"
            label="Place"
            places={places}
            defaultValue={values.locationId}
            error={fieldError("locationId")}
          />
        )}
        {mode === "create" && (
          <div className="flex flex-col gap-2">
            <span className="type-small-strong">Starting quantity</span>
            <QuantityStepper
              label="Starting quantity"
              name="quantity"
              value={startQty}
              onChange={(next) => {
                setStartQty(next);
                if (bagged) {
                  setLabelQty((now) =>
                    bagLabelQty(now, labelQtyTyped.current, next),
                  );
                }
              }}
            />
            {fieldError("quantity") && (
              <p className="type-caption m-0 font-semibold text-danger-text">
                {fieldError("quantity")}
              </p>
            )}
          </div>
        )}
      </Card>

      {part && (
        <Card eyebrow="Label">
          <Toggle
            label="In a bag: print quantity on label"
            name="bagged"
            checked={bagged}
            onCheckedChange={(on) => {
              setBagged(on);
              if (on) {
                setLabelQty((now) =>
                  bagLabelQty(now, labelQtyTyped.current, startQty),
                );
              }
            }}
          />
          {bagged && (
            <TextField
              label="Quantity printed on the label"
              name="labelQty"
              inputMode="numeric"
              value={labelQty}
              onChange={(event) => {
                labelQtyTyped.current = true;
                setLabelQty(event.target.value);
              }}
              error={fieldError("labelQty")}
              help="A label shows a quantity only for a part kept in a bag."
              autoComplete="off"
            />
          )}
        </Card>
      )}

      <StoreLinkCard
        defaults={values}
        fieldError={fieldError}
        onMatch={({ line, packQty }) => {
          // Find fills a Name and Spec that are empty or that the last Find
          // filled; typed text stays. A pack size starts the quantity when
          // nothing was counted (the draft's Find does the same).
          const form = formRef.current;
          if (!form) return;
          const field = (name: string) => {
            const element = form.elements.namedItem(name);
            return element instanceof HTMLInputElement ? element : null;
          };
          const current = {
            name: field("name")?.value ?? "",
            spec: field("spec")?.value ?? "",
            material: field("material")?.value ?? "",
          };
          const fill = fillFromMatch(current, line, matchFilled.current);
          const name = field("name");
          const spec = field("spec");
          if (fill.name && name) name.value = fill.name;
          if (fill.spec && spec) spec.value = fill.spec;
          matchFilled.current = matchFilledAfter(
            current,
            fill,
            matchFilled.current,
          );
          const start =
            mode === "create" && part
              ? startQuantityFromMatch(startQty, packQty)
              : null;
          if (start !== null) {
            setStartQty(start);
            if (bagged) {
              setLabelQty((now) =>
                bagLabelQty(now, labelQtyTyped.current, start),
              );
            }
          }
        }}
        readHints={() => {
          // What is typed now, saved or not.
          const form = new FormData(formRef.current ?? undefined);
          const read = (name: string) => {
            const value = form.get(name);
            return typeof value === "string" ? value : "";
          };
          return { name: read("name"), spec: read("spec") };
        }}
      />

      {error?.message && (
        <p role="alert" className="type-body-strong m-0 text-danger-text">
          {error.message}
        </p>
      )}

      <ActionBar label="Save">
        <Button href={cancelHref} variant="ghost" size="lg">
          Cancel
        </Button>
        <Button
          type="submit"
          variant="primary"
          size="lg"
          busy={pending}
          busyLabel="Saving…"
        >
          Save
        </Button>
      </ActionBar>
    </form>
  );
}
