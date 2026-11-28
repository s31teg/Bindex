import type { ActionOutcome, Note } from "@/components/printing/note";
import { loginLocation } from "@/lib/auth-paths";

type NoteAction = (input: unknown) => Promise<ActionOutcome<Note>>;

/** Said when a save worked but the preview could not be brought up to date. */
export const STALE_PREVIEW =
  "The preview could not be refreshed. Close this and open it again.";

/**
 * The bag quantity action for the label sheet. On an item page the server
 * re-renders the label block after a save; a sheet has no page behind it to do
 * that, so after a save that worked it loads the block again, and the preview
 * shows the quantity that will print.
 *
 * The answer comes back as soon as the save has answered: the reload runs
 * after it and is not waited for, so the next save of a quantity typed
 * meanwhile does not wait for a fetch. `onReloaded` says whether the preview is
 * up to date afterwards; if it is not, the save still stands.
 */
export function reloadingAfterSave(
  save: NoteAction,
  reload: () => Promise<boolean>,
  onReloaded?: (fresh: boolean) => void,
): NoteAction {
  return async (input) => {
    const saved = await save(input);
    if (!saved.ok || saved.data.tone === "fail") return saved;
    void (async () => {
      let fresh = false;
      try {
        fresh = await reload();
      } catch {
        fresh = false;
      }
      onReloaded?.(fresh);
    })();
    return saved;
  };
}

/** What the sheet says when the label block could not be loaded. */
export type LoadFailure = {
  message: string;
  /** Where to sign in and come back to this page; null unless the session is gone. */
  signInHref: string | null;
};

/** Said when the call itself did not get through. */
export const UNREACHABLE_LOAD =
  "Could not reach Bindex. Check your connection, then try again.";

/**
 * The words for a load that failed: the action's own message ("Sign in to
 * continue", "Something went wrong."), and for an answer of "unauthorised" a
 * link to /login that returns to `returnTo` (the page's path and query).
 */
export function loadFailure(
  result: { error: { code?: string; message: string } },
  returnTo: string,
): LoadFailure {
  const signIn = result.error.code === "unauthorised";
  return {
    message: result.error.message,
    signInHref: signIn ? loginLocation(returnTo, "") : null,
  };
}

/** The message as a sentence: an action's message such as "Sign in to continue" has no full stop of its own. */
export function asSentence(message: string): string {
  const text = message.trim();
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/** The sheet's title: "Part label" or "Tool label". */
export function itemLabelTitle(kind: "part" | "tool"): string {
  return kind === "tool" ? "Tool label" : "Part label";
}

/** The button's accessible name: it holds the visible "Print label", and says which item. */
export function printLabelName(item: {
  name: string;
  spec: string | null;
}): string {
  return `Print label for ${item.name}${item.spec ? ` ${item.spec}` : ""}`;
}
