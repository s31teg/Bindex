import { withFrom } from "@/lib/navigation/from";
import { itemPath } from "./item-path";
import type { StartRefusal } from "./pending-files";

/** How one photo of the first batch ended. */
export type BatchOutcome =
  | { name: string; ok: true }
  | {
      name: string;
      ok: false;
      retryable: boolean;
      message: string;
      heldBy?: string;
      heldByItem?: string;
    };

/**
 * Whether the draft that was made for the photos just picked should be
 * dropped: no photo made it onto it, and every one was refused by the server
 * itself (so sending it again cannot work). A draft with even one photo stays,
 * and so does a draft whose upload only failed for the network: its "Try again"
 * is still useful. Returns what /add should say, or null to keep the draft.
 */
export function refusedStart(
  outcomes: readonly BatchOutcome[],
  photosOnDraft: number,
  draftId: string,
): StartRefusal | null {
  if (photosOnDraft > 0 || outcomes.length === 0) return null;
  const first = outcomes[0];
  if (!first || first.ok) return null;
  const allRefused = outcomes.every(
    (outcome) => !outcome.ok && !outcome.retryable,
  );
  if (!allRefused) return null;
  return {
    name: first.name,
    message: first.message,
    // A photo on an item names the item: its draft is gone, so a link to the
    // draft would lead nowhere useful.
    ...(first.heldByItem
      ? { itemId: first.heldByItem }
      : first.heldBy && first.heldBy !== draftId
        ? { draftId: first.heldBy }
        : {}),
  };
}

/**
 * The link under a refusal: to the item that holds the photo, or to the draft
 * that does. `from` is the start page's own address: the item's Back comes back
 * to it.
 */
export function refusalLink(
  refusal: StartRefusal,
  from?: string | null,
): { href: string; label: string } | null {
  if (refusal.itemId) {
    return {
      href: withFrom(itemPath({ id: refusal.itemId, code: null }), from),
      label: "Open that item",
    };
  }
  if (refusal.draftId) {
    return { href: `/add/${refusal.draftId}`, label: "Open that draft" };
  }
  return null;
}
