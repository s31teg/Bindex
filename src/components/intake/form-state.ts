import { barcodeKey } from "@/lib/barcode";
import { minimumHelp } from "@/lib/default-minimum";
import type { PictureChoice } from "@/lib/picture-choice/choice";
import type { DraftSnapshot, ItemKind } from "./snapshot";

/** The fields the owner edits, as the form holds them (text stays text until it is saved). */
export type FormState = {
  kind: ItemKind;
  name: string;
  spec: string;
  material: string;
  category: string;
  quantity: number;
  /** Digits as typed; "" means no minimum. */
  minQty: string;
  /** The quantity printed on the label; null when the part is not kept in a bag. */
  labelQty: number | null;
  locationId: string;
  /**
   * The picture the owner chose (design-spec amendment 48); null lets Bindex
   * decide. It is kept while the kind is Tool and only the draft is sent null,
   * so switching back to Part brings the choice back.
   */
  pictureChoice: PictureChoice | null;
};

export type FieldKey = keyof FormState;

/** What goes to the draft: the same fields as the service's patch, in its shapes. */
export type DraftFields = {
  kind?: ItemKind;
  name?: string | null;
  spec?: string | null;
  material?: string | null;
  category?: string | null;
  quantity?: number | null;
  minQty?: number | null;
  labelQty?: number | null;
  locationId?: string | null;
  pictureChoice?: PictureChoice | null;
  /** The owner's ticks on the barcodes offered, by barcode key: the whole map, as every field is replaced. */
  barcodeChoices?: Record<string, boolean>;
};

export function formFromDraft(draft: DraftSnapshot): FormState {
  return {
    kind: draft.kind,
    name: draft.name ?? "",
    spec: draft.spec ?? "",
    material: draft.material ?? "",
    category: draft.category ?? "",
    quantity: draft.quantity ?? 0,
    minQty: draft.minQty === null ? "" : String(draft.minQty),
    labelQty: draft.labelQty,
    locationId: draft.locationId ?? "",
    pictureChoice: draft.pictureChoice ?? null,
  };
}

/**
 * Takes what the server now holds (a reading filled the draft in) for every
 * field the owner has not touched in this visit. Fields they have touched
 * stay as typed. The label quantity is never taken: whether a part is bagged
 * is the owner's call, whatever pack size the reading found.
 */
export function followServer(
  form: FormState,
  draft: DraftSnapshot,
  touched: ReadonlySet<FieldKey>,
): FormState {
  const server = formFromDraft(draft);
  const next = { ...form };
  const assign = <K extends FieldKey>(key: K, value: FormState[K]) => {
    next[key] = value;
  };
  for (const key of [
    "kind",
    "name",
    "spec",
    "material",
    "category",
    "minQty",
    "locationId",
  ] as const) {
    if (touched.has(key)) continue;
    assign(key, server[key]);
  }
  if (!touched.has("quantity") && draft.quantity !== null) {
    next.quantity = draft.quantity;
  }
  return next;
}

/**
 * The name and size a store match filled in on the server, for a form field
 * that is empty. `followServer` skips a field the owner touched in this visit,
 * and a field they typed in and then cleared is touched yet empty: the server
 * filled it (it was empty there too), so the form takes it as well. A field
 * with text in it is never changed, except one that still holds what the
 * draft had before the match (`before`): the match replaced it on the server
 * (it was the earlier match's), and nothing the owner typed is in it.
 */
export function filledByMatch(
  form: FormState,
  draft: DraftSnapshot,
  before?: DraftSnapshot,
): Partial<FormState> {
  const changes: Partial<FormState> = {};
  const same = (a: string, b: string | null | undefined) =>
    b != null && a.trim().toLowerCase() === b.trim().toLowerCase();
  for (const key of ["name", "spec"] as const) {
    const found = draft[key];
    if (!found) continue;
    if (form[key].trim() === "") changes[key] = found;
    else if (found !== before?.[key] && same(form[key], before?.[key])) {
      changes[key] = found;
    }
  }
  return changes;
}

/** Digits to a number: "" is no minimum, anything else must be a whole number. */
export function parseMinimum(
  text: string,
): { value: number | null } | { error: string } {
  const trimmed = text.trim();
  if (trimmed === "") return { value: null };
  if (!/^\d{1,9}$/.test(trimmed)) {
    return { error: "Enter a whole number, like 20." };
  }
  return { value: Number(trimmed) };
}

/**
 * The Minimum field's help. A part with no minimum of its own follows the
 * default minimum while one is set, and the help says so; a tool never takes
 * the default, so its help is the plain sentence.
 */
export function intakeMinimumHelp(
  kind: ItemKind,
  defaultMinQty: number | null,
): string {
  return minimumHelp(
    "Optional. Low stock is flagged at or below this.",
    kind === "part" ? defaultMinQty : null,
  );
}

/** The draft's fields for a set of changed form fields. */
export function fieldsFor(
  form: FormState,
  keys: Iterable<FieldKey>,
): DraftFields {
  const out: DraftFields = {};
  for (const key of keys) {
    switch (key) {
      case "kind":
        out.kind = form.kind;
        if (form.kind === "tool") out.labelQty = null;
        // A tool has no picture: the draft is told so, the form keeps the choice for a switch back.
        out.pictureChoice = form.kind === "tool" ? null : form.pictureChoice;
        break;
      case "pictureChoice":
        out.pictureChoice = form.kind === "tool" ? null : form.pictureChoice;
        break;
      case "minQty": {
        const parsed = parseMinimum(form.minQty);
        if ("value" in parsed) out.minQty = parsed.value;
        break;
      }
      case "quantity":
        out.quantity = form.quantity;
        break;
      case "labelQty":
        out.labelQty = form.labelQty;
        break;
      case "locationId":
        out.locationId = form.locationId === "" ? null : form.locationId;
        break;
      default:
        out[key] = form[key].trim() === "" ? null : form[key];
    }
  }
  return out;
}

/** Every field, for the save. */
export function allFields(form: FormState): DraftFields {
  return fieldsFor(form, [
    "kind",
    "name",
    "spec",
    "material",
    "category",
    "quantity",
    "minQty",
    "labelQty",
    "locationId",
    "pictureChoice",
  ]);
}

export type FormErrors = Partial<
  Record<"name" | "locationId" | "minQty" | "quantity", string>
>;

/** What stops a save, in words that say what to do. */
export function validateForm(form: FormState): FormErrors {
  const errors: FormErrors = {};
  if (form.name.trim() === "") errors.name = "Enter a name.";
  if (form.locationId === "") errors.locationId = "Choose where it lives.";
  const minimum = parseMinimum(form.minQty);
  if ("error" in minimum) errors.minQty = minimum.error;
  return errors;
}

/** The first field with an error, in page order. */
export const ERROR_ORDER = ["name", "minQty", "locationId"] as const;

/**
 * The quantity a label would state for a bagged part: what is in the bag
 * now, or nothing (a label of "0 pcs" says nothing useful).
 */
export function bagQuantity(quantity: number): number | null {
  return quantity > 0 ? quantity : null;
}

/**
 * The owner's ticks after one change: the whole map, as the draft saves it.
 * Any entry written in another form of the same barcode (a text or its key) is
 * replaced, so a barcode never has two answers.
 */
export function withBarcodeTick(
  choices: Readonly<Record<string, boolean>>,
  key: string,
  ticked: boolean,
): Record<string, boolean> {
  const next: Record<string, boolean> = {};
  for (const [written, value] of Object.entries(choices)) {
    const parsed = barcodeKey(written);
    if (parsed.ok ? parsed.key !== key : written !== key) {
      next[written] = value;
    }
  }
  next[key] = ticked;
  return next;
}
