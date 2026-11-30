import { describe, expect, it } from "vitest";
import type { RemovalState } from "@/server/services/locations";
import {
  deleteParagraph,
  removalParagraph,
  removalWarnings,
} from "./removal-warnings";

/**
 * The words of the card and its two warnings for every state of the removal
 * state. The sentences below are the service's own (locations.test.ts and the
 * database test of the card in src/app/(app)/places/removal-card.test.tsx pin
 * the service's side); here the pure function is held to them word for word.
 */

function state(over: {
  name: string;
  canDelete?: boolean;
  canArchive?: boolean;
  archived?: boolean;
  why: string | null;
  advice: string;
  archive: string;
  delete?: string;
}): RemovalState {
  return {
    id: "p",
    name: over.name,
    kind: "shelf",
    archived: over.archived ?? false,
    canDelete: over.canDelete ?? false,
    canArchive: over.canArchive ?? false,
    sentences: {
      why: over.why,
      advice: over.advice,
      refusal: null,
      delete: over.delete ?? "",
      deleteWhy: null,
      archive: over.archive,
    },
  } as unknown as RemovalState;
}

const CAN_ARCHIVE = "Archive hides it from the list and keeps its history.";

const CASES: {
  name: string;
  removal: RemovalState;
  archive: { title: string; text: string } | null;
  delete: { title: string; text: string; archiveInstead: boolean } | null;
}[] = [
  {
    name: "nothing blocks either",
    removal: state({
      name: "Shelf",
      canDelete: true,
      canArchive: true,
      why: null,
      advice: "Nothing blocks it, so it can be deleted.",
      archive: CAN_ARCHIVE,
    }),
    archive: null,
    delete: null,
  },
  {
    name: "history only: it can be archived, not deleted",
    removal: state({
      name: "Box 02",
      canArchive: true,
      why: "1 place in it has stock history (Box 02 / A1)",
      advice: "Archive it instead.",
      archive: CAN_ARCHIVE,
    }),
    archive: null,
    delete: {
      title: "Box 02 cannot be deleted",
      text: "1 place in it has stock history (Box 02 / A1). Archive it instead.",
      archiveInstead: true,
    },
  },
  {
    name: "only assigned items",
    removal: state({
      name: "Shelf",
      canArchive: true,
      why: "it has an item assigned to it",
      advice:
        "Move the item assigned to it to another place first, then it can be deleted. Or archive it instead.",
      archive: CAN_ARCHIVE,
    }),
    archive: null,
    delete: {
      title: "Shelf cannot be deleted",
      text: "It has an item assigned to it. Move the item assigned to it to another place first, then it can be deleted. Or archive it instead.",
      archiveInstead: true,
    },
  },
  {
    name: "stock on hand here",
    removal: state({
      name: "Shelf A",
      why: "it holds stock and has stock history",
      advice: "Move the stock out first, then archive it.",
      archive:
        "Shelf A holds stock, so it cannot be archived. Move the stock out first.",
    }),
    archive: {
      title: "Shelf A cannot be archived",
      text: "Shelf A holds stock, so it cannot be archived. Move the stock out first.",
    },
    delete: {
      title: "Shelf A cannot be deleted",
      text: "It holds stock and has stock history. Move the stock out first, then archive it.",
      archiveInstead: false,
    },
  },
  {
    name: "stock on hand inside",
    removal: state({
      name: "Office",
      why: "1 place in it holds stock and has stock history (Office / Shelf A)",
      advice: "Move the stock out first, then archive it.",
      archive:
        "Something inside Office holds stock, so it cannot be archived. Move that stock out first.",
    }),
    archive: {
      title: "Office cannot be archived",
      text: "Something inside Office holds stock, so it cannot be archived. Move that stock out first.",
    },
    delete: {
      title: "Office cannot be deleted",
      text: "1 place in it holds stock and has stock history (Office / Shelf A). Move the stock out first, then archive it.",
      archiveInstead: false,
    },
  },
  {
    name: "stock on hand here and inside",
    removal: state({
      name: "Box 06",
      why: "it holds stock and has stock history, and 1 place in it holds stock and has stock history (Box 06 / A1)",
      advice: "Move the stock out first, then archive it.",
      archive:
        "Box 06 and something inside it hold stock, so it cannot be archived. Move that stock out first.",
    }),
    archive: {
      title: "Box 06 cannot be archived",
      text: "Box 06 and something inside it hold stock, so it cannot be archived. Move that stock out first.",
    },
    delete: {
      title: "Box 06 cannot be deleted",
      text: "It holds stock and has stock history, and 1 place in it holds stock and has stock history (Box 06 / A1). Move the stock out first, then archive it.",
      archiveInstead: false,
    },
  },
  {
    name: "a compartment with stock",
    removal: state({
      name: "A1",
      why: "it holds stock and has stock history",
      advice:
        "Move the stock out first. A compartment that has been used stays part of its box and can be left empty.",
      archive: "A compartment is archived with its box, not on its own.",
    }),
    archive: {
      title: "A1 cannot be archived",
      text: "A compartment is archived with its box, not on its own.",
    },
    delete: {
      title: "A1 cannot be deleted",
      text: "It holds stock and has stock history. Move the stock out first. A compartment that has been used stays part of its box and can be left empty.",
      archiveInstead: false,
    },
  },
  {
    name: "a reason that already ends in a full stop is not given a second",
    removal: state({
      name: "Shelf",
      canArchive: true,
      why: "it has a stock check.",
      advice: "Archive it instead.",
      archive: CAN_ARCHIVE,
    }),
    archive: null,
    delete: {
      title: "Shelf cannot be deleted",
      text: "It has a stock check. Archive it instead.",
      archiveInstead: true,
    },
  },
  {
    name: "an archived place that cannot be deleted: Unarchive takes the place of Archive",
    removal: state({
      name: "Shelf 4",
      archived: true,
      why: "it has a stock check",
      advice: "It is already archived, so it stays out of the way.",
      archive: "It is archived.",
    }),
    archive: null,
    delete: {
      title: "Shelf 4 cannot be deleted",
      text: "It has a stock check. It is already archived, so it stays out of the way.",
      archiveInstead: false,
    },
  },
  {
    name: "an archived place that can be deleted",
    removal: state({
      name: "Shelf 5",
      archived: true,
      canDelete: true,
      why: null,
      advice: "Nothing blocks it, so it can be deleted.",
      archive: "It is archived.",
    }),
    archive: null,
    delete: null,
  },
];

describe("removalWarnings", () => {
  for (const c of CASES) {
    it(c.name, () => {
      const warnings = removalWarnings(c.removal);
      expect(warnings.archive).toEqual(
        c.archive && { ...c.archive, archiveInstead: false },
      );
      expect(warnings.delete).toEqual(c.delete);
    });
  }

  it("offers Archive instead only for a Delete that cannot happen, of a place that can be archived", () => {
    for (const c of CASES) {
      const { archive, delete: del } = removalWarnings(c.removal);
      expect(archive?.archiveInstead ?? false).toBe(false);
      expect(del?.archiveInstead ?? false).toBe(
        Boolean(del) && c.removal.canArchive,
      );
    }
  });
});

describe("the card's paragraphs", () => {
  const SAYS =
    "Archive hides it from the list and keeps its history. Delete removes it and every place inside it, and cannot be undone.";
  const plain = state({
    name: "Shelf",
    canDelete: true,
    canArchive: true,
    why: null,
    advice: "Nothing blocks it, so it can be deleted.",
    archive: CAN_ARCHIVE,
    delete:
      "Delete removes it and every place inside it. This cannot be undone.",
  });

  it("says what the buttons do and gives no reasons, in every state", () => {
    for (const c of CASES) expect(removalParagraph(c.removal)).toBe(SAYS);
    expect(removalParagraph(plain)).toBe(SAYS);
    expect(deleteParagraph(plain)).toBe(
      "Delete removes it and every place inside it, and cannot be undone.",
    );
  });

  it("repeats the service's sentence when a photo or a list goes with a delete", () => {
    const loose = state({
      name: "Shelf",
      canDelete: true,
      canArchive: true,
      why: null,
      advice: "Nothing blocks it, so it can be deleted.",
      archive: CAN_ARCHIVE,
      delete:
        "Delete removes it and every place inside it. This cannot be undone. Its photos and lists of loose contents go with it.",
    });
    expect(removalParagraph(loose)).toBe(
      `${SAYS} Its photos and lists of loose contents go with it.`,
    );
    expect(deleteParagraph(loose)).toBe(
      "Delete removes it and every place inside it, and cannot be undone. Its photos and lists of loose contents go with it.",
    );
  });
});
