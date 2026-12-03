import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui";
import type { PlaceOption } from "@/lib/place-options";
import type { RemovalState } from "@/server/services/locations";
import { EditMap, gridCellLabel } from "./edit-map";
import { clampSize, GridPreview } from "./grid-preview";
import { KindIcon } from "./kind-icon";
import { type BoxCompartment, type PlaceTreeNode, placeRowName } from "./model";
import { PlaceEditPanel } from "./place-edit";
import {
  matchPlaces,
  PickRow,
  PlacePicker,
  WholeBoxLink,
} from "./place-picker";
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
  description: over.description ?? null,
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

  describe("a place with a description", () => {
    const withNotes = [
      node({
        name: "Box 01",
        kind: "box",
        code: "BQQW6D",
        itemCount: 1,
        description: "Screws & Nuts",
      }),
      node({ name: "Wall", kind: "shelf" }),
    ];
    const html = render(<PlaceTree nodes={withNotes} />);
    const row = (name: string) => {
      const from = html.indexOf(`>${name}`);
      return html.slice(
        html.lastIndexOf("<a ", from),
        html.indexOf("</a>", from),
      );
    };

    it("shows the name, an aria-hidden en dash and the description, muted", () => {
      const box = row("Box 01");
      expect(box).toContain("Box 01");
      expect(box).toContain('<span aria-hidden="true">\u00a0\u2013</span>');
      expect(box).toMatch(/text-muted">Screws &amp; Nuts</);
      // The kind is said first, the comma stays out of sight.
      expect(box).toContain('<span class="sr-only">Organiser box </span>');
      expect(box).toContain('<span class="sr-only">,</span>');
    });

    it("a place without one is the name alone, with no dash", () => {
      const wall = row("Wall");
      expect(wall).not.toContain("\u2013");
      expect(wall).not.toContain('sr-only">,');
      expect(wall).toContain("Wall");
    });

    it("never cuts the name before the description: the name is flex-none, the description is the part that is cut", () => {
      const box = row("Box 01");
      expect(box).toMatch(/type-body-strong flex max-w-full min-w-0 flex-none/);
      // Only the name's own box is cut; the dash is a box of its own that
      // shrinks first, so a name that fits the row alone keeps its last letters.
      expect(box).toMatch(
        /<span class="max-w-full min-w-0 flex-none truncate"><span class="sr-only">Organiser box <\/span>Box 01<\/span>/,
      );
      expect(box).toMatch(
        /<span class="type-body min-w-0 overflow-hidden text-muted">/,
      );
      expect(box).toMatch(
        /type-body min-w-24 flex-1 basis-0 truncate text-muted">Screws/,
      );
      // The description wraps under the name when less than 6rem is left.
      expect(box).toContain("flex-wrap");
    });

    it("reads to a screen reader as 'Organiser box Box 01, Screws & Nuts'", () => {
      // What a reader hears: the visible and the sr-only text, never the
      // aria-hidden dash.
      const heard = row("Box 01")
        .replace(/<span aria-hidden="true">[^<]*<\/span>/g, "")
        .replace(/<[^>]+>/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/\s+/g, " ")
        .replace(/ ,/g, ",");
      expect(heard).toContain("Organiser box Box 01, Screws & Nuts");
    });
  });

  describe("a row's accessible name", () => {
    // Engines put a space before the comma of a hidden span, so the name is one string on the link
    // (measured: e2e/19-places holds it in Chrome). What is held here is the string.
    const rows = [
      node({ name: "Drawer 1", kind: "drawer", description: "Drivers" }),
      node({ name: "Garage", kind: "room", itemCount: 7, outCount: 2 }),
      node({
        name: "Box 01",
        kind: "box",
        description: "Inserts & nuts",
        itemCount: 3,
        lowCount: 1,
      }),
      node({
        name: "Shelf A",
        kind: "shelf",
        itemCount: 7,
        lowCount: 1,
        outCount: 1,
      }),
    ];

    it("says the kind once and puts a comma between the name, the description and what it holds", () => {
      expect(rows.map(placeRowName)).toEqual([
        "Drawer 1, Drivers, Empty",
        "Room Garage, 7 items · 2 out",
        "Organiser box Box 01, Inserts & nuts, 3 items · 1 low",
        "Shelf A, 7 items · 1 low · 1 out",
      ]);
    });

    it("is the aria-label of each row's link", () => {
      const html = render(<PlaceTree nodes={rows} />);
      for (const row of rows) {
        expect(html).toContain(
          `aria-label="${placeRowName(row).replace(/&/g, "&amp;")}"`,
        );
      }
    });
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
          pictureChoice: null,
          qty: 1,
          minQty: null,
          minQtyInForce: null,
          state: "ok",
          unit: "pcs",
          kind: "part",
          href: "/i/x",
        },
      ],
    },
  ];

  it("has axis labels and a toggle per cell, chosen ones in ink with aria-pressed, in the words of the box map", () => {
    const html = render(
      <EditMap
        rows={1}
        cols={2}
        cells={cells}
        rect={{ rowIdx: 0, colIdx: 1, rowSpan: 1, colSpan: 1 }}
        onTap={() => {}}
        label="Box 01 compartments, choosing"
      />,
    );
    expect(html).toContain(">A</span>");
    expect(html).toContain(">B</span>");
    expect(html).toContain(">1</span>");
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html).toContain("bg-inverse");
    // 60 px rows, as on the box page.
    expect(html).toContain("auto-rows-[60px]");
    expect(html).toContain('aria-label="B1, Nut, 1 left, chosen"');
    expect(html).toContain('aria-label="A1, empty"');
  });

  it("shows an empty cell's name, muted, and a held part's words", () => {
    const html = render(
      <EditMap
        rows={1}
        cols={2}
        cells={cells}
        rect={null}
        onTap={() => {}}
        label="x"
      />,
    );
    expect(html).toMatch(/text-muted[^>]*>A1<\/span>/);
    expect(html).toContain("Nut");
  });

  it("speaks a merged cell by its range and a cell with no compartment by what it lacks", () => {
    const merged = {
      ...cells[0],
      rowSpan: 2,
      colSpan: 2,
      name: "E3-F4",
    } as BoxCompartment;
    expect(gridCellLabel(merged, undefined, false)).toBe("E3-F4");
    expect(
      gridCellLabel(
        {
          id: "u",
          name: "A3",
          rowIdx: 2,
          colIdx: 0,
          rowSpan: 1,
          colSpan: 1,
          uncovered: true,
        },
        undefined,
        true,
      ),
    ).toBe("A3, no compartment, chosen");
  });

  it("draws a cell with no compartment as a dashed toggle that can be chosen", () => {
    const html = render(
      <EditMap
        rows={2}
        cols={2}
        cells={[
          ...cells,
          {
            id: "u",
            name: "A2",
            rowIdx: 1,
            colIdx: 0,
            rowSpan: 1,
            colSpan: 1,
            uncovered: true,
          },
        ]}
        rect={null}
        onTap={() => {}}
        label="x"
      />,
    );
    expect(html).toContain('aria-label="A2, no compartment"');
    expect(html).toContain("border-dashed");
  });
});

describe("PlacePicker", () => {
  const places: PlaceOption[] = [
    {
      id: "r",
      code: "RRRRRR",
      kind: "room",
      name: "Office",
      description: null,
      path: "Office",
      boxId: null,
      gridKind: null,
      depth: 0,
    },
    {
      id: "b",
      code: "BQQW6D",
      kind: "box",
      name: "Box 01",
      description: null,
      path: "Office / Box 01",
      boxId: null,
      gridKind: "organiser",
      depth: 1,
    },
    {
      id: "c",
      code: "CCCCCC",
      kind: "compartment",
      name: "B2",
      description: null,
      path: "Office / Box 01 / B2",
      boxId: "b",
      gridKind: null,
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

  it("also finds a place by a word of its description, and still by code", () => {
    const described = places.map((p) =>
      p.id === "b" ? { ...p, description: "Screws & Nuts" } : p,
    );
    expect(matchPlaces(described, "screws").map((p) => p.id)).toEqual(["b"]);
    expect(matchPlaces(described, "box screws").map((p) => p.id)).toEqual([
      "b",
    ]);
    expect(matchPlaces(described, "SCREWS nuts").map((p) => p.id)).toEqual([
      "b",
    ]);
    expect(matchPlaces(described, "bqqw6d").map((p) => p.id)).toEqual(["b"]);
    expect(matchPlaces(described, "washers")).toEqual([]);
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

describe("PickRow", () => {
  const box: PlaceOption = {
    id: "b",
    code: "BQQW6D",
    kind: "box",
    name: "Box 01",
    description: "Screws & Nuts",
    path: "Office / Box 01",
    boxId: null,
    gridKind: "organiser",
    depth: 1,
  };

  it("shows the description beside the name and keeps the path line when searching", () => {
    const html = render(
      <PickRow
        place={box}
        chosen={false}
        onChoose={() => {}}
        detail="Office / Box 01"
      />,
    );
    expect(html).toContain("Box 01");
    expect(html).toMatch(/text-muted">Screws &amp; Nuts</);
    expect(html).toContain('<span aria-hidden="true">\u00a0\u2013</span>');
    expect(html).toContain(
      '<span class="type-small truncate text-muted">Office / Box 01</span>',
    );
  });

  it("is the old row when the place has no description", () => {
    const html = render(
      <PickRow
        place={{ ...box, description: null }}
        chosen={false}
        onChoose={() => {}}
      />,
    );
    expect(html).not.toContain("\u2013");
    expect(html).not.toContain("min-w-24");
  });
});

describe("the Notes field of a place", () => {
  it("says its first line shows beside the name in the place list", () => {
    const removal = {
      id: "b",
      name: "Box 01",
      kind: "box",
      archived: false,
      canDelete: true,
      canArchive: true,
      own: null,
      inside: { total: 0, shown: [], ids: [] },
      stockOnHand: { here: false, inside: false },
      assignedItems: 0,
      next: "archive",
      sentences: { why: null, archive: "", delete: "", deleteWhy: null },
    } as unknown as RemovalState;
    const html = render(
      <ToastProvider>
        <PlaceEditPanel
          place={{
            id: "b",
            name: "Box 01",
            notes: "Screws & Nuts",
            parentId: null,
            archived: false,
            removal,
            afterDeleteHref: "/places",
          }}
          moveOptions={[]}
        />
      </ToastProvider>,
    );
    expect(html).toContain(
      "What it is for, for example Hex &amp; Torx. The first line shows beside the name in the place list.",
    );
  });
});
