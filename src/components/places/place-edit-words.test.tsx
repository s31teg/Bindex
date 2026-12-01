import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui";
import type { LocationKind } from "@/lib/domain";
import { PlaceEditPanel } from "./place-edit";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
}));
vi.mock("@/app/(app)/places/actions", () => ({
  archivePlace: async () => ({ ok: false }),
  deletePlace: async () => ({ ok: false }),
  movePlace: async () => ({ ok: false }),
  unarchivePlace: async () => ({ ok: false }),
  updatePlace: async () => ({ ok: false }),
}));

function panel(
  kind: LocationKind | undefined,
  notes: string | null,
  extra: { removal?: object; descriptionChars?: number } = {},
) {
  return renderToStaticMarkup(
    <ToastProvider>
      <PlaceEditPanel
        place={{
          id: "p1",
          name: kind === "bag" ? "Bag 1" : "Box 07",
          ...(kind ? { kind } : {}),
          notes,
          parentId: null,
          archived: false,
          removal: {
            canDelete: true,
            canArchive: true,
            bagCount: 0,
            labelSent: false,
            sentences: {
              why: null,
              advice: "",
              refusal: null,
              delete: "Delete removes it and every place inside it.",
              deleteWhy: null,
              archive: "Archive hides it from the list.",
            },
            ...extra.removal,
          } as never,
          afterDeleteHref: "/places",
        }}
        moveOptions={[]}
        {...(extra.descriptionChars
          ? { descriptionChars: extra.descriptionChars }
          : {})}
      />
    </ToastProvider>,
  );
}

describe("Edit, Name and notes, on a storage box and a bag", () => {
  it("helps a storage box's Notes with its description and how many characters fit", () => {
    const html = panel("storage_box", null);
    expect(html).toContain(
      "The first line is its description, for example Cables and cards: it shows beside the name and prints on its labels. 18 characters fit on a 35 × 15 mm label. Later lines are notes for you.",
    );
  });

  it("helps a bag's Notes in the singular, with the printer's number", () => {
    const html = panel("bag", null, { descriptionChars: 17 });
    expect(html).toContain(
      "The first line is its description, for example USB cables: it shows beside the name and prints on its label. 17 characters fit on a 35 × 15 mm label. Later lines are notes for you.",
    );
  });

  it("shows the cut under Notes while the first line is too long, and only then", () => {
    const cut = panel("bag", "USB cables and adapters\nbought in spring");
    expect(cut).toContain("Its 35 × 15 mm label prints “USB CABLES AND A..”.");
    // A long second line is a note, not the description.
    const fits = panel("bag", "USB cables\nA much longer second line of notes");
    expect(fits).not.toContain("label prints");
  });

  it("keeps every other kind's Notes help and has no cut hint", () => {
    for (const kind of ["room", "drawer", "box", undefined] as const) {
      const html = panel(kind, "x".repeat(40));
      expect(html).toContain(
        "What it is for, for example Hex &amp; Torx. The first line shows beside the name in the place list.",
      );
      expect(html).not.toContain("data-cut-hint");
      expect(html).not.toContain("35 × 15 mm");
    }
  });

  it("wraps Notes in a block of its own only for a storage box and a bag; every other kind's panel is as it was", () => {
    const wrappers = (html: string) =>
      (html.match(/<div class="flex flex-col">/g) ?? []).length;
    const drawer = wrappers(panel("drawer", "Hex"));
    expect(wrappers(panel("room", null))).toBe(drawer);
    expect(wrappers(panel(undefined, null))).toBe(drawer);
    expect(wrappers(panel("storage_box", "Cables"))).toBe(drawer + 1);
    expect(wrappers(panel("bag", "Cables"))).toBe(drawer + 1);
    // The notes of another kind are the field's default value, as before.
    expect(panel("drawer", "Hex &amp; Torx")).toContain("Hex &amp;amp; Torx");
  });

  it("words the delete of a storage box with its bags and of a bag with its photo and list", () => {
    const box = panel("storage_box", null, {
      removal: {
        bagCount: 4,
        labelSent: true,
        loose: { photo: true, list: true },
      },
    });
    expect(box).toContain("Delete Box 07 and its 4 bags?");
    expect(box).toContain(
      "This removes the box and every bag in it, with their photos and lists. Their printed labels will then open nothing. It cannot be undone.",
    );
    const bag = panel("bag", null, {
      removal: { labelSent: false, loose: { photo: true, list: true } },
    });
    expect(bag).toContain("Delete Bag 1?");
    expect(bag).toContain(
      "This removes it, with its photo and its list. It cannot be undone.",
    );
    expect(bag).not.toContain("printed label will then open nothing");
  });

  it("leaves another place's delete words as they were", () => {
    const html = panel("drawer", null);
    expect(html).toContain(
      "This removes it and every place inside it. It cannot be undone.",
    );
  });
});
