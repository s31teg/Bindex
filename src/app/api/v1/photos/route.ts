import { connection } from "next/server";
import { z } from "zod";
import { PHOTO_KINDS } from "@/lib/domain";
import { authenticateRequest } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import {
  httpStatus,
  isAppError,
  toErrorBody,
  ValidationError,
  validationFromZod,
} from "@/server/errors";
import { storePlacePhoto } from "@/server/services/loose-contents";
import {
  MAX_PHOTO_BYTES,
  PhotoTooLargeError,
  storePhoto,
} from "@/server/services/media";

/**
 * POST /api/v1/photos: upload one photo as multipart form data.
 *
 * Fields: `file` (required), `kind`, `itemId`, `locationId`, `intakeId`, and
 * `replace` (only "true"): with `locationId` and nothing else, the photo
 * becomes the place's photo and the one it replaces is deleted.
 * Needs the "write" scope (a bearer token) or a same-origin signed-in session.
 *
 * This path is left out of the proxy matcher (src/proxy.ts) so large uploads
 * are not buffered there; this handler is the only gate. It authenticates
 * before reading the body, refuses by Content-Length before reading anything,
 * caps the bytes actually read (a missing or false Content-Length does not
 * lift the limit) and checks the file's real size again after parsing.
 */

const NO_STORE = { "Cache-Control": "no-store" };

/** The multipart envelope (boundaries, field headers, small text fields) around a 15 MB file. */
const ENVELOPE_ALLOWANCE = 64 * 1024;
const MAX_BODY_BYTES = MAX_PHOTO_BYTES + ENVELOPE_ALLOWANCE;

const blank = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;
const optionalId = z.preprocess(blank, z.uuid().optional());

const fieldsSchema = z.object({
  kind: z.preprocess(blank, z.enum(PHOTO_KINDS).optional()),
  itemId: optionalId,
  locationId: optionalId,
  intakeId: optionalId,
  replace: z.preprocess(blank, z.literal("true").optional()),
});

function photoBody(stored: {
  id: string;
  url: string;
  thumbUrl: string;
  width: number;
  height: number;
  decoded: unknown;
}) {
  return {
    id: stored.id,
    url: stored.url,
    thumbUrl: stored.thumbUrl,
    width: stored.width,
    height: stored.height,
    decoded: stored.decoded,
  };
}

function tooLarge(): PhotoTooLargeError {
  return new PhotoTooLargeError("That photo is larger than 15 MB.", {
    details: { maxBytes: MAX_PHOTO_BYTES },
  });
}

/** Reads the body, stopping as soon as it exceeds the limit. */
async function readBodyLimited(request: Request): Promise<Uint8Array> {
  if (!request.body)
    throw new ValidationError("Send the photo as multipart form data.");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

function errorResponse(error: unknown): Response {
  if (!isAppError(error)) console.error("[photos] upload failed:", error);
  return Response.json(toErrorBody(error), {
    status: httpStatus(error),
    headers: NO_STORE,
  });
}

export async function POST(request: Request): Promise<Response> {
  await connection();
  try {
    const db = getDb();
    await authenticateRequest(request, { scope: "write", db });

    const declared = request.headers.get("content-length");
    if (declared !== null) {
      const length = Number(declared);
      if (!Number.isFinite(length) || length < 0) {
        throw new ValidationError("The Content-Length header is not valid.");
      }
      if (length > MAX_BODY_BYTES) throw tooLarge();
    }

    const contentType = request.headers.get("content-type") ?? "";
    if (!/^multipart\/form-data\s*;/i.test(contentType)) {
      throw new ValidationError(
        'Send the photo as multipart/form-data with a "file" field.',
      );
    }

    const body = await readBodyLimited(request);
    let form: FormData;
    try {
      form = await new Response(Buffer.from(body), {
        headers: { "content-type": contentType },
      }).formData();
    } catch {
      throw new ValidationError("The form data could not be read.");
    }

    const file = form.get("file");
    if (!(file instanceof Blob)) {
      throw new ValidationError('Add the photo as a "file" field.');
    }
    if (file.size > MAX_PHOTO_BYTES) throw tooLarge();

    const fields = fieldsSchema.safeParse({
      kind: form.get("kind") ?? undefined,
      itemId: form.get("itemId") ?? undefined,
      locationId: form.get("locationId") ?? undefined,
      intakeId: form.get("intakeId") ?? undefined,
      replace: form.get("replace") ?? undefined,
    });
    if (!fields.success) throw validationFromZod(fields.error);
    const { replace, ...place } = fields.data;

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (replace) {
      if (
        !place.locationId ||
        place.itemId ||
        place.intakeId ||
        (place.kind && place.kind !== "location")
      ) {
        throw new ValidationError(
          "replace takes a locationId and nothing else",
          { details: { field: "replace" } },
        );
      }
      const stored = await storePlacePhoto(db, {
        locationId: place.locationId,
        bytes,
      });
      return Response.json(
        { ...photoBody(stored), replacedPhotoId: stored.replacedPhotoId },
        { status: stored.duplicate ? 200 : 201, headers: NO_STORE },
      );
    }

    // A photo that belongs to a place only can become the place's photo (its
    // pointer is set while the place has none), and a place's photo is never
    // read for barcodes or QR codes: a code on a letter or a card in a drawer
    // is not kept as text. The answer says so even for a picture stored before.
    const ofPlaceOnly =
      Boolean(place.locationId) && !place.itemId && !place.intakeId;
    const stored = await storePhoto(db, {
      bytes,
      ...place,
      ...(ofPlaceOnly ? { decode: false } : {}),
    });
    return Response.json(
      photoBody(ofPlaceOnly ? { ...stored, decoded: [] } : stored),
      { status: stored.duplicate ? 200 : 201, headers: NO_STORE },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
