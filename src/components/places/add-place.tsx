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
import { GRID_LIMITS } from "@/lib/grid";
import type { PlaceOption } from "@/lib/place-options";
import { clampSize, GridPreview } from "./grid-preview";
import { kindLabel, PLACE_KINDS, type PlaceKind, placeHref } from "./model";
import { PlacePicker } from "./place-picker";
import { FormError, useRunner } from "./use-runner";

const ICONS = { plus: Plus, "map-pin": MapPin, "layout-grid": LayoutGrid };
export type AddIcon = keyof typeof ICONS;

type AddProps = {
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
};

const DEFAULT_KIND: Record<string, PlaceKind> = {
  room: "shelf",
  cabinet: "drawer",
  drawer: "other",
  shelf: "other",
  box: "other",
  other: "other",
};

/** A button that opens the "Add place" sheet: kind, name, and where it goes. */
export function AddPlaceButton({
  options,
  parentId,
  variant = "secondary",
  label = "Add place",
  icon = "plus",
  className,
}: AddProps) {
  const [open, setOpen] = useState(false);
  const formId = useId();
  const router = useRouter();
  const toast = useToast();
  const { run, pending, failure, clear } = useRunner();
  const parent = options.find((option) => option.id === parentId);
  const [kind, setKind] = useState<PlaceKind>("room");

  function close() {
    setOpen(false);
    clear();
  }

  return (
    <>
      <Button
        variant={variant}
        icon={ICONS[icon]}
        className={className}
        onClick={() => {
          setKind(parent ? (DEFAULT_KIND[parent.kind] ?? "other") : "room");
          setOpen(true);
        }}
      >
        {label}
      </Button>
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
                  }),
                (made) => {
                  setOpen(false);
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
              placeholder="Garage, Tool cabinet, Drawer 5"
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
              help="Leave it empty for a room at the top level."
              error={failure?.fields.parentId}
            />
            <FormError
              failure={
                failure && !failure.fields.name && !failure.fields.parentId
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
}: AddProps) {
  const [open, setOpen] = useState(false);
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
      <Button
        variant={variant}
        icon={ICONS[icon]}
        className={className}
        onClick={() => setOpen(true)}
      >
        {label}
      </Button>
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
                A Gridfinity baseplate? Open its drawer and choose Add a grid.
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
