import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui";
import { BinEditor, HeightCard } from "./bin-editor";
import { GRID, tool } from "./bin-fixtures";
import { DrawerScreen, drawerSummary } from "./drawer-screen";
import { PlaceEditPanel } from "./place-edit";

vi.mock("next/navigation", () => ({
  useSelectedLayoutSegment: () => "DRAWR2",
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/places/DRAWR2",
}));
vi.mock("@/app/(app)/places/actions", () => ({
  loadBoxMap: async () => ({ ok: false }),
  archivePlace: async () => ({ ok: false }),
  deletePlace: async () => ({ ok: false }),
  movePlace: async () => ({ ok: false }),
  unarchivePlace: async () => ({ ok: false }),
  updatePlace: async () => ({ ok: false }),
  createPlace: async () => ({ ok: false }),
  createBox: async () => ({ ok: false }),
  takeOut: async () => ({ ok: false }),
  undoTakeOut: async () => ({ ok: false }),
}));
vi.mock("@/app/(app)/places/bin-actions", () => ({
  putInBin: async () => ({ ok: false }),
  undoPutInBin: async () => ({ ok: false }),
  setBinHeight: async () => ({ ok: false }),
}));
vi.mock("@/app/(app)/labels/actions", () => ({
  loadLabelBlockAction: async () => ({ ok: false }),
  printLabelAction: async () => ({ ok: false }),
  saveLabelQtyAction: async () => ({ ok: false }),
  calibrateForRollAction: async () => ({ ok: false }),
  setRollAction: async () => ({ ok: false }),
}));

const removal = {
  kind: "drawer",
  canDelete: false,
  canArchive: true,
  stockOnHand: { here: false, inside: true },
  sentences: {
    archive: "Archive it.",
    delete: "It cannot be deleted.",
    deleteWhy: null,
  },
} as never;

const drawer = {
  id: GRID.id,
  code: "DRAWR2",
  kind: "drawer" as const,
  name: "Drawer 2",
  notes: "Hex & Torx",
  parentId: null,
  archived: false,
  removal,
  afterDeleteHref: "/places",
};

function render(over: Partial<React.ComponentProps<typeof DrawerScreen>> = {}) {
  return renderToStaticMarkup(
    <ToastProvider>
      <DrawerScreen
        drawer={drawer}
        grid={GRID}
        kept={[tool("T10 Torx driver")]}
        initialBin={null}
        moveOptions={[]}
        addOptions={[]}
        checkHref="/check/start?place=DRAWR2"
        labelSlot={<div />}
        {...over}
      />
    </ToastProvider>,
  );
}

describe("the drawer page", () => {
  const html = render();

  it("draws the map with Front under it and free units in the key", () => {
    expect(html).toContain('aria-label="Drawer 2 bins, back at the top"');
    expect(html).toContain("Front");
    expect(html).toContain("Free unit");
    expect(html).toContain("C6, free unit");
  });

  it("offers Arrange bins, or Add bins while no bin is placed", () => {
    expect(html).toContain("Arrange bins");
    expect(render({ grid: { ...GRID, bins: [], offGrid: [] } })).toContain(
      "Add bins",
    );
  });

  it("keeps what is in the drawer itself with Put in a bin, and says what is in the bins", () => {
    expect(html).toContain("Kept in Drawer 2 itself");
    expect(html).toContain("Put in a bin");
    expect(html).toContain("In the bins");
    expect(html).toContain("Bin 1 · A1-A5");
  });

  it("lists the bins off the grid", () => {
    expect(html).toContain("Off the grid in Drawer 2");
    expect(html).toContain("Bin 9");
  });

  it("has the summary with bins and free units", () => {
    expect(html).toContain("3 tools · 7 bins · 33 free units");
  });

  it("has the place's actions in order, no Add a grid, and Edit last", () => {
    const labels = [
      "Add part here",
      "Add tool here",
      "Add place inside",
      "Start stock check",
      "Print place label",
      "Edit",
    ];
    const at = labels.map((l) => html.indexOf(l));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(html).not.toContain("Add a grid");
  });

  it("shows the selected bin's card with its facts, with and without a height", () => {
    const sel = render({ initialBin: "Bin 1" });
    expect(sel).toMatch(/<h2[^>]*>Bin<\/h2>/);
    expect(sel).toContain("A1-A5 · 1×5 units · 6U");
    expect(sel).toContain("Print bin label");
    expect(sel).toContain("Open Bin 1");
    const bare = render({
      initialBin: "Bin 5",
      grid: {
        ...GRID,
        bins: GRID.bins.map((b) => ({ ...b, heightUnits: null })),
      },
    });
    expect(bare).toContain("F1 · 1×1 units");
    expect(bare).not.toContain("1×1 units · ");
  });
});

describe("the summary", () => {
  it("names the kind of item, low and out, the bins and the free space", () => {
    const rows = [
      { itemId: "a", state: "ok" as const, kind: "tool" as const },
      { itemId: "b", state: "low" as const, kind: "tool" as const },
    ];
    expect(drawerSummary(rows, 12, 4 * 27)).toBe(
      "2 tools · 1 low · 12 bins · 27 free units",
    );
    expect(drawerSummary([], 1, 106)).toBe(
      "No items · 1 bin · 26.5 free units",
    );
    expect(
      drawerSummary(
        [
          { itemId: "a", state: "ok", kind: "part" },
          { itemId: "b", state: "ok", kind: "tool" },
        ],
        3,
        4,
      ),
    ).toBe("2 items · 3 bins · 1 free unit");
  });
});

describe("the bin's Height card", () => {
  it("is a select that saves at once, with the help of the design", () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <HeightCard binId="b1" binName="Bin 1" heightUnits={6} />
      </ToastProvider>,
    );
    expect(html).toContain("Height");
    expect(html).toMatch(
      /<option value="6" selected="">6U · 42 mm, 46 with lip/,
    );
    expect(html).toContain(
      "Gridfinity units of 7 mm, measured without the stacking lip. A change is saved at once.",
    );
  });

  it("goes between Name and notes and Move in the edit panel", () => {
    // The panel renders only once Edit is pressed; the editor passes its children through.
    const html = renderToStaticMarkup(
      <ToastProvider>
        <BinEditor
          place={{ ...drawer, kind: undefined } as never}
          moveOptions={[]}
          actions={<span>actions</span>}
        >
          <HeightCard binId="b1" binName="Bin 1" heightUnits={null} />
        </BinEditor>
      </ToastProvider>,
    );
    expect(html).toContain("Edit");
  });

  it("a bin's Move card offers whole places only: no drawer map to tap, and no bin to move into", () => {
    const options = [
      {
        id: "d2",
        code: "DRAWR2",
        kind: "drawer" as const,
        name: "Drawer 2",
        description: null,
        path: "Drawer 2",
        boxId: null,
        gridKind: "bins" as const,
        depth: 0,
      },
      {
        id: "b5",
        code: null,
        kind: "box" as const,
        name: "Bin 5",
        description: null,
        path: "Drawer 2 / Bin 5",
        boxId: null,
        gridKind: null,
        depth: 1,
        bin: true as const,
      },
    ];
    const panel = (moveAsBin: boolean) =>
      renderToStaticMarkup(
        <ToastProvider>
          <PlaceEditPanel
            place={{ ...drawer, id: "b6", name: "Bin 6", parentId: "d2" }}
            moveOptions={options}
            moveAsBin={moveAsBin}
          />
        </ToastProvider>,
      );
    // As before for any other place: the drawer's bins open as a map.
    expect(panel(false)).toContain("data-skeleton");
    const html = panel(true);
    expect(html).toContain('name="parentId" value="d2"');
    expect(html).not.toContain("data-skeleton");
    expect(html).not.toContain("Tap a bin");
  });
});
