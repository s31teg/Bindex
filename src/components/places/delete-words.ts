/**
 * The confirmation of a delete that can happen (design-spec amendment 44):
 * what it says for a storage box and for a bag. The warnings of a delete that
 * cannot happen stay the service's own sentences (removal-warnings.ts).
 */

import type { LocationKind } from "@/lib/domain";

export type DeleteWords = { title: string; description: string };

/**
 * The dialog's title and sentence. A printed label does not stop a delete; the
 * dialog says the label will then open nothing, only when one was sent or
 * printed (`labelSent`: the place or anything under it).
 */
export function deleteWords(
  place: { name: string; kind?: LocationKind | undefined },
  removal: {
    bagCount?: number;
    labelSent?: boolean;
    loose?: { photo: boolean; list: boolean };
  },
): DeleteWords {
  const label = removal.labelSent === true;
  const photo = removal.loose?.photo === true;
  const list = removal.loose?.list === true;
  if (place.kind === "storage_box") {
    const bags = removal.bagCount ?? 0;
    if (bags > 0) {
      return {
        title: `Delete ${place.name} and its ${bags} ${bags === 1 ? "bag" : "bags"}?`,
        description: `This removes the box and every bag in it${goesWith(photo, list, "their photos and lists", "their photos", "their lists")}.${label ? " Their printed labels will then open nothing." : ""} It cannot be undone.`,
      };
    }
    return {
      title: `Delete ${place.name}?`,
      description: `This removes it and every place inside it.${label ? " Its printed label will then open nothing." : ""} It cannot be undone.`,
    };
  }
  if (place.kind === "bag") {
    return {
      title: `Delete ${place.name}?`,
      description: `This removes it${goesWith(photo, list, "its photo and its list", "its photo", "its list")}.${label ? " Its printed label will then open nothing." : ""} It cannot be undone.`,
    };
  }
  return {
    title: `Delete ${place.name}?`,
    description:
      "This removes it and every place inside it. It cannot be undone.",
  };
}

/** ", with its photo and its list": only what there is to take; nothing, when there is nothing. */
function goesWith(
  photo: boolean,
  list: boolean,
  both: string,
  photoOnly: string,
  listOnly: string,
): string {
  if (photo && list) return `, with ${both}`;
  if (photo) return `, with ${photoOnly}`;
  if (list) return `, with ${listOnly}`;
  return "";
}
