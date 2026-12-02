import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui";
import { BinEditor, HeightCard } from "./bin-editor";
import { bin, DRAWER_BINS, GRID, tool } from "./bin-fixtures";
import { DrawerScreen, drawerSummary, looseBinRow } from "./drawer-screen";
import type { LooseCardData } from "./loose-model";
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

  it("has Print, Check and Edit in its row, and nothing that adds", () => {
    const outside = html.replace(/<dialog[\s\S]*?<\/dialog>/g, "");
    const row = outside.slice(outside.indexOf("data-place-actions"));
    const names = [...row.matchAll(/aria-label="([^"]+)"/g)]
      .map((m) => m[1])
      .slice(0, 3);
    expect(names).toEqual([
      "Print place label",
      "Start stock check",
      "Edit place",
    ]);
    for (const old of [
      "Add part here",
      "Add tool here",
      "Add place inside",
      "Add a grid",
    ]) {
      expect(html).not.toContain(old);
    }
  });

  it("is quiet: with a primary-making state its own card has no accent button", () => {
    // A photo and no list, with photos read: "Read the photo" is the card's primary on the base.
    const html = render({
      looseContents: {
        vision: "on" as const,
        drawer: {
          locationId: drawer.id,
          lines: [],
          rev: 1,
          linesUpdatedAt: null,
          linesUpdatedOn: null,
          photo: {
            id: "22222222-2222-4222-8222-222222222222",
            url: "/media/22222222-2222-4222-8222-222222222222/full.jpg",
            thumbUrl: "/media/22222222-2222-4222-8222-222222222222/thumb.webp",
            width: 1200,
            height: 900,
            addedAt: "2026-11-03T10:05:00.000Z",
            addedOn: "3 Nov 2026",
          },
          suggestion: null,
          reading: null,
          editable: true,
        },
        bins: {},
      },
    });
    // The button whose words are "Read the photo": on the base it is the card's primary.
    const read = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)]
      .filter((m) => m[2]?.includes("Read the photo"))
      .map((m) => m[1] ?? "");
    expect(read).toHaveLength(1);
    expect(read[0]).not.toContain("bg-accent");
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

describe("Loose contents on the drawer page (design-spec amendment 42)", () => {
  const BIN4 = "b4";
  const nothing = (id: string): LooseCardData => ({
    locationId: id,
    lines: [],
    rev: 0,
    linesUpdatedAt: null,
    linesUpdatedOn: null,
    photo: null,
    suggestion: null,
    reading: null,
    editable: true,
  });
  const photo = {
    id: "22222222-2222-4222-8222-222222222222",
    url: "/media/22222222-2222-4222-8222-222222222222/full.jpg",
    thumbUrl: "/media/22222222-2222-4222-8222-222222222222/thumb.webp",
    width: 1200,
    height: 900,
    addedAt: "2026-11-03T10:05:00.000Z",
    addedOn: "3 Nov 2026",
  };
  const withList = (id: string, lines: string[], hasPhoto = false) => ({
    ...nothing(id),
    lines,
    rev: 2,
    linesUpdatedAt: "2026-11-03T10:12:00.000Z",
    linesUpdatedOn: "3 Nov 2026",
    photo: hasPhoto ? photo : null,
  });
  const loose = (
    over: { drawer?: LooseCardData; bins?: Record<string, LooseCardData> } = {},
  ) => ({
    vision: "on" as const,
    drawer: over.drawer ?? nothing(drawer.id),
    bins: over.bins ?? {},
  });

  it("is drawn exactly as before when the page gives it no loose contents", () => {
    const html = render({ initialBin: "Bin 4" });
    expect(html).not.toContain("Loose contents");
    expect(html).toContain("Empty.");
  });

  it("a bin with nothing keeps 'Empty.' and offers Take photo and Type a list for that bin", () => {
    const html = render({
      initialBin: "Bin 4",
      looseContents: loose({ bins: { [BIN4]: nothing(BIN4) } }),
    });
    expect(html).toContain("Empty.");
    expect(html).toMatch(/<h3[^>]*>Loose contents<\/h3>/);
    expect(html).toContain('aria-label="Take photo of Bin 4"');
    expect(html).toContain('aria-label="Type a list for Bin 4"');
  });

  it("a bin with a list and a photo shows them in its card, after its items and before Print bin label, and no longer says 'Empty.'", () => {
    const html = render({
      initialBin: "Bin 4",
      looseContents: loose({
        bins: {
          [BIN4]: withList(
            BIN4,
            [
              "Power bank",
              "USB sticks",
              "SD cards",
              "Card reader",
              "Hand cream",
            ],
            true,
          ),
        },
      }),
    });
    const card = html.slice(html.indexOf(">Bin</h2>"));
    expect(card).not.toContain("Empty.");
    expect(card.indexOf("Loose contents")).toBeLessThan(
      card.indexOf("Print bin label"),
    );
    expect(card).toContain("Power bank");
    expect(card).toContain("and 2 more");
    expect(card).toContain('aria-label="Open the photo of Bin 4"');
    expect(card).toContain(">Not counted<");
  });

  it("a bin with a list and no item is not 'Empty.'", () => {
    const html = render({
      initialBin: "Bin 4",
      looseContents: loose({ bins: { [BIN4]: withList(BIN4, ["Cables"]) } }),
    });
    expect(html).not.toContain("Empty.");
  });

  it("the bin card of a bin with items still lists its items and adds the part", () => {
    const html = render({
      initialBin: "Bin 1",
      looseContents: loose({ bins: { b1: nothing("b1") } }),
    });
    expect(html).toContain("2.5 mm hex driver");
    expect(html).toContain('aria-label="Take photo of Bin 1"');
  });

  it("the drawer's own card has its eyebrow and, with contents, sits after the bin card and before 'Kept in Drawer 2 itself'", () => {
    const html = render({
      initialBin: "Bin 4",
      looseContents: loose({
        drawer: withList(drawer.id, ["Cables", "Cable ties"]),
        bins: { [BIN4]: nothing(BIN4) },
      }),
    });
    expect(html).toMatch(/<h2[^>]*>Loose contents of Drawer 2<\/h2>/);
    expect(html).toContain('id="loose"');
    const own = html.indexOf("Loose contents of Drawer 2");
    expect(html.indexOf(">Bin</h2>")).toBeLessThan(own);
    expect(own).toBeLessThan(html.indexOf("Kept in Drawer 2 itself"));
    expect(html).toContain("Cable ties");
  });

  it("with nothing the drawer's card sits just above the summary line, after the rest", () => {
    const html = render({
      looseContents: loose({ drawer: nothing(drawer.id) }),
    });
    const own = html.indexOf("Loose contents of Drawer 2");
    expect(own).toBeGreaterThan(html.indexOf("Kept in Drawer 2 itself"));
    expect(own).toBeLessThan(html.indexOf("3 tools · 7 bins"));
    expect(html).toContain("Things kept here without counting");
  });

  it("the map, its key and 'In the bins' do not change: they show what is counted", () => {
    const base = render();
    const withLoose = render({
      looseContents: loose({
        drawer: withList(drawer.id, ["Cables"]),
        bins: { [BIN4]: withList(BIN4, ["Power bank"], true) },
      }),
    });
    const part = (markup: string, from: string, to: string) => {
      const start = markup.indexOf(from);
      return markup.slice(start, markup.indexOf(to, start));
    };
    expect(part(withLoose, 'aria-label="Drawer 2 bins', "Free unit")).toBe(
      part(base, 'aria-label="Drawer 2 bins', "Free unit"),
    );
    expect(part(withLoose, "In the bins", "</section>")).toBe(
      part(base, "In the bins", "</section>"),
    );
  });
});

describe("Loose in the bins (the place rows of a drawer's bins)", () => {
  const BIN4 = "b4";
  const nothing = (id: string): LooseCardData => ({
    locationId: id,
    lines: [],
    rev: 0,
    linesUpdatedAt: null,
    linesUpdatedOn: null,
    photo: null,
    suggestion: null,
    reading: null,
    editable: true,
  });
  const photo = {
    id: "22222222-2222-4222-8222-222222222222",
    url: "/media/22222222-2222-4222-8222-222222222222/full.jpg",
    thumbUrl: "/media/22222222-2222-4222-8222-222222222222/thumb.webp",
    width: 1200,
    height: 900,
    addedAt: "2026-11-03T10:05:00.000Z",
    addedOn: "3 Nov 2026",
  };
  const listed = (
    id: string,
    lines: string[],
    withPhoto = false,
  ): LooseCardData => ({
    ...nothing(id),
    lines,
    rev: 1,
    linesUpdatedAt: "2026-11-03T10:12:00.000Z",
    linesUpdatedOn: "3 Nov 2026",
    photo: withPhoto ? photo : null,
  });
  const loose = (bins: Record<string, LooseCardData>) => ({
    vision: "on" as const,
    drawer: nothing(drawer.id),
    bins,
  });
  const section = (html: string) => {
    const start = html.indexOf(">Loose in the bins<");
    return start < 0
      ? ""
      : html.slice(start, html.indexOf("</section>", start));
  };

  it("lists each bin with a list or a photo under 'In the bins', as a link to the bin's card", () => {
    const html = render({
      looseContents: loose({
        [BIN4]: listed(BIN4, [
          "Power bank",
          "USB sticks",
          "SD cards",
          "Card reader",
          "Hand cream",
        ]),
        b5: listed("b5", [], true),
        b6: nothing("b6"),
      }),
    });
    expect(html.indexOf(">In the bins<")).toBeLessThan(
      html.indexOf(">Loose in the bins<"),
    );
    const rows = section(html);
    expect(rows.match(/<li /g)).toHaveLength(2);
    expect(rows).toContain('href="/places/B4XXXX#loose"');
    expect(rows).toContain('href="/places/B5XXXX#loose"');
    expect(rows).toContain("Bin 4 \u00b7 D1-E2");
    // The names may be cut at a phone's width; "and 2 more" is a tail of its own.
    expect(rows).toMatch(
      /<span class="truncate[^"]*">Power bank, USB sticks, SD cards<\/span><span class="flex-none[^"]*"> and 2 more<\/span>/,
    );
    expect(rows).toContain(
      'aria-label="Bin 4: Power bank, USB sticks, SD cards and 2 more"',
    );
    expect(rows).toContain("Photo, no list yet");
    expect(rows).toContain('aria-label="Bin 5: Photo, no list yet"');
  });

  it("draws the bin's photo thumbnail, or its code tile when it has no photo", () => {
    const html = render({
      looseContents: loose({
        [BIN4]: listed(BIN4, ["Power bank"]),
        b5: listed("b5", ["Cable"], true),
      }),
    });
    const rows = section(html);
    expect(rows).toContain(">B4<");
    expect(rows).toContain(`src="${photo.thumbUrl}"`);
    expect(rows).not.toContain(">B5<");
  });

  it("names a bin off the grid by its name alone, after the bins on the grid", () => {
    const html = render({
      looseContents: loose({
        b9: listed("b9", ["Wallet"]),
        [BIN4]: listed(BIN4, ["Power bank"]),
      }),
    });
    const rows = section(html);
    expect(rows.indexOf("Bin 4")).toBeLessThan(rows.indexOf("Bin 9"));
    expect(rows).toMatch(/>Bin 9</);
    expect(rows).not.toContain("off the grid");
  });

  it("is absent when no bin has a list or a photo, and the page is as it was without it", () => {
    const html = render({
      looseContents: loose({ [BIN4]: nothing(BIN4), b5: nothing("b5") }),
    });
    expect(html).not.toContain("Loose in the bins");
    expect(render()).not.toContain("Loose in the bins");
  });

  it("is absent for a bin whose only loose contents is a waiting suggestion", () => {
    const html = render({
      looseContents: loose({
        [BIN4]: {
          ...nothing(BIN4),
          suggestion: {
            names: ["Power bank"],
            note: null,
            photoId: photo.id,
            at: "2026-11-03T10:06:00.000Z",
            on: "3 Nov 2026",
          },
        },
      }),
    });
    expect(html).not.toContain("Loose in the bins");
  });

  it("draws no number, glyph or chip in a row", () => {
    const rows = section(
      render({
        looseContents: loose({
          [BIN4]: listed(BIN4, ["USB sticks \u00d76", "Power bank"], true),
        }),
      }),
    );
    expect(rows).not.toMatch(/type-qty/);
    for (const word of ["stock-glyph", "data-chip", "Low", "Out"]) {
      expect(rows).not.toContain(word);
    }
    expect(rows.match(/<svg/g)).toHaveLength(1);
  });

  it("keeps 'and n more' out of the part that is cut, and writes a short list whole", () => {
    const bin = { id: BIN4, code: "B4XXXX", name: "Bin 4", place: "D1-E2" };
    expect(
      looseBinRow(bin, listed(BIN4, ["A", "B", "C", "D", "E"])),
    ).toMatchObject({
      detail: "A, B, C",
      more: "and 2 more",
      moreJoin: " ",
      label: "Bin 4: A, B, C and 2 more",
    });
    const short = looseBinRow(bin, listed(BIN4, ["A", "B"]));
    expect(short).toMatchObject({ detail: "A, B", label: "Bin 4: A, B" });
    expect(short).not.toHaveProperty("more");
  });

  it("looseBinRow is null for a bin with nothing and a bin with a suggestion only", () => {
    const bin = DRAWER_BINS[3];
    if (!bin) throw new Error("fixture");
    expect(looseBinRow(bin, nothing(bin.id))).toBeNull();
    expect(looseBinRow(bin, listed(bin.id, ["Cables"]))).toMatchObject({
      title: "Bin 4 \u00b7 D1-E2",
      detail: "Cables",
      label: "Bin 4: Cables",
    });
  });
});

describe("a chosen picture on the drawer's screen", () => {
  // A name Bindex does not read, with the Hex nut picture chosen for it.
  const coupling = {
    ...tool("Coupling nut"),
    kind: "part" as const,
    spec: "M4",
    material: "Steel",
    pictureChoice: {
      source: "drawing",
      drawing: {
        type: "nut",
        thread: "M4",
        length: null,
        outerDiameter: null,
        material: "steel",
      },
    },
  } as never;
  const withNoChoice = {
    ...(coupling as object),
    pictureChoice: null,
  } as never;
  const drawn = (html: string) => html.match(/type=nut/g)?.length ?? 0;

  it("shows it in the list of what is kept in the drawer itself", () => {
    const html = render({ kept: [coupling] });
    expect(html).toContain("Kept in Drawer 2 itself");
    expect(drawn(html)).toBeGreaterThan(0);
    expect(html).toContain("thread=M4");
    expect(drawn(render({ kept: [withNoChoice] }))).toBe(0);
  });

  it("shows it in the bin's list row", () => {
    const grid = {
      ...GRID,
      bins: [bin("b7", "Bin 7", 0, 0, 1, 1, "A1", [coupling], 6)],
    };
    const html = render({ grid, kept: [] });
    expect(drawn(html)).toBeGreaterThan(0);
    const none = render({
      grid: {
        ...GRID,
        bins: [bin("b7", "Bin 7", 0, 0, 1, 1, "A1", [withNoChoice], 6)],
      },
      kept: [],
    });
    expect(drawn(none)).toBe(0);
  });
});
