import { z } from "zod";
import { PRINT_JOB_STATUSES } from "@/lib/domain";
import { ValidationError } from "@/server/errors";
import { limitQuery, list, route } from "@/server/http";
import { jobView } from "@/server/http/views";
import { listJobs } from "@/server/printing/jobs";

/**
 * GET /api/v1/print-jobs: print history, newest first. `status` is one status
 * or several separated by commas ("failed,pending" is the waiting tray).
 */
export const GET = route({
  scope: "print",
  query: z.object({
    status: z.string().max(100).optional(),
    limit: limitQuery.optional(),
    cursor: z
      .string()
      .regex(/^\d{1,15}$/, "Invalid cursor")
      .optional(),
  }),
  handler: async ({ db, query }) => {
    const statuses = query.status
      ? query.status.split(",").map((value) => value.trim())
      : undefined;
    const valid = z.array(z.enum(PRINT_JOB_STATUSES));
    const parsed = statuses ? valid.safeParse(statuses) : undefined;
    if (parsed && !parsed.success) {
      throw new ValidationError(
        `status must be one or more of ${PRINT_JOB_STATUSES.join(", ")}`,
      );
    }
    const { jobs, nextCursor } = await listJobs(db, {
      status: parsed?.data,
      limit: query.limit,
      cursor: query.cursor === undefined ? undefined : Number(query.cursor),
    });
    return list(
      jobs.map(jobView),
      nextCursor === null ? null : String(nextCursor),
    );
  },
});
