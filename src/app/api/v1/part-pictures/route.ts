import { z } from "zod";
import { parsePictureQuery, pictureKey } from "@/lib/part-picture/url";
import { toErrorBody, ValidationError } from "@/server/errors";
import { route } from "@/server/http";
import {
  RenderQueueFullError,
  RenderSkippedError,
} from "@/server/part-pictures/queue";
import { partPictures } from "@/server/part-pictures/service";

/**
 * GET /api/v1/part-pictures?v=&type=&thread=&length=&od=&material=&size=&ratio=&scheme=
 * (`thread` is left out for a dowel pin, magnet, plunger or BT screw, which have none)
 *
 * A picture of a standard part, drawn by Bindex from the published dimensions
 * of the standard (docs/architecture.md, "Pictures of parts"), as a WebP image
 * with transparency. Needs the "read" scope or a signed-in session, like the
 * rest of the REST API. Nothing from the request becomes a path: every
 * parameter is checked against a fixed list or a number range by
 * `parsePictureQuery` (src/lib/part-picture/url.ts, the same code that builds
 * the address), and the file is found from the key built out of the checked
 * values.
 *
 * The address carries the drawing version `v`, so a picture never changes
 * under its address and the answer may be kept for a year (immutable). A
 * conditional request is answered 304 without touching the disk or drawing.
 *
 * New pictures are drawn one at a time through a queue of limited length: when
 * it is full the answer is 503 with Retry-After, and a picture still waiting
 * in the queue is not drawn when the client has already gone away.
 */

const text = z.string().max(24);
const CACHE_CONTROL = "private, max-age=31536000, immutable";

function matchesEtag(header: string | null, etag: string): boolean {
  if (header === null) return false;
  if (header.trim() === "*") return true;
  const strip = (tag: string) => tag.trim().replace(/^W\//, "");
  return header.split(",").some((candidate) => strip(candidate) === etag);
}

export const GET = route({
  scope: "read",
  query: z.object({
    v: text.optional(),
    type: text.optional(),
    thread: text.optional(),
    length: text.optional(),
    od: text.optional(),
    material: text.optional(),
    size: text.optional(),
    ratio: text.optional(),
    scheme: text.optional(),
  }),
  handler: async ({ request, query }) => {
    const parsed = parsePictureQuery(query);
    if (!parsed.ok) {
      throw new ValidationError(parsed.message, {
        details: { field: parsed.field },
      });
    }
    const etag = `"${pictureKey(parsed.request)}"`;
    const headers = {
      ETag: etag,
      "Cache-Control": CACHE_CONTROL,
      "X-Content-Type-Options": "nosniff",
    };
    if (matchesEtag(request.headers.get("if-none-match"), etag)) {
      return new Response(null, { status: 304, headers });
    }
    let picture: Awaited<ReturnType<ReturnType<typeof partPictures>["get"]>>;
    try {
      picture = await partPictures().get(parsed.request, request.signal);
    } catch (error) {
      if (error instanceof RenderQueueFullError) {
        return new Response(JSON.stringify(toErrorBody(error)), {
          status: error.status,
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
            "Retry-After": "2",
          },
        });
      }
      // The client went away while the picture waited in the line; nobody reads this.
      if (error instanceof RenderSkippedError) {
        return new Response(null, {
          status: 499,
          headers: { "Cache-Control": "no-store" },
        });
      }
      throw error;
    }
    return new Response(new Uint8Array(picture.bytes), {
      status: 200,
      headers: {
        ...headers,
        "Content-Type": "image/webp",
        "Content-Length": String(picture.bytes.length),
      },
    });
  },
});
