import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  ScanResultPanel,
  ScanResultSheet,
  ScanResultStatic,
} from "./scan-result-sheet";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

const ok = {
  name: "Heat-set insert",
  spec: "M3×5×4",
  pictureChoice: null,
  quantity: 132,
  min: 20,
  location: "Box 01 / B2",
  openHref: "/inventory/7K2Q9X",
  reorderHref: "/reorder?item=7K2Q9X",
} as const;
const low = {
  ...ok,
  name: "Socket cap screw",
  spec: "M3×23",
  quantity: 6,
  min: 10,
  location: "Box 02 / A1",
} as const;
const out = {
  ...ok,
  name: "Button head screw",
  spec: "M3×12",
  quantity: 0,
  min: 20,
  location: "Box 02 / C2",
} as const;

describe("ScanResultPanel: in stock", () => {
  const html = render(<ScanResultPanel {...ok} />);

  it("shows name, spec, solid glyph, qty-xl, 'left in' and the location chip", () => {
    expect(html).toContain("Heat-set insert");
    expect(html).toContain("M3×5×4");
    expect(html).toContain('aria-label="In stock"');
    expect(html).toContain("type-qty-xl");
    expect(html).toContain(">132<");
    expect(html).toContain("left in");
    expect(html).toContain(">Box 01 / B2<");
  });

  it("has no LOW or OUT chip and no Reorder, only the primary Open item", () => {
    expect(html).not.toContain("Low");
    expect(html).not.toContain(">Out<");
    expect(html).not.toContain("Reorder");
    expect(html.match(/bg-accent/g)?.length).toBeGreaterThan(0);
    expect(html).toContain('href="/inventory/7K2Q9X"');
    expect(html).toContain(">Open item<");
  });
});

describe("ScanResultPanel: low", () => {
  const html = render(<ScanResultPanel {...low} />);

  it("shows the outlined glyph and the LOW · MIN n chip after the location chip", () => {
    expect(html).toContain('aria-label="Low stock"');
    expect(html).toContain("Low · min 10");
    expect(html.indexOf(">Box 02 / A1<")).toBeGreaterThan(-1);
    expect(html.indexOf("Low · min 10")).toBeGreaterThan(
      html.indexOf(">Box 02 / A1<"),
    );
  });

  it("puts a secondary Reorder before the primary Open item, which stays last", () => {
    expect(html.indexOf(">Reorder<")).toBeGreaterThan(-1);
    expect(html.indexOf(">Reorder<")).toBeLessThan(html.indexOf(">Open item<"));
    expect(html).toContain('href="/reorder?item=7K2Q9X"');
    // Exactly one primary action on the sheet.
    expect(html.match(/border-accent bg-accent/g)).toHaveLength(1);
    expect(html).toMatch(/last-child\]:flex-1/);
  });

  it("makes both buttons 52 px", () => {
    expect(html.match(/h-13/g)?.length).toBeGreaterThanOrEqual(2);
  });
});

describe("ScanResultPanel: low by the default minimum", () => {
  const html = render(<ScanResultPanel {...low} minByDefault />);

  it("says DEFAULT in the chip, after the location chip, with the same glyph and Reorder", () => {
    expect(html).toContain('aria-label="Low stock"');
    expect(html).toContain("Low · default 10");
    expect(html).not.toContain("Low · min");
    expect(html.indexOf("Low · default 10")).toBeGreaterThan(
      html.indexOf(">Box 02 / A1<"),
    );
    expect(html).toContain(">Reorder<");
  });

  it("is the own-minimum sheet but for the chip's word", () => {
    const own = render(<ScanResultPanel {...low} />);
    expect(html.replace("Low · default 10", "X")).toBe(
      own.replace("Low · min 10", "X"),
    );
  });
});

describe("ScanResultPanel: out", () => {
  const html = render(<ScanResultPanel {...out} />);

  it("shows the empty-bin glyph, 0 and the OUT chip after the location chip", () => {
    expect(html).toContain('aria-label="Out of stock"');
    expect(html).toContain(">0<");
    expect(html).toContain(">Out<");
    expect(html.indexOf(">Out<")).toBeGreaterThan(
      html.indexOf(">Box 02 / C2<"),
    );
  });

  it("offers Reorder beside Open item", () => {
    expect(html).toContain(">Reorder<");
    expect(html).toContain(">Open item<");
  });

  it("disables every minus amount at 0, with aria-disabled", () => {
    const buttons = html.match(/<button[^>]*>[^<]*<\/button>/g) ?? [];
    const minus = buttons.filter((b) => b.includes("−"));
    expect(minus.length).toBeGreaterThan(0);
    for (const b of minus) expect(b).toContain('aria-disabled="true"');
  });
});

describe("ScanResultPanel: Reorder wiring", () => {
  it("is a button when given onReorder, and left out when given neither", () => {
    const button = render(
      <ScanResultPanel {...low} reorderHref={undefined} onReorder={() => {}} />,
    );
    expect(button).toMatch(/<button[^>]*>.*Reorder/);
    const none = render(<ScanResultPanel {...low} reorderHref={undefined} />);
    expect(none).not.toContain("Reorder");
  });

  it("works out low and out from quantity and minimum unless told otherwise", () => {
    expect(render(<ScanResultPanel {...ok} quantity={20} />)).toContain(
      "Low · min 20",
    );
    expect(
      render(<ScanResultPanel {...ok} quantity={50} state="low" />),
    ).toContain("Low · min 20");
  });

  it("shows the photo frame only when asked", () => {
    // A part Bindex cannot draw keeps the photo frame.
    const undrawn = { ...ok, name: "Compression spring", spec: "8×20" };
    expect(render(<ScanResultPanel {...undrawn} />)).not.toContain("size-12");
    expect(
      render(<ScanResultPanel {...undrawn} photo={{ src: null }} />),
    ).toContain("size-12");
  });

  it("shows the picture of a part it can draw in place of the photo frame", () => {
    const html = render(<ScanResultPanel {...ok} photo={{ src: null }} />);
    expect(html).toContain("<picture");
    expect(html).toContain('width="48"');
    expect(html).not.toContain("size-12");
    // A tool never has one.
    expect(render(<ScanResultPanel {...ok} kind="tool" />)).not.toContain(
      "<picture",
    );
  });

  it("a chosen drawing replaces the photo frame, even for a name Bindex does not read", () => {
    const html = render(
      <ScanResultPanel
        {...ok}
        name="Coupling nut"
        spec="M4"
        photo={{ src: null }}
        pictureChoice={
          {
            source: "drawing",
            drawing: {
              type: "nut",
              thread: "M4",
              length: null,
              outerDiameter: null,
              material: "steel",
            },
          } as const
        }
      />,
    );
    expect(html).toContain("<picture");
    expect(html).toContain("type=nut&amp;thread=M4");
    expect(html).not.toContain("size-12");
  });

  it("a chosen none shows the photo frame, though Bindex would draw the part", () => {
    const html = render(
      <ScanResultPanel
        {...ok}
        photo={{ src: null }}
        pictureChoice={{ source: "none" }}
      />,
    );
    expect(html).not.toContain("<picture");
    expect(html).toContain("size-12");
  });

  it("a tool with a chosen drawing shows no picture", () => {
    const html = render(
      <ScanResultPanel
        {...ok}
        kind="tool"
        photo={{ src: null }}
        pictureChoice={
          {
            source: "drawing",
            drawing: {
              type: "nut",
              thread: "M4",
              length: null,
              outerDiameter: null,
              material: "steel",
            },
          } as const
        }
      />,
    );
    expect(html).not.toContain("<picture");
  });
});

describe("ScanResultSheet and ScanResultStatic", () => {
  it("the sheet is a BottomSheet titled 'Found it' (an h2) around the panel", () => {
    const html = render(
      <ScanResultSheet open={false} onClose={() => {}} {...low} />,
    );
    expect(html).toMatch(/^<dialog/);
    expect(html).toMatch(/<h2[^>]*>Found it<\/h2>/);
    expect(html).toContain("rounded-t-lg");
    expect(html).toContain("Low · min 10");
  });

  it("the static sheet has the surface, wall border, grabber and title", () => {
    const html = render(<ScanResultStatic {...out} />);
    expect(html).toContain('aria-label="Scan result"');
    expect(html).toContain("border-wall");
    expect(html).toContain("h-1 w-9");
    expect(html).toMatch(/<h2[^>]*>Found it<\/h2>/);
    expect(html).not.toContain("<dialog");
  });
});

describe("quick amounts order", () => {
  it("is the item page's order by default, so a thumb that learned one screen is right on the other", async () => {
    const { quickAmounts } = await import("@/components/inventory/stock-model");
    const html = renderToStaticMarkup(
      <ScanResultPanel
        name="Heat-set insert"
        pictureChoice={null}
        location="Box 01 / B2"
        quantity={50}
        openHref="/i/7K2Q9X"
        reorderHref="/reorder"
      />,
    );
    const shown = [...html.matchAll(/>([−+]\d+)</g)].map((m) => m[1]);
    expect(shown).toEqual(
      quickAmounts("part", null).map((n) => (n < 0 ? `−${-n}` : `+${n}`)),
    );
    expect(shown[0]).toBe("−1");
  });
});
