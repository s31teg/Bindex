import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { flattenPlaces, type PlaceOption } from "@/lib/place-options";
import { DRAWER_BINS } from "./bin-fixtures";
import { toBinMap } from "./bin-model";
import {
  binGridWord,
  binMapProps,
  matchPlaces,
  PickerMap,
  PlacePicker,
} from "./place-picker";

vi.mock("@/app/(app)/places/actions", () => ({
  loadBoxMap: async () => ({ ok: false }),
}));

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

const bin = (id: string, name: string, rowIdx: number | null) => ({
  id,
  code: `${id.toUpperCase()}XXXXX`.slice(0, 6),
  kind: "box" as const,
  name,
  gridRows: null,
  gridCols: null,
  rowIdx,
  children: [],
});

const tree = [
  {
    id: "garage",
    code: null,
    kind: "room" as const,
    name: "Garage",
    children: [
      {
        id: "d2",
        code: "DDDDDD",
        kind: "drawer" as const,
        name: "Drawer 2",
        gridRows: 12,
        gridCols: 18,
        children: [bin("b1", "Bin 1", 0), bin("b4", "Bin 4", null)],
      },
    ],
  },
];
const places = flattenPlaces(tree);
const byId = (id: string) => places.find((p) => p.id === id) as PlaceOption;

describe("a drawer with a grid in the place picker", () => {
  it("does not offer the bins that have a spot one by one, in a search", () => {
    expect(matchPlaces(places, "bin").map((p) => p.id)).toEqual(["b4"]);
    expect(matchPlaces(places, "drawer 2").map((p) => p.id)).toEqual([
      "d2",
      "b4",
    ]);
    expect(matchPlaces(places, "dddddd").map((p) => p.id)).toEqual(["d2"]);
  });

  it("shows the whole drawer chosen with its map on the way, and the same for a bin on it", () => {
    for (const value of ["d2", "b1"]) {
      const html = render(
        <PlacePicker
          name="p"
          label="Move to"
          places={places}
          defaultValue={value}
        />,
      );
      expect(html).toContain(`type="hidden" name="p" value="${value}"`);
      expect(html).toContain("data-skeleton");
    }
  });

  it("treats a bin off the grid as a plain place, with no map to wait for", () => {
    const html = render(
      <PlacePicker
        name="p"
        label="Move to"
        places={places}
        defaultValue="b4"
      />,
    );
    expect(html).toContain("Garage / Drawer 2 / Bin 4");
    expect(html).not.toContain("data-skeleton");
  });

  it("calls a chosen bin a bin to a screen reader, and an organiser box in a plain place an organiser box", () => {
    const html = render(
      <PlacePicker
        name="p"
        label="Move to"
        places={places}
        defaultValue="b4"
      />,
    );
    expect(html).toContain('<span class="sr-only">Bin: </span>');
    expect(html).not.toContain("Organiser box");
    const plain = flattenPlaces([
      { ...bin("x", "Box 02", null), children: [] },
    ]);
    expect(
      render(
        <PlacePicker
          name="p"
          label="Move to"
          places={plain}
          defaultValue="x"
        />,
      ),
    ).toContain('<span class="sr-only">Organiser box: </span>');
  });

  it("moving a bin (wholePlaces): the drawer is chosen as a whole, with no map of its bins to tap", () => {
    const html = render(
      <PlacePicker
        name="p"
        label="Inside"
        places={places}
        defaultValue="d2"
        wholePlaces
      />,
    );
    expect(html).toContain('type="hidden" name="p" value="d2"');
    expect(html).not.toContain("data-skeleton");
    expect(html).not.toContain("Tap a bin");
  });

  it("names the word for the place that holds the grid", () => {
    expect(binGridWord("drawer")).toBe("drawer");
    expect(binGridWord("shelf")).toBe("shelf");
    expect(binGridWord("other")).toBe("place");
  });
});

describe("PickerMap", () => {
  const map = {
    gridKind: "bins" as const,
    rows: 12,
    cols: 18,
    compartments: toBinMap(DRAWER_BINS),
  };
  const drawer = byId("d2");

  it("asks for a bin, draws the drawer's bins and its free units inert, and has Front under it", () => {
    const html = render(
      <PickerMap
        box={drawer}
        chosen={drawer}
        state={{ map }}
        onSelect={() => {}}
        onUseWhole={() => {}}
      />,
    );
    expect(html).toContain("Tap a bin, or keep the whole drawer.");
    expect(html).toContain('aria-label="Drawer 2 bins, back at the top"');
    expect(html).toContain("Bin 4");
    expect(html).toContain("C6, free unit");
    expect(html).toContain(">Front<");
    expect(html).not.toContain("Use the whole drawer");
    // free units are not buttons
    expect(html).not.toMatch(/<button[^>]*aria-label="C6, free unit/);
  });

  it("announces the line under a bin map as it changes, and leaves an organiser box's line as it was", () => {
    const html = render(
      <PickerMap
        box={drawer}
        chosen={drawer}
        state={{ map }}
        onSelect={() => {}}
        onUseWhole={() => {}}
      />,
    );
    expect(html).toContain('aria-live="polite"');
    const organiser = render(
      <PickerMap
        box={{ ...drawer, gridKind: "organiser" }}
        chosen={undefined}
        state={{ map: { rows: 1, cols: 1, compartments: [] } }}
        onSelect={() => {}}
        onUseWhole={() => {}}
      />,
    );
    expect(organiser).toContain("Tap a compartment, or keep the whole box.");
    expect(organiser).not.toContain("aria-live");
  });

  it("says which bin is chosen and offers the whole drawer back", () => {
    const html = render(
      <PickerMap
        box={drawer}
        chosen={byId("b1")}
        state={{ map }}
        onSelect={() => {}}
        onUseWhole={() => {}}
      />,
    );
    expect(html).toContain("Bin 1 chosen.");
    expect(html).toContain("Use the whole drawer");
    expect(html).toContain('aria-pressed="true"');
  });

  it("draws a half bin's unit split so that every cell is a target of 44 px", () => {
    const half = {
      ...map,
      compartments: toBinMap([
        {
          ...DRAWER_BINS[0],
          id: "half",
          name: "Bin 14",
          rowIdx: 4,
          colIdx: 11,
          rowSpan: 2,
          colSpan: 1,
          place: "F3, right half",
          size: "0.5×1",
        },
      ] as never),
    };
    expect(binMapProps(half).axes.cols[5]).toBe(true);
    expect(binMapProps(half).axes.cols[4]).toBe(false);
    const html = render(
      <PickerMap
        box={drawer}
        chosen={drawer}
        state={{ map: half }}
        onSelect={() => {}}
        onUseWhole={() => {}}
      />,
    );
    expect(html).toContain("F3, left half, free");
    expect(html).toContain("Bin 14, F3, right half");
  });

  describe("with a bin moving here", () => {
    const spot = (
      value: {
        rowIdx: number;
        colIdx: number;
        rowSpan: number;
        colSpan: number;
      } | null,
    ) => ({
      name: "Bin 9",
      rowSpan: 4,
      colSpan: 4,
      value,
      onChange: () => {},
    });
    const html = (value: Parameters<typeof spot>[0]) =>
      render(
        <PickerMap
          box={drawer}
          chosen={drawer}
          state={{ map }}
          onSelect={() => {}}
          onUseWhole={() => {}}
          spot={spot(value)}
        />,
      );

    it("asks where the bin goes, makes the free units the buttons and leaves the bins inert", () => {
      const out = html(null);
      expect(out).toContain("Tap where Bin 9 goes, or leave it off the grid.");
      expect(out).toMatch(/<button[^>]*aria-label="C6, free unit/);
      expect(out).not.toMatch(/<button[^>]*aria-label="Bin 1, /);
      expect(out).not.toContain("Use the whole drawer");
      expect(out).not.toContain("Tap a bin, or keep");
    });

    it("says where the bin goes and draws its outline", () => {
      const out = html({ rowIdx: 6, colIdx: 6, rowSpan: 4, colSpan: 4 });
      expect(out).toContain("Bin 9 goes to D4-E5.");
      expect(out).toContain("data-outline");
    });
  });

  it("says so when the bins could not be loaded", () => {
    const html = render(
      <PickerMap
        box={drawer}
        chosen={drawer}
        state={{ failed: true }}
        onSelect={() => {}}
        onUseWhole={() => {}}
      />,
    );
    expect(html).toContain(
      "The bins of Drawer 2 could not be loaded. The whole drawer is chosen.",
    );
  });

  it("keeps an organiser box's words", () => {
    const organiser = {
      ...drawer,
      name: "Box 01",
      kind: "box" as const,
      gridKind: "organiser" as const,
    };
    const html = render(
      <PickerMap
        box={organiser}
        chosen={organiser}
        state={{
          map: {
            rows: 1,
            cols: 1,
            compartments: [
              { id: "c", rowIdx: 0, colIdx: 0, state: "empty" as const },
            ],
          },
        }}
        onSelect={() => {}}
        onUseWhole={() => {}}
      />,
    );
    expect(html).toContain("Tap a compartment, or keep the whole box.");
    expect(html).toContain('aria-label="Box 01 compartments"');
    expect(html).not.toContain(">Front<");
  });
});
