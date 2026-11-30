"use client";

import { Archive, ArchiveRestore, Trash2 } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { type ReactNode, useId, useState } from "react";
import {
  archivePlace,
  deletePlace,
  movePlace,
  unarchivePlace,
  updatePlace,
} from "@/app/(app)/places/actions";
import {
  Button,
  Card,
  Dialog,
  TextArea,
  TextField,
  useToast,
} from "@/components/ui";
import { type PlaceOption, withoutBins } from "@/lib/place-options";
import type { RemovalState } from "@/server/services/locations";
import { PlaceActions, PlaceEditButton } from "./place-actions";
import { PlacePicker } from "./place-picker";
import { archiveWouldWork, removalRefusal } from "./refusals";
import { FormError, useRunner } from "./use-runner";

export type EditablePlace = {
  id: string;
  name: string;
  notes: string | null;
  parentId: string | null;
  archived: boolean;
  /**
   * What deleting or archiving it would do (getRemovalState): the card's
   * text and buttons come from this and nothing else.
   */
  removal: RemovalState;
  /** Where to go once it is deleted. */
  afterDeleteHref: string;
};

/**
 * The text above the archive button of a place that is not archived. A place
 * that can be deleted says what archiving does (the delete paragraph comes
 * below the divider). One that cannot says why and the step that works; where
 * stock is on hand, why it cannot be archived first, then why it cannot be
 * deleted.
 */
function removalParagraphs(removal: RemovalState): string[] {
  const { sentences } = removal;
  if (removal.canDelete) return [sentences.archive];
  const onHand = removal.stockOnHand.here || removal.stockOnHand.inside;
  if (
    onHand &&
    !removal.canArchive &&
    removal.kind !== "compartment" &&
    sentences.deleteWhy
  ) {
    return [sentences.archive, sentences.deleteWhy];
  }
  return [sentences.delete];
}

export type PlaceEditPanelProps = {
  place: EditablePlace;
  /** Places it can move to: no compartments, no gridded boxes, nothing inside itself. */
  moveOptions: readonly PlaceOption[];
  /** Extra sections between rename and move (a box's grid tools). */
  children?: ReactNode;
  /**
   * The place is a bin: Move takes it to another place, off the grid. No bin is
   * offered as a place to move to, and no map of a drawer's bins opens to tap.
   */
  moveAsBin?: boolean;
};

/**
 * The edit panel of a place: rename and notes, move to another parent,
 * archive (or bring back) and delete. The "Archive or delete" card says what
 * the service says (`place.removal`): a button is there only when its action
 * would succeed, and the sentence names what blocks the rest and the one step
 * that works. When the service still refuses (the place changed meanwhile),
 * its message is shown.
 */
export function PlaceEditPanel({
  place,
  moveOptions,
  children,
  moveAsBin,
}: PlaceEditPanelProps) {
  const router = useRouter();
  const toast = useToast();
  const renameForm = useId();
  const moveForm = useId();
  const rename = useRunner();
  const move = useRunner();
  const archive = useRunner();
  const remove = useRunner();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const removal = place.removal;

  const archiveInstead = () =>
    archive.run(
      () => archivePlace({ id: place.id }),
      () => {
        setConfirmDelete(false);
        remove.clear();
        toast.show({ message: `Archived ${place.name}.` });
      },
    );

  return (
    <div className="flex flex-col gap-4">
      <Card eyebrow="Name and notes" headingLevel={3}>
        <form
          id={renameForm}
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            rename.run(
              () =>
                updatePlace({
                  id: place.id,
                  name: String(data.get("name") ?? ""),
                  notes: String(data.get("notes") ?? ""),
                }),
              (saved) => toast.show({ message: `Saved ${saved.name}.` }),
            );
          }}
        >
          <TextField
            name="name"
            label="Name"
            defaultValue={place.name}
            required
            maxLength={120}
            autoComplete="off"
            error={rename.failure?.fields.name}
          />
          <TextArea
            name="notes"
            label="Notes"
            defaultValue={place.notes ?? ""}
            rows={3}
            help="What it is for, for example Hex & Torx. The first line shows beside the name in the place list."
            error={rename.failure?.fields.notes}
          />
          <FormError
            failure={
              rename.failure &&
              !rename.failure.fields.name &&
              !rename.failure.fields.notes
                ? rename.failure
                : null
            }
          />
          <div>
            <Button type="submit" busy={rename.pending} busyLabel="Saving…">
              Save
            </Button>
          </div>
        </form>
      </Card>

      {children}

      <Card eyebrow="Move" headingLevel={3}>
        <form
          id={moveForm}
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            move.run(
              () =>
                movePlace({
                  id: place.id,
                  parentId: String(data.get("parentId") ?? "") || null,
                }),
              () => toast.show({ message: `Moved ${place.name}.` }),
            );
          }}
        >
          <PlacePicker
            name="parentId"
            label="Inside"
            places={moveAsBin ? withoutBins(moveOptions) : moveOptions}
            wholePlaces={moveAsBin}
            defaultValue={place.parentId ?? undefined}
            help="Leave it empty to move it to the top level."
          />
          <FormError failure={move.failure} />
          <div>
            <Button type="submit" busy={move.pending} busyLabel="Moving…">
              Move
            </Button>
          </div>
        </form>
      </Card>

      <Card eyebrow="Archive or delete" headingLevel={3}>
        {place.archived ? (
          <>
            <p className="type-body m-0 text-muted">
              Archived places are hidden from the list. Bring it back to use it
              again.
            </p>
            <FormError failure={archive.failure} />
            <div>
              <Button
                icon={ArchiveRestore}
                busy={archive.pending}
                busyLabel="Restoring…"
                onClick={() =>
                  archive.run(
                    () => unarchivePlace({ id: place.id }),
                    () => toast.show({ message: `Restored ${place.name}.` }),
                  )
                }
              >
                Unarchive
              </Button>
            </div>
          </>
        ) : (
          <>
            {removalParagraphs(removal).map((text) => (
              <p key={text} className="type-body m-0 text-muted">
                {text}
              </p>
            ))}
            <FormError
              failure={archive.failure}
              message={
                archive.failure ? removalRefusal(archive.failure) : undefined
              }
            />
            {removal.canArchive && (
              <div>
                <Button
                  icon={Archive}
                  busy={archive.pending}
                  busyLabel="Archiving…"
                  onClick={archiveInstead}
                >
                  Archive
                </Button>
              </div>
            )}
          </>
        )}
        {(place.archived || removal.canDelete) && (
          <>
            <hr className="m-0 border-0 border-line border-t" />
            <p className="type-body m-0 text-muted">
              {removal.sentences.delete}
            </p>
            {removal.canDelete && (
              <div>
                <Button
                  variant="danger-ghost"
                  icon={Trash2}
                  onClick={() => setConfirmDelete(true)}
                >
                  Delete
                </Button>
              </div>
            )}
          </>
        )}
      </Card>

      <Dialog
        open={confirmDelete}
        onClose={() => {
          setConfirmDelete(false);
          remove.clear();
        }}
        title={`Delete ${place.name}?`}
        description="This removes it and every place inside it. It cannot be undone."
        footer={
          <>
            <Button
              onClick={() => {
                setConfirmDelete(false);
                remove.clear();
              }}
            >
              Cancel
            </Button>
            {remove.failure ? (
              archiveWouldWork(remove.failure) && (
                <Button
                  variant="primary"
                  icon={Archive}
                  busy={archive.pending}
                  busyLabel="Archiving…"
                  onClick={archiveInstead}
                >
                  Archive instead
                </Button>
              )
            ) : (
              <Button
                variant="danger"
                busy={remove.pending}
                busyLabel="Deleting…"
                onClick={() =>
                  remove.run(
                    () => deletePlace({ id: place.id }),
                    () => {
                      setConfirmDelete(false);
                      toast.show({ message: `Deleted ${place.name}.` });
                      router.replace(place.afterDeleteHref as Route);
                    },
                  )
                }
              >
                Delete
              </Button>
            )}
          </>
        }
      >
        <FormError
          failure={remove.failure ?? archive.failure}
          message={
            remove.failure
              ? removalRefusal(remove.failure)
              : archive.failure
                ? removalRefusal(archive.failure)
                : undefined
          }
        />
      </Dialog>
    </div>
  );
}

/**
 * The actions of a place page and, below them, the edit panel the Edit button
 * opens. The page passes the other actions (add, check, print) as `actions`,
 * already in their fixed order; Edit comes last.
 */
export function PlaceEditor({
  actions,
  ...props
}: Omit<PlaceEditPanelProps, "children"> & { actions?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <div className="flex flex-col gap-3">
      <PlaceActions>
        {actions}
        <PlaceEditButton
          open={open}
          onToggle={() => setOpen((o) => !o)}
          noun="place"
          panelId={panelId}
        />
      </PlaceActions>
      {open && (
        <div id={panelId}>
          <PlaceEditPanel {...props} />
        </div>
      )}
    </div>
  );
}
