/**
 * The draft as the add-part screens read it: plain values only, so it crosses
 * from the server to the browser (and from the polling request) unchanged.
 * Nothing here imports the server; `toSnapshot` takes a structural view of
 * the intake service's `IntakeView`, which is also what the REST API returns
 * once its dates have been through JSON.
 */

import { MONTHS_SHORT } from "@/lib/months";
import type { PictureChoice } from "@/lib/picture-choice/choice";

export type DecodedCode = { format: string; text: string };

export type PhotoSnapshot = {
  id: string;
  url: string;
  thumbUrl: string;
  decoded: DecodedCode[];
};

export type SupplierSnapshot = {
  supplier: string | null;
  productName: string | null;
  productCode: string | null;
  variantId: string | null;
  url: string | null;
  packQty: number | null;
};

export type ItemKind = "part" | "tool";

export type DraftSnapshot = {
  kind: ItemKind;
  name: string | null;
  spec: string | null;
  material: string | null;
  category: string | null;
  quantity: number | null;
  minQty: number | null;
  labelQty: number | null;
  locationId: string | null;
  /**
   * The picture the owner chose for the part (design-spec amendment 48); null
   * lets Bindex decide. Optional so that a view that does not carry it reads as null.
   */
  pictureChoice?: PictureChoice | null;
  supplier: SupplierSnapshot | null;
  /** Barcodes carried to the draft from Put away, as written; saving remembers them for the new item. */
  barcodes: string[];
  /** The owner's own ticks on the barcodes offered, by barcode key; a barcode with none takes its default. */
  barcodeChoices: Record<string, boolean>;
};

/** One variant of a store product the owner can choose between. */
export type VariantOption = {
  /** The product's name, then the variant's own name. */
  productName: string | null;
  name: string;
  variantId: string | null;
  url: string;
  productCode: string | null;
  packQty: number | null;
  imageUrl: string | null;
};

export type StoreSnapshot =
  | { status: "matched"; productName: string; packQty: number | null }
  | { status: "choose"; options: VariantOption[]; pages: number }
  | { status: "none" }
  | { status: "error"; message: string };

export type ReadingSnapshot = {
  name: string | null;
  productName: string | null;
  spec: string | null;
  material: string | null;
  kind: ItemKind | null;
  packQty: number | null;
};

export type ExtractionStatus = "idle" | "running" | "done" | "error";

export type IntakeSnapshot = {
  id: string;
  photos: PhotoSnapshot[];
  draft: DraftSnapshot;
  extraction: {
    status: ExtractionStatus;
    error: string | null;
    /** True when the vision model was asked (so `reading` may be filled). */
    visionRan: boolean;
    reading: ReadingSnapshot | null;
    store: StoreSnapshot | null;
    barcodes: DecodedCode[];
  };
};

// --- Building a snapshot --------------------------------------------------------------

type SupplierLike = Partial<SupplierSnapshot> | null;

/** What `toSnapshot` reads: a subset of the service's `IntakeView`. */
export type IntakeLike = {
  id: string;
  draft: Omit<
    DraftSnapshot,
    "supplier" | "kind" | "barcodes" | "barcodeChoices"
  > & {
    kind: string;
    supplier: SupplierLike;
    barcodes?: readonly string[];
    barcodeChoices?: Readonly<Record<string, boolean>>;
  };
  photos: readonly {
    id: string;
    url: string;
    thumbUrl: string;
    decoded: readonly DecodedCode[];
  }[];
  extraction: {
    status: string;
    error: string | null;
    result: {
      barcodes?: readonly DecodedCode[];
      reading?: {
        name?: string | null;
        productName?: string | null;
        spec?: string | null;
        material?: string | null;
        kind?: string | null;
        packQty?: number | null;
      } | null;
      visionEnabled?: boolean;
      store?:
        | {
            status: "matched";
            proposal: { productName: string; packQty: number | null };
          }
        | {
            status: "choose";
            choices: readonly ChoiceLike[];
          }
        | { status: "none" }
        | { status: "error"; message: string }
        | null;
    } | null;
  };
};

const orNull = <T>(value: T | null | undefined): T | null => value ?? null;

function asKind(value: string | null | undefined): ItemKind | null {
  return value === "part" || value === "tool" ? value : null;
}

function asStatus(value: string): ExtractionStatus {
  return value === "running" || value === "done" || value === "error"
    ? value
    : "idle";
}

type ChoiceLike = {
  productName: string | null;
  imageUrl: string | null;
  variants: readonly {
    name: string;
    variantId: string | null;
    url: string;
    productCode: string | null;
    packQty: number | null;
    /** The variant's own picture, when the page names one. */
    imageUrl?: string | null;
  }[];
};

/**
 * Every variant of every product page offered, flat, each knowing its
 * product's name. The order is the service's (the variants of the wanted size
 * first); nothing here sorts.
 */
export function variantOptions(
  choices: readonly ChoiceLike[],
): VariantOption[] {
  return choices.flatMap((choice) =>
    choice.variants.map((variant) => ({
      productName: choice.productName,
      name: variant.name,
      variantId: orNull(variant.variantId),
      url: variant.url,
      productCode: orNull(variant.productCode),
      packQty: orNull(variant.packQty),
      // The variant's own picture beats the product's.
      imageUrl: variant.imageUrl ?? choice.imageUrl ?? null,
    })),
  );
}

function storeSnapshot(
  store: NonNullable<IntakeLike["extraction"]["result"]>["store"],
): StoreSnapshot | null {
  if (!store) return null;
  switch (store.status) {
    case "matched":
      return {
        status: "matched",
        productName: store.proposal.productName,
        packQty: orNull(store.proposal.packQty),
      };
    case "choose":
      return {
        status: "choose",
        options: variantOptions(store.choices),
        pages: store.choices.length,
      };
    case "none":
      return { status: "none" };
    case "error":
      return { status: "error", message: store.message };
  }
}

export function toSnapshot(view: IntakeLike): IntakeSnapshot {
  const { draft } = view;
  const supplier = draft.supplier;
  const result = view.extraction.result;
  const reading = result?.reading ?? null;
  return {
    id: view.id,
    photos: view.photos.map((photo) => ({
      id: photo.id,
      url: photo.url,
      thumbUrl: photo.thumbUrl,
      decoded: photo.decoded.map((code) => ({
        format: code.format,
        text: code.text,
      })),
    })),
    draft: {
      kind: asKind(draft.kind) ?? "part",
      name: orNull(draft.name),
      spec: orNull(draft.spec),
      material: orNull(draft.material),
      category: orNull(draft.category),
      quantity: orNull(draft.quantity),
      minQty: orNull(draft.minQty),
      labelQty: orNull(draft.labelQty),
      locationId: orNull(draft.locationId),
      pictureChoice: draft.pictureChoice ?? null,
      barcodes: [...(draft.barcodes ?? [])],
      barcodeChoices: { ...(draft.barcodeChoices ?? {}) },
      supplier: supplier
        ? {
            supplier: orNull(supplier.supplier),
            productName: orNull(supplier.productName),
            productCode: orNull(supplier.productCode),
            variantId: orNull(supplier.variantId),
            url: orNull(supplier.url),
            packQty: orNull(supplier.packQty),
          }
        : null,
    },
    extraction: {
      status: asStatus(view.extraction.status),
      error: orNull(view.extraction.error),
      visionRan: Boolean(result?.visionEnabled),
      reading: reading
        ? {
            name: orNull(reading.name),
            productName: orNull(reading.productName),
            spec: orNull(reading.spec),
            material: orNull(reading.material),
            kind: asKind(reading.kind),
            packQty: orNull(reading.packQty),
          }
        : null,
      store: storeSnapshot(result?.store),
      barcodes: (result?.barcodes ?? []).map((code) => ({
        format: code.format,
        text: code.text,
      })),
    },
  };
}

// --- Where a value came from ------------------------------------------------------------

export type FieldSource = "photo" | "store" | "edited";

export type SourcedField = "name" | "spec" | "material" | "kind" | "category";

const same = (a: string | null | undefined, b: string | null | undefined) =>
  a != null && b != null && a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The chip beside a field: "from photo" when the value is what the reading
 * found, "from store" when it is the matched store product's name, "edited"
 * when it is something else, and nothing when the field is empty (or, for
 * Kind, still the default). Nothing is shown when no reading and no store
 * match exists: with nothing read, there is no source to compare against and
 * everything typed would be called "edited".
 */
export function fieldSource(
  field: SourcedField,
  value: string | null,
  extraction: IntakeSnapshot["extraction"],
  storeFilled?: { name: boolean; spec: boolean },
): FieldSource | null {
  const matched = extraction.store?.status === "matched";
  // A name or size that the supplier card's product line gives (Find filled
  // it) is "from store", whether or not a photo was read.
  const filled =
    value !== null &&
    value.trim() !== "" &&
    (field === "name" || field === "spec") &&
    storeFilled?.[field] === true;
  if (!extraction.reading && !matched) return filled ? "store" : null;
  if (field === "kind") {
    if (extraction.reading?.kind === value) return "photo";
    return value === "part" ? null : "edited";
  }
  if (value === null || value.trim() === "") return null;
  const reading = extraction.reading;
  if (field === "name") {
    if (same(value, reading?.name ?? reading?.productName)) return "photo";
    if (filled) return "store";
    if (
      extraction.store?.status === "matched" &&
      same(value, extraction.store.productName)
    ) {
      return "store";
    }
    return "edited";
  }
  if (field === "category") return "edited";
  if (same(value, reading?.[field])) return "photo";
  return filled ? "store" : "edited";
}

// --- Words for decoded codes -------------------------------------------------------------

/** "QR code" for QR, "barcode (EAN-13)" for the rest. */
export function describeCode(code: DecodedCode): string {
  const format = code.format.replace(/[_\s]+/g, "");
  if (/^qr/i.test(format) || /^microqr/i.test(format)) return "QR code";
  return `barcode (${code.format.replace(/_/g, "-")})`;
}

/** Every distinct code across the photos, in the order they were found. */
export function allCodes(photos: readonly PhotoSnapshot[]): DecodedCode[] {
  const seen = new Set<string>();
  const out: DecodedCode[] = [];
  for (const photo of photos) {
    for (const code of photo.decoded) {
      const key = `${code.format}\u0000${code.text}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(code);
    }
  }
  return out;
}

// --- Dates ----------------------------------------------------------------------------------

/** "today 14:02", "yesterday 09:30", "12 Nov". `now` is the caller's clock. */
export function formatWhen(when: Date, now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const time = `${pad(when.getHours())}:${pad(when.getMinutes())}`;
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const days = Math.round(
    (day(now).getTime() - day(when).getTime()) / 86_400_000,
  );
  if (days === 0) return `today ${time}`;
  if (days === 1) return `yesterday ${time}`;
  const month = MONTHS_SHORT[when.getMonth()];
  return `${when.getDate()} ${month}`;
}
