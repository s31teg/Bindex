import { z } from "zod";
import { route, uuidParam } from "@/server/http";
import { abandonCheck } from "@/server/services/stock-checks";

/** POST /api/v1/stock-checks/{id}/abandon: close an open check without changing stock. */
export const POST = route({
  scope: "write",
  params: z.object({ id: uuidParam }),
  handler: ({ db, params }) => abandonCheck(db, params.id),
});
