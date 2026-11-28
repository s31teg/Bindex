import { route } from "@/server/http";
import {
  availabilityInputSchema,
  checkAvailability,
} from "@/server/services/availability";

/**
 * POST /api/v1/availability: "do I have what this list needs?". A POST because
 * the list is a body; it changes nothing, so a read token may use it.
 */
export const POST = route({
  scope: "read",
  body: availabilityInputSchema,
  handler: ({ db, body }) => checkAvailability(db, body),
});
