"use client";

import { type ReactNode, useEffect, useId, useState } from "react";
import { setBinHeight } from "@/app/(app)/places/bin-actions";
import { Card, useToast } from "@/components/ui";
import { usePlaceEditing } from "./add-here";
import { heightToast } from "./bin-model";
import { binRefusal } from "./bin-refusals";
import { HeightField } from "./height-field";
import { PlaceActions, PlaceEditButton } from "./place-actions";
import {
  type EditablePlace,
  PlaceEditPanel,
  type PlaceEditPanelProps,
} from "./place-edit";
import { FormError, useRunner } from "./use-runner";

/**
 * A bin's height as a card of its own in the Edit panel: a Select that saves at
 * once, with Undo in the toast ("Bin 1 is 6U high now."). It is shown on a bin
 * (a box without a grid whose parent is a bin grid) and on any box that already
 * has a height, so a bin moved to a shelf can have its height cleared.
 */
export function HeightCard({
  binId,
  binName,
  heightUnits,
}: {
  binId: string;
  binName: string;
  heightUnits: number | null;
}) {
  const toast = useToast();
  const save = useRunner();
  const [value, setValue] = useState<number | null>(heightUnits);
  // After a save or an undo the page has the height the server kept.
  useEffect(() => setValue(heightUnits), [heightUnits]);

  function change(next: number | null) {
    const before = value;
    setValue(next);
    save.run(
      () => setBinHeight({ binId, heightUnits: next }),
      (answer) =>
        toast.show({
          message: heightToast(binName, answer.bin.heightUnits),
          action: {
            label: "Undo",
            onAction: () => {
              void setBinHeight({
                binId,
                heightUnits: answer.previous ?? before,
              }).then((result) =>
                toast.show(
                  result.ok
                    ? { message: "Undone." }
                    : { kind: "error", message: result.error.message },
                ),
              );
            },
          },
        }),
    );
  }

  return (
    <Card eyebrow="Height" headingLevel={3}>
      <HeightField
        label="Height"
        value={value}
        onChange={change}
        busy={save.pending}
        help="Gridfinity units of 7 mm, measured without the stacking lip. A change is saved at once."
      />
      <FormError
        failure={save.failure}
        message={save.failure ? binRefusal(save.failure).text : undefined}
      />
    </Card>
  );
}

/**
 * The row of three of a bin's page and, below it, the Edit panel with the extra
 * sections a bin has between "Name and notes" and Move (its Height card and the
 * line about Arrange bins). The same as the place page's editor, which takes no
 * extra sections.
 */
export function BinEditor({
  actions,
  children,
  ...props
}: Omit<PlaceEditPanelProps, "children"> & {
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const [open, setOpen] = usePlaceEditing();
  const panelId = useId();
  return (
    <div className="flex flex-col gap-3">
      <PlaceActions>
        {actions}
        <PlaceEditButton
          open={open}
          onToggle={() => setOpen(!open)}
          noun="place"
          panelId={panelId}
        />
      </PlaceActions>
      {open && (
        <div id={panelId}>
          <PlaceEditPanel {...props}>{children}</PlaceEditPanel>
        </div>
      )}
    </div>
  );
}

export type { EditablePlace };
