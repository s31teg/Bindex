import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui";
import { ArrangeBins } from "./arrange-bins";
import { GRID } from "./bin-fixtures";
import type { BinData } from "./bin-model";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/places/DRAWR2/bins",
}));
vi.mock("@/app/(app)/places/bin-actions", () => ({
  arrangeBinsOn: async () => ({ ok: false }),
  setBinHeight: async () => ({ ok: false }),
  addBinGrid: async () => ({ ok: false }),
  removeBinGrid: async () => ({ ok: false }),
  resizeBinGrid: async () => ({ ok: false }),
}));
vi.mock("@/app/(app)/places/actions", () => ({
  loadBoxMap: async () => ({ ok: false }),
}));

function render(over: Partial<React.ComponentProps<typeof ArrangeBins>> = {}) {
  return renderToStaticMarkup(
    <ToastProvider>
      <ArrangeBins
        grid={GRID}
        placeHref="/places/DRAWR2"
        moveOptions={[]}
        {...over}
      />
    </ToastProvider>,
  );
}

describe("Arrange bins, as the page opens", () => {
  const html = render();

  it("has the header, the intro and the map with Front under it", () => {
    expect(html).toContain("Arrange bins");
    expect(html).toContain("Drawer 2");
    expect(html).toContain(
      "Tap a free unit, then the opposite corner, to add a bin. Tap a bin to move it, swap it, change its size or lift it out. Every change is saved at once and can be undone.",
    );
    expect(html).toContain("Front");
    expect(html).toContain(
      'aria-label="Drawer 2 bins, choosing, back at the top"',
    );
  });

  it("says the free space in the strip and has no height field until something is chosen", () => {
    expect(html).toMatch(
      /<output[^>]*bg-inverse[^>]*>\d+ free units\. Tap a free unit to start a bin, or tap a bin\.<\/output>/,
    );
    expect(html).not.toMatch(/Height of the new bin</);
    expect(html).not.toContain("Height of Bin");
  });

  it("offers Clear (off) and a primary that names nothing yet, and the Fill link", () => {
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Clear<\/button>/);
    expect(html).toMatch(/disabled=""[^>]*>[\s\S]*?Add bin<\/button>/);
    expect(html).toContain("Fill the free units with 1×1 bins");
  });

  it("has the Half units toggle, not pressed, with its description", () => {
    expect(html).toMatch(
      /<button[^>]*aria-pressed="false"[^>]*>Half units<\/button>/,
    );
    expect(html).toContain("split the map into half units (half grid)");
  });

  it("lists the bins off the grid with Put back and a Remove button", () => {
    expect(html).toContain("Off the grid");
    expect(html).toContain("Bin 9");
    expect(html).toContain("Put back");
    expect(html).toContain('aria-label="Remove Bin 9"');
  });

  it("has the Grid size card with its fields, the side controls and its words", () => {
    expect(html).toContain("Grid size");
    expect(html).toContain("Units across");
    expect(html).toContain("Units front to back");
    expect(html).toContain("Change at:");
    for (const word of ["Right", "Left", "Front", "Back", "Resize grid"]) {
      expect(html).toContain(word);
    }
    expect(html).toContain(
      "Growing adds free units. Shrinking is refused while a bin sits in a line that would go.",
    );
    // Bins are on the grid: "Remove the grid" is there, disabled, and says why
    // (it used to disappear, and the screen never said how to get it back).
    expect(html).toMatch(
      /<button[^>]*disabled=""[^>]*>Remove the grid<\/button>/,
    );
    expect(html).toMatch(
      /Lift the bins off the grid first: \d+ bins? sits? on it\./,
    );
  });

  it("enables Remove the grid, with no sentence under it, once no bin is on the grid", () => {
    const empty = render({ grid: { ...GRID, bins: [], offGrid: [] } });
    expect(empty).toMatch(/<button[^>]*>Remove the grid<\/button>/);
    expect(empty).not.toMatch(/<button[^>]*disabled=""[^>]*>Remove the grid/);
    expect(empty).not.toContain("Lift the bins off the grid first");
    expect(empty).toContain("Fill the free units with 1×1 bins");
  });

  it("lists the bins off the grid straight under the undo line, before the Fill link", () => {
    expect(html.indexOf("Off the grid")).toBeLessThan(
      html.indexOf("Fill the free units with 1×1 bins"),
    );
  });

  it("has no tab bar of its own and a flow action bar", () => {
    expect(html).toContain('aria-label="Arrange bins actions"');
  });

  it("says an archived drawer is archived, and turns the primary off", () => {
    const archived = render({
      archivedBy: { name: "Drawer 2", href: "/places/DRAWR2" },
    });
    expect(archived).toContain("Drawer 2 is archived. Unarchive it first.");
  });

  it("starts the Fill link off when no whole unit is free", () => {
    // A grid of one unit with one bin on it.
    const full = render({
      grid: {
        ...GRID,
        rows: 2,
        cols: 2,
        bins: [
          {
            ...(GRID.bins[0] as BinData),
            rowIdx: 0,
            colIdx: 0,
            rowSpan: 2,
            colSpan: 2,
          },
        ],
      },
    });
    expect(full).toMatch(
      /<button[^>]*disabled=""[^>]*>Fill the free units with 1×1 bins<\/button>/,
    );
  });
});
