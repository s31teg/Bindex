import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PlaceOption } from "@/lib/place-options";
import { EditMap, editCellLabel } from "./edit-map";
import { clampSize, GridPreview } from "./grid-preview";
import { KindIcon } from "./kind-icon";
import type { BoxCompartment, PlaceTreeNode } from "./model";
import { matchPlaces, PlacePicker, WholeBoxLink } from "./place-picker";
import { PlaceTree, roomsFirst } from "./place-tree";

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

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

const node = (
  over: Partial<PlaceTreeNode> & Pick<PlaceTreeNode, "name" | "kind">,
): PlaceTreeNode => ({
  id: over.name,
  code: over.name.slice(0, 6).toUpperCase().padEnd(6, "X"),
  itemCount: 0,
  lowCount: 0,
  outCount: 0,
  children: [],
  ...over,
});

describe("PlaceTree", () => {
  const nodes = [
    node({ name: "Wall", kind: "shelf" }),
    node({
      name: "Office",
      kind: "room",
      itemCount: 7,
      lowCount: 2,
      outCount: 1,
      children: [
        node({
          name: "Box 01",
          kind: "box",
          code: "BQQW6D",
          itemCount: 3,
          lowCount: 1,
        }),
      ],
    }),
  ];

  it("lists rooms first", () => {
    expect(roomsFirst(nodes).map((n) => n.name)).toEqual(["Office", "Wall"]);
    const html = render(<PlaceTree nodes={nodes} />);
    expect(html.indexOf("Office")).toBeLessThan(html.indexOf("Wall"));
  });

  it("says what each place holds in words, and links to its code", () => {
    const html = render(<PlaceTree nodes={nodes} />);
    expect(html).toContain("7 items · 2 low · 1 out");
    expect(html).toContain("3 items · 1 low");
    expect(html).toContain("Empty");
    expect(html).toContain('href="/places/BQQW6D"');
    // Icons come from the published set (design/icons): a room is a map pin.
    expect(html).toContain("lucide-map-pin");
    expect(html).not.toContain("lucide-house");
    expect(html).not.toContain("lucide-inbox");
    expect(html).not.toContain("lucide-rows-3");
  });

  it("marks the open place with aria-current and the 8 px marker", () => {
    const html = render(<PlaceTree nodes={nodes} />);
    expect(html).toContain('aria-current="true"');
    expect(html).toContain("data-row-marker");
  });

  it("folds with a labelled chevron button", () => {
    const html = render(<PlaceTree nodes={nodes} />);
    expect(html).toContain('aria-label="Hide places inside Office"');
    expect(html).toContain('aria-expanded="true"');
  });

  it("explains an empty tree", () => {
    expect(render(<PlaceTree nodes={[]} />)).toContain("No places yet");
  });
});

describe("GridPreview", () => {
  it("draws one square per compartment and names the size", () => {
    const html = render(<GridPreview rows={3} cols={4} />);
    expect(html.match(/aspect-square/g)).toHaveLength(12);
    expect(html).toContain("4 columns (A–D) × 3 rows · 12 compartments");
    expect(html).toContain("4 columns by 3 rows, A1 to D3");
  });

  it("clamps typed sizes into the limits", () => {
    expect(clampSize(99, 1, 12, 4)).toBe(12);
    expect(clampSize(0, 1, 12, 4)).toBe(1);
    expect(clampSize(Number.NaN, 1, 12, 4)).toBe(4);
    expect(render(<GridPreview rows={1} cols={1} />)).toContain(
      "1 column (A–A) × 1 row · 1 compartment",
    );
  });
});

describe("KindIcon", () => {
  it("is decorative", () => {
    expect(render(<KindIcon kind="drawer" />)).toContain('aria-hidden="true"');
  });
});

describe("EditMap", () => {
  const cells: BoxCompartment[] = [
    {
      id: "a",
      code: "AAAAAA",
      name: "A1",
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 1,
      colSpan: 1,
      items: [],
    },
    {
      id: "b",
      code: "BBBBBB",
      name: "B1",
      rowIdx: 0,
      colIdx: 1,
      rowSpan: 1,
      colSpan: 1,
      items: [
        {
          itemId: "i",
          name: "Nut",
          spec: null,
          qty: 1,
          minQty: null,
          state: "ok",
          unit: "pcs",
          kind: "part",
          href: "/i/x",
        },
      ],
    },
  ];

  it("has axis labels and a toggle per cell, selected ones in ink with aria-pressed", () => {
    const html = render(
      <EditMap
        rows={1}
        cols={2}
        compartments={cells}
        rect={{ rowIdx: 0, colIdx: 1, rowSpan: 1, colSpan: 1 }}
        onTap={() => {}}
        label="Box 01 compartments, editing"
      />,
    );
    expect(html).toContain(">A</span>");
    expect(html).toContain(">B</span>");
    expect(html).toContain(">1</span>");
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html).toContain("bg-inverse");
    expect(html).toContain('aria-label="B1, holds stock, selected"');
    expect(html).toContain('aria-label="A1, empty"');
  });

  it("says merged in the spoken label", () => {
    expect(
      editCellLabel(
        { name: "E3-F4", items: [], rowSpan: 2, colSpan: 2 },
        false,
      ),
    ).toBe("E3-F4, merged, empty");
  });
});

describe("PlacePicker", () => {
  const places: PlaceOption[] = [
    {
      id: "r",
      code: "RRRRRR",
      kind: "room",
      name: "Office",
      path: "Office",
      boxId: null,
      depth: 0,
    },
    {
      id: "b",
      code: "BQQW6D",
      kind: "box",
      name: "Box 01",
      path: "Office / Box 01",
      boxId: null,
      depth: 1,
    },
    {
      id: "c",
      code: "CCCCCC",
      kind: "compartment",
      name: "B2",
      path: "Office / Box 01 / B2",
      boxId: "b",
      depth: 2,
    },
  ];

  it("submits the chosen id under its field name and shows the path", () => {
    const html = render(
      <PlacePicker
        name="locationId"
        label="Where"
        places={places}
        defaultValue="c"
      />,
    );
    expect(html).toContain('type="hidden" name="locationId" value="c"');
    expect(html).toContain("Office / Box 01 / B2");
    expect(html).toContain("Compartment: ");
  });

  it("says nothing is chosen, and is a labelled button the keyboard can reach", () => {
    const html = render(
      <PlacePicker name="p" label="Where" places={places} help="Pick one" />,
    );
    expect(html).toContain("Choose a place");
    expect(html).toContain('aria-label="Where: no place chosen"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("Pick one");
    expect(html).toContain('type="hidden" name="p" value=""');
  });

  it("carries an error and the required guard", () => {
    const html = render(
      <PlacePicker
        name="p"
        label="Where"
        places={places}
        required
        error="Choose a place."
      />,
    );
    expect(html).toContain("Choose a place.");
    expect(html).toContain("required");
  });

  it("searches by words in the path or by code, never offering compartments", () => {
    expect(matchPlaces(places, "box 01").map((p) => p.id)).toEqual(["b"]);
    expect(matchPlaces(places, "office").map((p) => p.id)).toEqual(["r", "b"]);
    expect(matchPlaces(places, "bqqw6d").map((p) => p.id)).toEqual(["b"]);
    expect(matchPlaces(places, "b2")).toEqual([]);
    expect(matchPlaces(places, "  ")).toEqual([]);
  });
});

describe("WholeBoxLink", () => {
  it("is a link-style button: accent, underlined, a 44 px target, flush left", () => {
    const html = renderToStaticMarkup(<WholeBoxLink onUse={() => {}} />);
    expect(html).toMatch(/^<button type="button"/);
    expect(html).toContain("min-h-11");
    expect(html).toContain("text-accent");
    expect(html).toContain("underline");
    expect(html).toContain("w-fit");
    expect(html).toContain("Use the whole box");
    // No horizontal padding or margin: its text starts at the map's edge.
    expect(html).not.toMatch(/\b(px|pl|ml|-ml)-/);
  });
});
