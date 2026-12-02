import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui";
import { footerSizes } from "@/components/ui/test-utils";
import { AddGridButton } from "./add-grid";
import { PlaceActionsProvider } from "./add-here";
import { AddPlaceButton } from "./add-place";
import { ArrangeBins } from "./arrange-bins";
import { GRID } from "./bin-fixtures";
import { ChangeSizeSheet, FillSheet } from "./bin-sheets";
import { DrawerScreen } from "./drawer-screen";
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
  arrangeBinsOn: async () => ({ ok: false }),
  putInBin: async () => ({ ok: false }),
  undoPutInBin: async () => ({ ok: false }),
  setBinHeight: async () => ({ ok: false }),
  addBinGrid: async () => ({ ok: false }),
  removeBinGrid: async () => ({ ok: false }),
  resizeBinGrid: async () => ({ ok: false }),
}));
vi.mock("@/app/(app)/labels/actions", () => ({
  loadLabelBlockAction: async () => ({ ok: false }),
  printLabelAction: async () => ({ ok: false }),
  saveLabelQtyAction: async () => ({ ok: false }),
  calibrateForRollAction: async () => ({ ok: false }),
  setRollAction: async () => ({ ok: false }),
}));

const render = (node: React.ReactElement) =>
  renderToStaticMarkup(<ToastProvider>{node}</ToastProvider>);

const removal = {
  kind: "drawer",
  canDelete: true,
  canArchive: true,
  stockOnHand: { here: false, inside: false },
  sentences: {
    archive: "Archive it.",
    delete: "Delete it.",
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

// A sheet's buttons are 52 px, Cancel included; a Dialog's are 44 (amendment 40).
describe("the footers of the sheets the Gridfinity screens add", () => {
  it("Add a grid: Cancel and Add grid are both 52 px", () => {
    const html = render(<AddGridButton placeId="p" placeName="Drawer 2" />);
    expect(html).toContain(">Add grid</button>");
    expect(footerSizes(html)).toEqual(["lg", "lg"]);
  });

  it("Fill the free units: Cancel and the add button are both 52 px", () => {
    const html = render(
      <FillSheet
        open
        onClose={() => {}}
        onConfirm={() => {}}
        busy={false}
        plan={{ count: 27, first: 13, last: 39, halvesStay: false }}
        height={3}
        onHeight={() => {}}
      />,
    );
    expect(footerSizes(html)).toEqual(["lg", "lg"]);
  });

  it("Change size over an empty bin: Cancel and Change size are both 52 px", () => {
    const html = render(
      <ChangeSizeSheet
        open
        onClose={() => {}}
        onConfirm={() => {}}
        busy={false}
        binName="Bin 5"
        place="F1-G1"
        removes={[{ name: "Bin 6", place: "G1" }]}
      />,
    );
    expect(footerSizes(html)).toEqual(["lg", "lg"]);
  });

  it("Arrange bins: the sheets it holds (Fill, Change size, Move to another place) have only 52 px footers, and the action bar's buttons are 52 px", () => {
    const html = render(
      <ArrangeBins grid={GRID} placeHref="/places/DRAWR2" moveOptions={[]} />,
    );
    expect(footerSizes(html)).toEqual(["lg", "lg", "lg", "lg", "lg", "lg"]);
    const bar = html.slice(html.indexOf("data-bar="));
    const buttons = [...bar.matchAll(/<button\b[^>]*>/g)].map((m) => m[0]);
    expect(buttons.length).toBeGreaterThan(1);
    for (const tag of buttons.slice(0, 2))
      expect(tag).toContain('data-size="lg"');
  });

  it("a drawer's page: every sheet on it (Add place inside) has 52 px footers", () => {
    // The page draws the Add place sheet beside the screen (_bin-view.tsx), opened by the page's Add here.
    const html = render(
      <PlaceActionsProvider>
        <DrawerScreen
          drawer={drawer}
          grid={GRID}
          kept={[]}
          initialBin={null}
          moveOptions={[]}
          checkHref="/check/start?place=DRAWR2"
          labelSlot={<div />}
        />
        <AddPlaceButton sheet="add-place" options={[]} parentId={GRID.id} />
      </PlaceActionsProvider>,
    );
    const sizes = footerSizes(html);
    expect(sizes.length).toBeGreaterThan(0);
    expect(new Set(sizes)).toEqual(new Set(["lg"]));
  });

  it("a bin's Edit panel: the Delete dialog's Cancel and Delete are 44 px", () => {
    const html = render(
      <PlaceEditPanel
        place={{ ...drawer, id: "b1", name: "Bin 1", parentId: GRID.id }}
        moveOptions={[]}
        moveAsBin
      />,
    );
    expect(html).toContain("Delete Bin 1?");
    expect(footerSizes(html)).toEqual(["md", "md"]);
  });
});
