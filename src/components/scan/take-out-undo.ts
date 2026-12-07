import type { ToastApi } from "@/components/ui/toast";
import { NoAnswerError, withDeadline } from "./take-keys";
import {
  type AnswerError,
  isAlreadyUndone,
  undoAnswerShown,
  undoToast,
} from "./take-out-model";
import type { ScanItem, TakeOutView } from "./types";

/**
 * Undo on the green pop-up of a take. It lives apart from the sheet because the sheet is gone by the time Undo is
 * pressed. It says what happened in a pop-up of its own, with the words of `undoToast`, and whether to show it at all
 * is `undoAnswerShown`'s rule. The two server actions are passed in and only their types are known here, so it runs
 * without the server.
 */

type Answer<T> = { ok: true; data: T } | { ok: false; error: AnswerError };

export type UndoCalls = {
  /** `undoFromScan`: puts back the movement and answers with the part after it. */
  undo: (input: {
    movementId: number;
    itemId: string;
  }) => Promise<Answer<{ item: ScanItem }>>;
  /** `takeOutViewAction`: the part as it is now, to read the count when the movement was already undone. */
  view: (input: {
    itemId: string;
    locationId: string;
  }) => Promise<Answer<{ view: TakeOutView }>>;
};

export type TakenMovement = {
  itemId: string;
  /** The place the pieces came from: the undo puts them back there. */
  locationId: string;
  movementId: number;
  removed: number;
};

const lostKind = (error: unknown): "silent" | "thrown" =>
  error instanceof NoAnswerError ? "silent" : "thrown";

type UndoAnswer = Parameters<typeof undoToast>[0];

/** What Undo answered, and for "already undone" the part read again (null when it could not be read). */
async function answerOf(
  take: TakenMovement,
  calls: UndoCalls,
): Promise<{ answer: UndoAnswer; fresh: ScanItem | null }> {
  let answer: Answer<{ item: ScanItem }>;
  try {
    answer = await withDeadline(
      calls.undo({ movementId: take.movementId, itemId: take.itemId }),
    );
  } catch (error) {
    return { answer: { thrown: lostKind(error) }, fresh: null };
  }
  if (answer.ok) {
    return { answer: { ok: true, item: answer.data.item }, fresh: null };
  }
  if (!isAlreadyUndone(answer.error, take.movementId)) {
    return { answer, fresh: null };
  }
  // Undone elsewhere (the part's page): it counts as put back, with the count as it is now.
  try {
    const read = await withDeadline(
      calls.view({ itemId: take.itemId, locationId: take.locationId }),
    );
    return { answer, fresh: read.ok ? read.data.view.item : null };
  } catch {
    return { answer, fresh: null };
  }
}

/**
 * Runs the Undo of a take and says what came of it. With a newer pop-up showing when the answer is in, only an error
 * is shown: a success would read as being about the newer one. Never throws.
 */
export async function undoTaken(
  toast: Pick<ToastApi, "show" | "currentId">,
  take: TakenMovement,
  calls: UndoCalls,
): Promise<void> {
  const { answer, fresh } = await answerOf(take, calls);
  const out = undoToast(answer, take.movementId, take.removed, fresh);
  if (undoAnswerShown(out, toast.currentId() !== null)) toast.show(out);
}
