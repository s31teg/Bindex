import { Printer, ShoppingBag } from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui";
import { BoxScreen } from "./box-screen";
import {
  PLACE_ACTIONS,
  type PlaceActionKey,
  PlaceActions,
  PlaceEditButton,
  placeActionClass,
} from "./place-actions";

vi.mock("next/navigation", () => ({
  useSelectedLayoutSegment: () => "BQQW6D",
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/places/BQQW6D",
}));
vi.mock("@/app/(app)/places/actions", () => ({
  loadBoxMap: async () => ({ ok: false }),
  archivePlace: async () => ({ ok: false }),
  deletePlace: async () => ({ ok: false }),
  movePlace: async () => ({ ok: false }),
  unarchivePlace: async () => ({ ok: false }),
  updatePlace: async () => ({ ok: false }),
}));

describe("place actions", () => {
  it("gives every action an icon and a label, and the label action says what it prints", () => {
    for (const action of Object.values(PLACE_ACTIONS)) {
      expect(action.icon).toBeTruthy();
      expect(action.label).not.toBe("");
    }
    expect(PLACE_ACTIONS["print-box"].label).toBe("Print box label");
    expect(PLACE_ACTIONS["add-grid"].label).toBe("Add a grid");
    expect(PLACE_ACTIONS.print.label).toBe("Print place label");
  });

  it("has the three actions of a storage box and a bag, each with its icon and its measured fit", () => {
    expect(PLACE_ACTIONS["add-bags"].label).toBe("Add bags");
    expect(PLACE_ACTIONS["add-bags"].icon).toBe(ShoppingBag);
    expect(PLACE_ACTIONS["print-set"].label).toBe("Print labels");
    expect(PLACE_ACTIONS["print-set"].icon).toBe(Printer);
    expect(PLACE_ACTIONS["print-bag"].label).toBe("Print bag label");
    expect(PLACE_ACTIONS["print-bag"].icon).toBe(Printer);
    // Measured in the real page (the comment above the fits says how): "Add bags"
    // fits one column at 320 px, "Print labels" needs a 360 px phone's column and
    // "Print bag label" spans both, as "Print box label" does.
    expect(PLACE_ACTIONS["add-bags"].fit).toBe("half");
    expect(PLACE_ACTIONS["print-set"].fit).toBe("wide");
    expect(PLACE_ACTIONS["print-bag"].fit).toBe("full");
    expect(placeActionClass("add-bags")).not.toContain("col-span-2");
    expect(placeActionClass("print-set")).toContain("max-[359px]:col-span-2");
    expect(placeActionClass("print-bag")).toMatch(/(^| )col-span-2/);
  });

  it("is a two-column grid on a phone and a wrapping row from 640 px", () => {
    const html = renderToStaticMarkup(
      <PlaceActions>
        <span />
      </PlaceActions>,
    );
    expect(html).toContain("grid grid-cols-2 gap-2");
    expect(html).toContain("sm:flex sm:flex-wrap");
  });

  it("makes every button fill its cell, and spans the labels that need two columns", () => {
    for (const key of Object.keys(PLACE_ACTIONS) as PlaceActionKey[]) {
      expect(placeActionClass(key)).toContain("w-full");
      expect(placeActionClass(key)).toContain("sm:w-auto");
    }
    expect(placeActionClass("add-box")).toContain("col-span-2");
    // "Add a grid" is one column like "Add part here": it spans both only under 360 px.
    expect(placeActionClass("add-grid")).not.toMatch(/(^| )col-span-2/);
    expect(placeActionClass("add-grid")).toContain("max-[359px]:col-span-2");
    expect(placeActionClass("check")).toContain("col-span-2");
    expect(placeActionClass("edit")).not.toContain("col-span-2");
    // Measured at 320 px (a 140 px column) and 360 px (160 px): neither label
    // fits one column, so each spans both rather than wrap or be cut.
    expect(placeActionClass("print")).toContain("col-span-2");
    expect(placeActionClass("print-box")).toContain("col-span-2");
  });

  it("the Edit button keeps 'Edit' in its name, and says Done while open", () => {
    const closed = renderToStaticMarkup(
      <PlaceEditButton open={false} onToggle={() => {}} noun="box" pressed />,
    );
    expect(closed).toContain('aria-label="Edit box"');
    expect(closed).toContain(">Edit<");
    const open = renderToStaticMarkup(
      <PlaceEditButton open onToggle={() => {}} noun="box" pressed />,
    );
    expect(open).toContain('aria-label="Done editing"');
    expect(open).toContain(">Done<");
    expect(open).toContain('aria-pressed="true"');
  });

  it("an organiser box offers Add a run first", () => {
    expect(PLACE_ACTIONS["add-run"].label).toBe("Add a run");
    expect(PLACE_ACTIONS["add-run"].fit).toBe("wide");
    // It has no iconName: that field is only for the add-place sheet's icons.
    expect("iconName" in PLACE_ACTIONS["add-run"]).toBe(false);
    const html = renderToStaticMarkup(
      <ToastProvider>
        <BoxScreen
          box={{
            id: "b0b0b0b0-0000-4000-8000-000000000001",
            code: "BQQW6D",
            name: "Box 06",
            rows: 1,
            cols: 1,
            notes: null,
            parentId: null,
            archived: false,
            removal: {
              canDelete: true,
              blockers: [],
            } as unknown as never,
            afterDeleteHref: "/places",
          }}
          compartments={[]}
          loose={[]}
          initialCell={null}
          moveOptions={[]}
          checkHref="/check/start?place=BQQW6D"
          labelSlot={null}
          visionEnabled={false}
        />
      </ToastProvider>,
    );
    const block = html.slice(html.indexOf("data-place-actions"));
    const names = [...block.matchAll(/<a [^>]*href="([^"]+)"[^>]*>/g)].map(
      (m) => m[1],
    );
    expect(names[0]).toBe("/inventory/run?place=BQQW6D");
    expect(names[1]).toBe("/check/start?place=BQQW6D");
    const labels = [
      ...block.matchAll(
        /(Add a run|Start stock check|Print box label|>Edit<)/g,
      ),
    ].map((m) => m[1]);
    expect(labels.slice(0, 4)).toEqual([
      "Add a run",
      "Start stock check",
      "Print box label",
      ">Edit<",
    ]);
  });
});
