import "server-only";
import { readFile } from "node:fs/promises";
import { and, desc, eq, isNull, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import {
  BARCODE_TEXT_MAX,
  barcodeKey,
  barcodeRefusalText,
  barcodeTicks,
  ITEM_BARCODES_MAX,
} from "@/lib/barcode";
import {
  type ExtractionStatus,
  type IntakeStatus,
  ITEM_KINDS,
} from "@/lib/domain";
import type { PictureChoice } from "@/lib/picture-choice/choice";
import { pictureChoiceSchema } from "@/lib/picture-choice/schema";
import {
  canonicalProductCodes,
  extractProductCode,
  extractSpec,
  nameAndSpecToFill,
  nameFromProductLine,
  specFromProductLine,
} from "@/lib/product-code";
import { tryCleanStoreUrl } from "@/lib/url-clean";
import { intakes } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import {
  ConflictError,
  isAppError,
  NotFoundError,
  ValidationError,
  validationFromZod,
} from "@/server/errors";
import { rememberBarcode } from "./barcodes";
import { createItem, getItem, type ItemDetail } from "./items";
import { findPlaceForNewItem } from "./locations";
import {
  attachPhoto,
  type DecodedCode,
  detachPhoto,
  listPhotos,
  openPhoto,
  type PhotoInfo,
  setPrimaryPhoto,
} from "./media";
import { isUuid, MAX_QUANTITY, translateServiceError } from "./stock";
import {
  lookUpProductUrl,
  type ProductMatch,
  resolveProduct,
  type StoreDeps,
  type SupplierProposal,
} from "./store";
import { supplierLinkInputSchema } from "./suppliers";
import {
  isVisionEnabled,
  MAX_VISION_PHOTOS,
  type PackagingReading,
  type ReadPackagingOptions,
  readPackaging,
  VisionError,
} from "./vision";

/**
 * "Add from a packaging photo". An intake is a draft: the photos taken so
 * far, whatever could be read from them, and the form the owner is filling
 * in (`intakes.prefill`). Nothing here needs a vision key or a network:
 * without them the draft is plain manual entry with the photos attached.
 *
 * Reading runs detached from the request that starts it. `startExtraction`
 * marks the row "running" and returns; the result, or an error message, is
 * written to the row, so the screen can poll `getIntake` and a locked phone
 * loses nothing. An extraction found "running" after three minutes (the
 * container restarted) is marked as interrupted and can be retried.
 *
 * `commitIntake` turns a finished draft into an item in one transaction.
 */

export const EXTRACTION_STALE_MS = 3 * 60 * 1000;
export const ABANDONED_AFTER_MS = 30 * 24 * 60 * 60 * 1000;
export const INTERRUPTED_MESSAGE =
  "The reading was interrupted. Retry to read the photos again.";

// --- The draft ---------------------------------------------------------------------

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === "" ? null : value))
    .nullable();

const supplierDraftSchema = z
  .object({
    supplier: text(200),
    productName: text(500),
    productCode: text(500),
    variantId: text(500),
    url: text(2000),
    packQty: z.number().int().min(1).max(1_000_000).nullable(),
    priceMinor: z.number().int().min(0).max(2_000_000_000).nullable(),
    currency: text(3),
    imageUrl: text(2000),
  })
  .partial();

/** The most ticks a draft keeps (a photo shows a handful of codes). */
const MAX_BARCODE_CHOICES = 40;

/** A barcode as the draft carries it: any text `barcodeKey` accepts, with its sentence when it does not. */
const barcodeText = z
  .string()
  .trim()
  .min(1)
  .max(BARCODE_TEXT_MAX)
  .superRefine((value, ctx) => {
    const parsed = barcodeKey(value);
    if (!parsed.ok) {
      ctx.addIssue({
        code: "custom",
        message: barcodeRefusalText(parsed.reason),
      });
    }
  });

/**
 * The owner's own ticks: a barcode in any written form to remember it or not,
 * stored under its key. Each key is checked here, not as the record's key
 * schema, so that a refused one gives its own sentence.
 */
const barcodeChoicesSchema = z
  .record(z.string().trim().min(1).max(BARCODE_TEXT_MAX), z.boolean())
  .superRefine((choices, ctx) => {
    const written = Object.keys(choices);
    if (written.length > MAX_BARCODE_CHOICES) {
      ctx.addIssue({
        code: "custom",
        message: `Keep at most ${MAX_BARCODE_CHOICES} barcode ticks.`,
      });
    }
    for (const text of written) {
      const parsed = barcodeKey(text);
      if (!parsed.ok) {
        ctx.addIssue({
          code: "custom",
          path: [text],
          message: barcodeRefusalText(parsed.reason),
        });
      }
    }
  })
  .transform((choices) => {
    const byKey: Record<string, boolean> = {};
    for (const [written, ticked] of Object.entries(choices)) {
      const parsed = barcodeKey(written);
      if (parsed.ok) byKey[parsed.key] = ticked;
    }
    return byKey;
  });

/** What the owner (or a reading) may set. Every field is optional; a draft saves with only some of them. */
export const intakeDraftPatchSchema = z
  .object({
    kind: z.enum(ITEM_KINDS),
    name: text(200),
    spec: text(200),
    material: text(200),
    category: text(200),
    brand: text(200),
    notes: text(5000),
    quantity: z.number().int().min(0).max(MAX_QUANTITY).nullable(),
    minQty: z.number().int().min(0).max(MAX_QUANTITY).nullable(),
    labelQty: z.number().int().min(1).max(MAX_QUANTITY).nullable(),
    /** The owner's chosen picture (as for items); a tool's is dropped on commit. */
    pictureChoice: pictureChoiceSchema,
    locationId: z.uuid().nullable(),
    /** One of the intake's photos; the first photo when unset. */
    primaryPhotoId: z.uuid().nullable(),
    supplier: supplierDraftSchema.nullable(),
    /** Barcodes carried to the draft (from Put away): remembered for the new item when it is saved. */
    barcodes: z.array(barcodeText).max(ITEM_BARCODES_MAX),
    /** The owner's own ticks on the barcodes offered; a patch replaces the whole map. */
    barcodeChoices: barcodeChoicesSchema,
  })
  .partial();

export type IntakeDraftPatch = z.input<typeof intakeDraftPatchSchema>;
export type SupplierDraft = z.output<typeof supplierDraftSchema>;

/** The draft as the screen reads it: every field present. */
export type IntakeDraft = {
  kind: (typeof ITEM_KINDS)[number];
  name: string | null;
  spec: string | null;
  material: string | null;
  category: string | null;
  brand: string | null;
  notes: string | null;
  quantity: number | null;
  minQty: number | null;
  labelQty: number | null;
  /** The owner's chosen picture; null lets Bindex decide. Always null for a tool. */
  pictureChoice: PictureChoice | null;
  locationId: string | null;
  primaryPhotoId: string | null;
  supplier: SupplierDraft | null;
  /** Barcodes carried to the draft, as written. */
  barcodes: string[];
  /** The owner's own ticks, by barcode key. A barcode with no entry takes its default (see `barcodeTicks`). */
  barcodeChoices: Record<string, boolean>;
};

type StoredDraft = Partial<
  Omit<IntakeDraft, "supplier"> & { supplier: SupplierDraft | null }
>;

/**
 * Free text a reading or a store page may write too long: cut to the field's
 * limit. Identifiers (codes, ids, addresses) are not cut, because a shortened
 * one names something else; they are dropped when they do not fit.
 */
const TRUNCATE_TO = {
  name: 200,
  spec: 200,
  material: 200,
  category: 200,
  brand: 200,
  notes: 5000,
} as const;
const SUPPLIER_TRUNCATE_TO = { supplier: 200, productName: 500 } as const;

const DROPPED = Symbol("dropped");

/** One value through its field's schema: valid, cut to length when it is free text and too long, or DROPPED. */
function fitValue(
  schema: z.ZodType,
  value: unknown,
  truncateTo?: number,
): unknown {
  const first = schema.safeParse(value);
  if (first.success) return first.data;
  if (truncateTo !== undefined && typeof value === "string") {
    const second = schema.safeParse(value.trim().slice(0, truncateTo));
    if (second.success) return second.data;
  }
  return DROPPED;
}

function fitSupplier(value: unknown): SupplierDraft | null | typeof DROPPED {
  if (value === null) return null;
  if (typeof value !== "object" || Array.isArray(value)) return DROPPED;
  const out: Record<string, unknown> = {};
  const shape = supplierDraftSchema.shape as Record<string, z.ZodType>;
  for (const [key, schema] of Object.entries(shape)) {
    const raw = (value as Record<string, unknown>)[key];
    if (raw === undefined) continue;
    const fitted = fitValue(
      schema,
      raw,
      SUPPLIER_TRUNCATE_TO[key as keyof typeof SUPPLIER_TRUNCATE_TO],
    );
    if (fitted !== DROPPED && fitted !== undefined) out[key] = fitted;
  }
  return out as SupplierDraft;
}

/**
 * The part of `value` that is a valid draft, field by field: a field that
 * fails is cut to length (free text) or dropped, and never takes the other
 * fields with it. Used for what is read back from `intakes.prefill` and for
 * what a reading or store page wants to write there, so that one odd value
 * (a 250-character product name, a 600-character variant id) cannot make the
 * stored draft unreadable and lose what the owner typed.
 */
function fitDraft(value: unknown): StoredDraft {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return {};
  }
  const source = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const shape = intakeDraftPatchSchema.shape as Record<string, z.ZodType>;
  for (const [key, schema] of Object.entries(shape)) {
    const raw = source[key];
    if (raw === undefined) continue;
    const fitted =
      key === "supplier"
        ? fitSupplier(raw)
        : fitValue(schema, raw, TRUNCATE_TO[key as keyof typeof TRUNCATE_TO]);
    if (fitted !== DROPPED && fitted !== undefined) out[key] = fitted;
  }
  return out as StoredDraft;
}

function readStored(prefill: unknown): StoredDraft {
  return definedOnly(fitDraft(prefill ?? {}));
}

function definedOnly<T extends object>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined),
  ) as T;
}

function fullDraft(stored: StoredDraft): IntakeDraft {
  return {
    kind: stored.kind ?? "part",
    name: stored.name ?? null,
    spec: stored.spec ?? null,
    material: stored.material ?? null,
    category: stored.category ?? null,
    brand: stored.brand ?? null,
    notes: stored.notes ?? null,
    quantity: stored.quantity ?? null,
    minQty: stored.minQty ?? null,
    labelQty: stored.labelQty ?? null,
    pictureChoice:
      stored.kind === "tool" ? null : (stored.pictureChoice ?? null),
    locationId: stored.locationId ?? null,
    primaryPhotoId: stored.primaryPhotoId ?? null,
    supplier: stored.supplier ?? null,
    barcodes: stored.barcodes ?? [],
    barcodeChoices: stored.barcodeChoices ?? {},
  };
}

/** Applies a patch: top-level fields replace, the supplier merges field by field (null clears it). */
function applyPatch(current: StoredDraft, patch: StoredDraft): StoredDraft {
  const next: StoredDraft = { ...current, ...patch };
  if (patch.supplier !== undefined && patch.supplier !== null) {
    next.supplier = definedOnly({
      ...(current.supplier ?? {}),
      ...patch.supplier,
    });
  }
  return next;
}

const isBlank = (value: unknown) => value === undefined || value === null;

/** Fills only what the draft has not got, so a reading never overwrites what the owner typed. */
function fillEmpty(current: StoredDraft, suggestion: StoredDraft): StoredDraft {
  const next: StoredDraft = { ...current };
  for (const [key, value] of Object.entries(suggestion)) {
    if (key === "supplier" || isBlank(value)) continue;
    if (isBlank((current as Record<string, unknown>)[key])) {
      (next as Record<string, unknown>)[key] = value;
    }
  }
  if (suggestion.supplier) {
    const merged: SupplierDraft = { ...(current.supplier ?? {}) };
    for (const [key, value] of Object.entries(suggestion.supplier)) {
      if (
        !isBlank(value) &&
        isBlank((merged as Record<string, unknown>)[key])
      ) {
        (merged as Record<string, unknown>)[key] = value;
      }
    }
    next.supplier = merged;
  }
  return next;
}

/**
 * The patch that applies a store match found with Find (or a variant chosen
 * from the list) to a draft. The supplier details are the match's. Beyond
 * that, an EMPTY name and an EMPTY size are filled from the matched variant's
 * wording (`nameAndSpecToFill`: "M4x10 BHCS Machine Screw (10PCS) - AA175"
 * gives "BHCS Machine Screw" and "M4x10"). What the owner typed is never
 * replaced; a name or size that the PREVIOUS match filled (the draft's
 * supplier still holds its product line) is replaced, so a second Find for
 * another product does not leave the first one's name on the item. With no
 * photo reading (no API key) the owner types or pastes the bag's printed line
 * into Find, and this is what turns the match into the item's name and size,
 * as a reading would have.
 */
export function storeMatchPatch(
  draft: Pick<IntakeDraft, "name" | "spec" | "material"> & {
    supplier?: Pick<SupplierDraft, "productName"> | null;
  },
  supplier: NonNullable<IntakeDraftPatch["supplier"]>,
): IntakeDraftPatch {
  const line = supplier.productName ?? null;
  const fill = nameAndSpecToFill(
    draft,
    line,
    draft.supplier?.productName ?? null,
  );
  return {
    supplier,
    ...(fill.name ? { name: fill.name.slice(0, TRUNCATE_TO.name) } : {}),
    ...(fill.spec ? { spec: fill.spec.slice(0, TRUNCATE_TO.spec) } : {}),
  };
}

/**
 * Applies a store match to a draft in one locked step: the draft is read
 * again under the row lock, so a name or size set while the store lookup ran
 * (a lookup takes seconds) is seen and kept, never overwritten by a copy read
 * before it. With `startQuantity` a part with no quantity yet starts at the
 * match's pack size.
 */
export async function applyStoreMatch(
  db: Database,
  id: string,
  supplier: NonNullable<IntakeDraftPatch["supplier"]>,
  options: { startQuantity?: boolean } = {},
): Promise<IntakeView> {
  await transact(db, async (tx) => {
    const row = await lockRow(tx, id);
    requireDraft(row);
    const stored = readStored(row.prefill);
    const draft = fullDraft(stored);
    const patch: IntakeDraftPatch = storeMatchPatch(draft, supplier);
    const packQty = supplier.packQty ?? null;
    if (
      options.startQuantity &&
      packQty &&
      draft.kind === "part" &&
      !draft.quantity
    ) {
      patch.quantity = packQty;
    }
    await tx
      .update(intakes)
      .set({ prefill: applyPatch(stored, parsePatch(patch)) })
      .where(eq(intakes.id, id));
  });
  return getIntake(db, id);
}

// --- Extraction result ---------------------------------------------------------------

export type StoreOutcome = ProductMatch | { status: "error"; message: string };

/** What reading the photos found. Stored in `intakes.extracted`. */
export type ExtractionResult = {
  /** Barcodes and QR codes decoded from the photos. */
  barcodes: DecodedCode[];
  /** What the vision model read; null when vision is off, or failed. */
  reading: PackagingReading | null;
  visionEnabled: boolean;
  /** The store lookup that followed, if there was anything to look up. */
  store: StoreOutcome | null;
};

export type IntakeView = {
  id: string;
  status: IntakeStatus;
  createdAt: Date;
  updatedAt: Date;
  createdItemId: string | null;
  draft: IntakeDraft;
  /** Oldest first, each with the codes decoded from it. */
  photos: PhotoInfo[];
  extraction: {
    status: ExtractionStatus;
    error: string | null;
    startedAt: Date | null;
    result: ExtractionResult | null;
  };
  /** `extraction.result.store`, for convenience. */
  storeProposal: StoreOutcome | null;
};

export type IntakeSummary = {
  id: string;
  name: string | null;
  extractionStatus: ExtractionStatus;
  photoCount: number;
  thumbUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
};

type IntakeRow = typeof intakes.$inferSelect;

function asResult(value: unknown): ExtractionResult | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as ExtractionResult)
    : null;
}

/**
 * The draft as it stands now. A place stored in it that has been deleted or
 * archived since is dropped, so the place field and the message Save gives
 * agree: no place chosen, "choose where it lives". The stored draft is left
 * as it is; choosing a place replaces it.
 */
async function currentDraft(
  db: Database,
  stored: StoredDraft,
): Promise<IntakeDraft> {
  const draft = fullDraft(stored);
  if (draft.locationId && !(await findPlaceForNewItem(db, draft.locationId))) {
    draft.locationId = null;
  }
  return draft;
}

async function toView(db: Database, row: IntakeRow): Promise<IntakeView> {
  const result = asResult(row.extracted);
  return {
    id: row.id,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    createdItemId: row.createdItemId,
    draft: await currentDraft(db, readStored(row.prefill)),
    photos: await listPhotos(db, { intakeId: row.id }),
    extraction: {
      status: row.extractionStatus,
      error: row.extractionError,
      startedAt: row.extractionStartedAt,
      result,
    },
    storeProposal: result?.store ?? null,
  };
}

// --- Reading and locking --------------------------------------------------------------

async function requireRow(db: Database, id: string): Promise<IntakeRow> {
  if (!isUuid(id)) throw new NotFoundError("Intake not found");
  const [row] = await db.select().from(intakes).where(eq(intakes.id, id));
  if (!row) throw new NotFoundError("Intake not found");
  return row;
}

async function lockRow(db: Database, id: string): Promise<IntakeRow> {
  if (!isUuid(id)) throw new NotFoundError("Intake not found");
  const [row] = await db
    .select()
    .from(intakes)
    .where(eq(intakes.id, id))
    .for("update");
  if (!row) throw new NotFoundError("Intake not found");
  return row;
}

function requireDraft(row: IntakeRow): void {
  if (row.status === "draft") return;
  throw new ConflictError(
    row.status === "done"
      ? "This intake has already been saved."
      : "This intake was discarded.",
    { details: { status: row.status, createdItemId: row.createdItemId } },
  );
}

async function transact<T>(
  db: Database,
  fn: (tx: Database) => Promise<T>,
): Promise<T> {
  try {
    return await db.transaction((tx) => fn(tx));
  } catch (error) {
    throw translateServiceError(error);
  }
}

// --- Create, read, update, discard -------------------------------------------------------

function parsePatch(fields: unknown): StoredDraft {
  const parsed = intakeDraftPatchSchema.safeParse(fields);
  if (!parsed.success) throw validationFromZod(parsed.error, "Invalid draft");
  return definedOnly(parsed.data);
}

/** Starts an empty draft, optionally with some fields already set. */
export async function createIntake(
  db: Database,
  initial: IntakeDraftPatch = {},
): Promise<IntakeView> {
  const prefill = parsePatch(initial);
  const [row] = await db.insert(intakes).values({ prefill }).returning();
  if (!row) throw new Error("insert returned no row");
  return toView(db, row);
}

/**
 * The draft, its photos with decoded codes, the extraction status and result,
 * and the store proposal. An extraction that has been "running" for more than
 * three minutes is marked as interrupted first, so a polling screen sees the
 * truth even before the periodic sweep runs.
 */
export async function getIntake(db: Database, id: string): Promise<IntakeView> {
  await requireRow(db, id);
  await sweepStaleExtractions(db, new Date(), id);
  return toView(db, await requireRow(db, id));
}

/** Open drafts, most recently touched first. */
export async function listOpenIntakes(db: Database): Promise<IntakeSummary[]> {
  const rows = await db
    .select()
    .from(intakes)
    .where(eq(intakes.status, "draft"))
    .orderBy(desc(intakes.updatedAt), desc(intakes.id));
  if (rows.length === 0) return [];
  const photoRows = await Promise.all(
    rows.map((row) => listPhotos(db, { intakeId: row.id })),
  );
  return rows.map((row, index) => {
    const photos = photoRows[index] ?? [];
    return {
      id: row.id,
      name: fullDraft(readStored(row.prefill)).name,
      extractionStatus: row.extractionStatus,
      photoCount: photos.length,
      thumbUrl: photos[0]?.thumbUrl ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  });
}

/**
 * Changes the form state of a draft. Fields left out are untouched, null
 * clears one; the supplier merges field by field. Throws ValidationError for
 * values of the wrong shape and ConflictError once the intake is saved or
 * discarded. Nothing is checked for completeness until `commitIntake`.
 */
export async function updateIntakeDraft(
  db: Database,
  id: string,
  fields: IntakeDraftPatch,
): Promise<IntakeView> {
  const patch = parsePatch(fields);
  await transact(db, async (tx) => {
    const row = await lockRow(tx, id);
    requireDraft(row);
    await tx
      .update(intakes)
      .set({ prefill: applyPatch(readStored(row.prefill), patch) })
      .where(eq(intakes.id, id));
  });
  return getIntake(db, id);
}

async function discard(db: Database, row: IntakeRow): Promise<void> {
  await db
    .update(intakes)
    .set({ status: "discarded" })
    .where(eq(intakes.id, row.id));
  // Let go of the photos so housekeeping can remove them in due course.
  for (const photo of await listPhotos(db, { intakeId: row.id })) {
    await detachPhoto(db, photo.id, { intakeId: row.id });
  }
}

/** Throws the draft away. Photos are detached (housekeeping removes unattached ones after 30 days). Idempotent; a saved intake cannot be discarded. */
export async function discardIntake(
  db: Database,
  id: string,
): Promise<IntakeView> {
  await transact(db, async (tx) => {
    const row = await lockRow(tx, id);
    if (row.status === "discarded") return;
    requireDraft(row);
    await discard(tx, row);
  });
  return toView(db, await requireRow(db, id));
}

/** Discards drafts untouched for 30 days. Returns how many. */
export async function discardAbandonedIntakes(
  db: Database,
  now: Date = new Date(),
): Promise<number> {
  const cutoff = new Date(now.getTime() - ABANDONED_AFTER_MS);
  const stale = await db
    .select({ id: intakes.id })
    .from(intakes)
    .where(and(eq(intakes.status, "draft"), lt(intakes.updatedAt, cutoff)));
  let count = 0;
  for (const { id } of stale) {
    try {
      await discardIntake(db, id);
      count += 1;
    } catch (error) {
      // Saved or discarded in the meantime.
      if (!(error instanceof ConflictError || error instanceof NotFoundError)) {
        throw error;
      }
    }
  }
  return count;
}

// --- Extraction ----------------------------------------------------------------------------

export type ExtractionDeps = {
  /** Injection points of the store lookup. */
  store?: StoreDeps;
  /** Vision client and settings; `enabled` overrides the ANTHROPIC_API_KEY check. */
  vision?: ReadPackagingOptions & { enabled?: boolean };
  now?: () => Date;
};

const running = new Map<string, Promise<void>>();

/** Resolves when the extraction detached for this intake (if any) has written its result. Tests and shutdown use it. */
export function waitForExtraction(id: string): Promise<void> {
  return running.get(id) ?? Promise.resolve();
}

/** Marks every extraction that has been "running" for over three minutes as interrupted. Returns how many. */
export async function sweepStaleExtractions(
  db: Database,
  now: Date = new Date(),
  onlyIntakeId?: string,
): Promise<number> {
  const cutoff = new Date(now.getTime() - EXTRACTION_STALE_MS);
  const rows = await db
    .update(intakes)
    .set({
      extractionStatus: "error",
      extractionError: INTERRUPTED_MESSAGE,
    })
    .where(
      and(
        eq(intakes.extractionStatus, "running"),
        or(
          isNull(intakes.extractionStartedAt),
          lt(intakes.extractionStartedAt, cutoff),
        ),
        onlyIntakeId ? eq(intakes.id, onlyIntakeId) : undefined,
      ),
    )
    .returning({ id: intakes.id });
  return rows.length;
}

/**
 * Marks every reading still "running" as interrupted, whatever its age. Called
 * once at start-up: there is a single app process, so a reading that is still
 * "running" when it starts belongs to a process that is gone, and the screen
 * should offer "Read again" now rather than three minutes after it began.
 */
export async function interruptRunningExtractions(
  db: Database,
): Promise<number> {
  const rows = await db
    .update(intakes)
    .set({
      extractionStatus: "error",
      extractionError: INTERRUPTED_MESSAGE,
    })
    .where(eq(intakes.extractionStatus, "running"))
    .returning({ id: intakes.id });
  return rows.length;
}

function messageOf(error: unknown, fallback: string): string {
  return isAppError(error) ? error.message : fallback;
}

const URL_TEXT = /^https?:\/\//i;
const CODE_TEXT = /^[A-Za-z0-9-]{3,30}$/;

/**
 * Every product code the photos offer, canonical and without repeats: the
 * reading's `productCode`, a code inside the reading's product name, and a
 * code in a decoded barcode (never a bare number: a barcode's digits are not
 * a supplier code). Any of them may select the variant.
 */
export function collectProductCodes(
  barcodes: readonly DecodedCode[],
  reading: PackagingReading | null,
): string[] {
  const fromBarcodes = barcodes
    .map((code) => code.text.trim())
    .filter((value) => CODE_TEXT.test(value))
    .map((value) => extractProductCode(value));
  return canonicalProductCodes([
    reading?.productCode,
    reading?.productName ? extractProductCode(reading.productName) : null,
    ...fromBarcodes,
  ]);
}

/** Which store lookup the findings call for, and its outcome. Never throws. */
async function lookUpStore(
  db: Database,
  barcodes: readonly DecodedCode[],
  reading: PackagingReading | null,
  deps: StoreDeps,
): Promise<StoreOutcome | null> {
  const productCodes = collectProductCodes(barcodes, reading);
  const productName = reading?.productName ?? reading?.name ?? null;
  // The size: as read, else a size in the printed name or the short name.
  const spec =
    reading?.spec ??
    extractSpec(reading?.productName) ??
    extractSpec(reading?.name);
  const hints = {
    productCodes,
    productName,
    spec,
    packQty: reading?.packQty ?? null,
  };

  const urls = barcodes
    .map((code) => code.text.trim())
    .filter((value) => URL_TEXT.test(value))
    .slice(0, 3);
  let lastError: string | null = null;
  for (const url of urls) {
    try {
      const match = await lookUpProductUrl(db, url, deps, hints);
      if (match.status !== "none") return match;
    } catch (error) {
      // A QR code for some other site is not an error worth reporting.
      if (error instanceof ValidationError) continue;
      lastError = messageOf(error, "The store lookup failed.");
    }
  }

  if (productCodes.length === 0 && !productName) {
    return lastError ? { status: "error", message: lastError } : null;
  }
  try {
    return await resolveProduct(db, hints, deps);
  } catch (error) {
    return {
      status: "error",
      message: messageOf(error, "The store lookup failed."),
    };
  }
}

/**
 * The form fields a reading and a store match suggest. `current` is the draft
 * as it stands: a part is only suggested a quantity when the draft is not a
 * tool, and "a tool" means the kind the draft will have (the owner's choice,
 * else the reading's), not the reading's alone.
 *
 * The label quantity is never suggested. A label states a quantity only when
 * the owner bags the part and switches "In a bag: print quantity on label" on
 * (design/screens.md), so a pack size fills `quantity` and nothing else.
 *
 * What comes back is raw: finishExtraction fits every field to the draft
 * schema before it is written (see `fitDraft`).
 */
function suggestionsFrom(
  reading: PackagingReading | null,
  store: StoreOutcome | null,
  current: StoredDraft = {},
): StoredDraft {
  const suggestion: StoredDraft = {};
  const readKind = reading?.kind ?? undefined;
  if (readKind) suggestion.kind = readKind;
  const proposal: SupplierProposal | null =
    store?.status === "matched" ? store.proposal : null;
  // The name keeps the product line's own words (the bag's, or the store's
  // wording for the variant when nothing was read); the reading's own short
  // name is the fallback for a line that leaves no name.
  const productLine = reading?.productName ?? proposal?.productName ?? null;
  const material = reading?.material ?? current.material ?? null;
  const spec = reading?.spec ?? specFromProductLine(productLine);
  // Whether the item will have a size decides the label line its name is
  // fitted to: one the owner typed already counts.
  const sizeKnown = (current.spec ?? "").trim() !== "" ? current.spec : spec;
  const name =
    nameFromProductLine(productLine, {
      material,
      spec: sizeKnown ?? null,
      readingName: reading?.name,
    }) ??
    reading?.name ??
    null;
  if (name) suggestion.name = name;
  if (spec) suggestion.spec = spec;
  if (reading) {
    suggestion.material = reading.material;
    suggestion.brand = reading.brand;
    suggestion.notes = reading.notes;
  }
  const packQty = reading?.packQty ?? proposal?.packQty ?? null;
  const effectiveKind = current.kind ?? readKind;
  if (packQty && effectiveKind !== "tool") {
    suggestion.quantity = packQty;
  }
  if (proposal) {
    suggestion.supplier = {
      supplier: proposal.supplier,
      productName: proposal.productName,
      productCode: proposal.productCode,
      variantId: proposal.variantId,
      url: proposal.url,
      packQty: proposal.packQty,
      priceMinor: proposal.priceMinor,
      currency: proposal.currency,
      imageUrl: proposal.imageUrl,
    };
  } else if (reading?.productName || reading?.productCode || reading?.packQty) {
    suggestion.supplier = {
      productName: reading.productName,
      productCode: reading.productCode,
      packQty: reading.packQty,
    };
  }
  return suggestion;
}

async function performExtraction(
  db: Database,
  intakeId: string,
  deps: ExtractionDeps,
): Promise<{ result: ExtractionResult; error: string | null }> {
  const photos = await listPhotos(db, { intakeId });
  const barcodes: DecodedCode[] = [];
  for (const photo of photos) {
    for (const code of photo.decoded) {
      if (
        !barcodes.some((b) => b.format === code.format && b.text === code.text)
      ) {
        barcodes.push(code);
      }
    }
  }

  const visionOptions = deps.vision ?? {};
  const visionEnabled =
    visionOptions.enabled ??
    (visionOptions.client !== undefined ||
      isVisionEnabled(visionOptions.env ?? process.env));
  let reading: PackagingReading | null = null;
  let error: string | null = null;
  if (visionEnabled) {
    try {
      const bytes = await Promise.all(
        photos.slice(0, MAX_VISION_PHOTOS).map(async (photo) => {
          const opened = await openPhoto(db, photo.id, "full");
          return { bytes: await readFile(opened.path) };
        }),
      );
      reading = await readPackaging(bytes, visionOptions);
    } catch (caught) {
      error =
        caught instanceof VisionError
          ? caught.message
          : messageOf(
              caught,
              "Reading the photos failed. Try again, or enter the details by hand.",
            );
    }
  }

  const store = await lookUpStore(db, barcodes, reading, deps.store ?? {});
  return { result: { barcodes, reading, visionEnabled, store }, error };
}

async function finishExtraction(
  db: Database,
  intakeId: string,
  startedAt: Date,
  outcome: { result: ExtractionResult | null; error: string | null },
): Promise<void> {
  await transact(db, async (tx) => {
    const row = await lockRow(tx, intakeId);
    // Superseded: saved, discarded, interrupted and restarted meanwhile.
    if (
      row.status !== "draft" ||
      row.extractionStatus !== "running" ||
      row.extractionStartedAt?.getTime() !== startedAt.getTime()
    ) {
      return;
    }
    const current = readStored(row.prefill);
    // Whatever the reading or the store page wrote, only values that fit the
    // draft are kept: one over-long or odd field must not make the stored
    // draft unreadable and take the owner's typed fields with it.
    const prefill = outcome.result
      ? fitDraft(
          fillEmpty(
            current,
            fitDraft(
              suggestionsFrom(
                outcome.result.reading,
                outcome.result.store,
                current,
              ),
            ),
          ),
        )
      : current;
    await tx
      .update(intakes)
      .set({
        prefill,
        extracted: outcome.result ?? row.extracted,
        extractionStatus: outcome.error ? "error" : "done",
        extractionError: outcome.error,
      })
      .where(eq(intakes.id, intakeId));
  });
}

async function runExtraction(
  db: Database,
  intakeId: string,
  startedAt: Date,
  deps: ExtractionDeps,
): Promise<void> {
  let outcome: { result: ExtractionResult | null; error: string | null };
  try {
    outcome = await performExtraction(db, intakeId, deps);
  } catch (error) {
    console.error(
      "[intake] reading failed:",
      error instanceof Error ? error.message : error,
    );
    outcome = {
      result: null,
      error:
        "Reading the photos failed unexpectedly. Retry, or enter the details by hand.",
    };
  }
  try {
    await finishExtraction(db, intakeId, startedAt, outcome);
  } catch (error) {
    // The row stays "running" and the stale sweep will mark it interrupted.
    console.error(
      "[intake] could not record the reading:",
      error instanceof Error ? error.message : error,
    );
  }
}

/**
 * Starts reading the intake's photos and returns at once with the intake
 * marked "running". The work continues after this returns; its result ("done",
 * with what was found and the draft filled in where it was empty, or "error"
 * with a message) is written to the row. Calling it again while a reading is
 * fresh changes nothing. Throws ValidationError when there are no photos yet,
 * ConflictError for a saved or discarded intake.
 */
export async function startExtraction(
  db: Database,
  intakeId: string,
  deps: ExtractionDeps = {},
): Promise<IntakeView> {
  const row = await requireRow(db, intakeId);
  requireDraft(row);
  if ((await listPhotos(db, { intakeId })).length === 0) {
    throw new ValidationError("Add at least one photo before reading.");
  }

  const startedAt = (deps.now ?? (() => new Date()))();
  const cutoff = new Date(startedAt.getTime() - EXTRACTION_STALE_MS);
  const claimed = await db
    .update(intakes)
    .set({
      extractionStatus: "running",
      extractionStartedAt: startedAt,
      extractionError: null,
    })
    .where(
      and(
        eq(intakes.id, intakeId),
        eq(intakes.status, "draft"),
        or(
          sql`${intakes.extractionStatus} <> 'running'`,
          isNull(intakes.extractionStartedAt),
          lt(intakes.extractionStartedAt, cutoff),
        ),
      ),
    )
    .returning({ id: intakes.id });

  if (claimed.length > 0) {
    const job = runExtraction(db, intakeId, startedAt, deps).finally(() => {
      if (running.get(intakeId) === job) running.delete(intakeId);
    });
    running.set(intakeId, job);
  }
  return toView(db, await requireRow(db, intakeId));
}

// --- Commit ---------------------------------------------------------------------------------------

const commitDraftSchema = z
  .object({
    kind: z.enum(ITEM_KINDS),
    name: z.string({ error: "name is required" }).min(1, "name is required"),
    quantity: z
      .number({ error: "quantity is required" })
      .int()
      .min(0, "quantity cannot be negative"),
    locationId: z.uuid({ error: "choose where it lives" }),
  })
  .loose();

type Issue = { path: string; message: string };

function validateForCommit(draft: IntakeDraft): void {
  const issues: Issue[] = [];
  const parsed = commitDraftSchema.safeParse(draft);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      issues.push({ path: issue.path.join("."), message: issue.message });
    }
  }
  if (draft.kind === "tool" && draft.labelQty !== null) {
    issues.push({
      path: "labelQty",
      message: "Only parts carry a label quantity",
    });
  }
  const link = supplierInput(draft);
  if (link) {
    if (tryCleanStoreUrl(link.url) === null) {
      issues.push({
        path: "supplier.url",
        message: "The supplier address must be an http or https URL",
      });
    }
    const checked = supplierLinkInputSchema.safeParse(link);
    if (!checked.success) {
      for (const issue of checked.error.issues) {
        issues.push({
          path: `supplier.${issue.path.join(".")}`,
          message: issue.message,
        });
      }
    }
  }
  if (issues.length > 0) {
    throw new ValidationError("The draft is not ready to save", {
      details: { issues },
    });
  }
}

/** The supplier link for createItem; null unless the draft has an address. */
function supplierInput(draft: IntakeDraft) {
  const supplier = draft.supplier;
  if (!supplier?.url) return null;
  return {
    url: supplier.url,
    ...(supplier.supplier ? { supplier: supplier.supplier } : {}),
    productName: supplier.productName ?? null,
    productCode: supplier.productCode ?? null,
    variantId: supplier.variantId ?? null,
    packQty: supplier.packQty ?? null,
    priceMinor: supplier.priceMinor ?? null,
    currency: supplier.currency ?? null,
    imageUrl: supplier.imageUrl ?? null,
  };
}

/**
 * Saves the draft as an item. Validates first (name, quantity, location, the
 * supplier address), then in ONE transaction: creates the item through the
 * items service with its short code, placement (stock and the "initial"
 * movement), supplier link and label quantity; attaches the intake's photos to
 * it and sets the primary photo; and marks the intake done. Any failure rolls
 * all of it back. Photos that already belong to another item (the same picture
 * uploaded twice) are left where they are.
 *
 * `actor` is the label stock movements carry: "user:<id>" or "token:<id>".
 * Throws ValidationError (details.issues lists each field), ConflictError when
 * the intake is already saved or discarded, NotFoundError for an unknown
 * intake or location.
 */
export async function commitIntake(
  db: Database,
  id: string,
  actor: string,
  options: { carriedSource?: "scan" | "api" } = {},
): Promise<ItemDetail> {
  const carriedSource = options.carriedSource ?? "api";
  const itemId = await transact(db, async (tx) => {
    const row = await lockRow(tx, id);
    requireDraft(row);
    const draft = await currentDraft(tx, readStored(row.prefill));
    validateForCommit(draft);
    // The barcodes the screen's ticks show, from the same function: carried ones first, then the photos'.
    const draftPhotos = await listPhotos(tx, { intakeId: id });
    const toRemember = barcodeTicks(
      draft.barcodes,
      draftPhotos.flatMap((photo) => photo.decoded),
      draft.barcodeChoices,
    ).filter((tick) => tick.ticked);
    if (toRemember.length > ITEM_BARCODES_MAX) {
      throw new ValidationError(
        `An item keeps at most ${ITEM_BARCODES_MAX} barcodes. Untick some before saving.`,
        { details: { field: "barcodes", limit: ITEM_BARCODES_MAX } },
      );
    }

    const created = await createItem(
      tx,
      {
        kind: draft.kind,
        name: draft.name ?? "",
        spec: draft.spec,
        material: draft.material,
        category: draft.category,
        brand: draft.brand,
        notes: draft.notes,
        minQty: draft.minQty,
        labelQty: draft.labelQty,
        pictureChoice: draft.kind === "part" ? draft.pictureChoice : null,
        placement: {
          locationId: draft.locationId ?? "",
          quantity: draft.quantity ?? 0,
        },
        supplier: supplierInput(draft) ?? undefined,
      },
      actor,
    );

    const attachable = (await listPhotos(tx, { intakeId: id })).filter(
      (photo) => photo.itemId === null,
    );
    for (const photo of attachable) {
      await attachPhoto(tx, photo.id, { itemId: created.id });
    }
    const primary =
      attachable.find((photo) => photo.id === draft.primaryPhotoId) ??
      attachable[0];
    if (primary) await setPrimaryPhoto(tx, created.id, primary.id);

    for (const tick of toRemember) {
      await rememberBarcode(tx, {
        itemId: created.id,
        text: tick.text,
        source: tick.carried ? carriedSource : "photo",
      });
    }

    await tx
      .update(intakes)
      .set({ status: "done", createdItemId: created.id })
      .where(eq(intakes.id, id));
    return created.id;
  });
  return getItem(db, itemId);
}
