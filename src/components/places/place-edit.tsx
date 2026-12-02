"use client";

import { Archive, ArchiveRestore, Trash2 } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { type ReactNode, useId, useRef, useState } from "react";
import {
  archivePlace,
  deletePlace,
  loadRemovalState,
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
import type { LocationKind } from "@/lib/domain";
import { type PlaceOption, withoutBins } from "@/lib/place-options";
import type { RemovalState } from "@/server/services/locations";
import { useFocusUnarchiveWhenAsked, usePlaceEditing } from "./add-here";
import { deleteWords } from "./delete-words";
import {
  cutHint,
  DEFAULT_DESCRIPTION_CHARS,
  firstLineOf,
  notesHelp,
} from "./description";
import { PlaceActions, PlaceEditButton } from "./place-actions";
import { PlacePicker } from "./place-picker";
import { archiveWouldWork, removalRefusal } from "./refusals";
import { openingFor, type RemovalButton } from "./removal-press";
import { RemovalWarningDialog } from "./removal-warning";
import {
  deleteParagraph,
  removalParagraph,
  removalWarnings,
} from "./removal-warnings";
import {
  type Failure,
  FormError,
  failureOf,
  UNREACHABLE,
  useRunner,
} from "./use-runner";

export type EditablePlace = {
  id: string;
  name: string;
  /**
   * Its kind, when the page says: a storage box and a bag get a help line under
   * Notes (the first line is their description) and their own delete words.
   */
  kind?: LocationKind;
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
  /** How many characters of a description fit on the default printer's 35 × 15 mm label. */
  descriptionChars?: number;
};

function DeleteButton({
  onClick,
  busy,
  held,
}: {
  onClick: () => void;
  /** The press is being answered (the server is asked what Delete would do now). */
  busy: boolean;
  /** The other button is being answered: this one waits. */
  held: boolean;
}) {
  return (
    <Button
      variant="danger-ghost"
      icon={Trash2}
      busy={busy}
      held={held}
      busyLabel="Checking…"
      onClick={onClick}
    >
      Delete
    </Button>
  );
}

/**
 * The edit panel of a place: rename and notes, move to another parent,
 * archive (or bring back) and delete. The "Archive or delete" card always
 * offers both buttons (design-spec amendment 43). Its words come from the state
 * the page loaded with (`place.removal`), but a press asks the server what the
 * button would do now (`loadRemovalState`) and opens what that answer calls for
 * (`openingFor`): a button whose action would fail opens a warning with the
 * service's own reason and the step that works, and a warning changes nothing.
 * While the answer is on its way the pressed button is busy and presses do
 * nothing; if it does not come, the card says so and opens nothing. When the
 * service still refuses (the place changed in between), its message is shown.
 */
export function PlaceEditPanel({
  place,
  moveOptions,
  children,
  moveAsBin,
  descriptionChars = DEFAULT_DESCRIPTION_CHARS,
}: PlaceEditPanelProps) {
  const router = useRouter();
  // "Show Unarchive" on an archived place opens this panel and asks for focus on Unarchive once it is drawn.
  useFocusUnarchiveWhenAsked();
  const toast = useToast();
  const renameForm = useId();
  const moveForm = useId();
  const rename = useRunner();
  const move = useRunner();
  const archive = useRunner();
  const remove = useRunner();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [notes, setNotes] = useState(place.notes ?? "");
  const described = place.kind === "storage_box" || place.kind === "bag";
  const cut = described
    ? cutHint(firstLineOf(notes).trim(), descriptionChars)
    : null;
  // The warning a button opened because it cannot do its job.
  const [warning, setWarning] = useState<"archive" | "delete" | null>(null);
  // The button whose press is being answered, and why no answer came.
  // (Not a transition's `pending`: that also waits for the page's own refresh
  // to land, which is the very thing a press must not wait for.)
  const [asking, setAsking] = useState<RemovalButton | null>(null);
  const askingNow = useRef(false);
  const [askFailure, setAskFailure] = useState<Failure | null>(null);
  // What the server said at the last press: the dialogs show this, and until a
  // press the state the page loaded with.
  const [asked, setAsked] = useState<RemovalState | null>(null);
  const removal = place.removal;
  const warnings = removalWarnings(asked ?? removal);
  // The confirmation's words for a storage box or a bag (how many bags, whether
  // a label was sent) come from the same answer, for the same reason.
  const words = deleteWords(place, asked ?? removal);
  const closeWarning = () => {
    setWarning(null);
    archive.clear();
  };

  const archiveInstead = () =>
    archive.run(
      () => archivePlace({ id: place.id }),
      () => {
        setConfirmDelete(false);
        setWarning(null);
        remove.clear();
        toast.show({ message: `Archived ${place.name}.` });
      },
    );

  /**
   * A press of Archive or Delete: ask the server what it would do now, then
   * open what the answer calls for. Not what the page knew when it loaded: a
   * printed label or moved stock may have changed it since.
   */
  const press = async (button: RemovalButton) => {
    if (askingNow.current) return;
    askingNow.current = true;
    setAskFailure(null);
    setAsking(button);
    let state: RemovalState | null = null;
    try {
      const result = await loadRemovalState({ id: place.id });
      if (result.ok) state = result.data;
      else setAskFailure(failureOf(result.error));
    } catch {
      setAskFailure({ message: UNREACHABLE, fields: {} });
    }
    askingNow.current = false;
    setAsking(null);
    if (!state) return;
    setAsked(state);
    const opening = openingFor(button, state);
    if (opening.kind === "archive-now") archiveInstead();
    else if (opening.kind === "confirm-delete") setConfirmDelete(true);
    else setWarning(opening.which);
  };
  const answering = (button: RemovalButton) => asking === button;
  const openDelete = () => press("delete");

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
          {described ? (
            // A storage box and a bag: the first line of the notes is their
            // description, so the field is watched for the label's cut hint.
            <div className="flex flex-col">
              <TextArea
                name="notes"
                label="Notes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                rows={3}
                help={notesHelp(
                  place.kind as "storage_box" | "bag",
                  descriptionChars,
                )}
                error={rename.failure?.fields.notes}
              />
              <p
                aria-live="polite"
                data-cut-hint=""
                className={`type-caption m-0 text-muted ${cut ? "mt-2" : ""}`}
              >
                {cut}
              </p>
            </div>
          ) : (
            <TextArea
              name="notes"
              label="Notes"
              defaultValue={place.notes ?? ""}
              rows={3}
              help="What it is for, for example Hex & Torx. The first line shows beside the name in the place list."
              error={rename.failure?.fields.notes}
            />
          )}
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
                data-unarchive=""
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
            <p className="type-body m-0 text-muted">
              {removalParagraph(removal)}
            </p>
            <FormError
              failure={askFailure ?? archive.failure}
              message={
                !askFailure && archive.failure
                  ? removalRefusal(archive.failure)
                  : undefined
              }
            />
            <div className="flex flex-wrap gap-2">
              <Button
                icon={Archive}
                busy={archive.pending || answering("archive")}
                held={answering("delete")}
                busyLabel={answering("archive") ? "Checking…" : "Archiving…"}
                onClick={() => press("archive")}
              >
                Archive
              </Button>
              <DeleteButton
                onClick={openDelete}
                busy={answering("delete")}
                held={answering("archive")}
              />
            </div>
          </>
        )}
        {place.archived && (
          <>
            <hr className="m-0 border-0 border-line border-t" />
            <p className="type-body m-0 text-muted">
              {deleteParagraph(removal)}
            </p>
            {askFailure && <FormError failure={askFailure} />}
            <div>
              <DeleteButton
                onClick={openDelete}
                busy={answering("delete")}
                held={false}
              />
            </div>
          </>
        )}
      </Card>

      {warnings.archive && (
        <RemovalWarningDialog
          warning={warnings.archive}
          open={warning === "archive"}
          onClose={closeWarning}
          onArchiveInstead={archiveInstead}
          archiving={archive.pending}
          failure={warning === "archive" ? archive.failure : null}
        />
      )}
      {warnings.delete && (
        <RemovalWarningDialog
          warning={warnings.delete}
          open={warning === "delete"}
          onClose={closeWarning}
          onArchiveInstead={archiveInstead}
          archiving={archive.pending}
          failure={warning === "delete" ? archive.failure : null}
        />
      )}

      <Dialog
        open={confirmDelete}
        onClose={() => {
          setConfirmDelete(false);
          remove.clear();
        }}
        title={words.title}
        description={words.description}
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
 * The row of three at the foot of a place page and, below it, the edit panel
 * the Edit button opens. The page passes the label action and Check as
 * `actions`, in that order; Edit comes last. Whether the panel is open is the
 * page's state (`usePlaceEditing`): the "Add here" bar is not shown while it is.
 */
export function PlaceEditor({
  actions,
  ...props
}: Omit<PlaceEditPanelProps, "children"> & { actions?: ReactNode }) {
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
          <PlaceEditPanel {...props} />
        </div>
      )}
    </div>
  );
}
