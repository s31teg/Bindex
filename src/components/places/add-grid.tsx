"use client";

import { LayoutGrid } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { addBinGrid, removeBinGrid } from "@/app/(app)/places/bin-actions";
import {
  BottomSheet,
  Button,
  Checkbox,
  SegmentedControl,
  TextField,
  useToast,
} from "@/components/ui";
import { gridSizeSpaced } from "@/lib/bin-grid";
import { useSheetOpen } from "./add-here";
import { ADD_HERE } from "./add-here-model";
import { type GridInput, gridCaption, planGrid } from "./bin-model";
import { binRefusal } from "./bin-refusals";
import { focusActionAfterRemoval } from "./focus-action";
import { BinGridPreview } from "./grid-preview";
import { FormError, useRunner } from "./use-runner";

/**
 * "Add a grid": a button that opens the sheet "Add a grid to Drawer 2" (design
 * 4.2, frames B2 and U1). Bins sit on a grid of 42 mm units; the grid is typed
 * as units (whole or half, such as 9.5) or as the inside size in millimetres,
 * with the spare stated and a spare of 21 mm or more offered as half a unit. The
 * toast has Undo, which takes the grid off again while no bin is on it.
 */
export function AddGridButton({
  placeId,
  placeName,
  className,
  sheet,
}: {
  placeId: string;
  placeName: string;
  className?: string;
  /**
   * `"add-grid"` on a page whose "Add here" opens this sheet (design-spec
   * amendment 50): the open state is the page's and no button is drawn. Without
   * it the component is its own button, as before.
   */
  sheet?: "add-grid";
}) {
  const { open, setOpen, lifted } = useSheetOpen(sheet);
  const [mode, setMode] = useState<"units" | "inside">("units");
  const [across, setAcross] = useState("");
  const [deep, setDeep] = useState("");
  const [width, setWidth] = useState("");
  const [depth, setDepth] = useState("");
  const [halfAcross, setHalfAcross] = useState(false);
  const [halfDeep, setHalfDeep] = useState(false);
  const [tried, setTried] = useState(false);
  const formId = useId();
  const toast = useToast();
  const { run, pending, failure, clear } = useRunner();

  const input: GridInput =
    mode === "units"
      ? { mode, across, deep }
      : { mode, width, depth, halfAcross, halfDeep };
  const plan = useMemo(() => planGrid(input), [input]);
  const made =
    plan.across !== null && plan.deep !== null
      ? { across: plan.across, deep: plan.deep }
      : null;

  function close() {
    setOpen(false);
    setTried(false);
    clear();
  }

  function submit() {
    setTried(true);
    if (!made) return;
    run(
      () => addBinGrid({ placeId, across: made.across, deep: made.deep }),
      () => {
        setOpen(false);
        setTried(false);
        // The page becomes a drawer with a grid: if the "Add here" that opened this is gone, focus goes to the one that is visible.
        focusActionAfterRemoval(lifted?.opener ?? null, ADD_HERE);
        toast.show({
          message: `Added a ${gridSizeSpaced(made.deep * 2, made.across * 2)} grid to ${placeName}.`,
          action: {
            label: "Undo",
            onAction: () => {
              void removeBinGrid({ placeId }).then((result) =>
                toast.show(
                  result.ok
                    ? { message: "Undone." }
                    : { kind: "error", message: result.error.message },
                ),
              );
            },
          },
        });
      },
    );
  }

  return (
    <>
      {sheet === undefined && (
        <Button
          icon={LayoutGrid}
          className={className}
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
        >
          Add a grid
        </Button>
      )}
      <BottomSheet
        open={open}
        onClose={close}
        title={`Add a grid to ${placeName}`}
        description="For a Gridfinity baseplate: bins sit on a grid of 42 mm units. Add the grid first, then the bins on it."
        footer={
          <>
            <Button size="lg" onClick={close}>
              Cancel
            </Button>
            <Button
              size="lg"
              variant="primary"
              type="submit"
              form={formId}
              busy={pending}
              busyLabel="Adding…"
            >
              Add grid
            </Button>
          </>
        }
      >
        {open && (
          <form
            id={formId}
            className="flex flex-col gap-4"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <SegmentedControl
              label="How to enter the size"
              value={mode}
              onChange={(value) => {
                setMode(value as "units" | "inside");
                setTried(false);
              }}
              items={[
                { value: "units", label: "Units" },
                { value: "inside", label: "Inside size" },
              ]}
            />
            {mode === "units" ? (
              <div className="grid grid-cols-2 gap-3">
                <TextField
                  label="Units across"
                  inputMode="decimal"
                  value={across}
                  onChange={(event) => setAcross(event.target.value)}
                  help="Left to right as you face it. 1 to 24; a half unit as .5, such as 9.5."
                  error={tried ? plan.errors.across : undefined}
                />
                <TextField
                  label="Units front to back"
                  inputMode="decimal"
                  value={deep}
                  onChange={(event) => setDeep(event.target.value)}
                  help="1 to 12; a half unit as .5."
                  error={tried ? plan.errors.deep : undefined}
                />
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <TextField
                    label="Width inside (mm)"
                    inputMode="numeric"
                    mono
                    value={width}
                    onChange={(event) => setWidth(event.target.value)}
                    help="Left to right as you face it."
                    error={tried ? plan.errors.across : undefined}
                  />
                  <TextField
                    label="Depth inside (mm)"
                    inputMode="numeric"
                    mono
                    value={depth}
                    onChange={(event) => setDepth(event.target.value)}
                    help="Front to back."
                    error={tried ? plan.errors.deep : undefined}
                  />
                </div>
                {plan.line && (
                  <p className="type-body m-0" aria-live="polite">
                    <strong>{plan.line.lead}</strong> {plan.line.rest}
                    {plan.tight && " Tight: check the plate fits."}
                  </p>
                )}
                {plan.offers.length > 0 && (
                  <div className="flex flex-col gap-1">
                    {plan.offers.map((offer) => (
                      <Checkbox
                        key={offer.axis}
                        checked={
                          offer.axis === "across" ? halfAcross : halfDeep
                        }
                        onChange={(event) =>
                          offer.axis === "across"
                            ? setHalfAcross(event.target.checked)
                            : setHalfDeep(event.target.checked)
                        }
                      >
                        {offer.text}
                      </Checkbox>
                    ))}
                    <p className="type-caption m-0 text-muted">
                      Only if you have a half strip of baseplate for it.
                    </p>
                  </div>
                )}
              </>
            )}
            {made && (
              <BinGridPreview
                across={made.across}
                deep={made.deep}
                caption={gridCaption(made.across, made.deep)}
              />
            )}
            <FormError
              failure={failure}
              message={failure ? binRefusal(failure).text : undefined}
            />
          </form>
        )}
      </BottomSheet>
    </>
  );
}
