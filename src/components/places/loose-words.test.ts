import { describe, expect, it } from "vitest";
import {
  ADD_HELP,
  andMore,
  binCardLabel,
  CLAUDE_CAN_SUGGEST,
  CONFLICT_NOTICE,
  editorDescription,
  editorTitle,
  LIST_FULL,
  lineRemoved,
  lineSheetDescription,
  listSaved,
  MAKE_ITEM_HELP,
  NO_CREDIT_LINE,
  NOT_READ_HERE,
  notCountedUpdated,
  noteSentence,
  openPhotoLabel,
  photoAdded,
  photoAlt,
  photoFrom,
  photoRemoved,
  photoReplaced,
  photoSheetDescription,
  photoSheetTitle,
  READ_SENTENCE,
  READING_ELSEWHERE,
  READING_LEAVE,
  removePhotoTitle,
  suggestedOn,
  thingsPhrase,
  unarchiveFirst,
  untickToSave,
  uploadDuplicate,
  uploadingText,
  uploadRefused,
} from "./loose-words";

describe("the sentences of design/screens.md M23 to M26", () => {
  it("the card's resting words", () => {
    expect(photoFrom("3 Nov 2026")).toBe("Photo from 3 Nov 2026");
    expect(notCountedUpdated("3 Nov 2026")).toBe(
      "Not counted · updated 3 Nov 2026",
    );
    expect(unarchiveFirst("Bin 4")).toBe(
      "Unarchive Bin 4 to change its photo or list.",
    );
    expect(CLAUDE_CAN_SUGGEST).toBe(
      "With a photo, Claude can suggest the list when you ask.",
    );
  });

  it("the sentence beside Read names Anthropic and says nothing is saved until Save list", () => {
    expect(READ_SENTENCE).toBe(
      "Read the photo sends it to Anthropic, and Claude suggests names for what it shows. Nothing is saved until you press Save list.",
    );
    expect(READ_SENTENCE).toContain("Anthropic");
    expect(READ_SENTENCE).toContain(
      "Nothing is saved until you press Save list",
    );
  });

  it("with no key the words start 'Photos are not read on this server' and never say Claude suggests", () => {
    expect(NOT_READ_HERE.startsWith("Photos are not read on this server")).toBe(
      true,
    );
    expect(NOT_READ_HERE).not.toMatch(/suggest/i);
    expect(NOT_READ_HERE).toBe(
      "Photos are not read on this server. Type what is in it.",
    );
  });

  it("the no-credit line", () => {
    expect(NO_CREDIT_LINE).toBe(
      "The last reading found no credit on the Anthropic account behind this server's API key. Type the list, or read again once credit is added.",
    );
  });

  it("reading", () => {
    expect(READING_LEAVE).toBe(
      "Sent to Anthropic. It can take up to a minute. You can leave this page: the suggestion waits here.",
    );
    expect(READING_ELSEWHERE).toBe(
      "This photo is already being read on another device or tab. The suggestion appears here when it is ready.",
    );
    expect(suggestedOn(6, "3 Nov 2026")).toBe(
      "Claude suggested 6 things from this photo on 3 Nov 2026. Nothing is saved yet.",
    );
    expect(suggestedOn(1, "3 Nov 2026")).toContain("1 thing from");
  });

  it("the notes of a reading that found little", () => {
    expect(noteSentence("too_dark")).toBe(
      "The photo looks too dark to see everything.",
    );
    expect(noteSentence("blurred")).toBe("The photo looks blurred.");
    expect(noteSentence("nothing_seen")).toBe(
      "Nothing could be made out in the photo.",
    );
  });

  it("uploading", () => {
    expect(uploadingText("preparing", 0)).toBe("Preparing the photo…");
    expect(uploadingText("uploading", 0)).toBe("Uploading the photo…");
    expect(uploadingText("uploading", 0.4)).toBe("Uploading the photo… 40%");
    expect(uploadingText("uploading", 7)).toBe("Uploading the photo… 100%");
    expect(uploadingText("retrying", 0.9)).toBe("Trying again…");
  });

  it("upload failures", () => {
    expect(uploadDuplicate("Bin 4")).toBe(
      "That picture is already the photo of another place. Take a new photo for Bin 4.",
    );
    expect(uploadRefused("HEIC/HEIF photos are not supported.")).toBe(
      "The photo was not uploaded. HEIC/HEIF photos are not supported.",
    );
    expect(uploadRefused("Too big")).toBe(
      "The photo was not uploaded. Too big.",
    );
  });

  it("toasts", () => {
    expect(photoAdded("Bin 4")).toBe("Photo added to Bin 4.");
    expect(photoReplaced("Bin 4")).toBe("Photo of Bin 4 replaced.");
    expect(listSaved("Bin 4", false)).toBe("Saved the list of Bin 4.");
    expect(listSaved("Bin 4", true)).toBe("Cleared the list of Bin 4.");
    expect(photoRemoved("Bin 4")).toBe("Removed the photo of Bin 4.");
    expect(lineRemoved("Power bank", "Bin 4")).toBe(
      "Removed Power bank from the list of Bin 4.",
    );
  });

  it("the bin card's names start with the visible words and carry the bin", () => {
    expect(binCardLabel("take", "Bin 4")).toBe("Take photo of Bin 4");
    expect(binCardLabel("type", "Bin 4")).toBe("Type a list for Bin 4");
    expect(binCardLabel("edit", "Bin 4")).toBe("Edit list of Bin 4");
    expect(binCardLabel("retake", "Bin 4")).toBe("Retake photo of Bin 4");
    expect(binCardLabel("read", "Bin 4")).toBe("Read the photo of Bin 4");
    expect(binCardLabel("review", "Bin 4")).toBe(
      "Review the suggestion for Bin 4",
    );
    expect(binCardLabel("readAgain", "Bin 4")).toBe("Read again for Bin 4");
    expect(openPhotoLabel("Bin 4")).toBe("Open the photo of Bin 4");
    expect(andMore(2)).toBe("and 2 more");
  });

  it("M24", () => {
    expect(editorTitle("Bin 4")).toBe("What is in Bin 4");
    expect(editorDescription(null)).toBe(
      "Ticked things are on the list after Save list.",
    );
    expect(editorDescription(6)).toBe(
      "Claude suggested 6 things from the photo. Untick anything wrong or private: only ticked things are saved.",
    );
    expect(ADD_HELP).toBe(
      "Commas or new lines add several. No counts needed: type “USB sticks ×6” if you want a number.",
    );
    expect(LIST_FULL).toBe(
      "A list holds at most 50 things. Untick one to add another.",
    );
    expect(untickToSave(15)).toBe(
      "Untick 15 to save: a list holds at most 50 things.",
    );
    expect(CONFLICT_NOTICE).toBe(
      "This list was changed on another device a moment ago. Save again to replace it with yours, or Cancel to see the other one.",
    );
    expect(thingsPhrase(1)).toBe("1 thing");
  });

  it("M25 and M26", () => {
    expect(photoSheetTitle("Bin 4")).toBe("Photo of Bin 4");
    expect(photoSheetDescription("3 Nov 2026")).toBe(
      "Added 3 Nov 2026. Only people signed in to Bindex, or holding an API token, can see it.",
    );
    expect(photoAlt("Bin 4", "3 Nov 2026")).toBe(
      "Photo of Bin 4, added 3 Nov 2026",
    );
    expect(removePhotoTitle("Bin 4")).toBe("Remove the photo of Bin 4?");
    expect(lineSheetDescription("Bin 4")).toBe(
      "On the list of Bin 4. Not counted.",
    );
    expect(MAKE_ITEM_HELP).toBe(
      "Gives it a short code, a label and a count. The line leaves the list when the item is saved.",
    );
  });
});
