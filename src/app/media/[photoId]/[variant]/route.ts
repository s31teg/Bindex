import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { connection } from "next/server";
import { authenticateRequest } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import {
  httpStatus,
  isAppError,
  NotFoundError,
  toErrorBody,
} from "@/server/errors";
import { openPhoto, type PhotoVariant } from "@/server/services/media";

/**
 * GET /media/<photoId>/full.jpg and /media/<photoId>/thumb.webp
 *
 * Photos are private: a signed-in session or a bearer token with the "read"
 * scope. Authentication comes first and is the same whether or not the id
 * exists, so a caller without credentials learns nothing about which photos
 * exist.
 *
 * The response is `private, no-cache`: the browser keeps a copy but asks again
 * on every view, so signing out or deleting the photo takes effect at once
 * (a long max-age would keep showing it from the cache for a year). The 304
 * path still authenticates and costs one row lookup and a stat. The ETag is
 * derived from the photo id and variant, never from the hash of the upload.
 */

const VARIANTS: Record<string, PhotoVariant> = {
  "full.jpg": "full",
  "thumb.webp": "thumb",
};

const CACHE_CONTROL = "private, no-cache";

function errorResponse(error: unknown): Response {
  if (!isAppError(error)) console.error("[media] request failed:", error);
  return Response.json(toErrorBody(error), {
    status: httpStatus(error),
    headers: { "Cache-Control": "no-store" },
  });
}

/** True when an If-None-Match header lists `etag` (weak comparison) or is `*`. */
function matchesEtag(header: string | null, etag: string): boolean {
  if (header === null) return false;
  if (header.trim() === "*") return true;
  const strip = (tag: string) => tag.trim().replace(/^W\//, "");
  return header.split(",").some((candidate) => strip(candidate) === etag);
}

export async function GET(
  request: Request,
  context: { params: Promise<{ photoId: string; variant: string }> },
): Promise<Response> {
  await connection();
  try {
    const db = getDb();
    await authenticateRequest(request, { scope: "read", db });

    const { photoId, variant: variantName } = await context.params;
    const variant = Object.hasOwn(VARIANTS, variantName)
      ? VARIANTS[variantName]
      : undefined;
    if (!variant) throw new NotFoundError("Photo not found");

    const photo = await openPhoto(db, photoId, variant);
    const headers = {
      ETag: photo.etag,
      "Cache-Control": CACHE_CONTROL,
      "X-Content-Type-Options": "nosniff",
    };
    if (matchesEtag(request.headers.get("if-none-match"), photo.etag)) {
      return new Response(null, { status: 304, headers });
    }

    const stream = Readable.toWeb(
      createReadStream(photo.path),
    ) as ReadableStream<Uint8Array>;
    const extension = variant === "full" ? "jpg" : "webp";
    return new Response(stream, {
      status: 200,
      headers: {
        ...headers,
        "Content-Type": photo.mime,
        "Content-Length": String(photo.bytes),
        "Content-Disposition": `inline; filename="${photoId}.${extension}"`,
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
