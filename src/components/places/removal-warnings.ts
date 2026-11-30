import type { RemovalState } from "@/server/services/locations";
import { sentence } from "./refusals";

/**
 * The words of the "Archive or delete" card and of the two warnings its
 * buttons open (design/design-spec.md, amendment 43). Everything a warning
 * says comes from the service's own sentences (`removal.sentences`), the ones
 * the REST refusal uses too, so the card, the warning and the API cannot
 * disagree. Nothing here is a new reason.
 */

/** The service's own last sentence of its delete text when a photo or a list goes too. */
const LOOSE_GOES_TOO = "Its photos and lists of loose contents go with it.";

/**
 * Whether the service says that a photo or a list of loose contents goes with
 * the place when it is deleted. It is the service's sentence, so the card
 * repeats it and does not work the fact out again.
 */
export function looseGoesToo(removal: RemovalState): boolean {
  return removal.canDelete && removal.sentences.delete.endsWith(LOOSE_GOES_TOO);
}

/**
 * The paragraph above the Archive and Delete buttons: what they do, and no
 * reasons. Where the service says a photo or a list goes with a delete, its
 * sentence follows.
 */
export function removalParagraph(removal: RemovalState): string {
  return withLoose(
    removal,
    "Archive hides it from the list and keeps its history. Delete removes it and every place inside it, and cannot be undone.",
  );
}

/** The paragraph under the divider of an archived place, above its Delete button. */
export function deleteParagraph(removal: RemovalState): string {
  return withLoose(
    removal,
    "Delete removes it and every place inside it, and cannot be undone.",
  );
}

function withLoose(removal: RemovalState, text: string): string {
  return looseGoesToo(removal) ? `${text} ${LOOSE_GOES_TOO}` : text;
}

/** What a warning shows: its title, its text and whether it offers "Archive instead". */
export type RemovalWarning = {
  title: string;
  text: string;
  /** Only a Delete that cannot happen, for a place that can be archived. */
  archiveInstead: boolean;
};

/** "it has stock history" becomes "It has stock history." */
function asSentence(text: string): string {
  return sentence(text.charAt(0).toUpperCase() + text.slice(1));
}

/**
 * The two warnings of a place, or null for a button that can do its job.
 *
 * - Archive that cannot happen (a place that is not archived): "<name> cannot be archived", with the
 *   service's archive sentence.
 * - Delete that cannot happen: "<name> cannot be deleted", with the reason
 *   (`sentences.why`) as a sentence of its own, then the advice
 *   (`sentences.advice`); "Archive instead" when the place can be archived.
 */
export function removalWarnings(removal: RemovalState): {
  archive: RemovalWarning | null;
  delete: RemovalWarning | null;
} {
  const { sentences, name } = removal;
  return {
    // An archived place has Unarchive in the place of Archive.
    archive:
      removal.canArchive || removal.archived
        ? null
        : {
            title: `${name} cannot be archived`,
            text: sentences.archive,
            archiveInstead: false,
          },
    delete: removal.canDelete
      ? null
      : {
          title: `${name} cannot be deleted`,
          text: [
            sentences.why ? asSentence(sentences.why) : null,
            sentences.advice,
          ]
            .filter(Boolean)
            .join(" "),
          archiveInstead: removal.canArchive,
        },
  };
}
