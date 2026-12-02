"use client";

import { ChevronLeft } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { DrawingPicture } from "@/components/part-picture";
import { RowList, RowMarker } from "@/components/row-list";
import {
  BottomSheet,
  Button,
  SegmentedControl,
  Select,
  TextField,
} from "@/components/ui";
import { cx } from "@/components/ui/cx";
import type { PartInput, PictureType } from "@/lib/part-picture";
import type { PictureChoice } from "@/lib/picture-choice/choice";
import { PICTURE_FIELD_DELAY_MS } from "@/lib/picture-choice/field";
import {
  type MarkedRow,
  markedRow,
  readSheet,
  type SheetField,
  type SheetFieldModel,
  type SheetReading,
  type SheetValues,
  sheetFields,
  sheetGuide,
  startingValues,
} from "@/lib/picture-choice/sheet";
import {
  ALL_PICTURES,
  describeDrawing,
  NEAREST_TO_NAME,
  PREVIEW_INVALID,
  previewLine,
  SAMPLE_DRAWINGS,
  SHEET_STEP_TWO_DESCRIPTION,
  SHEET_TITLE,
  SHOWN_NOW,
  sheetDescription,
  TYPE_FIELDS,
  TYPE_GROUPS,
  TYPE_NAMES,
  USE_THIS_PICTURE,
  unitsTogether,
} from "@/lib/picture-choice/words";
import { useSettled } from "./use-settled";

/**
 * Choose picture (design-spec amendment 48, M37 and D12): a sheet in two steps.
 * Step 1 lists the fourteen pictures under the app's category names, the one
 * shown now or the nearest to the name marked. Step 2 gives the sizes and the
 * finish of the picture pressed, with a preview, and "Use this picture" hands
 * the drawing back. Nothing is saved here: the form's Save saves it.
 *
 * `ChooseList` and `ChooseSizes` draw the two steps from what they are given.
 */

// --- Step 1: the list -----------------------------------------------------------

/** What a row is called by a screen reader: its name and what it takes, and the mark. */
export function rowName(type: PictureType, mark: MarkedRow | null): string {
  const base = `${TYPE_NAMES[type]}, ${TYPE_FIELDS[type]}`;
  if (mark?.type !== type) return base;
  return `${base}, ${mark.why === "shown" ? SHOWN_NOW : NEAREST_TO_NAME}`;
}

export function ChooseList({
  marked,
  onPick,
}: {
  marked: MarkedRow | null;
  onPick?: (type: PictureType) => void;
}) {
  const markedButton = useRef<HTMLButtonElement>(null);
  // The marked row comes into view once the dialog is open (a child's effect
  // runs before the dialog's own, so wait for the tick after).
  useEffect(() => {
    const timer = setTimeout(
      () => markedButton.current?.scrollIntoView({ block: "nearest" }),
      0,
    );
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="flex flex-col gap-4">
      {TYPE_GROUPS.map((group) => (
        <section key={group.kind} className="flex flex-col gap-2">
          <h3 className="type-caps-label m-0 text-muted">{group.heading}</h3>
          <RowList>
            {group.types.map((type) => {
              const mark = marked?.type === type ? marked : null;
              return (
                <li key={type} className="m-0 flex">
                  <button
                    ref={mark ? markedButton : undefined}
                    type="button"
                    aria-label={rowName(type, marked)}
                    aria-current={mark ? "true" : undefined}
                    data-picture-row={type}
                    onClick={() => onPick?.(type)}
                    className={cx(
                      "relative box-border flex min-h-14 min-w-0 flex-1 items-center gap-3 border-0 px-4 py-2 text-left text-ink focus-visible:outline-offset-[-2px] active:bg-surface-2",
                      mark ? "bg-accent-quiet" : "bg-surface",
                    )}
                  >
                    {mark && <RowMarker />}
                    <span className="size-10 flex-none">
                      <DrawingPicture
                        drawing={SAMPLE_DRAWINGS[type]}
                        slot={{ width: 40, height: 40 }}
                      />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="type-body-strong">
                        {TYPE_NAMES[type]}
                      </span>
                      <span className="type-caption text-muted">
                        {TYPE_FIELDS[type]}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </RowList>
        </section>
      ))}
    </div>
  );
}

// --- Step 2: one picture's sizes ----------------------------------------------------

export type ChooseSizesProps = {
  type: PictureType;
  /** What the controls hold, as typed. */
  values: SheetValues;
  /** The sizes read from what the controls held a moment ago: the preview and the errors follow it. */
  reading: SheetReading;
  onBack?: () => void;
  onChange?: (field: SheetField, value: string) => void;
  /** A control was left. */
  onLeave?: () => void;
  /** Enter in a number field. */
  onUse?: () => void;
};

export function ChooseSizes({
  type,
  values,
  reading,
  onBack,
  onChange,
  onLeave,
  onUse,
}: ChooseSizesProps) {
  const fields = sheetFields(type, values);
  const errors = reading.ok ? {} : reading.errors;
  return (
    <div className="flex flex-col gap-4">
      <Button
        variant="ghost"
        size="md"
        icon={ChevronLeft}
        onClick={onBack}
        className="self-start"
      >
        {ALL_PICTURES}
      </Button>
      <div className="flex flex-col items-center gap-2">
        <div className="size-30 flex-none" data-picture-preview="">
          {reading.ok && (
            <DrawingPicture
              key={JSON.stringify(reading.drawing)}
              drawing={reading.drawing}
              slot={{ width: 120, height: 120 }}
              loading="eager"
            />
          )}
        </div>
        <p
          aria-live="polite"
          data-picture-preview-line=""
          className={cx(
            "type-small m-0 text-center",
            reading.ok ? "text-ink" : "text-muted",
          )}
        >
          {reading.ok
            ? unitsTogether(previewLine(describeDrawing(reading.drawing)))
            : PREVIEW_INVALID}
        </p>
      </div>
      {fields.map((model) => (
        <SizeControl
          key={model.field}
          model={model}
          value={values[model.field] ?? ""}
          error={errors[model.field]}
          onChange={(value) => onChange?.(model.field, value)}
          onLeave={onLeave}
          onUse={onUse}
        />
      ))}
    </div>
  );
}

function SizeControl({
  model,
  value,
  error,
  onChange,
  onLeave,
  onUse,
}: {
  model: SheetFieldModel;
  value: string;
  error?: string;
  onChange: (value: string) => void;
  onLeave?: () => void;
  onUse?: () => void;
}) {
  const help = model.help ? unitsTogether(model.help) : undefined;
  switch (model.control) {
    case "list":
      return (
        <Select
          label={model.label}
          value={value}
          help={help}
          error={error}
          data-sheet-field={model.field}
          onChange={(event) => onChange(event.target.value)}
        >
          {model.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      );
    case "number":
      return (
        <TextField
          label={model.label}
          value={value}
          help={help}
          error={error}
          inputMode="decimal"
          autoComplete="off"
          enterKeyHint="done"
          data-sheet-field={model.field}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onLeave}
          onKeyDown={(event) => {
            // Enter uses the picture; it never submits the form the sheet stands in.
            if (event.key !== "Enter") return;
            event.preventDefault();
            onUse?.();
          }}
        />
      );
    case "segmented":
      return (
        <div className="flex flex-col gap-2">
          <span className="type-small-strong text-ink">{model.label}</span>
          <SegmentedControl
            label={model.label}
            value={value}
            items={model.options}
            onChange={onChange}
          />
          {error && (
            <p className="type-caption m-0 font-semibold text-danger-text">
              {error}
            </p>
          )}
        </div>
      );
    case "fixed":
      return (
        <p className="type-caption m-0 text-muted" data-sheet-field="finish">
          {help}
        </p>
      );
  }
}

// --- The sheet ---------------------------------------------------------------------------

export type ChoosePictureSheetProps = {
  open: boolean;
  onClose: () => void;
  /** What the form holds now, as typed. */
  typed: PartInput;
  /** The picture the form carries now: null lets Bindex decide. */
  choice: PictureChoice | null;
  /** "Use this picture". Nothing is saved here. */
  onChoose: (choice: PictureChoice) => void;
};

export function ChoosePictureSheet({
  open,
  onClose,
  typed,
  choice,
  onChoose,
}: ChoosePictureSheetProps) {
  // Step 1 while `type` is null; step 2 for the picture pressed.
  const [type, setType] = useState<PictureType | null>(null);
  const [values, setValues] = useState<SheetValues>({});
  const [flush, setFlush] = useState(0);
  // The preview and the errors follow typed numbers 0.6 s after the typing stops, or when a control is left.
  const settled = useSettled(values, PICTURE_FIELD_DELAY_MS, flush, false);
  const body = useRef<HTMLDivElement>(null);

  const marked = open ? markedRow(typed, choice) : null;
  const close = () => {
    setType(null);
    onClose();
  };
  const pick = (next: PictureType) => {
    setValues(
      startingValues(next, {
        drawing: sheetGuide(typed, choice),
        spec: typed.spec ?? "",
        name: typed.name ?? "",
        material: typed.material ?? "",
      }),
    );
    setFlush((n) => n + 1);
    setType(next);
  };
  const change = (field: SheetField, value: string) => {
    setValues((now) => ({ ...now, [field]: value }));
    // A list or a segment is a decision: it shows at once. A number waits for the typing to stop.
    const model = type
      ? sheetFields(type, values).find((m) => m.field === field)
      : undefined;
    if (model && model.control !== "number") setFlush((n) => n + 1);
  };
  const use = () => {
    if (!type) return;
    const read = readSheet(type, values);
    if (!read.ok) {
      // Show every refusal now, and put focus in the first field that has one.
      setFlush((n) => n + 1);
      const first = sheetFields(type, values).find(
        (model) => read.errors[model.field],
      );
      if (first) {
        body.current
          ?.querySelector<HTMLElement>(`[data-sheet-field="${first.field}"]`)
          ?.focus();
      }
      return;
    }
    onChoose({ source: "drawing", drawing: read.drawing });
    close();
  };

  const stepTwo = open && type !== null;
  return (
    <BottomSheet
      open={open}
      onClose={close}
      title={type ? TYPE_NAMES[type] : SHEET_TITLE}
      description={
        // The name is typed text: one long word breaks, it does not widen the sheet.
        <span className="[overflow-wrap:anywhere]">
          {type
            ? SHEET_STEP_TWO_DESCRIPTION
            : sheetDescription(
                typed.name ?? "",
                marked?.why === "nearest" ? marked.type : null,
              )}
        </span>
      }
      stickyFooter={stepTwo}
      footer={
        stepTwo ? (
          <Button variant="primary" size="lg" block onClick={use}>
            {USE_THIS_PICTURE}
          </Button>
        ) : undefined
      }
    >
      <div ref={body}>
        {open &&
          (type ? (
            <ChooseSizes
              type={type}
              values={values}
              reading={readSheet(type, settled)}
              onBack={() => setType(null)}
              onChange={change}
              onLeave={() => setFlush((n) => n + 1)}
              onUse={use}
            />
          ) : (
            <ChooseList marked={marked} onPick={pick} />
          ))}
      </div>
    </BottomSheet>
  );
}
