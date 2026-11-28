import type { ActionOutcome, Note } from "@/components/printing/note";

type NoteAction = (input: unknown) => Promise<ActionOutcome<Note>>;

/** Said when a save worked but the preview could not be brought up to date. */
export const STALE_PREVIEW =
  "The preview could not be refreshed. Close this and open it again.";

/**
 * The bag quantity action for the label sheet. On an item page the server
 * re-renders the label block after a save; a sheet has no page behind it to do
 * that, so after a save that worked it loads the block again, and the preview
 * shows the quantity that will print. The result comes back only once the new
 * data is in place. If it cannot be loaded the save still stands, and the note
 * says the preview is out of date.
 */
export function reloadingAfterSave(
  save: NoteAction,
  reload: () => Promise<boolean>,
): NoteAction {
  return async (input) => {
    const saved = await save(input);
    if (!saved.ok || saved.data.tone === "fail") return saved;
    let fresh = false;
    try {
      fresh = await reload();
    } catch {
      fresh = false;
    }
    if (fresh) return saved;
    return {
      ok: true,
      data: {
        ...saved.data,
        tone: "warn",
        text: `${saved.data.text} ${STALE_PREVIEW}`,
      },
    };
  };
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
