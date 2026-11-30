import type { RemovalState } from "@/server/services/locations";

/**
 * What a press of Archive or Delete on the "Archive or delete" card opens
 * (design-spec amendment 43), decided from the removal state the server gave
 * at the moment of the press, never from the one the page was loaded with: the
 * state changes under an open page (a label is printed, stock is moved).
 */

export type RemovalButton = "archive" | "delete";

export type RemovalOpening =
  /** Archive can happen: it happens, with no dialog. */
  | { kind: "archive-now" }
  /** Delete can happen: the confirmation. */
  | { kind: "confirm-delete" }
  /** The button cannot do its job: the warning that says why. */
  | { kind: "warning"; which: RemovalButton };

/** The opening a button calls for in a removal state. */
export function openingFor(
  button: RemovalButton,
  removal: Pick<RemovalState, "canArchive" | "canDelete">,
): RemovalOpening {
  if (button === "archive") {
    return removal.canArchive
      ? { kind: "archive-now" }
      : { kind: "warning", which: "archive" };
  }
  return removal.canDelete
    ? { kind: "confirm-delete" }
    : { kind: "warning", which: "delete" };
}
