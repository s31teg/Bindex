"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState } from "react";
import { ActionBar } from "@/components/action-bar";
import {
  canGoBackTo,
  goBack,
  onBackNavigate,
} from "@/components/back/back-press";
import { carriedBarcodeSentence } from "@/components/intake/place-links";
import { PictureField } from "@/components/picture-choice/picture-field";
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
import type { PictureChoice } from "@/lib/picture-choice/choice";
import { encodeFormPicture } from "@/lib/picture-choice/field";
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

/** The fields the Picture field reads. */
const PICTURE_READS: ReadonlySet<string> = new Set([
  "name",
  "spec",
  "material",
]);
const readsPicture = (target: EventTarget) =>
  target instanceof HTMLInputElement && PICTURE_READS.has(target.name);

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
  /**
   * The picture stored with the item (edit); null lets Bindex decide, which is
   * also what a new item starts with. The form posts nothing for a picture the
   * owner has not touched, so what is stored stays as it is.
   */
  savedPicture?: PictureChoice | null;
  /**
   * Where Cancel goes, and where a save goes back to: the form posts it as
   * `return` (edit), and `after=back` when, once the script has run, that page
   * is the entry before this one in the tab, so the save goes back to it
   * instead of leaving this form in the history.
   */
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
 * One form to add an item and to edit one: kind, name, spec, material, the
 * picture (a part's, which Bindex draws or the owner chooses), category, minimum, notes, where it lives, the starting quantity (new items
 * only), the bag toggle with its label quantity, and the optional store link.
 */
export function ItemForm({
  action,
  defaults,
  places,
  defaultMinQty,
  mode,
  savedPicture = null,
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
  const router = useRouter();

  // Save goes back to the page Cancel names when that is the entry before this one. The value is
  // set once the script runs (and again as the form is sent), so the server markup is the same
  // and a post without a script carries none: the action then redirects, replacing this entry.
  const afterRef = useRef<HTMLInputElement>(null);
  const setAfter = () => {
    if (afterRef.current) {
      afterRef.current.value = canGoBackTo(cancelHref) ? "back" : "";
    }
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once the script has run
  useEffect(setAfter, []);
  // The action's answer "saved" goes back to that page: once per answer. A page kept hidden by the
  // router shows this form again with its answer (the browser's forward); without the ref that
  // would bounce the visitor back to the item. The same ref covers StrictMode's second run.
  const handled = useRef<ItemFormState | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the answer to a save arrives
  useEffect(() => {
    if (state.status !== "saved" || handled.current === state) return;
    handled.current = state;
    if (!goBack(cancelHref)) router.replace(cancelHref as Route);
  }, [state]);

  // The Picture field: what is typed in Name, Spec and Material, which it reads, and the owner's choice.
  const [choice, setChoice] = useState<PictureChoice | null>(savedPicture);
  const [pictureTouched, setPictureTouched] = useState(false);
  const [typed, setTyped] = useState({
    name: values.name,
    spec: values.spec,
    material: values.material,
  });
  // Changes whenever the field must read the text at once: a field left, Find, a tap, Undo.
  const [flushKey, setFlushKey] = useState(0);
  const readTyped = () => {
    const form = formRef.current;
    if (!form) return;
    const data = new FormData(form);
    const read = (name: string) => {
      const value = data.get(name);
      return typeof value === "string" ? value : "";
    };
    setTyped({
      name: read("name"),
      spec: read("spec"),
      material: read("material"),
    });
  };
  const readAtOnce = () => {
    readTyped();
    setFlushKey((k) => k + 1);
  };
  // After a refused save the fields start again from what came back.
  const answered = useRef(state);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the answer to a save arrives
  useEffect(() => {
    if (answered.current === state) return;
    answered.current = state;
    readAtOnce();
  }, [state]);

  return (
    <form
      ref={formRef}
      action={formAction}
      className="flex flex-col gap-4"
      // The server checks everything; a native "required" bubble would hide its words.
      noValidate
      // The entries may differ from when the page was drawn: decide again as the form is sent.
      onSubmit={setAfter}
      onInput={(event) => {
        if (readsPicture(event.target)) readTyped();
      }}
      onBlur={(event) => {
        // Leaving Name, Spec or Material (the Spec field has already shown its sign): the field reads it at once.
        if (readsPicture(event.target)) readAtOnce();
      }}
    >
      {values.itemId && (
        <input type="hidden" name="itemId" value={values.itemId} />
      )}
      <input type="hidden" name="kind" value={kind} />
      <input
        type="hidden"
        name="picture"
        value={pictureTouched ? encodeFormPicture(choice) : ""}
      />
      {mode === "edit" && (
        <input type="hidden" name="return" value={cancelHref} />
      )}
      {(mode === "edit" || back === "scan") && (
        <input ref={afterRef} type="hidden" name="after" defaultValue="" />
      )}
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
        {part && (
          <PictureField
            typed={typed}
            kind={kind}
            choice={choice}
            flushKey={flushKey}
            error={fieldError("picture")}
            onChoose={(next) => {
              setChoice(next);
              setPictureTouched(true);
            }}
            onUseSpec={(text) => {
              const spec = formRef.current?.elements.namedItem("spec");
              if (spec instanceof HTMLInputElement) spec.value = text;
              // The spec is the owner's now: a later Find leaves it.
              const { spec: _forgotten, ...kept } = matchFilled.current;
              matchFilled.current = kept;
              readAtOnce();
            }}
          />
        )}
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
          readAtOnce();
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
        <Button
          href={cancelHref}
          replace
          onNavigate={onBackNavigate(cancelHref)}
          variant="ghost"
          size="lg"
        >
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
