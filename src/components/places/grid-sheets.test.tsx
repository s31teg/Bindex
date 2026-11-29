import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { SplitPlan } from "@/server/services/locations";
import { MergeSheet, SplitSheet } from "./grid-sheets";
import type { BoxCompartment, CompartmentItem } from "./model";

const item = (
  id: string,
  name: string,
  spec: string,
  qty: number,
  low = false,
): CompartmentItem => ({
  itemId: id,
  name,
  spec,
  qty,
  minQty: low ? 20 : null,
  state: low ? "low" : "ok",
  unit: "pcs",
  kind: "part",
  href: "/i/X",
});

const holder = (
  name: string,
  col: number,
  items: CompartmentItem[],
): BoxCompartment => ({
  id: `c${col}`,
  code: `CELL0${col}`,
  name,
  rowIdx: 0,
  colIdx: col,
  rowSpan: 1,
  colSpan: 1,
  items,
});

// BottomSheet is a <dialog>; its markup is rendered even while it is closed.
const open = { open: true, onClose: () => {}, busy: false };

describe("the merge sheet", () => {
  const holders = [
    holder("B1", 1, [item("i1", "Heat-set insert", "M2×3.5×4", 20, true)]),
    holder("B2", 2, [item("i2", "Heat-set insert", "M3×5×4", 132)]),
  ];

  it("says what will share the compartment and what Undo and a later split do, in the design's words", () => {
    const html = renderToStaticMarkup(
      <MergeSheet
        {...open}
        onConfirm={() => {}}
        range="B1-B2"
        holders={holders}
      />,
    );
    expect(html).toContain("Merge B1-B2?");
    expect(html).toContain(
      "B1 and B2 both hold parts. After the merge they share one compartment:",
    );
    expect(html).toContain("M2×3.5×4");
    expect(html).toContain("M3×5×4");
    expect(html).toContain("132");
    expect(html).toContain(
      "Undo right after puts everything back as it was. If you split B1-B2 later, you choose where each part goes.",
    );
    expect(html).toContain("Cancel");
    expect(html).toContain("Merge B1-B2</button>");
  });

  it("says 'all' for three compartments", () => {
    const three = [
      ...holders,
      holder("C1", 3, [item("i3", "Washer", "M3", 5)]),
    ];
    const html = renderToStaticMarkup(
      <MergeSheet
        {...open}
        onConfirm={() => {}}
        range="B1-C1"
        holders={three}
      />,
    );
    expect(html).toContain("B1, B2 and C1 all hold parts.");
  });

  it("shows the server's refusal inside the sheet", () => {
    const html = renderToStaticMarkup(
      <MergeSheet
        {...open}
        onConfirm={() => {}}
        range="B1-B2"
        holders={holders}
        error="Box 01 is archived. Unarchive it before changing its compartments."
      />,
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("Box 01 is archived.");
  });
});

describe("the split sheet", () => {
  const compartment = {
    name: "B1-B2",
    items: [
      item("i1", "Heat-set insert", "M2×3.5×4", 20, true),
      item("i2", "Heat-set insert", "M3×5×4", 132),
    ],
  };
  const cells = [
    {
      id: "t",
      code: "T",
      name: "B1",
      rowIdx: 0,
      colIdx: 1,
      rowSpan: 1,
      colSpan: 1,
    },
    {
      id: "h",
      code: "H",
      name: "B2",
      rowIdx: 0,
      colIdx: 2,
      rowSpan: 1,
      colSpan: 1,
    },
  ];
  const plan = (parts: SplitPlan["parts"]): SplitPlan => ({
    compartment: {
      id: "t",
      name: "B1-B2",
      rowIdx: 0,
      colIdx: 1,
      rowSpan: 1,
      colSpan: 2,
    },
    cells,
    newCells: [],
    parts,
  });

  it("lists one row per part with a 'Goes to' choice, the suggestion chosen, in the page's order", () => {
    const html = renderToStaticMarkup(
      <SplitSheet
        {...open}
        onConfirm={() => {}}
        range="B1-B2"
        compartment={compartment}
        plan={plan([
          { itemId: "i2", qty: 132, cellId: "h", asBefore: null },
          { itemId: "i1", qty: 20, cellId: "t", asBefore: null },
        ])}
      />,
    );
    expect(html).toContain("Split B1-B2?");
    expect(html).toContain(
      "Each part goes to one cell. Bindex has chosen where it was before the merge.",
    );
    expect(html.match(/Goes to/g)).toHaveLength(2);
    // The page lists the M2 insert first, so the sheet does.
    expect(html.indexOf("M2×3.5×4")).toBeLessThan(html.indexOf("M3×5×4"));
    // Each select has its suggestion selected: B1 for the first, B2 for the second.
    const selects = html.match(/<select[\s\S]*?<\/select>/g) ?? [];
    expect(selects).toHaveLength(2);
    expect(selects[0]).toContain('<option value="t" selected="">B1</option>');
    expect(selects[1]).toContain('<option value="h" selected="">B2</option>');
    expect(html).toContain(
      "If a part belongs in both cells, choose one now and move some across afterwards.",
    );
  });

  it("offers 'as before' with the two quantities, and has it chosen, when a part came from two cells unchanged", () => {
    const html = renderToStaticMarkup(
      <SplitSheet
        {...open}
        onConfirm={() => {}}
        range="B1-B2"
        compartment={compartment}
        plan={plan([
          {
            itemId: "i2",
            qty: 20,
            cellId: "t",
            asBefore: [
              { cellId: "t", qty: 12 },
              { cellId: "h", qty: 8 },
            ],
          },
        ])}
      />,
    );
    expect(html).toContain(
      '<option value="before" selected="">B1 and B2, as before (12 and 8)</option>',
    );
  });

  it("is empty of rows when there is no plan yet", () => {
    const html = renderToStaticMarkup(
      <SplitSheet
        {...open}
        onConfirm={() => {}}
        range="B1-B2"
        compartment={compartment}
        plan={null}
      />,
    );
    expect(html).not.toContain("Goes to");
  });
});
