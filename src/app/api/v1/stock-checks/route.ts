import { z } from "zod";
import { STOCK_CHECK_STATUSES } from "@/lib/domain";
import { list, locationFor, pageQuery, route } from "@/server/http";
import { listChecks, startCheck } from "@/server/services/stock-checks";

/**
 * POST /api/v1/stock-checks: start counting a place and everything inside it
 * (`scopeLocationId` is an id or a short code). 409 when that place already
 * has an open check; its id is in `error.details.checkId`.
 * GET: checks, newest first.
 */

export const POST = route({
  scope: "write",
  body: z.object({
    scopeLocationId: z.string().min(1).max(100),
    note: z.string().optional(),
  }),
  status: 201,
  handler: async ({ db, body, actor }) =>
    startCheck(
      db,
      {
        scopeLocationId: (await locationFor(db, body.scopeLocationId)).id,
        note: body.note,
      },
      actor.label,
    ),
});

export const GET = route({
  scope: "read",
  query: z.object({
    status: z.enum(STOCK_CHECK_STATUSES).optional(),
    ...pageQuery,
  }),
  handler: async ({ db, query }) => {
    const { checks, nextCursor } = await listChecks(db, query);
    return list(checks, nextCursor);
  },
});
