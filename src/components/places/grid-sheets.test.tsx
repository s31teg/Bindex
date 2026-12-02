import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { footerSizes } from "@/components/ui/test-utils";
import type { SplitPlan } from "@/server/services/locations";
import { MergeSheet, ResizeSheet, SplitSheet } from "./grid-sheets";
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
  pictureChoice: null,
  qty,
  minQty: low ? 20 : null,
  minQtyInForce: low ? 20 : null,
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

  it("ends in two 52 px buttons, Cancel included (amendment 40)", () => {
    const html = renderToStaticMarkup(
      <MergeSheet
        {...open}
        onConfirm={() => {}}
        range="B1-B2"
        holders={holders}
      />,
    );
    expect(footerSizes(html)).toEqual(["lg", "lg"]);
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

  it("ends in two 52 px buttons, Cancel included (amendment 40)", () => {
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
    expect(footerSizes(html)).toEqual(["lg", "lg"]);
  });
});

describe("the resize sheet", () => {
  const removes = (...names: string[]) =>
    names.map((name, n) => ({ id: `id${n}`, name, hiddenCells: 0 }));
  const plan = (list: ReturnType<typeof removes>) => ({
    rows: 5,
    cols: 4,
    removes: list,
  });

  it("asks 'Remove 5 compartments?', names them, warns, and has Cancel and the danger button", () => {
    const html = renderToStaticMarkup(
      <ResizeSheet
        {...open}
        onConfirm={() => {}}
        boxName="Box 06"
        plan={plan(removes("E1", "E2", "E3", "E4", "E5"))}
      />,
    );
    expect(html).toContain("Remove 5 compartments?");
    expect(html).toContain(
      "Shrinking Box 06 to 4×5 removes E1, E2, E3, E4 and E5.",
    );
    expect(html).toContain(
      "They never held stock. Their short codes go with them, so a label printed for one of them stops working. This cannot be undone.",
    );
    expect(html).not.toContain("The cells merged into");
    expect(html).toMatch(/<button[^>]*>Cancel<\/button>/);
    // The danger button is the last one, and it says how many go.
    expect(html).toMatch(
      /<button[^>]*>[\s\S]*?Remove 5 compartments<\/button>/,
    );
    expect(html).not.toContain("Removing…");
    expect(html).not.toContain('role="alert"');
  });

  it("is described by the first paragraph and by the warning, so both are announced", () => {
    const html = renderToStaticMarkup(
      <ResizeSheet
        {...open}
        onConfirm={() => {}}
        boxName="Box 06"
        plan={plan(removes("E1", "E2"))}
      />,
    );
    const ids = html.match(/aria-describedby="([^"]+)"/)?.[1]?.split(" ") ?? [];
    expect(ids).toHaveLength(2);
    const text = (id: string) =>
      html.match(new RegExp(`id="${id}"[^>]*>([^<]*)</p>`))?.[1];
    expect(text(ids[0])).toBe("Shrinking Box 06 to 4×5 removes E1 and E2.");
    expect(text(ids[1])).toContain("This cannot be undone.");
  });

  it("says it in the singular for one compartment", () => {
    const html = renderToStaticMarkup(
      <ResizeSheet
        {...open}
        onConfirm={() => {}}
        boxName="Box 06"
        plan={plan(removes("E5"))}
      />,
    );
    expect(html).toContain("Remove 1 compartment?");
    expect(html).toContain("Shrinking Box 06 to 4×5 removes E5.");
    expect(html).toContain(
      "It never held stock. Its short code goes with it, so a label printed for it stops working. This cannot be undone.",
    );
    expect(html).toContain("Remove 1 compartment</button>");
  });

  it("names the merged compartments whose cells go with them", () => {
    const html = renderToStaticMarkup(
      <ResizeSheet
        {...open}
        onConfirm={() => {}}
        boxName="Box 06"
        plan={plan([
          ...removes("E1"),
          { id: "m1", name: "D4-E5", hiddenCells: 3 },
          { id: "m2", name: "A5-B5", hiddenCells: 1 },
        ])}
      />,
    );
    expect(html).toContain(
      "The cells merged into D4-E5 and A5-B5 go with them.",
    );
  });

  it("writes only the first eight names of twelve", () => {
    const html = renderToStaticMarkup(
      <ResizeSheet
        {...open}
        onConfirm={() => {}}
        boxName="Box 06"
        plan={plan(
          removes(...Array.from({ length: 12 }, (_, n) => `E${n + 1}`)),
        )}
      />,
    );
    expect(html).toContain("E1, E2, E3, E4, E5, E6, E7, E8 and 4 more.");
    expect(html).not.toContain("E9");
  });

  it("shows 'Removing…' while it works, and the refusal in the sheet", () => {
    const html = renderToStaticMarkup(
      <ResizeSheet
        {...open}
        busy
        onConfirm={() => {}}
        boxName="Box 06"
        plan={plan(removes("E5"))}
        error="Box 06 changed since this was shown. Close this and press Resize grid again."
      />,
    );
    expect(html).toContain("Removing…");
    expect(html).toContain(
      '<p role="alert" class="type-small m-0 font-semibold text-danger-text">Box 06 changed since this was shown. Close this and press Resize grid again.</p>',
    );
  });

  it("ends in two 52 px buttons, Cancel included (amendment 40)", () => {
    const html = renderToStaticMarkup(
      <ResizeSheet
        {...open}
        onConfirm={() => {}}
        boxName="Box 06"
        plan={plan(removes("E5"))}
      />,
    );
    expect(footerSizes(html)).toEqual(["lg", "lg"]);
  });
});

describe("the part lines of the merge sheet", () => {
  it("say DEFAULT for a part that follows the default minimum and MIN for one with its own", () => {
    const byDefault: CompartmentItem = {
      ...item("i1", "Spacer", "M3", 4, true),
      minQty: null,
      minQtyInForce: 10,
    };
    const own = item("i2", "Washer", "M4", 4, true);
    const html = renderToStaticMarkup(
      <MergeSheet
        {...open}
        onConfirm={() => {}}
        range="B1-B2"
        holders={[holder("B1", 1, [byDefault]), holder("B2", 2, [own])]}
      />,
    );
    expect(html).toContain("Low · default 10");
    expect(html).toContain("Low · min 20");
  });

  it("say DEFAULT in the split sheet too", () => {
    const byDefault: CompartmentItem = {
      ...item("i1", "Spacer", "M3", 4, true),
      minQty: null,
      minQtyInForce: 10,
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
    const html = renderToStaticMarkup(
      <SplitSheet
        {...open}
        onConfirm={() => {}}
        range="B1-B2"
        compartment={{ name: "B1-B2", items: [byDefault] }}
        plan={{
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
          parts: [{ itemId: "i1", qty: 4, cellId: "t", asBefore: null }],
        }}
      />,
    );
    expect(html).toContain("Low · default 10");
  });
});
