import { Printer } from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui";
import { plainActionKeys } from "../../app/(app)/places/_view";
import { PlaceActionsProvider } from "./add-here";
import { BoxScreen } from "./box-screen";
import {
  BIN_LABEL_ACTION,
  PLACE_ACTIONS,
  PlaceActions,
  PlaceEditButton,
  ROW_BUTTON_CLASS,
  RowLabel,
  rowKeysOf,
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

describe("the row of three's buttons (design-spec amendment 50)", () => {
  it("has exactly the row's keys, each with an icon, a label and a short word", () => {
    expect(Object.keys(PLACE_ACTIONS).sort()).toEqual(
      ["check", "edit", "print", "print-bag", "print-box", "print-set"].sort(),
    );
    for (const action of Object.values(PLACE_ACTIONS)) {
      expect(action.icon).toBeTruthy();
      expect(action.label).not.toBe("");
      expect(action.short).not.toBe("");
    }
  });

  it("names each action in full, and shortens it to the word it starts with", () => {
    expect(PLACE_ACTIONS.check).toMatchObject({
      label: "Start stock check",
      short: "Check",
    });
    expect(PLACE_ACTIONS.print).toMatchObject({
      label: "Print place label",
      short: "Print",
    });
    expect(PLACE_ACTIONS["print-box"].label).toBe("Print box label");
    expect(PLACE_ACTIONS["print-set"].label).toBe("Print labels");
    expect(PLACE_ACTIONS["print-bag"].label).toBe("Print bag label");
    expect(PLACE_ACTIONS.edit).toMatchObject({ label: "Edit", short: "Edit" });
    expect(BIN_LABEL_ACTION).toBe("Print bin label");
    for (const key of [
      "print",
      "print-box",
      "print-set",
      "print-bag",
    ] as const) {
      expect(PLACE_ACTIONS[key].short).toBe("Print");
      expect(PLACE_ACTIONS[key].label.startsWith("Print")).toBe(true);
      expect(PLACE_ACTIONS[key].icon).toBe(Printer);
    }
  });

  it("is the label action, then check, then edit, for every kind of place", () => {
    const page = { archived: false, bin: false, canAddGrid: false };
    expect(
      rowKeysOf(plainActionKeys({ ...page, kind: "storage_box" })),
    ).toEqual(["print-set", "check", "edit"]);
    expect(rowKeysOf(plainActionKeys({ ...page, kind: "bag" }))).toEqual([
      "print-bag",
      "check",
      "edit",
    ]);
    expect(
      rowKeysOf(plainActionKeys({ ...page, kind: "shelf", canAddGrid: true })),
    ).toEqual(["print", "check", "edit"]);
    expect(
      rowKeysOf(plainActionKeys({ ...page, kind: "box", bin: true })),
    ).toEqual(["print", "check", "edit"]);
    expect(rowKeysOf(["add-part", "check", "edit"])).toEqual(["check", "edit"]);
  });
});

describe("the row", () => {
  const html = renderToStaticMarkup(
    <PlaceActions>
      <span />
    </PlaceActions>,
  );

  it("measures itself: three equal columns, one line from 31rem, nothing that wraps or spans", () => {
    expect(html).toContain('class="@container"');
    expect(html).toContain("data-place-actions");
    expect(html).toContain("grid grid-cols-3 gap-2");
    expect(html).toContain("@[31rem]:flex");
    expect(html).not.toContain("flex-wrap");
    expect(html).not.toContain("col-span");
    expect(html).not.toContain("grid-cols-2");
  });

  it("gives its buttons one class each token of which applies (no plain padding, gap or min width)", () => {
    // A plain px-1.5 on a Button loses to the Button's own px-4 (Tailwind orders
    // its utilities, not the class string): only variants can win.
    expect(ROW_BUTTON_CLASS.split(" ")).toEqual([
      "w-full",
      "@max-[31rem]:gap-1.5",
      "@max-[31rem]:px-1.5",
      "@[31rem]:w-auto",
    ]);
  });

  it("says the short word below 31rem, the long one from it, and drops the icon under 17.5rem", () => {
    const label = renderToStaticMarkup(
      <RowLabel icon={Printer} short="Print" long="Print place label" />,
    );
    expect(label).toContain('<span class="@[31rem]:hidden">Print</span>');
    expect(label).toContain(
      '<span class="@max-[31rem]:hidden">Print place label</span>',
    );
    expect(label).toMatch(/<svg[^>]*class="[^"]*@max-\[17\.5rem\]:hidden/);
  });
});

describe("the Edit button", () => {
  it("keeps 'Edit' in its name, says Done while open, and carries the hook the blocked row finds it by", () => {
    const closed = renderToStaticMarkup(
      <PlaceEditButton open={false} onToggle={() => {}} noun="box" pressed />,
    );
    expect(closed).toContain('aria-label="Edit box"');
    expect(closed).toContain("Edit</button>");
    expect(closed).toContain("data-place-edit");
    expect(closed).toMatch(/<svg[^>]*@max-\[17\.5rem\]:hidden/);
    const open = renderToStaticMarkup(
      <PlaceEditButton open onToggle={() => {}} noun="box" pressed />,
    );
    expect(open).toContain('aria-label="Done editing"');
    expect(open).toContain("Done</button>");
    expect(open).toContain('aria-pressed="true"');
  });

  it("is a disclosure on a plain place page", () => {
    const html = renderToStaticMarkup(
      <PlaceEditButton
        open={false}
        onToggle={() => {}}
        noun="place"
        panelId="p"
      />,
    );
    expect(html).toContain('aria-label="Edit place"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-controls="p"');
  });
});

describe("an organiser box's row", () => {
  const html = renderToStaticMarkup(
    <ToastProvider>
      <PlaceActionsProvider>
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
      </PlaceActionsProvider>
    </ToastProvider>,
  );
  // Without the closed sheets, which carry their own buttons (Close).
  const outside = html.replace(/<dialog[\s\S]*?<\/dialog>/g, "");
  const row = outside.slice(outside.indexOf("data-place-actions"));
  const rowOnly = row.slice(0, row.indexOf("</button></div>"));

  it("has only the check link, and no run link, in it", () => {
    const hrefs = [...rowOnly.matchAll(/<a [^>]*href="([^"]+)"/g)].map(
      (m) => m[1],
    );
    expect(hrefs).toEqual(["/check/start?place=BQQW6D"]);
    expect(rowOnly).not.toContain("/inventory/run");
  });

  it("names its buttons Print box label, Start stock check and Edit box, in that order", () => {
    const names = [...rowOnly.matchAll(/aria-label="([^"]+)"/g)].map(
      (m) => m[1],
    );
    expect(names).toEqual(["Print box label", "Start stock check", "Edit box"]);
  });
});
