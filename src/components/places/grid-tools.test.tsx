import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui";
import { GridTools } from "./grid-tools";
import { type BoxCompartment, undoCall } from "./model";
import { UndoLine } from "./undo-line";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/places/BQQW6D/grid",
}));
vi.mock("@/app/(app)/places/actions", () => ({
  addCompartment: async () => ({ ok: false }),
  mergeCompartments: async () => ({ ok: false }),
  resizeBox: async () => ({ ok: false }),
  resizePlan: async () => ({ ok: false }),
  splitCompartment: async () => ({ ok: false }),
  splitPlan: async () => ({ ok: false }),
}));

const cell = (
  name: string,
  rowIdx: number,
  colIdx: number,
  over: Partial<BoxCompartment> = {},
): BoxCompartment => ({
  id: `00000000-0000-4000-8000-0000000000${String(rowIdx * 10 + colIdx).padStart(2, "0")}`,
  code: `CELL${rowIdx}${colIdx}`,
  name,
  rowIdx,
  colIdx,
  rowSpan: 1,
  colSpan: 1,
  items: [],
  ...over,
});

const part = (id: string) => ({
  itemId: id,
  name: "Heat-set insert",
  spec: "M3×5×4",
  pictureChoice: null,
  qty: 132,
  minQty: null,
  minQtyInForce: null,
  state: "ok" as const,
  unit: "pcs",
  kind: "part" as const,
  href: "/i/X",
});

/** A 2 x 3 box: A1, B1 with a part, C1; A2-B2 merged; C2. */
const compartments = [
  cell("A1", 0, 0),
  cell("B1", 0, 1, { items: [part("i1")] }),
  cell("C1", 0, 2),
  cell("A2-B2", 1, 0, { colSpan: 2, mergedFrom: null }),
  cell("C2", 1, 2),
];

function render(props: Partial<React.ComponentProps<typeof GridTools>> = {}) {
  return renderToStaticMarkup(
    <ToastProvider>
      <GridTools
        boxId="b0b0b0b0-0000-4000-8000-000000000001"
        boxName="Box 01"
        rows={2}
        cols={3}
        compartments={compartments}
        uncovered={[]}
        {...props}
      />
    </ToastProvider>,
  );
}

describe("the grid page's primary in each state", () => {
  it("says nothing is chosen, with Merge and Clear both off", () => {
    const html = render();
    expect(html).toContain("Nothing chosen.");
    expect(html).toMatch(
      /<button[^>]*disabled=""[^>]*>[\s\S]*?Merge<\/button>/,
    );
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Clear<\/button>/);
  });

  it("starts with a compartment chosen from the card's link: a merged one offers Split", () => {
    const html = render({ initialCell: "CELL10" });
    expect(html).toContain("A2-B2 chosen: merged from 2 cells.");
    expect(html).toContain("Split A2-B2");
    expect(html).not.toMatch(
      /<button[^>]*disabled=""[^>]*>[\s\S]*?Split A2-B2<\/button>/,
    );
  });

  it("a single compartment asks for the opposite corner and keeps Merge off", () => {
    const html = render({ initialCell: "CELL01" });
    expect(html).toContain(
      "B1 chosen. Tap the opposite corner to choose more.",
    );
    expect(html).toMatch(
      /<button[^>]*disabled=""[^>]*>[\s\S]*?Merge<\/button>/,
    );
  });

  it("a cell with no compartment is chosen alone and offers Add compartment", () => {
    const html = render({
      compartments: compartments.slice(0, 3),
      uncovered: [{ rowIdx: 1, colIdx: 0 }],
      initialCell: undefined,
    });
    // It is on the map, as a toggle that says what it lacks.
    expect(html).toContain('aria-label="A2, no compartment"');
  });

  it("shows the map with the box page's words, the strip, the Grid size card and the flow bar", () => {
    const html = render();
    expect(html).toContain('aria-label="Box 01 compartments, choosing"');
    expect(html).toContain("<output");
    expect(html).toContain("Grid size");
    expect(html).toContain(">Columns<");
    expect(html).toContain(">Rows<");
    expect(html).toContain("Resize grid");
    expect(html).toContain('aria-label="Merge or split actions"');
    expect(html).toContain(
      "Tap a cell, then the opposite corner, to choose a rectangle.",
    );
    // No undo line before a change.
    expect(html).not.toContain("data-undo-line");
  });
});

describe("the Grid size card", () => {
  it("says that shrinking asks first", () => {
    const html = render();
    expect(html).toContain(
      "Growing adds empty compartments. Shrinking removes the compartments past the new edge, only when they never held stock, and asks first.",
    );
    // The sheet is not open before Resize grid asks for it.
    expect(html).not.toContain("Remove 1 compartment");
  });
});

describe("an archived box", () => {
  it("says so on arrival with a link to the place that can be unarchived, and keeps the primary off", () => {
    const html = render({
      initialCell: "CELL10",
      archivedBy: { name: "Box 09", href: "/places/S1NFSK" },
    });
    expect(html).toContain(
      "Box 09 is archived. Unarchive it before changing its compartments.",
    );
    expect(html).toMatch(
      /<a[^>]*href="\/places\/S1NFSK"[^>]*>[\s\S]*?Open Box 09/,
    );
    // A merged compartment is chosen, and still Split cannot be pressed.
    expect(html).toMatch(
      /<button[^>]*disabled=""[^>]*>[\s\S]*?Split A2-B2<\/button>/,
    );
    // Nor can the grid be resized: it would only be refused.
    expect(html).toMatch(
      /<button[^>]*type="submit"[^>]*disabled=""[^>]*>[\s\S]*?Resize grid<\/button>/,
    );
  });

  it("leaves Resize grid on for a box that is not archived", () => {
    // The submit button's own opening tag, whatever is drawn inside it.
    const tag =
      /<button[^>]*type="submit"[^>]*>(?=(?:(?!<\/button>)[\s\S])*Resize grid)/.exec(
        render(),
      );
    expect(tag).not.toBeNull();
    expect(tag?.[0]).not.toContain(' disabled=""');
    expect(tag?.[0]).not.toContain("aria-disabled=");
  });

  it("shows no such line for a box that is not archived", () => {
    expect(render()).not.toContain("is archived");
  });
});

describe("Undo", () => {
  const box = "b0b0b0b0-0000-4000-8000-000000000001";

  it("the undo line is a 44 px link-style button with the undo icon and its words", () => {
    const html = renderToStaticMarkup(
      <UndoLine text="Undo: merged A3-B4" onUndo={() => {}} />,
    );
    expect(html).toContain("Undo: merged A3-B4");
    expect(html).toContain("min-h-11");
    expect(html).toContain("text-accent");
    expect(html).toContain("underline");
    expect(html).toContain("<svg");
  });

  it("an undo of a merge is the split with the placements the merge answered with", () => {
    const placements = [{ itemId: "i1", cellId: "c1", qty: 20 }];
    expect(
      undoCall(
        {
          kind: "merge",
          text: "Undo: merged B1-B2",
          compartmentId: "t1",
          placements,
          names: ["B1", "B2"],
        },
        box,
      ),
    ).toEqual({ action: "split", input: { compartmentId: "t1", placements } });
  });

  it("an undo of a split is the merge of the same rectangle; an undo of a resize is the resize back", () => {
    const rect = { rowIdx: 0, colIdx: 0, rowSpan: 1, colSpan: 2 };
    expect(
      undoCall(
        { kind: "split", text: "Undo: split B1-B2", rect, rangeText: "B1-B2" },
        box,
      ),
    ).toEqual({ action: "merge", input: { boxId: box, ...rect } });
    expect(
      undoCall(
        {
          kind: "resize",
          text: "Undo: resized to 6 × 5",
          rows: 4,
          cols: 6,
          addedIds: ["c1", "c2"],
        },
        box,
      ),
    ).toEqual({
      action: "resize",
      input: { id: box, rows: 4, cols: 6, expectRemoved: ["c1", "c2"] },
    });
  });
});
