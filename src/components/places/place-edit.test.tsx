import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui";
import { PlaceActionsProvider } from "./add-here";
import { PlaceEditor, PlaceEditPanel } from "./place-edit";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/places/BQQW6D",
}));
vi.mock("@/app/(app)/places/actions", () => ({
  archivePlace: async () => ({ ok: false }),
  deletePlace: async () => ({ ok: false }),
  loadRemovalState: async () => ({ ok: false }),
  movePlace: async () => ({ ok: false }),
  unarchivePlace: async () => ({ ok: false }),
  updatePlace: async () => ({ ok: false }),
}));

const removal = {
  kind: "shelf",
  canDelete: true,
  canArchive: true,
  stockOnHand: { here: false, inside: false },
  sentences: { archive: "Archive it.", delete: "Delete it.", deleteWhy: null },
} as never;

const place = (archived: boolean) => ({
  id: "p1",
  name: "Wall rack",
  notes: null,
  parentId: null,
  archived,
  removal,
  afterDeleteHref: "/places",
});

const panel = (archived: boolean) =>
  renderToStaticMarkup(
    <ToastProvider>
      <PlaceEditPanel place={place(archived)} moveOptions={[]} />
    </ToastProvider>,
  );

describe("the Edit panel's Unarchive", () => {
  it("carries the hook 'Show Unarchive' puts focus on, on an archived place", () => {
    const html = panel(true);
    const tag = /<button[^>]*data-unarchive[^>]*>/.exec(html)?.[0];
    expect(tag).toBeDefined();
    expect(html).toMatch(/data-unarchive=""[^>]*>[\s\S]*?Unarchive<\/button>/);
  });

  it("has no such button on a place that is not archived", () => {
    expect(panel(false)).not.toContain("data-unarchive");
  });
});

describe("the editor on a place page", () => {
  const editor = (initial?: { editing: boolean }) =>
    renderToStaticMarkup(
      <ToastProvider>
        <PlaceActionsProvider initial={initial}>
          <PlaceEditor place={place(false)} moveOptions={[]} />
        </PlaceActionsProvider>
      </ToastProvider>,
    );

  it("keeps whether it is open in the page's state: closed, the panel is not drawn", () => {
    const html = editor();
    expect(html).toContain('aria-label="Edit place"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain("Archive or delete");
  });

  it("is open when the page says so, and its button says Done", () => {
    const html = editor({ editing: true });
    expect(html).toContain('aria-label="Done editing"');
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain("Archive or delete");
  });
});
