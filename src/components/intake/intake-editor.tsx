"use client";

import { Plus, TriangleAlert } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  chooseVariant,
  discardDraft,
  lookUpProduct,
  removePhoto,
  saveDraft,
  startReading,
  updateDraft,
} from "@/app/(app)/add/actions";
import { ActionBar, useFixedBarOffset } from "@/components/action-bar";
import { goBack } from "@/components/back/back-press";
import { PictureField } from "@/components/picture-choice/picture-field";
import { PlacePicker } from "@/components/places/place-picker";
import {
  Button,
  Card,
  Chip,
  Dialog,
  Icon,
  QuantityStepper,
  SegmentedControl,
  SpecField,
  TextField,
  Toggle,
  useToast,
} from "@/components/ui";
import type { BarcodeTick } from "@/lib/barcode";
import { withFrom } from "@/lib/navigation/from";
import type { PlaceOption } from "@/lib/place-options";
import { filledByStoreLine } from "@/lib/product-code";
import { formatSpec } from "@/lib/spec";
import { CodesList } from "./codes-list";
import { createDiscardRest } from "./discard-rest";
import {
  allFields,
  bagQuantity,
  ERROR_ORDER,
  type FieldKey,
  type FormErrors,
  type FormState,
  fieldsFor,
  filledByMatch,
  followServer,
  formFromDraft,
  intakeMinimumHelp,
  validateForm,
  withBarcodeTick,
} from "./form-state";
import { itemPath } from "./item-path";
import { holdRefusal, takeFiles } from "./pending-files";
import { PhotoStrip, type UploadItem } from "./photo-strip";
import { addHref, type PlaceRef, SCAN_PUT_AWAY_HREF } from "./place-links";
import { ReadingStatus, type ReadingView } from "./reading-status";
import { reduceImage } from "./reduce-image";
import { type BatchOutcome, refusedStart } from "./refusal";
import {
  allCodes,
  type FieldSource,
  fieldSource,
  type IntakeLike,
  type IntakeSnapshot,
  type SourcedField,
  toSnapshot,
  type VariantOption,
} from "./snapshot";
import { LOOKUP_ERROR_ADVICE, lookUpResultFrom } from "./store-find";
import { SupplierCard } from "./supplier-card";
import { failureOf, uploadPhoto } from "./upload";
import { useDraftSaver } from "./use-draft-saver";

const POLL_MS = 1500;
const MAX_QUANTITY = 1_000_000_000;

export type IntakeEditorProps = {
  initial: IntakeSnapshot;
  places: readonly PlaceOption[];
  /** The default minimum, so the Minimum field can say what empty means. */
  defaultMinQty: number | null;
  /** Whether the server can read photos (an API key is set). */
  visionEnabled: boolean;
  /** The default printer's name, or null when none is set up. */
  printerName: string | null;
  /** The place the draft was started from (a place's page, "Put something here"): the way back to /add keeps it. */
  fromPlace?: PlaceRef | null;
  /** "scan" when the draft was started from Put away's "Add it to Bindex": a save goes back to the scanner. */
  back?: "scan" | null;
};

// --- Small pieces --------------------------------------------------------------------------

function WithSource({
  source,
  children,
}: {
  source: FieldSource | null;
  children: ReactNode;
}) {
  return (
    <div className="relative">
      {children}
      {source && (
        <Chip
          kind="source"
          source={source}
          className="absolute top-0 right-0"
        />
      )}
    </div>
  );
}

/** Whether the owner has decided about the bag toggle in this browser, kept per draft. */
const bagKey = (id: string) => `bindex:intake-bag:${id}`;
function readBagFlag(id: string): boolean {
  try {
    return window.localStorage.getItem(bagKey(id)) === "1";
  } catch {
    return false;
  }
}
function writeBagFlag(id: string): void {
  try {
    window.localStorage.setItem(bagKey(id), "1");
  } catch {
    // Private window or blocked storage: the in-memory flag still holds for this visit.
  }
}

let uploadCounter = 0;

// --- The editor --------------------------------------------------------------------------------

/**
 * One draft, edited on one scrolling page: photos, the reading, the form and
 * the save. Everything the owner types goes to the draft as it is typed, the
 * reading's state lives in the draft (so reloading or locking the phone loses
 * nothing), and the page works the same with vision off or the store down.
 */
export function IntakeEditor({
  initial,
  places,
  defaultMinQty,
  visionEnabled,
  printerName,
  fromPlace = null,
  back = null,
}: IntakeEditorProps) {
  const id = initial.id;
  const placeId = fromPlace?.id ?? null;
  const placeCode = fromPlace?.code ?? null;
  // What /add is called when the flow goes back to it: the place stays.
  const addAddress = addHref(
    placeId ? { id: placeId, code: placeCode } : null,
    {
      back,
    },
  );
  const router = useRouter();
  const toast = useToast();
  const saver = useDraftSaver(id);

  const [snapshot, setSnapshot] = useState(initial);
  const [form, setForm] = useState<FormState>(() =>
    formFromDraft(initial.draft),
  );
  const formRef = useRef(form);
  const touched = useRef(new Set<FieldKey>());
  // The owner's own ticks on the barcodes offered, by key: the draft saves the whole map.
  const [choices, setChoices] = useState<Record<string, boolean>>(
    () => initial.draft.barcodeChoices,
  );
  const choicesRef = useRef(choices);
  const [errors, setErrors] = useState<FormErrors>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [printAfter, setPrintAfter] = useState(printerName !== null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const leave = useRef(() => {});
  const [discardRest] = useState(() =>
    createDiscardRest({
      reset: () => {
        setDiscarding(false);
        setConfirmDiscard(false);
      },
      leave: () => leave.current(),
    }),
  );

  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const uploadChain = useRef<Promise<void>>(Promise.resolve());
  const reduced = useRef(new Map<string, File>());
  // How each upload of this visit ended, and which photos the draft holds.
  const outcomes = useRef(new Map<string, BatchOutcome>());
  const photoIds = useRef(new Set(initial.photos.map((photo) => photo.id)));
  const chooser = useRef<HTMLInputElement>(null);
  const placeBox = useRef<HTMLDivElement>(null);
  const detailsBox = useRef<HTMLDivElement>(null);
  const nameBox = useRef<HTMLDivElement>(null);
  const saveBar = useRef<HTMLDivElement>(null);
  useFixedBarOffset(saveBar, true);

  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const [typedIn, setTypedIn] = useState(false);
  // Changes whenever the Picture field must read Name, Spec and Material at once: a field left, Find, a tap, Undo.
  const [pictureFlush, setPictureFlush] = useState(0);
  const flushPicture = useCallback(() => setPictureFlush((k) => k + 1), []);
  const autoStarted = useRef(false);
  const bagDecided = useRef(false);

  const status = snapshot.extraction.status;
  const codes = allCodes(snapshot.photos);
  const canRead = visionEnabled || codes.length > 0;
  const uploading = uploads.some((upload) => upload.status !== "failed");

  // --- Applying what the server says ----------------------------------------------------------

  const applySnapshot = useCallback(
    (next: IntakeSnapshot, options: { photos: boolean }) => {
      setSnapshot((previous) => ({
        ...next,
        photos: options.photos ? next.photos : previous.photos,
      }));
      const merged = followServer(formRef.current, next.draft, touched.current);
      formRef.current = merged;
      setForm(merged);
    },
    [],
  );

  /** Changes form fields, remembers the owner touched them and saves them to the draft. */
  const update = useCallback(
    (changes: Partial<FormState>, options: { immediate?: boolean } = {}) => {
      const next = { ...formRef.current, ...changes };
      if (next.kind === "tool") next.labelQty = null;
      formRef.current = next;
      setForm(next);
      const keys = Object.keys(changes) as FieldKey[];
      if (next.kind === "tool" && !keys.includes("labelQty")) {
        keys.push("labelQty");
      }
      for (const key of keys) touched.current.add(key);
      setErrors((previous) => {
        const cleared = { ...previous };
        for (const key of keys) delete cleared[key as keyof FormErrors];
        return cleared;
      });
      saver.queue(fieldsFor(next, keys), options);
    },
    [saver],
  );

  /** A tick or an untick on a barcode: kept in full and saved to the draft at once. */
  const chooseBarcode = useCallback(
    (tick: BarcodeTick, ticked: boolean) => {
      const next = withBarcodeTick(choicesRef.current, tick.key, ticked);
      choicesRef.current = next;
      setChoices(next);
      saver.queue({ barcodeChoices: next }, { immediate: true });
    },
    [saver],
  );

  // --- The reading --------------------------------------------------------------------------------

  const read = useCallback(async () => {
    setReading(true);
    setReadError(null);
    setTypedIn(false);
    const result = await startReading({ id });
    setReading(false);
    if (result.ok) applySnapshot(result.data, { photos: false });
    else setReadError(result.error.message);
  }, [id, applySnapshot]);

  // Starts by itself once the photos are up (not after each one: a reading of
  // the first photo alone would miss the rest).
  useEffect(() => {
    if (
      autoStarted.current ||
      !canRead ||
      status !== "idle" ||
      snapshot.photos.length === 0 ||
      uploading
    ) {
      return;
    }
    autoStarted.current = true;
    void read();
  }, [canRead, status, snapshot.photos.length, uploading, read]);

  // While it runs, ask the draft how it is getting on. The state is in the
  // draft, so a reload (or an unlocked phone) picks the wait up again here.
  useEffect(() => {
    if (status !== "running") return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const response = await fetch(`/api/v1/intakes/${id}`, {
          cache: "no-store",
        });
        if (response.ok && !stopped) {
          const next = toSnapshot((await response.json()) as IntakeLike);
          applySnapshot(next, { photos: false });
        }
      } catch {
        // Offline for a moment: try again on the next tick.
      }
      if (!stopped) timer = setTimeout(poll, POLL_MS);
    };
    timer = setTimeout(poll, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (timer) clearTimeout(timer);
      void poll();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [status, id, applySnapshot]);

  // A pack size the reading found is not a reason to call the part bagged:
  // the toggle starts off, once per draft, unless the owner already chose.
  useEffect(() => {
    if (bagDecided.current || status === "running") return;
    if (snapshot.draft.labelQty === null) return;
    bagDecided.current = true;
    if (readBagFlag(id)) return;
    writeBagFlag(id);
    update({ labelQty: null }, { immediate: true });
  }, [status, snapshot.draft.labelQty, id, update]);

  // --- Photos -----------------------------------------------------------------------------------------

  const patchUpload = useCallback(
    (key: string, changes: Partial<UploadItem>) =>
      setUploads((list) =>
        list.map((item) => (item.key === key ? { ...item, ...changes } : item)),
      ),
    [],
  );

  const process = useCallback(
    async (key: string, original: File) => {
      let file = reduced.current.get(key);
      if (!file) {
        patchUpload(key, { status: "reducing", message: undefined });
        file = await reduceImage(original);
        reduced.current.set(key, file);
      }
      patchUpload(key, { status: "uploading", progress: 0 });
      try {
        const photo = await uploadPhoto({
          file,
          intakeId: id,
          onProgress: (progress) =>
            patchUpload(key, { status: "uploading", progress }),
          onRetry: () => patchUpload(key, { status: "retrying" }),
        });
        setSnapshot((previous) =>
          previous.photos.some((existing) => existing.id === photo.id)
            ? previous
            : {
                ...previous,
                photos: [
                  ...previous.photos,
                  {
                    id: photo.id,
                    url: photo.url,
                    thumbUrl: photo.thumbUrl,
                    decoded: photo.decoded ?? [],
                  },
                ],
              },
        );
        photoIds.current.add(photo.id);
        outcomes.current.set(key, { name: original.name || "Photo", ok: true });
        reduced.current.delete(key);
        setUploads((list) => list.filter((item) => item.key !== key));
      } catch (error) {
        const failure = failureOf(error);
        outcomes.current.set(key, {
          name: original.name || "Photo",
          ok: false,
          ...failure,
        });
        patchUpload(key, { status: "failed", ...failure });
      }
    },
    [id, patchUpload],
  );

  const originals = useRef(new Map<string, File>());
  const addFiles = useCallback(
    (files: File[]): string[] => {
      const keys: string[] = [];
      for (const file of files) {
        uploadCounter += 1;
        const key = `upload-${uploadCounter}`;
        keys.push(key);
        originals.current.set(key, file);
        setUploads((list) => [
          ...list,
          {
            key,
            name: file.name || "Photo",
            status: "reducing",
            progress: 0,
          },
        ]);
        uploadChain.current = uploadChain.current.then(() =>
          process(key, file),
        );
      }
      return keys;
    },
    [process],
  );

  // Photos picked on /add are waiting for this draft. When the server refuses
  // every one of them, the draft was made for nothing: it is dropped and /add
  // says why (and which draft already holds the photo).
  useEffect(() => {
    const waiting = takeFiles(id);
    if (waiting.length === 0) return;
    const keys = addFiles(waiting);
    uploadChain.current = uploadChain.current.then(async () => {
      const batch = keys
        .map((key) => outcomes.current.get(key))
        .filter((outcome): outcome is BatchOutcome => outcome !== undefined);
      const refusal = refusedStart(batch, photoIds.current.size, id);
      if (!refusal) return;
      const dropped = await discardDraft({ id });
      if (!dropped.ok) return;
      holdRefusal(refusal);
      router.replace(addAddress as Route);
    });
  }, [id, addFiles, router, addAddress]);

  const retryUpload = (key: string) => {
    const original = originals.current.get(key);
    if (!original) return;
    patchUpload(key, {
      status: "reducing",
      progress: 0,
      message: undefined,
      retryable: undefined,
    });
    uploadChain.current = uploadChain.current.then(() =>
      process(key, original),
    );
  };

  const dismissUpload = (key: string) => {
    originals.current.delete(key);
    reduced.current.delete(key);
    setUploads((list) => list.filter((item) => item.key !== key));
  };

  const removeUploaded = async (photoId: string) => {
    const result = await removePhoto({ id, photoId });
    if (result.ok) {
      photoIds.current = new Set(result.data.photos.map((photo) => photo.id));
      setSnapshot((previous) => ({
        ...previous,
        photos: result.data.photos,
      }));
    } else {
      toast.show({ message: result.error.message, kind: "error" });
    }
  };

  // --- Supplier ------------------------------------------------------------------------------------------

  const supplier = snapshot.draft.supplier;

  /** An empty name or size that Find filled in on the server is filled in the form too, even one the owner cleared. */
  const takeFound = (next: IntakeSnapshot) => {
    const changes = filledByMatch(formRef.current, next.draft, snapshot.draft);
    if (Object.keys(changes).length > 0) {
      update(changes);
      flushPicture();
    }
  };

  const lookUp = async (text: string) => {
    // The server reads its hints (name, spec, pack size) from the stored draft:
    // send what is still waiting to be saved first.
    await saver.flush();
    const result = await lookUpProduct({ id, query: text });
    if (!result.ok) {
      return {
        error: `${result.error.message} ${LOOKUP_ERROR_ADVICE}`,
      };
    }
    return lookUpResultFrom(result.data, (next) => {
      applySnapshot(next, { photos: false });
      takeFound(next);
    });
  };

  const choose = async (option: VariantOption) => {
    const result = await chooseVariant({
      id,
      variant: {
        url: option.url,
        productName: option.productName,
        name: option.name,
        variantId: option.variantId,
        productCode: option.productCode,
        packQty: option.packQty,
        imageUrl: option.imageUrl,
      },
    });
    if (!result.ok) return { error: result.error.message };
    applySnapshot(result.data, { photos: false });
    takeFound(result.data);
    return {};
  };

  const removeLink = async () => {
    const result = await updateDraft({ id, patch: { supplier: null } });
    if (result.ok) {
      setSnapshot((previous) => ({
        ...previous,
        draft: { ...previous.draft, supplier: null },
      }));
    }
  };

  // --- Where it lives -----------------------------------------------------------------------------------

  /** The chosen place, read from the picker's field so any picker that keeps its `name` works. */
  const readPlace = (): string => {
    const field = placeBox.current?.querySelector<
      HTMLInputElement | HTMLSelectElement
    >('[name="locationId"]');
    return field?.value ?? formRef.current.locationId;
  };
  const syncPlace = () => {
    const value = readPlace();
    if (value !== formRef.current.locationId) {
      update({ locationId: value }, { immediate: true });
    }
  };

  // --- Save and discard -----------------------------------------------------------------------------------

  const focusError = (found: FormErrors) => {
    const first = ERROR_ORDER.find((key) => found[key]);
    const box =
      first === "name"
        ? nameBox.current
        : first === "locationId"
          ? placeBox.current
          : detailsBox.current;
    // The place picker keeps a hidden input first, which cannot take focus: aim at a visible control.
    const target = box?.querySelector<HTMLElement>(
      "input:not([type=hidden]), select, button",
    );
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "center", behavior: "smooth" });
  };

  const save = async () => {
    if (saving || uploading) return;
    const current = { ...formRef.current, locationId: readPlace() };
    const found = validateForm(current);
    setErrors(found);
    setSaveError(null);
    if (Object.keys(found).length > 0) {
      focusError(found);
      return;
    }
    setSaving(true);
    const print = printAfter && printerName !== null;
    const result = await saveDraft({
      id,
      print,
      // The ticks as the screen shows them, so a save never depends on the last autosave.
      fields: { ...allFields(current), barcodeChoices: choicesRef.current },
    });
    if (!result.ok) {
      setSaving(false);
      const fields = result.error.fields ?? {};
      const mapped: FormErrors = {};
      if (fields.name) mapped.name = "Enter a name.";
      if (fields.locationId) mapped.locationId = "Choose where it lives.";
      setErrors(mapped);
      if (Object.keys(mapped).length > 0) focusError(mapped);
      else setSaveError(result.error.message);
      return;
    }
    toast.show({
      message: result.data.message,
      kind:
        result.data.label === "printed" || result.data.label === "skipped"
          ? "success"
          : "info",
      durationMs: 8000,
    });
    // The draft is not left in the history: the item replaces it (the start page /add stays behind
    // it, and the item's Back steps over that). From Put away the save goes back to the scanner,
    // over the draft and the start page, or replaces the draft with it when it cannot go back.
    if (back === "scan") {
      if (!goBack(SCAN_PUT_AWAY_HREF)) {
        router.replace(SCAN_PUT_AWAY_HREF as Route);
      }
      return;
    }
    router.replace(
      withFrom(
        itemPath({ id: result.data.itemId, code: result.data.code }),
        placeCode ? `/places/${placeCode}` : null,
      ) as Route,
    );
  };

  // The router keeps this page while /add is open on top of it. When it is
  // hidden the dialog goes back to rest, and when Back shows a discarded draft
  // again the owner goes to /add (see discard-rest.ts).
  useLayoutEffect(() => {
    leave.current = () => router.replace(addAddress as Route);
  }, [router, addAddress]);
  useLayoutEffect(() => {
    const shown = (event: PageTransitionEvent) => {
      if (event.persisted) discardRest.shown();
    };
    window.addEventListener("pageshow", shown);
    discardRest.shown(); // the page is shown again after it was hidden
    return () => {
      window.removeEventListener("pageshow", shown);
      discardRest.hidden();
    };
  }, [discardRest]);

  const discard = async () => {
    setDiscarding(true);
    const result = await discardDraft({ id });
    if (!result.ok) {
      setDiscarding(false);
      setConfirmDiscard(false);
      toast.show({ message: result.error.message, kind: "error" });
      return;
    }
    discardRest.markDiscarded();
    toast.show({ message: "Draft discarded." });
    router.push(addAddress as Route);
  };

  // --- What the page says --------------------------------------------------------------------------------

  const extraction = snapshot.extraction;
  let view: ReadingView | null = null;
  if (readError) {
    view = { state: "error", message: readError };
  } else if (status === "running") {
    view = { state: "running", lookingUp: !visionEnabled };
  } else if (status === "error") {
    view = {
      state: "error",
      message: extraction.error ?? "Reading the photos failed.",
    };
  } else if (status === "done" && extraction.visionRan) {
    view = { state: "done", fromPhoto: true };
  } else if (!visionEnabled) {
    view = { state: "off" };
  } else if (status === "done") {
    view = { state: "done", fromPhoto: false };
  } else if (snapshot.photos.length === 0 && uploads.length === 0) {
    view = { state: "waiting" };
  }
  if (typedIn && view?.state === "error") view = null;

  const typeIn = () => {
    setTypedIn(true);
    nameBox.current?.querySelector("input")?.focus();
  };

  // What the supplier card's product line gave the name and size (Find filled them).
  const storeFilled = filledByStoreLine(
    { name: form.name, spec: form.spec, material: form.material },
    snapshot.draft.supplier?.productName,
  );
  const src = (field: SourcedField, value: string | null) =>
    fieldSource(field, value, extraction, storeFilled);

  const firstError = ERROR_ORDER.map((key) => errors[key]).find(Boolean);
  const isTool = form.kind === "tool";
  const printing = printAfter && printerName !== null;
  const saveLabel = printing ? "Save and print label" : "Save";
  const statusText =
    saver.state === "saving"
      ? "Saving…"
      : saver.state === "error"
        ? `Not saved yet. ${saver.message ?? ""} Trying again.`
        : "Changes are saved to the draft as you make them.";

  return (
    <>
      <input
        ref={chooser}
        type="file"
        accept="image/*"
        multiple
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (files.length > 0) addFiles(files);
        }}
      />
      <p
        aria-live="polite"
        className="type-caption m-0 text-muted lg:col-span-2"
      >
        {statusText}
      </p>

      <div className="flex flex-col gap-4 lg:sticky lg:top-24 lg:self-start">
        <Card eyebrow="1 · Photos">
          <PhotoStrip
            photos={snapshot.photos}
            uploads={uploads}
            onRemove={removeUploaded}
            onRetry={retryUpload}
            onDismiss={dismissUpload}
            onAdd={() => chooser.current?.click()}
          />
          <CodesList
            codes={codes}
            carried={snapshot.draft.barcodes}
            choices={choices}
            onChoose={chooseBarcode}
          />
          {view && (
            <ReadingStatus
              view={view}
              onReadAgain={read}
              onTypeIn={typeIn}
              busy={reading}
            />
          )}
        </Card>
      </div>

      <div className="flex flex-col gap-4">
        <Card eyebrow="2 · Check details">
          <div ref={detailsBox} className="flex flex-col gap-4">
            <div ref={nameBox}>
              <WithSource source={src("name", form.name)}>
                <TextField
                  label="Name"
                  autoComplete="off"
                  value={form.name}
                  error={errors.name}
                  onChange={(event) => update({ name: event.target.value })}
                  onBlur={flushPicture}
                />
              </WithSource>
            </div>
            <WithSource source={src("spec", form.spec)}>
              <SpecField
                label="Spec"
                placeholder="M3×5×4"
                value={form.spec}
                onChange={(event) => update({ spec: event.target.value })}
                onBlur={() => {
                  const spec = formatSpec(form.spec);
                  if (spec !== form.spec) update({ spec });
                  flushPicture();
                }}
              />
            </WithSource>
            <WithSource source={src("material", form.material)}>
              <TextField
                label="Material"
                autoComplete="off"
                value={form.material}
                onChange={(event) => update({ material: event.target.value })}
                onBlur={flushPicture}
              />
            </WithSource>
            <div className="flex flex-col gap-2">
              <WithSource source={src("kind", form.kind)}>
                <span className="type-small-strong text-ink">Kind</span>
              </WithSource>
              <SegmentedControl
                label="Kind"
                value={form.kind}
                items={[
                  { value: "part", label: "Part" },
                  { value: "tool", label: "Tool" },
                ]}
                onChange={(value) =>
                  update(
                    { kind: value === "tool" ? "tool" : "part" },
                    { immediate: true },
                  )
                }
              />
            </div>
            <PictureField
              typed={{
                name: form.name,
                spec: form.spec,
                material: form.material,
              }}
              kind={form.kind}
              choice={form.pictureChoice}
              flushKey={pictureFlush}
              onChoose={(next) =>
                update({ pictureChoice: next }, { immediate: true })
              }
              onUseSpec={(text) => {
                update({ spec: text }, { immediate: true });
                flushPicture();
              }}
            />
            <WithSource source={src("category", form.category)}>
              <TextField
                label="Category"
                autoComplete="off"
                value={form.category}
                onChange={(event) => update({ category: event.target.value })}
              />
            </WithSource>
          </div>
        </Card>

        <SupplierCard
          supplier={supplier}
          store={extraction.store}
          onLookUp={lookUp}
          onChoose={choose}
          onRemove={removeLink}
        />

        <Card eyebrow="Stock">
          <div className="flex flex-col gap-2">
            <span className="type-small-strong text-ink">Quantity</span>
            <QuantityStepper
              label="Quantity"
              value={form.quantity}
              max={MAX_QUANTITY}
              onChange={(quantity) =>
                update(
                  form.labelQty !== null
                    ? { quantity, labelQty: bagQuantity(quantity) }
                    : { quantity },
                )
              }
            />
          </div>
          <TextField
            label="Minimum"
            enterKeyHint="done"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            value={form.minQty}
            error={errors.minQty}
            help={intakeMinimumHelp(form.kind, defaultMinQty)}
            onChange={(event) => update({ minQty: event.target.value })}
          />
        </Card>

        <Card eyebrow="3 · Where it goes">
          {/* biome-ignore lint/a11y/noStaticElementInteractions: listens for the picker's own change events bubbling up */}
          <div
            ref={placeBox}
            onChange={syncPlace}
            onInput={syncPlace}
            onPointerUp={() => setTimeout(syncPlace, 0)}
            onKeyUp={syncPlace}
            onBlur={syncPlace}
          >
            <PlacePicker
              name="locationId"
              label="Where"
              places={places}
              defaultValue={initial.draft.locationId ?? undefined}
              error={errors.locationId}
            />
          </div>
          {places.length === 0 && (
            <div className="flex flex-col items-start gap-2">
              <p className="type-small m-0 text-muted">
                No places exist yet. Add one, then come back: this draft is
                kept.
              </p>
              <Button href="/places" icon={Plus}>
                Add a place
              </Button>
            </div>
          )}
          {!isTool && (
            <Toggle
              label="In a bag: print quantity on label"
              checked={form.labelQty !== null}
              disabled={form.quantity === 0 && form.labelQty === null}
              onCheckedChange={(on) => {
                bagDecided.current = true;
                writeBagFlag(id);
                update(
                  { labelQty: on ? bagQuantity(form.quantity) : null },
                  { immediate: true },
                );
              }}
            />
          )}
          {!isTool && (
            <p className="type-caption m-0 text-muted">
              {form.labelQty !== null
                ? `The label will say ${form.labelQty} pcs.`
                : "Off: the label names the part and its material only."}
            </p>
          )}
          <Toggle
            label="Print label after saving"
            checked={printing}
            disabled={printerName === null}
            onCheckedChange={setPrintAfter}
          />
          {printerName === null && (
            <p className="type-caption m-0 text-muted">
              No printer is set up yet. The part is saved without a label.
            </p>
          )}
        </Card>

        {saveError && (
          <p role="alert" className="type-small m-0 text-danger-text">
            {saveError}
          </p>
        )}

        <div className="flex justify-center">
          <Button
            variant="danger-ghost"
            onClick={() => setConfirmDiscard(true)}
            disabled={saving}
          >
            Discard draft
          </Button>
        </div>
      </div>

      <div
        ref={saveBar}
        data-action-bar=""
        className="fixed inset-x-0 bottom-0 z-20 lg:static lg:col-start-2"
      >
        {/* Always in the page, so the first message is announced when it appears. */}
        <p
          role="alert"
          className={
            firstError
              ? "type-small-strong m-0 flex items-center gap-2 border-wall border-t bg-surface pr-[max(1rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))] pt-3 text-danger-text lg:rounded-t-lg lg:border-x"
              : "sr-only"
          }
        >
          {firstError ? (
            <>
              <Icon icon={TriangleAlert} size={16} />
              {firstError}
            </>
          ) : null}
        </p>
        <ActionBar
          placement="inline"
          label="Save"
          className={
            firstError
              ? "border-t-0 pb-[calc(12px+env(safe-area-inset-bottom))] lg:rounded-b-lg lg:border lg:border-t-0 lg:pb-3"
              : "pb-[calc(12px+env(safe-area-inset-bottom))] lg:rounded-lg lg:border lg:pb-3"
          }
        >
          <Button
            variant="primary"
            size="lg"
            onClick={save}
            busy={saving || uploading}
            busyLabel={saving ? "Saving…" : "Uploading photos…"}
          >
            {saveLabel}
          </Button>
        </ActionBar>
      </div>

      <Dialog
        open={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        title="Discard this draft?"
        description="The photos and everything typed here are removed. Nothing has been added to the inventory."
        footer={
          <>
            <Button onClick={() => setConfirmDiscard(false)}>Keep draft</Button>
            <Button
              variant="danger"
              busy={discarding}
              busyLabel="Discarding…"
              onClick={discard}
            >
              Discard
            </Button>
          </>
        }
      />
    </>
  );
}
