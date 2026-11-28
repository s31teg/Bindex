/**
 * Photos picked on /add wait here while the browser moves to the new draft's
 * page, which uploads them. The draft already exists by then, so a dropped
 * connection loses nothing the server has seen; a full page reload before
 * the upload starts loses only the picked files, and the draft stays in the
 * list of drafts to continue.
 */
const pending = new Map<string, File[]>();

export function holdFiles(intakeId: string, files: File[]): void {
  pending.set(intakeId, files);
}

export function takeFiles(intakeId: string): File[] {
  const files = pending.get(intakeId) ?? [];
  pending.delete(intakeId);
  return files;
}

/**
 * A draft that was dropped because the photos it was made for were refused
 * (already attached elsewhere, the wrong type): what /add says when the browser
 * is back there, with the draft that holds the photo when there is one.
 */
export type StartRefusal = {
  name: string;
  message: string;
  /** The other draft that already holds the photo. */
  draftId?: string;
  /** The item that already holds the photo (its draft has become an item). */
  itemId?: string;
};

let refusal: StartRefusal | null = null;

export function holdRefusal(next: StartRefusal): void {
  refusal = next;
}

export function takeRefusal(): StartRefusal | null {
  const taken = refusal;
  refusal = null;
  return taken;
}
