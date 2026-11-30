import type { ActionResult } from "@/server/actions";
import { type EditorRow, tickedLines } from "./loose-model";

/**
 * Saving the checklist, apart from the sheet that asks for it so it can be
 * tested with a fake action: what is sent, and what each answer means.
 */

export type SaveInput = {
  placeId: string;
  lines: string[];
  rev: number;
  reviewed?: string;
};

export type SaveAction = (input: SaveInput) => Promise<ActionResult<unknown>>;

export type SaveOutcome =
  | { kind: "saved"; empty: boolean }
  /** The list was changed on another device: the sheet keeps its ticks and the next Save uses `rev`. */
  | { kind: "conflict"; rev: number }
  | { kind: "failed"; message: string };

export const OFFLINE_MESSAGE =
  "Could not reach the server. Check the connection and try again.";

/**
 * Sends the ticked rows in order with the `rev` the sheet opened with (or the
 * one the last conflict carried) and, when the sheet was made from a waiting
 * suggestion, that suggestion's `at`.
 */
export async function submitList(
  save: SaveAction,
  input: {
    placeId: string;
    rows: readonly EditorRow[];
    rev: number;
    reviewed: string | null;
  },
): Promise<SaveOutcome> {
  const lines = tickedLines(input.rows);
  let result: ActionResult<unknown>;
  try {
    result = await save({
      placeId: input.placeId,
      lines,
      rev: input.rev,
      ...(input.reviewed === null ? {} : { reviewed: input.reviewed }),
    });
  } catch {
    return { kind: "failed", message: OFFLINE_MESSAGE };
  }
  if (result.ok) return { kind: "saved", empty: lines.length === 0 };
  const details = result.error.details;
  if (details?.reason === "loose-changed" && typeof details.rev === "number") {
    return { kind: "conflict", rev: details.rev };
  }
  return { kind: "failed", message: result.error.message };
}
