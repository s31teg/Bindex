import { list, route } from "@/server/http";
import {
  createIntake,
  intakeDraftPatchSchema,
  listOpenIntakes,
} from "@/server/services/intake";

/**
 * POST /api/v1/intakes: start an "add from a packaging photo" draft, with any
 * fields already known. Upload photos with POST /api/v1/photos (intakeId).
 * GET: the open drafts, most recently touched first.
 */

export const POST = route({
  scope: "write",
  body: intakeDraftPatchSchema,
  status: 201,
  handler: ({ db, body }) => createIntake(db, body),
});

export const GET = route({
  scope: "read",
  handler: async ({ db }) => list(await listOpenIntakes(db)),
});
