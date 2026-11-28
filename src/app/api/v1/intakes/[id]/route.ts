import { z } from "zod";
import { route, uuidParam } from "@/server/http";
import {
  discardIntake,
  getIntake,
  intakeDraftPatchSchema,
  updateIntakeDraft,
} from "@/server/services/intake";

/** One intake draft: read it, edit its fields, or discard it. */

const params = z.object({ id: uuidParam });

export const GET = route({
  scope: "read",
  params,
  handler: ({ db, params }) => getIntake(db, params.id),
});

export const PATCH = route({
  scope: "write",
  params,
  body: intakeDraftPatchSchema,
  handler: ({ db, params, body }) => updateIntakeDraft(db, params.id, body),
});

export const DELETE = route({
  scope: "write",
  params,
  handler: ({ db, params }) => discardIntake(db, params.id),
});
