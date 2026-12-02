"use client";

import { ShoppingBag } from "lucide-react";
import { useId, useRef, useState } from "react";
import {
  addBagsAction,
  undoAddBagsAction,
} from "@/app/(app)/places/bags-actions";
import {
  BottomSheet,
  Button,
  QuantityStepper,
  TextField,
  useToast,
} from "@/components/ui";
import { ADD_BAGS_MAX, DESCRIPTION_MAX } from "@/lib/bags";
import {
  addBagsButtonLabel,
  bagFieldLabels,
  clampBagCount,
  descriptionsToSend,
  enterGoesTo,
  fieldName,
  withDescription,
} from "./add-bags-model";
import { useSheetOpen } from "./add-here";
import { ADD_HERE } from "./add-here-model";
import { cutHint, DEFAULT_DESCRIPTION_CHARS } from "./description";
import { focusActionAfterRemoval } from "./focus-action";
import { FormError, useRunner } from "./use-runner";

/**
 * The fields of "Add bags": one description per bag, each labelled with the
 * name it will get. Drawn from plain props so it renders without a server.
 * A field's cut hint is a polite live region that is always there: it says
 * what the 35 × 15 mm label will print only while the text is too long.
 */
export function AddBagsFields({
  nextNumber,
  count,
  typed,
  chars = DEFAULT_DESCRIPTION_CHARS,
  errors = {},
  onType,
}: {
  nextNumber: number;
  count: number;
  typed: readonly string[];
  /** How many characters fit on the label's description line. */
  chars?: number;
  /** A message per field index. */
  errors?: Record<number, string>;
  onType: (index: number, text: string) => void;
}) {
  const labels = bagFieldLabels(nextNumber, count);
  return (
    <>
      {labels.map((label, index) => {
        const hint = cutHint(typed[index] ?? "", chars);
        return (
          <div key={label} className="flex flex-col">
            <TextField
              label={label}
              name={fieldName(index)}
              placeholder="What is in it, like USB cables"
              maxLength={DESCRIPTION_MAX}
              autoComplete="off"
              enterKeyHint={index === labels.length - 1 ? "done" : "next"}
              value={typed[index] ?? ""}
              onChange={(event) => onType(index, event.target.value)}
              onKeyDown={(event) => {
                const goes = enterGoesTo(
                  event.key,
                  event.nativeEvent.isComposing,
                  index,
                  labels.length,
                );
                if (!goes) return;
                // Not the last field: Enter is "next", it never sends the sheet.
                event.preventDefault();
                const form = event.currentTarget.form;
                const next = form?.elements.namedItem(goes.next);
                if (next instanceof HTMLElement) next.focus();
              }}
              error={errors[index]}
            />
            <p
              aria-live="polite"
              data-cut-hint=""
              className={`type-caption m-0 text-muted ${hint ? "mt-2" : ""}`}
            >
              {hint}
            </p>
          </div>
        );
      })}
    </>
  );
}

/**
 * "Add bags" (secondary, shopping-bag icon) on a storage box, and the sheet it
 * opens (M28): how many bags, one description per bag, and the primary "Add 3
 * bags". After it the sheet closes and the toast names what the server made,
 * with Undo (refused once a bag has been used).
 */
export function AddBagsButton({
  box,
  nextNumber,
  descriptionChars = DEFAULT_DESCRIPTION_CHARS,
  variant = "secondary",
  label = "Add bags",
  className,
  sheet,
}: {
  box: { id: string; name: string };
  /** One more than the highest "Bag n" in the box, archived bags included, as the server read it. */
  nextNumber: number;
  descriptionChars?: number;
  variant?: "primary" | "secondary";
  label?: string;
  className?: string;
  /**
   * `"add-bags"` on a page whose "Add here" opens this sheet (design-spec
   * amendment 50): the open state is the page's and no button is drawn. Without
   * it the component is its own button, as in the empty state "No bags yet".
   */
  sheet?: "add-bags";
}) {
  const { open, setOpen } = useSheetOpen(sheet);
  const formId = useId();
  const toast = useToast();
  const { run, pending, failure, clear } = useRunner();
  const opener = useRef<HTMLElement | null>(null);
  const [count, setCount] = useState(1);
  // What was typed in every field, shown or not: only the fields shown are sent.
  const [typed, setTyped] = useState<string[]>([]);
  // A sheet opened from Add here starts as the button's press does: one bag, nothing typed.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setCount(1);
      setTyped([]);
    }
  }

  function close() {
    setOpen(false);
    clear();
  }

  // A description's error sits under its field; any other refusal is the sheet's.
  const fieldErrors: Record<number, string> = {};
  let sheetFailure = failure;
  if (failure) {
    for (const [path, message] of Object.entries(failure.fields)) {
      const index = /^descriptions\.(\d+)$/.exec(path)?.[1];
      if (index !== undefined) fieldErrors[Number(index)] = message;
    }
    const field = failure.details?.field;
    const served =
      typeof field === "string"
        ? /^bags\.(\d+)\.description$/.exec(field)?.[1]
        : undefined;
    if (served !== undefined) fieldErrors[Number(served)] = failure.message;
    if (Object.keys(fieldErrors).length > 0) sheetFailure = null;
  }

  return (
    // The empty state centres its text and a dialog inside it would inherit that: the sheet reads left to right.
    <div className="contents text-left">
      {sheet === undefined && (
        <Button
          variant={variant}
          icon={ShoppingBag}
          className={className}
          aria-haspopup="dialog"
          onClick={(event) => {
            opener.current = event.currentTarget;
            setOpen(true);
          }}
        >
          {label}
        </Button>
      )}
      <BottomSheet
        open={open}
        onClose={close}
        title={`Add bags to ${box.name}`}
        stickyFooter
        description="Each bag gets the next number and a label of its own. Type what is in each, or leave it for later."
        footer={
          <>
            <Button size="lg" onClick={close}>
              Cancel
            </Button>
            <Button
              type="submit"
              form={formId}
              variant="primary"
              size="lg"
              busy={pending}
              busyLabel="Adding…"
            >
              {addBagsButtonLabel(count)}
            </Button>
          </>
        }
      >
        {open && (
          <form
            id={formId}
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              run(
                () =>
                  addBagsAction({
                    boxId: box.id,
                    descriptions: descriptionsToSend(typed, count),
                  }),
                (added) => {
                  setOpen(false);
                  // From the empty state the button goes with the refresh.
                  focusActionAfterRemoval(opener.current, ADD_HERE);
                  toast.show({
                    message: added.words,
                    action: {
                      label: "Undo",
                      onAction: () => {
                        void undoAddBagsAction({
                          boxId: box.id,
                          bagIds: added.undo.bagIds,
                        })
                          .then((result) =>
                            toast.show(
                              result.ok
                                ? { message: "Undone." }
                                : {
                                    message: result.error.message,
                                    kind: "error",
                                  },
                            ),
                          )
                          .catch(() =>
                            toast.show({
                              message:
                                "Could not reach the server. Check the connection and try again.",
                              kind: "error",
                            }),
                          );
                      },
                    },
                  });
                },
              );
            }}
          >
            <div className="flex flex-col gap-2">
              <span aria-hidden="true" className="type-small-strong">
                How many bags
              </span>
              <QuantityStepper
                label="How many bags"
                stepLabels={{ down: "One bag fewer", up: "One bag more" }}
                value={count}
                max={ADD_BAGS_MAX}
                onChange={(next) => setCount(clampBagCount(next))}
              />
            </div>
            <AddBagsFields
              nextNumber={nextNumber}
              count={count}
              typed={typed}
              chars={descriptionChars}
              errors={fieldErrors}
              onType={(index, text) =>
                setTyped((before) => withDescription(before, index, text))
              }
            />
            <FormError failure={sheetFailure} />
          </form>
        )}
      </BottomSheet>
    </div>
  );
}
