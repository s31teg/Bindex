"use client";

import { Info, LayoutGrid, MapPin, Plus } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { createBox, createPlace } from "@/app/(app)/places/actions";
import {
  BottomSheet,
  Button,
  Icon,
  Select,
  TextField,
  useToast,
} from "@/components/ui";
import { DESCRIPTION_MAX } from "@/lib/bags";
import { GRID_LIMITS } from "@/lib/grid";
import type { PlaceOption } from "@/lib/place-options";
import { useSheetOpen } from "./add-here";
import type { PlaceSheetKey } from "./add-here-model";
import { DEFAULT_KIND, KIND_HELP, namePlaceholder } from "./add-place-model";
import {
  cutHint,
  DEFAULT_DESCRIPTION_CHARS,
  DESCRIPTION_PLACEHOLDER,
  descriptionHelp,
} from "./description";
import { focusHeadingOf } from "./focus-heading";
import { clampSize, GridPreview } from "./grid-preview";
import { holdingOptions } from "./holding-options";
import { kindLabel, PLACE_KINDS, type PlaceKind, placeHref } from "./model";
import { PlacePicker } from "./place-picker";
import { FormError, useRunner } from "./use-runner";

const ICONS = { plus: Plus, "map-pin": MapPin, "layout-grid": LayoutGrid };
export type AddIcon = keyof typeof ICONS;

type AddProps = {
  /** How many characters of a description fit on the default printer's 35 × 15 mm label (17 or 18). */
  descriptionChars?: number;
  /** Where things can go: no compartments, no boxes with a grid. */
  options: readonly PlaceOption[];
  /** Preselects the place it goes inside. */
  parentId?: string | null;
  /** The button's variant; one primary per screen. */
  variant?: "primary" | "secondary" | "ghost";
  /** Replaces the default button text. */
  label?: string;
  /**
   * The button's icon by name (a component cannot cross from a server page to
   * this client component); a plus by default.
   */
  icon?: AddIcon;
  className?: string;
  /**
   * The sheet's key on a page whose "Add here" opens it (design-spec amendment
   * 50): the open state is the page's and the component draws no button of its
   * own. Without it, the component is its own button, as before.
   */
  sheet?: Extract<PlaceSheetKey, "add-place" | "add-box">;
};

/** A button that opens the "Add place" sheet: kind, name, and where it goes. */
export function AddPlaceButton({
  options,
  parentId,
  variant = "secondary",
  label = "Add place",
  icon = "plus",
  descriptionChars = DEFAULT_DESCRIPTION_CHARS,
  className,
  sheet,
}: AddProps) {
  const { open, setOpen } = useSheetOpen(sheet);
  const formId = useId();
  const router = useRouter();
  const toast = useToast();
  const { run, pending, failure, clear } = useRunner();
  const parent = options.find((option) => option.id === parentId);
  const startKind: PlaceKind = parent
    ? (DEFAULT_KIND[parent.kind] ?? "other")
    : "room";
  const [kind, setKind] = useState<PlaceKind>(startKind);
  const [description, setDescription] = useState("");
  // Each time the sheet opens it starts again: the kind of the place it goes inside, no description.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setKind(startKind);
      setDescription("");
    }
  }
  const hasDescription = kind === "storage_box" || kind === "bag";
  // Nothing goes inside a bag, and a storage box does not go inside another one.
  const shown = holdingOptions(options, kind);
  const inside =
    parent && shown.some((o) => o.id === parent.id) ? parentId : null;
  const cut = hasDescription ? cutHint(description, descriptionChars) : null;

  function close() {
    setOpen(false);
    clear();
  }

  return (
    <>
      {sheet === undefined && (
        <Button
          variant={variant}
          icon={ICONS[icon]}
          className={className}
          onClick={() => setOpen(true)}
        >
          {label}
        </Button>
      )}
      <BottomSheet
        open={open}
        onClose={close}
        title={parent ? `Add place inside ${parent.name}` : "Add place"}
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
              Add place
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
              const data = new FormData(event.currentTarget);
              run(
                () =>
                  createPlace({
                    kind: data.get("kind"),
                    name: String(data.get("name") ?? ""),
                    parentId: String(data.get("parentId") ?? "") || null,
                    ...(hasDescription
                      ? { description: String(data.get("description") ?? "") }
                      : {}),
                  }),
                (made) => {
                  setOpen(false);
                  if (made.kind === "storage_box") {
                    // A new storage box is opened at once: its empty state asks for its bags.
                    router.push(placeHref(made) as Route);
                    focusHeadingOf(made.name);
                    toast.show({ message: `Added ${made.name}.` });
                    return;
                  }
                  toast.show({
                    message: `Added ${made.name}.`,
                    action: {
                      label: "Open",
                      onAction: () => router.push(placeHref(made) as Route),
                    },
                  });
                },
              );
            }}
          >
            <Select
              name="kind"
              label="Kind"
              value={kind}
              onChange={(event) => setKind(event.target.value as PlaceKind)}
              help={KIND_HELP[kind]}
            >
              {PLACE_KINDS.map((k) => (
                <option key={k} value={k}>
                  {kindLabel(k)}
                </option>
              ))}
            </Select>
            <TextField
              name="name"
              label="Name"
              placeholder={namePlaceholder(kind)}
              required
              maxLength={120}
              autoComplete="off"
              error={failure?.fields.name}
            />
            {(kind === "storage_box" || kind === "bag") && (
              <div className="flex flex-col">
                <TextField
                  name="description"
                  label="Description"
                  placeholder={DESCRIPTION_PLACEHOLDER[kind]}
                  maxLength={DESCRIPTION_MAX}
                  autoComplete="off"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  help={descriptionHelp(descriptionChars)}
                  error={failure?.fields.description}
                />
                <p
                  aria-live="polite"
                  data-cut-hint=""
                  className={`type-caption m-0 text-muted ${cut ? "mt-2" : ""}`}
                >
                  {cut}
                </p>
              </div>
            )}
            <PlacePicker
              key={kind === "storage_box" ? "no-storage-box" : "any"}
              name="parentId"
              label="Inside"
              places={shown}
              defaultValue={inside ?? undefined}
              help="Leave it empty for a room at the top level."
              error={failure?.fields.parentId}
            />
            <FormError
              failure={
                failure &&
                !failure.fields.name &&
                !failure.fields.parentId &&
                !failure.fields.description
                  ? failure
                  : null
              }
            />
          </form>
        )}
      </BottomSheet>
    </>
  );
}

/** A button that opens the "Add organiser box" sheet: name, where it goes, and its grid with a live preview. */
export function AddBoxButton({
  options,
  parentId,
  variant = "secondary",
  label = "Add organiser box",
  icon = "plus",
  className,
  sheet,
}: AddProps) {
  const { open, setOpen } = useSheetOpen(sheet);
  const formId = useId();
  const router = useRouter();
  const toast = useToast();
  const { run, pending, failure, clear } = useRunner();
  const [rows, setRows] = useState("4");
  const [cols, setCols] = useState("6");
  const parent = options.find((option) => option.id === parentId);

  function close() {
    setOpen(false);
    clear();
  }

  const rowsN = clampSize(
    Number(rows),
    GRID_LIMITS.minRows,
    GRID_LIMITS.maxRows,
    4,
  );
  const colsN = clampSize(
    Number(cols),
    GRID_LIMITS.minCols,
    GRID_LIMITS.maxCols,
    6,
  );

  return (
    <>
      {sheet === undefined && (
        <Button
          variant={variant}
          icon={ICONS[icon]}
          className={className}
          onClick={() => setOpen(true)}
        >
          {label}
        </Button>
      )}
      <BottomSheet
        open={open}
        onClose={close}
        title={
          parent
            ? `Add organiser box inside ${parent.name}`
            : "Add organiser box"
        }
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
              Add box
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
              const data = new FormData(event.currentTarget);
              run(
                () =>
                  createBox({
                    name: String(data.get("name") ?? ""),
                    parentId: String(data.get("parentId") ?? "") || null,
                    rows: Number(rows),
                    cols: Number(cols),
                  }),
                (made) => {
                  setOpen(false);
                  toast.show({
                    message: `Added ${made.name} with ${made.compartments} compartments.`,
                    action: {
                      label: "Open",
                      onAction: () => router.push(placeHref(made) as Route),
                    },
                  });
                },
              );
            }}
          >
            <TextField
              name="name"
              label="Name"
              placeholder="Box 04"
              required
              maxLength={120}
              autoComplete="off"
              error={failure?.fields.name}
            />
            <PlacePicker
              name="parentId"
              label="Inside"
              places={options}
              defaultValue={parentId ?? undefined}
              help="Leave it empty for a box at the top level."
              error={failure?.fields.parentId}
            />
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label="Columns"
                inputMode="numeric"
                type="number"
                min={GRID_LIMITS.minCols}
                max={GRID_LIMITS.maxCols}
                value={cols}
                onChange={(event) => setCols(event.target.value)}
                help={`${GRID_LIMITS.minCols} to ${GRID_LIMITS.maxCols}, lettered A onwards`}
                error={failure?.fields.cols}
              />
              <TextField
                label="Rows"
                inputMode="numeric"
                type="number"
                min={GRID_LIMITS.minRows}
                max={GRID_LIMITS.maxRows}
                value={rows}
                onChange={(event) => setRows(event.target.value)}
                help={`${GRID_LIMITS.minRows} to ${GRID_LIMITS.maxRows}, numbered from 1`}
                error={failure?.fields.rows}
              />
            </div>
            <GridPreview rows={rowsN} cols={colsN} />
            <p
              data-baseplate-line=""
              className="type-small m-0 flex items-start gap-2 text-ink"
            >
              <Icon icon={Info} size={20} className="flex-none" />
              <span className="min-w-0">
                A Gridfinity baseplate? Open its drawer, then Add here, then
                Grid.
              </span>
            </p>
            <FormError
              failure={
                failure &&
                !failure.fields.name &&
                !failure.fields.parentId &&
                !failure.fields.cols &&
                !failure.fields.rows
                  ? failure
                  : null
              }
            />
          </form>
        )}
      </BottomSheet>
    </>
  );
}
