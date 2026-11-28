import { z } from "zod";
import { route, uuidParam } from "@/server/http";
import { startExtraction } from "@/server/services/intake";

/**
 * POST /api/v1/intakes/{id}/extract: start reading the photos. Answers 202 at
 * once with `extraction.status` "running"; poll GET /api/v1/intakes/{id}.
 */
export const POST = route({
  scope: "write",
  params: z.object({ id: uuidParam }),
  status: 202,
  handler: ({ db, params }) => startExtraction(db, params.id),
});
