import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { labelPrintJobs } from "@/server/db/schema";
import type { Database } from "@/server/db/types";

/**
 * What the print queue records of an item's labels (design-spec amendment 45).
 * Bindex knows only what it recorded: `sent` means the bytes were written to a
 * printer, `browser` that Print was pressed on the browser print page. Neither
 * proves a label came out. A different question from `labelStates` for places
 * (the newest job that is not cancelled): the owner's rule for items is "was a
 * label ever sent", so a failed retry does not hide an earlier sent label.
 */

export type ItemLabelHistory = {
  /** The newest job of the item with status sent or browser, by coalesce(sent_at, created_at). */
  lastSent: { at: Date; how: "sent" | "browser" } | null;
  /** Labels of the item waiting in Labels: the sum of copies over its failed and pending jobs (a job of 3 copies is 3 labels), 0 when there are none. */
  waiting: number;
};

/**
 * Reads `label_print_jobs` by `item_id` (there is no index on it; a workshop
 * has hundreds of jobs) and never writes. Cancelled jobs count for nothing.
 */
export async function itemLabelHistory(
  db: Database,
  itemId: string,
): Promise<ItemLabelHistory> {
  const at = sql<Date>`coalesce(${labelPrintJobs.sentAt}, ${labelPrintJobs.createdAt})`;
  const [newest] = await db
    .select({ status: labelPrintJobs.status, at })
    .from(labelPrintJobs)
    .where(
      and(
        eq(labelPrintJobs.itemId, itemId),
        inArray(labelPrintJobs.status, ["sent", "browser"]),
      ),
    )
    .orderBy(desc(at), desc(labelPrintJobs.id))
    .limit(1);
  const [waiting] = await db
    .select({ n: sql<number>`coalesce(sum(${labelPrintJobs.copies}), 0)::int` })
    .from(labelPrintJobs)
    .where(
      and(
        eq(labelPrintJobs.itemId, itemId),
        inArray(labelPrintJobs.status, ["failed", "pending"]),
      ),
    );
  return {
    lastSent:
      newest && (newest.status === "sent" || newest.status === "browser")
        ? { at: new Date(newest.at), how: newest.status }
        : null,
    waiting: waiting?.n ?? 0,
  };
}
