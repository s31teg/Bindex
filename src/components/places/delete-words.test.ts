import { describe, expect, it } from "vitest";
import { deleteWords } from "./delete-words";

const BOTH = { photo: true, list: true };

describe("the delete confirmation", () => {
  it("names a storage box's bags and says their labels will open nothing only when one was sent", () => {
    expect(
      deleteWords(
        { name: "Box 07", kind: "storage_box" },
        { bagCount: 4, labelSent: true, loose: BOTH },
      ),
    ).toEqual({
      title: "Delete Box 07 and its 4 bags?",
      description:
        "This removes the box and every bag in it, with their photos and lists. Their printed labels will then open nothing. It cannot be undone.",
    });
    expect(
      deleteWords(
        { name: "Box 07", kind: "storage_box" },
        { bagCount: 4, labelSent: false, loose: BOTH },
      ).description,
    ).toBe(
      "This removes the box and every bag in it, with their photos and lists. It cannot be undone.",
    );
  });

  it("is 'Delete Box 07?' with no bag", () => {
    const words = deleteWords(
      { name: "Box 07", kind: "storage_box" },
      { bagCount: 0, labelSent: true },
    );
    expect(words.title).toBe("Delete Box 07?");
    expect(words.description).not.toContain("bag");
    expect(words.description).toContain(
      "Its printed label will then open nothing.",
    );
  });

  it("says one bag in the singular", () => {
    expect(
      deleteWords({ name: "Box 07", kind: "storage_box" }, { bagCount: 1 })
        .title,
    ).toBe("Delete Box 07 and its 1 bag?");
  });

  it("tells a bag's delete, with its photo and its list", () => {
    expect(
      deleteWords(
        { name: "Bag 1", kind: "bag" },
        { labelSent: true, loose: BOTH },
      ),
    ).toEqual({
      title: "Delete Bag 1?",
      description:
        "This removes it, with its photo and its list. Its printed label will then open nothing. It cannot be undone.",
    });
    expect(
      deleteWords(
        { name: "Bag 1", kind: "bag" },
        { labelSent: false, loose: BOTH },
      ).description,
    ).toBe(
      "This removes it, with its photo and its list. It cannot be undone.",
    );
  });

  it("leaves every other kind's words as they were", () => {
    for (const kind of ["room", "drawer", "box", undefined] as const) {
      expect(
        deleteWords({ name: "Drawer 2", kind }, { labelSent: true }),
      ).toEqual({
        title: "Delete Drawer 2?",
        description:
          "This removes it and every place inside it. It cannot be undone.",
      });
    }
  });
});

describe("the delete confirmation names only what there is to take", () => {
  const bag = { name: "Bag 2", kind: "bag" as const };
  const box = { name: "Box 09", kind: "storage_box" as const };

  it("a bag with no photo and no list: 'This removes it.'", () => {
    expect(
      deleteWords(bag, { loose: { photo: false, list: false } }).description,
    ).toBe("This removes it. It cannot be undone.");
    expect(deleteWords(bag, {}).description).toBe(
      "This removes it. It cannot be undone.",
    );
  });

  it("a bag with only a photo, or only a list, says just that", () => {
    expect(
      deleteWords(bag, { loose: { photo: true, list: false } }).description,
    ).toBe("This removes it, with its photo. It cannot be undone.");
    expect(
      deleteWords(bag, { loose: { photo: false, list: true } }).description,
    ).toBe("This removes it, with its list. It cannot be undone.");
  });

  it("a box with bags leaves out the photos and lists when none has one", () => {
    expect(
      deleteWords(box, {
        bagCount: 3,
        loose: { photo: false, list: false },
      }).description,
    ).toBe("This removes the box and every bag in it. It cannot be undone.");
    expect(
      deleteWords(box, {
        bagCount: 3,
        loose: { photo: true, list: false },
      }).description,
    ).toBe(
      "This removes the box and every bag in it, with their photos. It cannot be undone.",
    );
  });
});
