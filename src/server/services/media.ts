import "server-only";
import { createHash, randomBytes } from "node:crypto";
import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { and, eq, isNull, lt, ne, or, type SQL, sql } from "drizzle-orm";
import { PgTransaction } from "drizzle-orm/pg-core";
import sharp from "sharp";
import { z } from "zod";
import { PHOTO_KINDS, type PhotoKind } from "@/lib/domain";
import { intakes, items, locations, photos } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { getEnv } from "@/server/env";
import {
  AppError,
  ConflictError,
  type ErrorCode,
  NotFoundError,
  translateDbError,
  ValidationError,
} from "@/server/errors";

/**
 * Photo storage: validate, normalise, store, de-duplicate and decode barcodes.
 *
 * What is stored is never the uploaded file. Every photo is decoded and
 * re-encoded by sharp (EXIF orientation applied, all metadata dropped, at most
 * 2048 px on the long edge, JPEG), so GPS and other EXIF cannot survive, and a
 * polyglot or malformed upload cannot be served back as it came in. A 480 px
 * WebP thumbnail is stored beside it.
 *
 * Files live under MEDIA_DIR as `<h0h1>/<h2h3>/<sha256>.jpg` and
 * `<h0h1>/<h2h3>/<sha256>.thumb.webp`, where the hash is the SHA-256 of the
 * uploaded bytes. The path is derived from that hex digest only; no name or
 * other string from the client ever becomes part of a path, and every key read
 * back from the database is checked against the same pattern before use.
 */

export const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
export const MAX_LONG_EDGE = 2048;
export const THUMB_WIDTH = 480;
/** Pixels sharp will decode; a guard against decompression bombs (a 15 MB file can hold far more). */
export const MAX_INPUT_PIXELS = 100_000_000;
export const BARCODE_TIMEOUT_MS = 5_000;
export const ORPHAN_ROW_AGE_DAYS = 30;
/** Files younger than this are never treated as orphans: the row may not be inserted yet. */
const ORPHAN_FILE_GRACE_MS = 60 * 60 * 1000;

export const HEIC_HELP =
  "HEIC/HEIF photos are not supported. Fix: iPhone: Settings > Camera > Formats > Most Compatible, then take the photo again.";
export const UNSUPPORTED_TYPE_MESSAGE =
  "That file is not a supported image. Upload a JPEG, PNG or WebP photo.";

/** Over the size limit. 413, with the same error code as other validation failures. */
export class PhotoTooLargeError extends AppError {
  readonly status = 413;
  readonly code: ErrorCode = "validation_error";
}

// --- Types -------------------------------------------------------------------------

export type PhotoVariant = "full" | "thumb";

export type DecodedCode = { format: string; text: string };

export type PhotoTarget =
  | { itemId: string }
  | { locationId: string }
  | { intakeId: string };

export type PhotoInfo = {
  id: string;
  kind: PhotoKind;
  width: number;
  height: number;
  bytes: number;
  mime: string;
  itemId: string | null;
  locationId: string | null;
  intakeId: string | null;
  decoded: DecodedCode[];
  createdAt: Date;
  /** Same-origin path for the full image; requires a session or a read-scope token. */
  url: string;
  thumbUrl: string;
  isPrimary: boolean;
};

export type StoredPhoto = PhotoInfo & {
  /** True when the same bytes had been uploaded before and the existing row was returned. */
  duplicate: boolean;
};

export type StorePhotoInput = {
  bytes: Uint8Array;
  kind?: PhotoKind;
  itemId?: string;
  locationId?: string;
  intakeId?: string;
  /**
   * Read the barcodes and QR codes in the picture and keep their text (the
   * default). A place's photo of loose contents turns it off: a code on a
   * letter or a card in the drawer is not kept.
   */
  decode?: boolean;
};

export type OpenedPhoto = {
  /** Absolute path of the file to stream. */
  path: string;
  mime: string;
  bytes: number;
  /**
   * Strong ETag, quoted: the photo id and the variant. It is not derived from
   * the hash of the uploaded file, which would let a reader confirm whether a
   * given original (EXIF included) had been uploaded.
   */
  etag: string;
};

export type CleanupCounts = {
  /** Files on disk that no photos row refers to (older than an hour). */
  orphanFiles: number;
  /** Interrupted temp files older than an hour. */
  tempFiles: number;
  /** Rows attached to nothing and older than 30 days, with their files. */
  orphanRows: number;
};

type PhotoRow = typeof photos.$inferSelect;

// --- Paths -------------------------------------------------------------------------

const SHA256_HEX = /^[0-9a-f]{64}$/;
const KEY_PATTERN =
  /^([0-9a-f]{2})\/([0-9a-f]{2})\/([0-9a-f]{64})\.(jpg|thumb\.webp)$/;
const TEMP_PREFIX = ".tmp-";

/** The two storage keys for a hash. Only hex from the digest goes into them. */
export function storageKeysFor(sha256: string): {
  storageKey: string;
  thumbKey: string;
} {
  if (!SHA256_HEX.test(sha256)) throw new Error("not a SHA-256 hex digest");
  const dir = `${sha256.slice(0, 2)}/${sha256.slice(2, 4)}`;
  return {
    storageKey: `${dir}/${sha256}.jpg`,
    thumbKey: `${dir}/${sha256}.thumb.webp`,
  };
}

/**
 * Absolute path for a storage key, or throws. A key must match the fan-out
 * pattern exactly and the directory part must agree with the hash, so a
 * tampered row can never point outside `mediaDir`.
 */
export function resolveMediaPath(mediaDir: string, key: string): string {
  const match = KEY_PATTERN.exec(key);
  if (
    !match ||
    match[3]?.slice(0, 2) !== match[1] ||
    match[3]?.slice(2, 4) !== match[2]
  ) {
    throw new Error("invalid media storage key");
  }
  // The media folder is run-time configuration, outside the project. Without
  // the ignore comments the bundler cannot tell which files these paths reach
  // and copies the whole project into the standalone server.
  const root = path.resolve(/* turbopackIgnore: true */ mediaDir);
  const full = path.join(
    /* turbopackIgnore: true */ root,
    match[1] ?? "",
    match[2] ?? "",
    `${match[3]}.${match[4]}`,
  );
  if (!full.startsWith(`${root}${path.sep}`)) {
    throw new Error("invalid media storage key");
  }
  return full;
}

function mediaDir(): string {
  return getEnv().MEDIA_DIR;
}

/** Temp file in the destination directory, then rename: readers never see a partial file. */
async function writeAtomically(file: string, data: Uint8Array): Promise<void> {
  const dir = path.dirname(file);
  await mkdir(dir, { recursive: true });
  const temp = path.join(
    dir,
    `${TEMP_PREFIX}${randomBytes(8).toString("hex")}`,
  );
  try {
    await writeFile(temp, data, { mode: 0o640 });
    await rename(temp, file);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}

// --- Type detection ------------------------------------------------------------------

export type DetectedType = "jpeg" | "png" | "webp" | "heic" | "unknown";

const HEIC_BRANDS = new Set([
  "heic",
  "heix",
  "hevc",
  "hevx",
  "heim",
  "heis",
  "hevm",
  "hevs",
  "mif1",
  "msf1",
  "heif",
]);

const ascii = (bytes: Uint8Array, from: number, to: number) =>
  String.fromCharCode(...bytes.subarray(from, to));

/** Identifies an image from its first bytes. The file name and declared type are never consulted. */
export function detectImageType(bytes: Uint8Array): DetectedType {
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return "jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    ascii(bytes, 1, 4) === "PNG" &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "png";
  }
  if (
    bytes.length >= 12 &&
    ascii(bytes, 0, 4) === "RIFF" &&
    ascii(bytes, 8, 12) === "WEBP"
  ) {
    return "webp";
  }
  if (bytes.length >= 12 && ascii(bytes, 4, 8) === "ftyp") {
    if (HEIC_BRANDS.has(ascii(bytes, 8, 12))) return "heic";
  }
  return "unknown";
}

// --- Normalising ---------------------------------------------------------------------

export type Normalised = {
  jpeg: Buffer;
  thumb: Buffer;
  width: number;
  height: number;
};

/**
 * Decodes, applies EXIF orientation, limits the long edge, flattens any
 * transparency onto white and re-encodes as JPEG with no metadata, then makes
 * the thumbnail. sharp drops all metadata (EXIF, XMP, IPTC, GPS) unless asked
 * to keep it, and converts wide-gamut colour to sRGB instead of keeping the
 * profile, so nothing is kept here deliberately.
 */
export async function normaliseImage(bytes: Uint8Array): Promise<Normalised> {
  try {
    const { data, info } = await sharp(bytes, {
      limitInputPixels: MAX_INPUT_PIXELS,
      failOn: "error",
    })
      .rotate()
      .resize({
        width: MAX_LONG_EDGE,
        height: MAX_LONG_EDGE,
        fit: "inside",
        withoutEnlargement: true,
      })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 85, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    const thumb = await sharp(data)
      .resize({
        width: THUMB_WIDTH,
        height: THUMB_WIDTH,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 78 })
      .toBuffer();
    return { jpeg: data, thumb, width: info.width, height: info.height };
  } catch (error) {
    throw new ValidationError(
      "That image could not be read. Try taking the photo again.",
      {
        cause: error,
      },
    );
  }
}

// --- Barcodes ------------------------------------------------------------------------

const BARCODE_FORMATS = [
  "QRCode",
  "DataMatrix",
  "EAN13",
  "EAN8",
  "UPCA",
  "Code128",
] as const;
const MAX_SYMBOLS = 20;
const MAX_DECODED_TEXT = 2000;

type ZxingReader = typeof import("zxing-wasm/reader");

let zxingLoading: Promise<ZxingReader> | undefined;

/** The reader's .wasm in node_modules, traced into the standalone build by next.config.ts. */
function zxingWasmPath(): string {
  return path.join(
    process.cwd(),
    "node_modules",
    "zxing-wasm",
    "dist",
    "reader",
    "zxing_reader.wasm",
  );
}

/**
 * Loads zxing-wasm once. The wasm binary is read from disk and handed over as
 * `wasmBinary`, so nothing is fetched: by default the library points at a CDN.
 * `locateFile` is replaced too (overrides are atomic) so no CDN URL is ever built.
 */
function loadZxing(): Promise<ZxingReader> {
  zxingLoading ??= (async () => {
    const mod = await import("zxing-wasm/reader");
    const file = await readFile(zxingWasmPath());
    const wasmBinary = file.buffer.slice(
      file.byteOffset,
      file.byteOffset + file.byteLength,
    ) as ArrayBuffer;
    mod.prepareZXingModule({
      overrides: {
        wasmBinary,
        locateFile: (name: string, prefix: string) => prefix + name,
      },
    });
    return mod;
  })().catch((error) => {
    zxingLoading = undefined;
    throw error;
  });
  return zxingLoading;
}

let decodeTail: Promise<unknown> = Promise.resolve();

/** Runs jobs strictly one after another; a failed job does not block the next. */
function exclusive<T>(job: () => Promise<T>): Promise<T> {
  const run = decodeTail.then(job, job);
  decodeTail = run.catch(() => undefined);
  return run;
}

async function decodeNow(jpeg: Uint8Array): Promise<DecodedCode[]> {
  const reader = await loadZxing();
  const { data, info } = await sharp(jpeg, {
    limitInputPixels: MAX_INPUT_PIXELS,
  })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  // Node has no ImageData class; the reader only reads data, width and height.
  const pixels = {
    data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength),
    width: info.width,
    height: info.height,
    colorSpace: "srgb",
  } as ImageData;
  const results = await reader.readBarcodes(pixels, {
    formats: [...BARCODE_FORMATS],
    tryHarder: true,
    tryRotate: true,
    maxNumberOfSymbols: MAX_SYMBOLS,
  });
  const seen = new Set<string>();
  const found: DecodedCode[] = [];
  for (const result of results) {
    if (!result.isValid || result.text.length === 0) continue;
    if (result.text.length > MAX_DECODED_TEXT) continue;
    const key = `${result.format}\u0000${result.text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    found.push({ format: result.format, text: result.text });
  }
  return found;
}

/**
 * Barcodes and QR codes in a normalised image. One decode at a time per
 * process, each given BARCODE_TIMEOUT_MS. Failing to decode is not an error:
 * any problem, including the timeout, yields an empty list.
 *
 * The timeout bounds how long the caller waits. The decoder itself is
 * synchronous WebAssembly and cannot be interrupted, so a pathological image
 * is abandoned, not stopped.
 */
export function decodeBarcodes(jpeg: Uint8Array): Promise<DecodedCode[]> {
  return exclusive(async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        decodeNow(jpeg),
        new Promise<DecodedCode[]>((resolve) => {
          timer = setTimeout(() => {
            console.warn(
              `[media] barcode decoding gave up after ${BARCODE_TIMEOUT_MS} ms`,
            );
            resolve([]);
          }, BARCODE_TIMEOUT_MS);
        }),
      ]);
    } catch (error) {
      console.warn(
        `[media] barcode decoding failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return [];
    } finally {
      if (timer) clearTimeout(timer);
    }
  });
}

// --- Rows ----------------------------------------------------------------------------

const photoUrls = (id: string) => ({
  url: `/media/${id}/full.jpg`,
  thumbUrl: `/media/${id}/thumb.webp`,
});

const decodedSchema = z.array(
  z.object({ format: z.string(), text: z.string() }),
);

function toInfo(row: PhotoRow, primaryOfItem: string | null): PhotoInfo {
  const decoded = decodedSchema.safeParse(row.decoded);
  return {
    id: row.id,
    kind: row.kind,
    width: row.width,
    height: row.height,
    bytes: row.bytes,
    mime: row.mime,
    itemId: row.itemId,
    locationId: row.locationId,
    intakeId: row.intakeId,
    decoded: decoded.success ? decoded.data : [],
    createdAt: row.createdAt,
    ...photoUrls(row.id),
    isPrimary: primaryOfItem === row.id,
  };
}

const uuid = z.uuid();

async function getRow(db: Database, photoId: string): Promise<PhotoRow> {
  if (!uuid.safeParse(photoId).success)
    throw new NotFoundError("Photo not found");
  const [row] = await db.select().from(photos).where(eq(photos.id, photoId));
  if (!row) throw new NotFoundError("Photo not found");
  return row;
}

async function primaryPhotoOf(
  db: Database,
  itemId: string | null,
): Promise<string | null> {
  if (!itemId) return null;
  const [row] = await db
    .select({ id: items.primaryPhotoId })
    .from(items)
    .where(eq(items.id, itemId));
  return row?.id ?? null;
}

async function assertTargetsExist(
  db: Database,
  targets: { itemId?: string; locationId?: string; intakeId?: string },
): Promise<void> {
  const check = async (
    id: string | undefined,
    what: string,
    exists: (id: string) => Promise<boolean>,
  ) => {
    if (id === undefined) return;
    if (!uuid.safeParse(id).success || !(await exists(id))) {
      throw new NotFoundError(`${what} not found`);
    }
  };
  await check(targets.itemId, "Item", async (id) => {
    const [row] = await db
      .select({ id: items.id })
      .from(items)
      .where(eq(items.id, id));
    return row !== undefined;
  });
  await check(targets.locationId, "Location", async (id) => {
    const [row] = await db
      .select({ id: locations.id })
      .from(locations)
      .where(eq(locations.id, id));
    return row !== undefined;
  });
  await check(targets.intakeId, "Intake", async (id) => {
    const [row] = await db
      .select({ id: intakes.id })
      .from(intakes)
      .where(eq(intakes.id, id));
    return row !== undefined;
  });
}

function defaultKind(input: StorePhotoInput): PhotoKind {
  if (input.kind) return input.kind;
  if (input.intakeId) return "packaging";
  if (input.itemId) return "item";
  if (input.locationId) return "location";
  return "other";
}

/**
 * Points the target at the photo. A new photo becomes an item's primary photo
 * or a location's photo only when that target has none yet.
 *
 * A photo is never moved away from its owner. Photos are de-duplicated by the
 * hash of the upload, so one row serves every upload of the same bytes; if
 * that row already belongs to another item (or location, or a live draft),
 * overwriting the column would empty the first owner's gallery and leave its
 * primary photo pointing at a photo that is no longer in its list. Instead the
 * update is conditional (the column is still empty, or already names this
 * target) and a photo that is taken elsewhere is a ConflictError that names
 * the existing attachment. The condition is part of the UPDATE, so two
 * concurrent uploads cannot both win.
 *
 * An intake target is stricter: besides a different live (draft) intake, a
 * photo that is already on an item or a location is refused, because the
 * intake's commit could not attach it to the new item and the new item would
 * silently get no photo.
 */
async function link(
  db: Database,
  photoId: string,
  targets: { itemId?: string; locationId?: string; intakeId?: string },
): Promise<void> {
  const set: Partial<typeof photos.$inferInsert> = {};
  if (targets.itemId) set.itemId = targets.itemId;
  if (targets.locationId) set.locationId = targets.locationId;
  if (targets.intakeId) set.intakeId = targets.intakeId;
  if (Object.keys(set).length === 0) return;

  const conditions = [eq(photos.id, photoId)];
  if (targets.itemId) {
    conditions.push(
      or(isNull(photos.itemId), eq(photos.itemId, targets.itemId)) as SQL,
    );
  }
  if (targets.locationId) {
    conditions.push(
      or(
        isNull(photos.locationId),
        eq(photos.locationId, targets.locationId),
      ) as SQL,
    );
  }
  if (targets.intakeId) {
    conditions.push(
      or(
        isNull(photos.intakeId),
        eq(photos.intakeId, targets.intakeId),
        sql`exists (select 1 from ${intakes} where ${intakes.id} = ${photos.intakeId} and ${intakes.status} <> 'draft')`,
      ) as SQL,
    );
    if (!targets.itemId) conditions.push(isNull(photos.itemId));
    if (!targets.locationId) conditions.push(isNull(photos.locationId));
  }
  const updated = await db
    .update(photos)
    .set(set)
    .where(and(...conditions))
    .returning({ id: photos.id });
  if (updated.length === 0) {
    const [row] = await db.select().from(photos).where(eq(photos.id, photoId));
    if (!row) {
      // Removed between the lookup and here (housekeeping, or a delete).
      throw new ConflictError("The photo was removed; upload it again");
    }
    throw new ConflictError(conflictMessage(row, targets), {
      details: {
        photoId: row.id,
        itemId: row.itemId,
        locationId: row.locationId,
        intakeId: row.intakeId,
      },
    });
  }
  if (targets.itemId) {
    await db
      .update(items)
      .set({ primaryPhotoId: photoId })
      .where(and(eq(items.id, targets.itemId), isNull(items.primaryPhotoId)));
  }
  if (targets.locationId) {
    await db
      .update(locations)
      .set({ photoId })
      .where(
        and(eq(locations.id, targets.locationId), isNull(locations.photoId)),
      );
  }
}

function conflictMessage(
  row: PhotoRow,
  targets: { itemId?: string; locationId?: string; intakeId?: string },
): string {
  if (targets.itemId && row.itemId && row.itemId !== targets.itemId) {
    return "That photo is already attached to a different item";
  }
  if (
    targets.locationId &&
    row.locationId &&
    row.locationId !== targets.locationId
  ) {
    return "That photo is already attached to a different location";
  }
  if (targets.intakeId && (row.itemId || row.locationId)) {
    return row.itemId
      ? "That photo is already attached to an item"
      : "That photo is already attached to a location";
  }
  return "That photo is already attached to a different draft";
}

// --- Public API ----------------------------------------------------------------------

/**
 * Validates, normalises and stores a photo, then reads barcodes from it.
 * The same uploaded bytes return the existing row, linked to the new target
 * when one is given and that target is free. Throws PhotoTooLargeError,
 * ValidationError (type, HEIC, unreadable image), NotFoundError (target does
 * not exist) or ConflictError (the same picture is already attached to a
 * different item or location; `details` names the existing attachment).
 */
export async function storePhoto(
  db: Database,
  input: StorePhotoInput,
): Promise<StoredPhoto> {
  const { bytes } = input;
  if (bytes.byteLength > MAX_PHOTO_BYTES) {
    throw new PhotoTooLargeError("That photo is larger than 15 MB.", {
      details: { maxBytes: MAX_PHOTO_BYTES },
    });
  }
  if (bytes.byteLength === 0) throw new ValidationError("The file is empty.");
  if (input.kind !== undefined && !PHOTO_KINDS.includes(input.kind)) {
    throw new ValidationError("Unknown photo kind");
  }
  const type = detectImageType(bytes);
  if (type === "heic") throw new ValidationError(HEIC_HELP);
  if (type === "unknown") throw new ValidationError(UNSUPPORTED_TYPE_MESSAGE);

  const targets = {
    itemId: input.itemId,
    locationId: input.locationId,
    intakeId: input.intakeId,
  };
  await assertTargetsExist(db, targets);

  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const existing = await findBySha(db, sha256);
  if (existing) return finishDuplicate(db, existing, targets);

  const normalised = await normaliseImage(bytes);
  const { storageKey, thumbKey } = storageKeysFor(sha256);
  const root = mediaDir();
  await writeAtomically(resolveMediaPath(root, storageKey), normalised.jpeg);
  await writeAtomically(resolveMediaPath(root, thumbKey), normalised.thumb);

  const decoded =
    input.decode === false ? [] : await decodeBarcodes(normalised.jpeg);

  let row: PhotoRow | undefined;
  try {
    [row] = await db
      .insert(photos)
      .values({
        sha256,
        storageKey,
        thumbKey,
        mime: "image/jpeg",
        width: normalised.width,
        height: normalised.height,
        bytes: normalised.jpeg.byteLength,
        kind: defaultKind(input),
        ...targets,
        decoded,
      })
      .onConflictDoNothing({ target: photos.sha256 })
      .returning();
  } catch (error) {
    throw translateDbError(error);
  }
  if (!row) {
    // A concurrent upload of the same bytes won the insert.
    const winner = await findBySha(db, sha256);
    if (!winner)
      throw new ConflictError("The photo could not be stored; try again");
    return finishDuplicate(db, winner, targets);
  }
  await link(db, row.id, targets);
  const info = await infoFor(db, row.id);
  return { ...info, duplicate: false };
}

async function findBySha(
  db: Database,
  sha256: string,
): Promise<PhotoRow | undefined> {
  const [row] = await db.select().from(photos).where(eq(photos.sha256, sha256));
  return row;
}

async function finishDuplicate(
  db: Database,
  row: PhotoRow,
  targets: { itemId?: string; locationId?: string; intakeId?: string },
): Promise<StoredPhoto> {
  await link(db, row.id, targets);
  const info = await infoFor(db, row.id);
  return { ...info, duplicate: true };
}

async function infoFor(db: Database, photoId: string): Promise<PhotoInfo> {
  const row = await getRow(db, photoId);
  return toInfo(row, await primaryPhotoOf(db, row.itemId));
}

/** One photo as the API describes it. */
export function getPhoto(db: Database, photoId: string): Promise<PhotoInfo> {
  return infoFor(db, photoId);
}

/** Attaches an existing photo to an item, location or intake. A photo that belongs to another item or location is a ConflictError. */
export async function attachPhoto(
  db: Database,
  photoId: string,
  target: PhotoTarget,
): Promise<PhotoInfo> {
  await getRow(db, photoId);
  await assertTargetsExist(db, target);
  await link(db, photoId, target);
  return infoFor(db, photoId);
}

/**
 * Detaches a photo from the target if it is attached there. An item's primary
 * photo or a location's photo that pointed at it is cleared. Returns whether
 * anything changed. The photo itself stays; deletePhoto removes it.
 */
export async function detachPhoto(
  db: Database,
  photoId: string,
  target: PhotoTarget,
): Promise<boolean> {
  await getRow(db, photoId);
  let changed = false;
  if ("itemId" in target) {
    const updated = await db
      .update(photos)
      .set({ itemId: null })
      .where(and(eq(photos.id, photoId), eq(photos.itemId, target.itemId)))
      .returning({ id: photos.id });
    changed = updated.length > 0;
    await db
      .update(items)
      .set({ primaryPhotoId: null })
      .where(
        and(eq(items.id, target.itemId), eq(items.primaryPhotoId, photoId)),
      );
  } else if ("locationId" in target) {
    const updated = await db
      .update(photos)
      .set({ locationId: null })
      .where(
        and(eq(photos.id, photoId), eq(photos.locationId, target.locationId)),
      )
      .returning({ id: photos.id });
    changed = updated.length > 0;
    await db
      .update(locations)
      .set({ photoId: null })
      .where(
        and(
          eq(locations.id, target.locationId),
          eq(locations.photoId, photoId),
        ),
      );
  } else {
    const updated = await db
      .update(photos)
      .set({ intakeId: null })
      .where(and(eq(photos.id, photoId), eq(photos.intakeId, target.intakeId)))
      .returning({ id: photos.id });
    changed = updated.length > 0;
  }
  return changed;
}

/**
 * Makes `photoId` the item's primary photo (or clears it with null). A photo
 * not yet attached to any item is attached to this one; a photo that belongs
 * to a different item is a conflict.
 */
export async function setPrimaryPhoto(
  db: Database,
  itemId: string,
  photoId: string | null,
): Promise<void> {
  await assertTargetsExist(db, { itemId });
  if (photoId === null) {
    await db
      .update(items)
      .set({ primaryPhotoId: null })
      .where(eq(items.id, itemId));
    return;
  }
  const row = await getRow(db, photoId);
  if (row.itemId !== null && row.itemId !== itemId) {
    throw new ConflictError("That photo belongs to a different item");
  }
  if (row.itemId === null) {
    await db.update(photos).set({ itemId }).where(eq(photos.id, photoId));
  }
  await db
    .update(items)
    .set({ primaryPhotoId: photoId })
    .where(eq(items.id, itemId));
}

/** Photos attached to a target, oldest first. */
export async function listPhotos(
  db: Database,
  target: PhotoTarget,
): Promise<PhotoInfo[]> {
  let where: ReturnType<typeof eq>;
  let primary: string | null = null;
  if ("itemId" in target) {
    where = eq(photos.itemId, target.itemId);
    primary = await primaryPhotoOf(db, target.itemId);
  } else if ("locationId" in target) {
    where = eq(photos.locationId, target.locationId);
  } else {
    where = eq(photos.intakeId, target.intakeId);
  }
  const rows = await db
    .select()
    .from(photos)
    .where(where)
    .orderBy(photos.createdAt, photos.id);
  return rows.map((row) => toInfo(row, primary));
}

/** The part of a photo row the file steps need. */
type PhotoFiles = Pick<PhotoRow, "id" | "storageKey" | "thumbKey">;

/** True when a row other than `row` names this storage key or thumb key. */
async function filesShared(db: Database, row: PhotoFiles): Promise<boolean> {
  const others = await db
    .select({ id: photos.id })
    .from(photos)
    .where(
      and(
        ne(photos.id, row.id),
        or(
          eq(photos.storageKey, row.storageKey),
          eq(photos.thumbKey, row.thumbKey),
        ),
      ),
    )
    .limit(1);
  return others.length > 0;
}

async function removeFiles(row: PhotoFiles): Promise<void> {
  const root = mediaDir();
  for (const key of [row.storageKey, row.thumbKey]) {
    let file: string;
    try {
      file = resolveMediaPath(root, key);
    } catch {
      continue; // never delete outside the media directory
    }
    await rm(file, { force: true });
  }
}

/**
 * The conditions that make a row an orphan: attached to no item, location or
 * intake, not named by an item's primary photo or a location's photo, and
 * older than `cutoff`. Used to pick candidates and again by the DELETE itself.
 */
function orphanRow(cutoff: Date): SQL {
  return and(
    isNull(photos.itemId),
    isNull(photos.locationId),
    isNull(photos.intakeId),
    lt(photos.createdAt, cutoff),
    sql`not exists (select 1 from ${items} where ${items.primaryPhotoId} = ${photos.id})`,
    sql`not exists (select 1 from ${locations} where ${locations.photoId} = ${photos.id})`,
  ) as SQL;
}

/** Deletes the row and, when no other row uses them, the files. */
export async function deletePhoto(
  db: Database,
  photoId: string,
): Promise<{ filesRemoved: boolean }> {
  const row = await getRow(db, photoId);
  await db.delete(photos).where(eq(photos.id, photoId));
  return { filesRemoved: await removeFilesIfUnshared(db, row) };
}

/**
 * Removes a deleted photo row's files unless another row names them (the same
 * bytes are one pair of files). For a caller that deleted the row inside its
 * own transaction and removes the files once that has committed. Returns
 * whether the files were removed.
 */
export async function removeFilesIfUnshared(
  db: Database,
  row: PhotoFiles,
): Promise<boolean> {
  if (await filesShared(db, row)) return false;
  await removeFiles(row);
  return true;
}

/**
 * Locates a photo's file for the serving route. Throws NotFoundError when the
 * id is unknown or the file is missing from disk.
 */
export async function openPhoto(
  db: Database,
  photoId: string,
  variant: PhotoVariant,
): Promise<OpenedPhoto> {
  const row = await getRow(db, photoId);
  const key = variant === "full" ? row.storageKey : row.thumbKey;
  let file: string;
  try {
    file = resolveMediaPath(mediaDir(), key);
  } catch {
    throw new NotFoundError("Photo not found");
  }
  let size: number;
  try {
    const info = await stat(/* turbopackIgnore: true */ file);
    if (!info.isFile()) throw new Error("not a file");
    size = info.size;
  } catch {
    throw new NotFoundError("Photo not found");
  }
  return {
    path: file,
    mime: variant === "full" ? "image/jpeg" : "image/webp",
    bytes: size,
    etag: `"${row.id}-${variant}"`,
  };
}

// --- Housekeeping --------------------------------------------------------------------

async function* mediaFiles(
  root: string,
): AsyncGenerator<{ file: string; key: string | null; name: string }> {
  let level1: string[];
  try {
    level1 = await readdir(root);
  } catch {
    return;
  }
  for (const a of level1) {
    if (!/^[0-9a-f]{2}$/.test(a)) continue;
    let level2: string[];
    try {
      level2 = await readdir(path.join(root, a));
    } catch {
      continue;
    }
    for (const b of level2) {
      if (!/^[0-9a-f]{2}$/.test(b)) continue;
      let names: string[];
      try {
        names = await readdir(path.join(root, a, b));
      } catch {
        continue;
      }
      for (const name of names) {
        const key = `${a}/${b}/${name}`;
        yield {
          file: path.join(root, a, b, name),
          key: KEY_PATTERN.test(key) ? key : null,
          name,
        };
      }
    }
  }
}

/**
 * Removes what nothing refers to:
 *  - files on disk with no row (older than an hour, so an upload in flight is safe);
 *  - interrupted temp files (same age rule);
 *  - rows attached to no item, location or intake and older than 30 days
 *    (counted from the upload), together with their files. Inside a
 *    transaction the files of deleted rows are removed by the next run, once
 *    the deletion has committed.
 * Files that do not look like ours are left alone. Returns what was removed.
 */
export async function cleanupOrphanMedia(
  db: Database,
  now: Date = new Date(),
): Promise<CleanupCounts> {
  const counts: CleanupCounts = { orphanFiles: 0, tempFiles: 0, orphanRows: 0 };

  // Rows first, so files they leave behind are not counted twice.
  const cutoff = new Date(
    now.getTime() - ORPHAN_ROW_AGE_DAYS * 24 * 60 * 60 * 1000,
  );
  // Housekeeping runs this inside its long transaction (a savepoint). What the
  // transaction deletes is not final until it commits, but a removed file never
  // comes back, so in a transaction the files of deleted rows are left for the
  // next run (they are then rows-less files, which the file pass below removes).
  // On a plain connection every statement commits at once and the files go now.
  const inTransaction = db instanceof PgTransaction;
  const deletedKeys = new Set<string>();

  // Lock the candidates (skipping rows another transaction is working on, for
  // example a re-upload that is linking one right now), then delete each one
  // only if it is still an orphan. A photo attached or referenced in the
  // meantime fails the conditions and is simply kept.
  const candidates = await db
    .select({ id: photos.id })
    .from(photos)
    .where(orphanRow(cutoff))
    .for("update", { skipLocked: true });
  for (const { id } of candidates) {
    const [row] = await db
      .delete(photos)
      .where(and(eq(photos.id, id), orphanRow(cutoff)))
      .returning();
    if (!row) continue;
    counts.orphanRows += 1;
    deletedKeys.add(row.storageKey);
    deletedKeys.add(row.thumbKey);
    if (!inTransaction && !(await filesShared(db, row))) await removeFiles(row);
  }

  const known = new Set<string>(inTransaction ? deletedKeys : []);
  const rows = await db
    .select({ storageKey: photos.storageKey, thumbKey: photos.thumbKey })
    .from(photos);
  for (const row of rows) {
    known.add(row.storageKey);
    known.add(row.thumbKey);
  }

  const root = mediaDir();
  const youngerThan = now.getTime() - ORPHAN_FILE_GRACE_MS;
  for await (const entry of mediaFiles(root)) {
    const isTemp = entry.name.startsWith(TEMP_PREFIX);
    if (!isTemp && (entry.key === null || known.has(entry.key))) continue;
    let info: Awaited<ReturnType<typeof stat>>;
    try {
      info = await stat(entry.file);
    } catch {
      continue;
    }
    if (!info.isFile() || info.mtimeMs > youngerThan) continue;
    await rm(entry.file, { force: true });
    if (isTemp) counts.tempFiles += 1;
    else counts.orphanFiles += 1;
  }
  return counts;
}
