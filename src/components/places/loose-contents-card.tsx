"use client";

import {
  Camera,
  ChevronRight,
  Info,
  LoaderCircle,
  Pencil,
  RotateCw,
  TriangleAlert,
} from "lucide-react";
import { useRouter } from "next/navigation";
import {
  type ChangeEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  dismissSuggestionAction,
  removeLooseLineAction,
  removePlacePhotoAction,
  saveLooseListAction,
} from "@/app/(app)/places/loose-actions";
import { reduceImage } from "@/components/intake/reduce-image";
import { uploadPlacePhoto } from "@/components/intake/upload";
import { PhotoFrame } from "@/components/photo-frame";
import { RowMarker } from "@/components/row-list";
import { Button, Card, Icon, useToast } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { type LooseNote, looseKey } from "@/lib/loose";
import {
  createLooseController,
  type LooseController,
  type ReadAnswer,
  startReadingPoll,
} from "./loose-controller";
import { type EditorSession, LooseEditor } from "./loose-editor";
import {
  EDIT_BUTTON,
  FIRST_CONTROL,
  type FocusNode,
  firstOf,
  followFocus,
  PHOTO_BUTTON,
  REVIEW_BUTTON,
} from "./loose-focus";
import { LooseLineSheet } from "./loose-line-sheet";
import {
  type ButtonId,
  type ButtonSpec,
  type Controls,
  controlsFor,
  foundIndexes,
  type LinkId,
  type LooseCardData,
  type LooseState,
  looseState,
  photoIsNewer,
  type Transient,
  type VisionState,
  visibleLines,
} from "./loose-model";
import { LoosePhotoSheet } from "./loose-photo-sheet";
import { previewOf } from "./loose-preview";
import { OFFLINE_MESSAGE } from "./loose-save";
import {
  andMore,
  BIN_CARD_LABELS,
  binCardLabel,
  CLAUDE_CAN_SUGGEST,
  LOOSE_EYEBROW,
  lineRemoved,
  listSaved,
  looseListLabel,
  NAMED_NOTHING,
  NO_CREDIT_LINE,
  NOT_COUNTED,
  NOT_READ_HERE,
  NOTHING_YET,
  notCountedUpdated,
  noteSentence,
  openPhotoLabel,
  PHOTO_NEWER,
  photoAdded,
  photoFrom,
  photoRemoved,
  photoReplaced,
  READ_SENTENCE,
  READING_ELSEWHERE,
  READING_LEAVE,
  READING_NOW,
  RETAKE_OR_TYPE,
  showAll,
  suggestedOn,
  UNDONE,
  unarchiveFirst,
  uploadingText,
} from "./loose-words";

export type LooseContentsCardProps = {
  place: { id: string; code: string | null; name: string };
  contents: LooseCardData;
  vision: VisionState;
  /** The card on a place's page, or the part inside a bin's card on a drawer's page. */
  variant: "page" | "bin-card";
  /** The Inventory search that led here: the lines it found are marked. */
  find?: string;
  /** "Loose contents of Drawer 2" on a drawer's own card. */
  eyebrow?: string;
  /**
   * Every button secondary, in every state: the card of a storage box, whose page
   * has no primary once it holds a place (amendment 44).
   */
  quiet?: boolean;
  /**
   * The card leads its page: when it is empty "Take photo" is the page's one
   * primary (a bag's page). Ignored with `quiet`.
   */
  lead?: boolean;
  /** What the browser does for the card (uploads, the reading). Tests hand one in; the card makes its own otherwise. */
  controller?: LooseController;
};

/** A link-style action in a card (amendment 20): Index Blue, underlined, 44 px tall. */
const LINK_ACTION =
  "type-button inline-flex min-h-11 items-center self-start border-0 bg-transparent p-0 text-accent underline underline-offset-4";

type ButtonLook = { label: string; icon?: typeof Camera };

const LOOK: Record<ButtonId, ButtonLook> = {
  take: { label: "Take photo", icon: Camera },
  type: { label: "Type a list", icon: Pencil },
  edit: { label: "Edit list", icon: Pencil },
  read: { label: "Read the photo" },
  "read-again": { label: "Read again", icon: RotateCw },
  reading: { label: "Reading…" },
  review: { label: "Review the suggestion" },
  dismiss: { label: "Dismiss" },
  "try-again": { label: "Try again", icon: RotateCw },
  cancel: { label: "Cancel" },
  "check-again": { label: "Check again" },
};

/** The bin card's accessible names, where the contract gives one. */
const BIN_LABEL: Partial<Record<ButtonId, keyof typeof BIN_CARD_LABELS>> = {
  take: "take",
  type: "type",
  edit: "edit",
  read: "read",
  review: "review",
  "read-again": "readAgain",
};

/** The loose lines with `line` put back at `index`: the list Undo saves. */
export function withLineAt(
  lines: readonly string[],
  index: number,
  line: string,
): string[] {
  const next = [...lines];
  next.splice(Math.min(Math.max(index, 0), next.length), 0, line);
  return next;
}

/**
 * A line of text with the 16 px icon of a message, in the card's quiet voice.
 * `status` makes it a live region (an `<output>`, role "status"), for a line
 * that appears as the answer to a press and must be heard.
 */
function Note({
  icon,
  status,
  children,
}: {
  icon?: typeof Info;
  status?: boolean;
  children: ReactNode;
}) {
  const className = "type-small m-0 flex items-start gap-2 text-muted";
  const body = (
    <>
      {icon && <Icon icon={icon} size={16} className="mt-0.5" />}
      <span className="min-w-0">{children}</span>
    </>
  );
  return status ? (
    <output className={className}>{body}</output>
  ) : (
    <p className={className}>{body}</p>
  );
}

/** A failure: the triangle, the words, never colour alone. */
function Alert({
  children,
  size = 20,
}: {
  children: ReactNode;
  size?: 16 | 20;
}) {
  return (
    <p
      role="alert"
      className="type-small m-0 flex items-start gap-2 font-semibold text-danger-text"
    >
      <Icon
        icon={TriangleAlert}
        size={size}
        className={size === 20 ? "mt-0" : "mt-0.5"}
      />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

/**
 * The Loose contents card (design-spec amendment 42, design/screens.md M23): a
 * place's photo and its short list of names, which are never counted. Twelve
 * states (see `looseState`), drawn as a card on a place's page or as a part of
 * the bin card on a drawer's page.
 *
 * Nothing here reads a photo by itself. The one request to the read route is
 * `controller.read()`, called from the onClick of "Read the photo" and "Read
 * again" and from nowhere else; no effect on this card makes it.
 */
export function LooseContentsCard({
  place,
  contents,
  vision,
  variant,
  find,
  eyebrow,
  quiet = false,
  lead: leadsPage = false,
  controller: given,
}: LooseContentsCardProps) {
  const router = useRouter();
  const toast = useToast();
  const root = useRef<HTMLDivElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const placeRef = place.code ?? place.id;

  // What the controller's callbacks need is read from here when they run.
  const live = useRef({ place, contents, router, toast });
  live.current = { place, contents, router, toast };

  const controllerRef = useRef<LooseController | null>(null);
  if (controllerRef.current === null && given) controllerRef.current = given;
  if (controllerRef.current === null) {
    controllerRef.current = createLooseController({
      placeId: place.id,
      placeRef,
      placeName: place.name,
      reduce: reduceImage,
      upload: (options) => uploadPlacePhoto(options),
      fetch: (...args) => fetch(...args),
      makePreview: previewOf,
      onUploaded: ({ replaced }) => {
        const { place: current, toast: shown, router: nav } = live.current;
        shown.show({
          message: replaced
            ? photoReplaced(current.name)
            : photoAdded(current.name),
        });
        nav.refresh();
        // The photo may move the card to the top of the page: bring it into view and focus it.
        followFocus({
          placeId: current.id,
          target: firstOf(PHOTO_BUTTON),
          ready: (card) =>
            card.querySelector("[data-loose-uploading]") === null,
          fallback: firstOf(FIRST_CONTROL),
          scroll: true,
        });
      },
      onRead: (answer) => openAfterReading(answer),
      onCredit: () => live.current.router.refresh(),
      onLost: () => live.current.router.refresh(),
    });
  }
  const controller = controllerRef.current;
  const transient: Transient = useSyncExternalStore(
    controller.subscribe,
    controller.get,
    controller.get,
  );
  useEffect(() => () => controller.dispose(), [controller]);

  const [session, setSession] = useState<EditorSession | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const sessionIds = useRef(0);
  const [photoOpen, setPhotoOpen] = useState(false);
  const [lineOpen, setLineOpen] = useState(false);
  const [line, setLine] = useState<{ text: string; index: number }>({
    text: "",
    index: 0,
  });
  const [removing, setRemoving] = useState(false);
  const [working, setWorking] = useState(false);
  const [expanded, setExpanded] = useState(false);

  function openEditor(
    mode: EditorSession["mode"],
    from: {
      lines: string[];
      rev: number;
      suggestion: {
        names: string[];
        note: LooseNote | null;
        at: string;
      } | null;
    },
  ) {
    sessionIds.current += 1;
    setSession({
      id: sessionIds.current,
      mode,
      lines: from.lines,
      rev: from.rev,
      suggestion:
        mode === "review" && from.suggestion
          ? { names: from.suggestion.names, note: from.suggestion.note }
          : null,
      reviewed: from.suggestion?.at ?? null,
    });
    setEditorOpen(true);
  }

  /** A reading came back while the page was open: the checklist opens with its names. */
  function openAfterReading(answer: ReadAnswer) {
    live.current.router.refresh();
    if (answer.suggestion && answer.suggestion.names.length > 0) {
      openEditor("review", {
        lines: answer.lines,
        rev: answer.rev,
        suggestion: answer.suggestion,
      });
    }
  }

  // The server is reading (this photo, maybe from another tab or before the phone locked): look again when the page is seen.
  const waiting =
    contents.reading !== null ||
    transient.kind === "reading" ||
    transient.kind === "read-elsewhere" ||
    (transient.kind === "read-failed" && !transient.failure.credit);
  useEffect(() => {
    if (!waiting) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") live.current.router.refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [waiting]);

  // A reading runs that this page did not start (another tab, or this one reopened): there is no
  // request here to wait for, so look again every few seconds until it ends. This only
  // refreshes the page's data; it never asks for a reading.
  const readingStartedAt = contents.reading?.startedAt ?? null;
  const requestInFlight = transient.kind === "reading";
  useEffect(() => {
    if (readingStartedAt === null || requestInFlight) return;
    return startReadingPoll(() => live.current.router.refresh());
  }, [readingStartedAt, requestInFlight]);

  // The page's data has caught up: the stored photo is here, or the suggestion is.
  const photoId = contents.photo?.id ?? null;
  const suggestionAt = contents.suggestion?.at ?? null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the data changes
  useEffect(() => {
    controller.finish();
  }, [photoId]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the data changes
  useEffect(() => {
    if (suggestionAt !== null) controller.clear();
  }, [suggestionAt]);
  // The server holds a reading (the answer of ours was lost, or a 409 said so): its state is the card's now.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the data changes
  useEffect(() => {
    if (readingStartedAt !== null) controller.clear();
  }, [readingStartedAt]);

  // From an Inventory search: bring the card into view once.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, on arrival
  useEffect(() => {
    if (find && variant === "page") {
      root.current?.scrollIntoView({ block: "start" });
    }
  }, []);

  const state: LooseState = looseState(contents, vision, transient);
  const binVariant = variant === "bin-card";
  const controls: Controls = controlsFor(state, contents, vision, {
    allSecondary: binVariant || quiet,
    lead: leadsPage,
    transient,
  });
  const uploading = transient.kind === "uploading";
  const hasList = contents.lines.length > 0;
  const hasPhoto = contents.photo !== null;

  function chooseFile(input: HTMLInputElement | null) {
    input?.click();
  }

  function onPick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) void controller.upload(file, hasPhoto);
  }

  async function dismiss() {
    setWorking(true);
    const result = await dismissSuggestionAction({ placeId: place.id }).catch(
      () => null,
    );
    setWorking(false);
    if (result && !result.ok) {
      toast.show({ kind: "error", message: result.error.message });
      return;
    }
    // "Review the suggestion" and "Dismiss" are gone: the next step of the new state gets focus.
    followFocus({
      placeId: place.id,
      target: firstOf(FIRST_CONTROL),
      ready: (card) =>
        card.querySelector("[data-loose-review], [data-loose-dismiss]") ===
        null,
    });
  }

  async function removeLine() {
    setRemoving(true);
    const index = line.index;
    const text = line.text;
    const result = await removeLooseLineAction({
      placeId: place.id,
      line: text,
    }).catch(() => null);
    setRemoving(false);
    if (!result || !result.ok) {
      toast.show({
        kind: "error",
        message: result?.ok === false ? result.error.message : OFFLINE_MESSAGE,
      });
      return;
    }
    setLineOpen(false);
    // The next row, or Edit list, or the first control when nothing is left on the list.
    followFocus({
      placeId: place.id,
      target: (card) =>
        card.querySelectorAll("[data-loose-row]")[index] ??
        firstOf(EDIT_BUTTON, FIRST_CONTROL)(card),
      ready: (card) =>
        !Array.from(card.querySelectorAll("[data-loose-row]")).some(
          (row: FocusNode) => row.getAttribute("data-loose-row") === text,
        ),
      scroll: true,
    });
    if (!result.data.removed) return;
    const after = result.data.contents;
    toast.show({
      message: lineRemoved(text, place.name),
      action: {
        label: "Undo",
        onAction: () => {
          void saveLooseListAction({
            placeId: place.id,
            lines: withLineAt(after.lines, index, text),
            rev: after.rev,
          }).then((undone) =>
            toast.show(
              undone.ok
                ? { message: UNDONE }
                : { kind: "error", message: undone.error.message },
            ),
          );
        },
      },
    });
  }

  async function removePhoto(): Promise<boolean> {
    const result = await removePlacePhotoAction({ placeId: place.id }).catch(
      () => null,
    );
    if (!result || !result.ok) {
      toast.show({
        kind: "error",
        message: result?.ok === false ? result.error.message : OFFLINE_MESSAGE,
      });
      return false;
    }
    setPhotoOpen(false);
    toast.show({ message: photoRemoved(place.name) });
    // The photo button is gone (and the card may move to the foot): the first control of the new state.
    followFocus({
      placeId: place.id,
      target: firstOf(FIRST_CONTROL),
      ready: (card) => card.querySelector("[data-loose-photo]") === null,
      scroll: true,
    });
    return true;
  }

  function press(id: ButtonId) {
    switch (id) {
      case "take":
        chooseFile(camera.current);
        break;
      case "type":
        openEditor("type", {
          lines: contents.lines,
          rev: contents.rev,
          suggestion: contents.suggestion,
        });
        break;
      case "edit":
        openEditor("edit", {
          lines: contents.lines,
          rev: contents.rev,
          suggestion: contents.suggestion,
        });
        break;
      case "review":
        openEditor("review", {
          lines: contents.lines,
          rev: contents.rev,
          suggestion: contents.suggestion,
        });
        break;
      case "read":
      case "read-again":
        void controller.read();
        break;
      case "dismiss":
        void dismiss();
        break;
      case "try-again":
        void controller.retry();
        break;
      case "cancel":
        controller.clear();
        break;
      case "check-again":
        controller.clear();
        router.refresh();
        break;
      case "reading":
        break;
    }
  }

  function pressLink(id: LinkId) {
    chooseFile(id === "choose" ? gallery.current : camera.current);
  }

  const readButtonsBusy = transient.kind === "reading";

  function renderButton(spec: ButtonSpec, key: string) {
    const look = LOOK[spec.id];
    const labelKey = binVariant ? BIN_LABEL[spec.id] : undefined;
    const busy =
      spec.id === "reading" || (spec.id === "read" && readButtonsBusy);
    return (
      <Button
        key={key}
        variant={spec.variant}
        icon={look.icon}
        busy={busy}
        busyLabel={busy ? "Reading…" : undefined}
        disabled={
          uploading ||
          (working && (spec.id === "dismiss" || spec.id === "review"))
        }
        {...(spec.id === "edit" ? { "data-loose-edit": "" } : {})}
        {...(spec.id === "review" ? { "data-loose-review": "" } : {})}
        {...(spec.id === "dismiss" ? { "data-loose-dismiss": "" } : {})}
        {...(labelKey
          ? { "aria-label": binCardLabel(labelKey, place.name) }
          : {})}
        onClick={() => press(spec.id)}
      >
        {look.label}
      </Button>
    );
  }

  /** The buttons, then (page card) the link-style actions; the bin card makes Retake a button. */
  function renderControls() {
    const buttons = controls.buttons.map((spec) => renderButton(spec, spec.id));
    const links = controls.links.filter(
      (id) => !(binVariant && id === "choose"),
    );
    const retakeButton =
      binVariant && links.includes("retake") ? (
        <Button
          key="retake"
          icon={Camera}
          disabled={uploading}
          aria-label={binCardLabel("retake", place.name)}
          onClick={() => pressLink("retake")}
        >
          {BIN_CARD_LABELS.retake}
        </Button>
      ) : null;
    const textLinks = binVariant ? [] : links;
    return (
      <>
        {(buttons.length > 0 || retakeButton) && (
          <div data-loose-controls="" className="flex flex-wrap gap-2">
            {buttons}
            {retakeButton}
          </div>
        )}
        {textLinks.map((id) => (
          <button
            key={id}
            type="button"
            className={LINK_ACTION}
            disabled={uploading}
            onClick={() => pressLink(id)}
          >
            {id === "choose" ? "Choose a photo instead" : "Retake photo"}
          </button>
        ))}
      </>
    );
  }

  // --- Parts ---------------------------------------------------------------------------------------

  /** The picture shown: the file being uploaded, or the stored photo. */
  const shownPhoto =
    transient.kind === "uploading" && transient.preview
      ? { src: transient.preview, stored: false }
      : contents.photo
        ? { src: contents.photo.url, stored: true }
        : null;

  function photoBlock() {
    if (!shownPhoto) return null;
    return (
      <div className="flex flex-col gap-2">
        <button
          type="button"
          data-loose-photo=""
          aria-label={openPhotoLabel(place.name)}
          aria-haspopup="dialog"
          disabled={!shownPhoto.stored}
          onClick={() => setPhotoOpen(true)}
          className="block w-full max-w-120 border-0 bg-transparent p-0 text-left"
        >
          <PhotoFrame
            src={shownPhoto.src}
            alt=""
            size="wide"
            fit="contain"
            className={uploading ? "opacity-60" : undefined}
          />
        </button>
        {contents.photo && shownPhoto.stored && (
          <p className="type-caption m-0 text-muted">
            {photoFrom(contents.photo.addedOn)}
          </p>
        )}
      </div>
    );
  }

  function uploadStatus() {
    if (transient.kind === "uploading") {
      return (
        <output
          data-loose-uploading=""
          className="type-body m-0 flex items-center gap-2 text-ink"
        >
          <Icon
            icon={LoaderCircle}
            size={20}
            className="animate-spin motion-reduce:animate-none"
          />
          {uploadingText(transient.stage, transient.fraction)}
        </output>
      );
    }
    if (transient.kind === "upload-failed") {
      return <Alert>{transient.failure.message}</Alert>;
    }
    return null;
  }

  function listBlock() {
    if (!hasList) return null;
    const { shown, hidden } = visibleLines(contents.lines, expanded);
    const found = foundIndexes(contents.lines, find);
    const editable = contents.editable;
    return (
      <div className="flex flex-col gap-2">
        <ul
          aria-label={looseListLabel(place.name)}
          className="m-0 -mx-4 flex list-none flex-col divide-y divide-line p-0"
        >
          {shown.map((text, index) => {
            const isFound = found[index] === true;
            const rowClass = cx(
              "type-body relative box-border flex min-h-11 w-full items-center justify-between gap-3 border-0 px-4 py-2 text-left text-ink",
              isFound ? "bg-accent-quiet" : "bg-transparent",
            );
            const inner = (
              <>
                {isFound && <RowMarker />}
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {isFound && <span className="sr-only">Found: </span>}
                  {text}
                </span>
                {editable && (
                  <Icon icon={ChevronRight} size={20} className="text-muted" />
                )}
              </>
            );
            return (
              <li key={looseKey(text)} className="m-0 flex">
                {editable ? (
                  <button
                    type="button"
                    data-loose-row={text}
                    aria-haspopup="dialog"
                    {...(isFound ? { "aria-current": "true" as const } : {})}
                    className={cx(rowClass, "active:bg-surface-2")}
                    onClick={() => {
                      setLine({ text, index });
                      setLineOpen(true);
                    }}
                  >
                    {inner}
                  </button>
                ) : (
                  <span
                    data-loose-row={text}
                    {...(isFound ? { "aria-current": "true" as const } : {})}
                    className={rowClass}
                  >
                    {inner}
                  </span>
                )}
              </li>
            );
          })}
          {hidden > 0 && (
            <li className="m-0 flex px-4">
              <button
                type="button"
                className={LINK_ACTION}
                onClick={() => setExpanded(true)}
              >
                {showAll(contents.lines.length)}
              </button>
            </li>
          )}
        </ul>
        <p className="type-caption m-0 text-muted">
          {notCountedUpdated(contents.linesUpdatedOn)}
        </p>
      </div>
    );
  }

  /** The reading, the waiting suggestion and what went wrong with either. */
  function statusBlock() {
    switch (state) {
      case "uploading":
      case "upload-failed":
        return uploadStatus();
      case "reading":
        return (
          <div className="flex flex-col gap-1">
            {transient.kind === "read-elsewhere" ? (
              <Note icon={Info} status>
                {READING_ELSEWHERE}
              </Note>
            ) : (
              <>
                <output className="type-body m-0 flex items-center gap-2 text-ink">
                  <Icon
                    icon={LoaderCircle}
                    size={20}
                    className="animate-spin motion-reduce:animate-none"
                  />
                  {READING_NOW}
                </output>
                <p className="type-small m-0 text-muted">{READING_LEAVE}</p>
              </>
            )}
          </div>
        );
      case "suggestion": {
        const suggestion = contents.suggestion;
        if (!suggestion) return null;
        const none = suggestion.names.length === 0;
        return (
          <div className="flex flex-col gap-1">
            <p className="type-small m-0 text-ink">
              {none
                ? NAMED_NOTHING
                : suggestedOn(suggestion.names.length, suggestion.on)}
            </p>
            {suggestion.note && (
              <p className="type-small m-0 text-muted">
                {noteSentence(suggestion.note)}
              </p>
            )}
            {none && (
              <p className="type-small m-0 text-muted">{RETAKE_OR_TYPE}</p>
            )}
          </div>
        );
      }
      case "read-failed":
        return transient.kind === "read-failed" ? (
          <Alert>{transient.failure.message}</Alert>
        ) : null;
      default:
        return null;
    }
  }

  /** The sentences under the picture that belong to the resting states. */
  function sentences() {
    const parts: ReactNode[] = [];
    if (state === "nothing" && !binVariant) {
      parts.push(
        <p key="nothing" className="type-small m-0 text-muted">
          {NOTHING_YET}
        </p>,
      );
      if (vision === "on") {
        parts.push(
          <p key="hint" className="type-small m-0 text-muted">
            {CLAUDE_CAN_SUGGEST}
          </p>,
        );
      }
    }
    if (state === "photo-off") {
      parts.push(
        <Note key="off" icon={Info}>
          {NOT_READ_HERE}
        </Note>,
      );
    }
    if (state === "photo-no-credit") {
      parts.push(
        <p
          key="credit"
          className="type-small m-0 flex items-start gap-2 text-ink"
        >
          <Icon icon={TriangleAlert} size={16} className="mt-0.5" />
          <span className="min-w-0">{NO_CREDIT_LINE}</span>
        </p>,
      );
    }
    if (state === "photo-and-list" && vision === "no-credit") {
      parts.push(
        <p
          key="credit"
          className="type-small m-0 flex items-start gap-2 text-ink"
        >
          <Icon icon={TriangleAlert} size={16} className="mt-0.5" />
          <span className="min-w-0">{NO_CREDIT_LINE}</span>
        </p>,
      );
    }
    if (
      state === "photo-and-list" &&
      vision === "on" &&
      photoIsNewer(contents)
    ) {
      parts.push(
        <p key="newer" className="type-small m-0 text-ink">
          {PHOTO_NEWER}
        </p>,
      );
    }
    if (
      controls.buttons.some((b) => b.id === "read" || b.id === "read-again")
    ) {
      parts.push(
        <Note key="read" icon={Info}>
          {READ_SENTENCE}
        </Note>,
      );
    }
    if (state === "archived") {
      parts.push(
        <p key="archived" className="type-small m-0 text-muted">
          {unarchiveFirst(contents.archivedName ?? place.name)}
        </p>,
      );
    }
    return parts;
  }

  const sheets = (
    <>
      {session && (
        <LooseEditor
          open={editorOpen}
          session={session}
          placeId={place.id}
          placeName={place.name}
          onClose={() => {
            setEditorOpen(false);
            // Cancelled: the control that opened the sheet may be gone (a reading that
            // finished turned "Read the photo" into "Review the suggestion").
            followFocus({
              placeId: place.id,
              target: firstOf(REVIEW_BUTTON, EDIT_BUTTON, FIRST_CONTROL),
            });
          }}
          onSaved={(empty) => {
            setEditorOpen(false);
            toast.show({ message: listSaved(place.name, empty) });
            // The first list moves the card to the top and "Type a list" is gone: Edit list gets focus.
            followFocus({
              placeId: place.id,
              target: firstOf(EDIT_BUTTON, FIRST_CONTROL),
              scroll: true,
            });
          }}
        />
      )}
      <LoosePhotoSheet
        open={photoOpen}
        onClose={() => setPhotoOpen(false)}
        placeName={place.name}
        photo={
          contents.photo
            ? { url: contents.photo.url, addedOn: contents.photo.addedOn }
            : null
        }
        editable={contents.editable}
        onRetake={(file) => {
          setPhotoOpen(false);
          void controller.upload(file, true);
        }}
        onRemove={removePhoto}
      />
      {/* Only a row that can be changed opens it: on an archived page the lines are plain text, and its "Make it an item" address is not on the page. */}
      {contents.editable && (
        <LooseLineSheet
          open={lineOpen}
          onClose={() => setLineOpen(false)}
          line={line.text}
          placeName={place.name}
          placeCode={placeRef}
          removing={removing}
          onRemove={() => void removeLine()}
        />
      )}
      <input
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={onPick}
      />
      <input
        ref={gallery}
        type="file"
        accept="image/*"
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={onPick}
      />
    </>
  );

  if (binVariant) {
    const more = contents.lines.length - 3;
    const lead = shownPhoto || hasList;
    return (
      <div
        ref={root}
        data-loose-root={place.id}
        className="flex flex-col gap-3"
      >
        <h3 className="type-caps-label m-0 text-muted">{LOOSE_EYEBROW}</h3>
        {lead && (
          <div className="flex items-start gap-3">
            {shownPhoto && (
              <button
                type="button"
                data-loose-photo=""
                aria-label={openPhotoLabel(place.name)}
                aria-haspopup="dialog"
                disabled={!shownPhoto.stored}
                onClick={() => setPhotoOpen(true)}
                className="flex-none border-0 bg-transparent p-0"
              >
                <PhotoFrame
                  src={
                    shownPhoto.stored
                      ? (contents.photo?.thumbUrl ?? shownPhoto.src)
                      : shownPhoto.src
                  }
                  alt=""
                  size={96}
                  className={uploading ? "opacity-60" : undefined}
                />
              </button>
            )}
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              {hasList ? (
                <>
                  <ul
                    aria-label={looseListLabel(place.name)}
                    className="m-0 flex list-none flex-col gap-1 p-0"
                  >
                    {contents.lines.slice(0, 3).map((text) => (
                      <li
                        key={looseKey(text)}
                        className="type-body m-0 [overflow-wrap:anywhere]"
                      >
                        {text}
                      </li>
                    ))}
                  </ul>
                  {more > 0 && (
                    <p className="type-small m-0 text-muted">{andMore(more)}</p>
                  )}
                  <p className="type-caption m-0 text-muted">{NOT_COUNTED}</p>
                </>
              ) : (
                contents.photo &&
                shownPhoto?.stored && (
                  <p className="type-caption m-0 text-muted">
                    {photoFrom(contents.photo.addedOn)}
                  </p>
                )
              )}
            </div>
          </div>
        )}
        {statusBlock()}
        {sentences()}
        {renderControls()}
        {sheets}
      </div>
    );
  }

  return (
    <div
      id="loose"
      ref={root}
      data-loose-root={place.id}
      className="min-w-0 scroll-mt-4"
    >
      <Card eyebrow={eyebrow ?? LOOSE_EYEBROW} headingLevel={2}>
        {state === "nothing" && sentences()}
        {photoBlock()}
        {state === "nothing" ? null : statusBlock()}
        {listBlock()}
        {state !== "nothing" && sentences()}
        {renderControls()}
        {sheets}
      </Card>
    </div>
  );
}
