import { z } from "zod";
import { idOrCodeParam, locationFor, route } from "@/server/http";
import { readPlacePhoto } from "@/server/services/loose-reading";

/**
 * POST /api/v1/locations/{idOrCode}/loose-contents/read: send the place's
 * photo to Anthropic and keep the names Claude suggests as the waiting
 * suggestion. The only code that starts a reading, and only the button "Read
 * the photo" calls it. It needs the write scope because it spends the
 * account's credit.
 *
 * A route handler and not a server action: Next.js runs server actions one at
 * a time per client, and a reading that waits up to a minute would hold up
 * every other action on the page. The request's abort signal is not passed
 * on, so a caller that has gone still gets the suggestion stored.
 */
export const POST = route({
  scope: "write",
  params: z.object({ idOrCode: idOrCodeParam }),
  handler: async ({ db, params }) =>
    readPlacePhoto(db, (await locationFor(db, params.idOrCode)).id),
});
