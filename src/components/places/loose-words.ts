import type { LooseNote } from "@/lib/loose";

/**
 * Every sentence of the Loose contents card and its three sheets (design-spec
 * amendment 42, design/screens.md M23 to M26), kept in one place so the words
 * are tested as words. Nothing here depends on the browser.
 */

export const LOOSE_EYEBROW = "Loose contents";

/** "Loose contents of Drawer 2": the drawer's own card, beside its bin card. */
export const looseEyebrowOf = (name: string) => `Loose contents of ${name}`;

/** "1 thing", "6 things". */
export const thingsPhrase = (count: number) =>
  `${count} ${count === 1 ? "thing" : "things"}`;

// --- Resting states ------------------------------------------------------------------------

export const NOTHING_YET =
  "Things kept here without counting: a photo, a short list of names, or both. Inventory search finds them.";
export const CLAUDE_CAN_SUGGEST =
  "With a photo, Claude can suggest the list when you ask.";
/** The sentence beside "Read the photo", every time the button is shown. */
export const READ_SENTENCE =
  "Read the photo sends it to Anthropic, and Claude suggests names for what it shows. Nothing is saved until you press Save list.";
/** No key: the button is not shown and nothing says Claude suggests anything. */
export const NOT_READ_HERE =
  "Photos are not read on this server. Type what is in it.";
export const NO_CREDIT_LINE =
  "The last reading found no credit on the Anthropic account behind this server's API key. Type the list, or read again once credit is added.";

export const photoFrom = (date: string) => `Photo from ${date}`;
export const notCountedUpdated = (date: string | null) =>
  date ? `Not counted · updated ${date}` : "Not counted";
export const NOT_COUNTED = "Not counted";
export const PHOTO_NEWER = "This photo is newer than the list.";
export const unarchiveFirst = (name: string) =>
  `Unarchive ${name} to change its photo or list.`;
export const showAll = (count: number) => `Show all ${count}`;
export const andMore = (count: number) => `and ${count} more`;

// --- Reading ---------------------------------------------------------------------------------

export const READING_NOW = "Reading the photo…";
export const READING_LEAVE =
  "Sent to Anthropic. It can take up to a minute. You can leave this page: the suggestion waits here.";
export const READING_ELSEWHERE =
  "This photo is already being read on another device or tab. The suggestion appears here when it is ready.";
/** The contract's sentence for a reading that failed in a way nothing names (6.5, "Anything else thrown"): the answer was lost, or none was worded. */
export const READ_FAILED_FALLBACK =
  "Reading the photo failed. Try again, or type the list.";

export const suggestedOn = (count: number, date: string) =>
  `Claude suggested ${thingsPhrase(count)} from this photo on ${date}. Nothing is saved yet.`;
export const NAMED_NOTHING = "Claude could not name anything in this photo.";
export const RETAKE_OR_TYPE = "Retake it, or type the list.";

const NOTE: Record<LooseNote, string> = {
  too_dark: "The photo looks too dark to see everything.",
  blurred: "The photo looks blurred.",
  nothing_seen: "Nothing could be made out in the photo.",
};
export const noteSentence = (note: LooseNote) => NOTE[note];

// --- Uploading -----------------------------------------------------------------------------------

export type UploadStage = "preparing" | "uploading" | "retrying";

/** "Preparing the photo…", "Uploading the photo… 40%", "Trying again…". */
export function uploadingText(stage: UploadStage, fraction: number): string {
  if (stage === "preparing") return "Preparing the photo…";
  if (stage === "retrying") return "Trying again…";
  const percent = Math.round(Math.min(Math.max(fraction, 0), 1) * 100);
  return percent > 0
    ? `Uploading the photo… ${percent}%`
    : "Uploading the photo…";
}

export const UPLOAD_NETWORK =
  "The photo was not uploaded. Check the connection, then press Try again.";
export const uploadDuplicate = (name: string) =>
  `That picture is already the photo of another place. Take a new photo for ${name}.`;

/** The server's own sentence, with its full stop made sure of. */
export function uploadRefused(message: string): string {
  const text = message.trim();
  const sentence = /[.!?]$/.test(text) ? text : `${text}.`;
  return `The photo was not uploaded. ${sentence}`;
}

// --- Toasts ------------------------------------------------------------------------------------------

export const photoAdded = (name: string) => `Photo added to ${name}.`;
export const photoReplaced = (name: string) => `Photo of ${name} replaced.`;
export const listSaved = (name: string, empty: boolean) =>
  empty ? `Cleared the list of ${name}.` : `Saved the list of ${name}.`;
export const photoRemoved = (name: string) => `Removed the photo of ${name}.`;
export const lineRemoved = (line: string, name: string) =>
  `Removed ${line} from the list of ${name}.`;
export const UNDONE = "Undone.";

// --- The bin card's accessible names (the visible words come first) -------------------------------------------

export const BIN_CARD_LABELS = {
  take: "Take photo",
  type: "Type a list",
  edit: "Edit list",
  retake: "Retake photo",
  read: "Read the photo",
  review: "Review the suggestion",
  readAgain: "Read again",
} as const;

/** "Take photo of Bin 4", "Type a list for Bin 4", "Edit list of Bin 4" ... */
export function binCardLabel(
  action: keyof typeof BIN_CARD_LABELS,
  binName: string,
): string {
  const label = BIN_CARD_LABELS[action];
  switch (action) {
    case "type":
    case "review":
    case "readAgain":
      return `${label} for ${binName}`;
    default:
      return `${label} of ${binName}`;
  }
}

export const openPhotoLabel = (name: string) => `Open the photo of ${name}`;
export const looseListLabel = (name: string) => `Loose contents of ${name}`;

// --- M24, the checklist sheet ------------------------------------------------------------------------------------

export const editorTitle = (name: string) => `What is in ${name}`;
export const editorDescription = (suggested: number | null) =>
  suggested === null
    ? "Ticked things are on the list after Save list."
    : `Claude suggested ${thingsPhrase(suggested)} from the photo. Untick anything wrong or private: only ticked things are saved.`;
export const EDITOR_LEGEND = "On the list";
export const EDITOR_EMPTY = "Nothing on the list yet.";
export const ADD_LABEL = "Add a thing";
export const ADD_HELP =
  "Commas or new lines add several. No counts needed: type “USB sticks ×6” if you want a number.";
export const ALREADY_THERE = "Already on the list.";
export const LIST_FULL =
  "A list holds at most 50 things. Untick one to add another.";
export const untickToSave = (over: number) =>
  `Untick ${over} to save: a list holds at most 50 things.`;
export const LINE_TOO_LONG = (line: string) =>
  `A line can be at most 80 characters: “${line.slice(0, 20)}…”.`;
export const CONFLICT_NOTICE =
  "This list was changed on another device a moment ago. Save again to replace it with yours, or Cancel to see the other one.";
export const CAPTION_NEW = "New";
export const CAPTION_NOT_SEEN = "Not seen in the photo";
export const CAPTION_TYPED = "Typed";

// --- M25, the photo sheet ----------------------------------------------------------------------------------------------

export const photoSheetTitle = (name: string) => `Photo of ${name}`;
export const photoSheetDescription = (date: string) =>
  `Added ${date}. Only people signed in to Bindex, or holding an API token, can see it.`;
export const photoAlt = (name: string, date: string) =>
  `Photo of ${name}, added ${date}`;
export const removePhotoTitle = (name: string) =>
  `Remove the photo of ${name}?`;
export const REMOVE_PHOTO_BODY =
  "The photo is deleted from this server. The list stays.";

// --- M26, the line sheet --------------------------------------------------------------------------------------------------

export const lineSheetDescription = (name: string) =>
  `On the list of ${name}. Not counted.`;
export const MAKE_ITEM_HELP =
  "Gives it a short code, a label and a count. The line leaves the list when the item is saved.";
