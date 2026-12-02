import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui";
import { PlaceActionsProvider } from "./add-here";
import { BoxScreen } from "./box-screen";
import type { BoxCompartment, CompartmentItem } from "./model";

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
  takeOut: async () => ({ ok: false }),
  undoTakeOut: async () => ({ ok: false }),
}));
vi.mock("@/app/(app)/labels/actions", () => ({
  loadLabelBlockAction: async () => ({ ok: false }),
  printLabelAction: async () => ({ ok: false }),
  saveLabelQtyAction: async () => ({ ok: false }),
}));

function item(
  n: number,
  name: string,
  spec: string,
  extra: Partial<CompartmentItem> = {},
): CompartmentItem {
  return {
    itemId: `0000000${n}-0000-4000-8000-000000000000`,
    name,
    spec,
    pictureChoice: null,
    qty: 10,
    minQty: null,
    minQtyInForce: null,
    state: "ok",
    unit: "pcs",
    kind: "part",
    href: `/i/ITEM0${n}`,
    ...extra,
  };
}

/** A part Bindex draws, and one it does not. */
const DRAWN = (n: number) => item(n, "Heat-set insert", "M3×5×4");
const PLAIN = (n: number) => item(n, "Compression spring", "8×20");

function compartment(
  col: number,
  items: CompartmentItem[],
  name = `${"ABC"[col]}1`,
): BoxCompartment {
  return {
    id: `c0c0c0c0-0000-4000-8000-00000000000${col}`,
    code: `CELL0${col}`,
    name,
    rowIdx: 0,
    colIdx: col,
    rowSpan: 1,
    colSpan: 1,
    items,
  };
}

function render(
  compartments: BoxCompartment[],
  loose: CompartmentItem[] = [],
  props: Partial<React.ComponentProps<typeof BoxScreen>> = {},
  page?: { initial?: Parameters<typeof PlaceActionsProvider>[0]["initial"] },
) {
  const Page = page
    ? ({ children }: { children: React.ReactNode }) => (
        <PlaceActionsProvider initial={page.initial}>
          {children}
        </PlaceActionsProvider>
      )
    : ({ children }: { children: React.ReactNode }) => <>{children}</>;
  return renderToStaticMarkup(
    <ToastProvider>
      <Page>
        <BoxScreen
          box={{
            id: "b0b0b0b0-0000-4000-8000-000000000001",
            code: "BQQW6D",
            name: "Box 06",
            rows: 1,
            cols: 3,
            notes: null,
            parentId: null,
            archived: false,
            removal: { canDelete: true, blockers: [] } as unknown as never,
            afterDeleteHref: "/places",
          }}
          compartments={compartments}
          loose={loose}
          initialCell={null}
          moveOptions={[]}
          checkHref="/check/start?place=BQQW6D"
          labelSlot={null}
          visionEnabled={false}
          {...props}
        />
      </Page>
    </ToastProvider>,
  );
}

/** The markup of one region: from its heading to the closing tag of its list. */
function listOf(html: string): string {
  const start = html.indexOf("In the compartments");
  expect(start).toBeGreaterThan(0);
  return html.slice(start, html.indexOf("</ul>", start));
}

const ROOMS = /data-picture-space/g;
const PICTURES = /<picture/g;

describe("the list 'In the compartments'", () => {
  it("keeps the picture's room for a row with no picture when another row has one", () => {
    const html = listOf(
      render([
        compartment(0, [DRAWN(1)]),
        compartment(1, [PLAIN(2)]),
        compartment(2, [PLAIN(3), DRAWN(4)]),
      ]),
    );
    expect(html.match(PICTURES)).toHaveLength(2);
    expect(html.match(ROOMS)).toHaveLength(2);
  });

  it("hides the room under 360 px, as it hides the picture", () => {
    const html = listOf(
      render([compartment(0, [DRAWN(1)]), compartment(1, [PLAIN(2)])]),
    );
    const room = /<span[^>]*data-picture-space[^>]*>/.exec(html)?.[0];
    expect(room).toContain("max-[359px]:hidden");
    expect(room).toContain('aria-hidden="true"');
  });

  it("keeps nothing in a list where no row has a picture", () => {
    const html = listOf(
      render([compartment(0, [PLAIN(1)]), compartment(1, [PLAIN(2)])]),
    );
    expect(html).not.toContain("<picture");
    expect(html).not.toContain("data-picture-space");
  });

  it("lets a name with no picture wrap to two lines only where the room is kept", () => {
    const nameOf = (html: string) =>
      /<span class="type-body-strong[^"]*">Compression spring<\/span>/.exec(
        html,
      )?.[0];
    const kept = nameOf(
      listOf(render([compartment(0, [DRAWN(1)]), compartment(1, [PLAIN(2)])])),
    );
    expect(kept).toContain("line-clamp-2");
    const alone = nameOf(
      listOf(render([compartment(0, [PLAIN(1)]), compartment(1, [PLAIN(2)])])),
    );
    expect(alone).toContain("truncate");
    expect(alone).not.toContain("line-clamp-2");
  });

  it("keeps nothing in a list where every row has a picture, and none for a tool beside a part with one", () => {
    const every = listOf(
      render([compartment(0, [DRAWN(1)]), compartment(1, [DRAWN(2)])]),
    );
    expect(every).not.toContain("data-picture-space");
    // A tool never has a picture, so it keeps the room beside a drawn part.
    const withTool = listOf(
      render([
        compartment(0, [DRAWN(1)]),
        compartment(1, [item(2, "Hex key", "M3", { kind: "tool" })]),
      ]),
    );
    expect(withTool.match(ROOMS)).toHaveLength(1);
  });
});

describe("a chosen picture in the list (amendment 48)", () => {
  const chosenNut = {
    source: "drawing",
    drawing: {
      type: "nut",
      thread: "M4",
      length: null,
      outerDiameter: null,
      material: "steel",
    },
  } as const;
  const COUPLING = (
    n: number,
    pictureChoice: CompartmentItem["pictureChoice"],
  ) => item(n, "Coupling nut", "M4", { pictureChoice });
  const NUT_NONE = (n: number) =>
    item(n, "Hex nut", "M3", { pictureChoice: { source: "none" } });

  it("draws a chosen drawing on a name Bindex does not read, and keeps the room for the rows beside it", () => {
    const html = listOf(
      render([
        compartment(0, [COUPLING(1, chosenNut)]),
        compartment(1, [PLAIN(2)]),
      ]),
    );
    expect(html.match(PICTURES)).toHaveLength(1);
    expect(html).toContain("type=nut&amp;thread=M4");
    expect(html.match(ROOMS)).toHaveLength(1);
  });

  it("keeps the room for a chosen-none row when another row has a picture", () => {
    const html = listOf(
      render([compartment(0, [DRAWN(1)]), compartment(1, [NUT_NONE(2)])]),
    );
    expect(html.match(PICTURES)).toHaveLength(1);
    expect(html.match(ROOMS)).toHaveLength(1);
  });

  it("keeps nothing in a list whose only drawable part chose none", () => {
    const html = listOf(
      render([compartment(0, [NUT_NONE(1)]), compartment(1, [PLAIN(2)])]),
    );
    expect(html).not.toContain("<picture");
    expect(html).not.toContain("data-picture-space");
  });
});

describe("the card of the selected compartment and the box's own items", () => {
  it("the box's own items keep the room too when one of them has a picture", () => {
    const html = render(
      [compartment(0, [PLAIN(1)])],
      [DRAWN(2), PLAIN(3), PLAIN(4)],
    );
    const card = html.slice(html.indexOf("Kept in the box itself"));
    expect(card.match(PICTURES)).toHaveLength(1);
    expect(card.match(ROOMS)).toHaveLength(2);
  });

  it("the box's own items with no picture keep nothing", () => {
    const html = render([compartment(0, [DRAWN(1)])], [PLAIN(3), PLAIN(4)]);
    const card = html.slice(html.indexOf("Kept in the box itself"));
    expect(card).not.toContain("data-picture-space");
  });
});

describe("the way in to merging and splitting", () => {
  it("puts the button 'Merge or split compartments' directly under the key, above the list", () => {
    const html = render([compartment(0, [DRAWN(1)]), compartment(1, [])]);
    const key = html.indexOf('aria-label="Key"');
    const button = html.indexOf("Merge or split compartments");
    const list = html.indexOf("In the compartments");
    expect(key).toBeGreaterThan(0);
    expect(button).toBeGreaterThan(key);
    expect(list).toBeGreaterThan(button);
    // A link to the grid page of this box, not a button that swaps the map.
    expect(html).toMatch(/<a[^>]*href="\/places\/BQQW6D\/grid"[^>]*>/);
  });

  it("keeps the map in place: Edit no longer swaps it for an editing view", () => {
    const html = render([compartment(0, [DRAWN(1)])]);
    expect(html).toContain('aria-label="Box 06 compartments"');
    expect(html).not.toContain("compartments, editing");
    expect(html).not.toContain("compartments, choosing");
    // The Edit button is still the last place action and opens the panel only.
    expect(html).toContain('aria-label="Edit box"');
  });

  it("ends a single cell's card with 'Merge with other cells', and a merged one's with 'Split A3-B4'", () => {
    const single = render([compartment(0, [])], [], { initialCell: "CELL00" });
    expect(single).toContain("Merge with other cells");
    expect(single).toMatch(/href="\/places\/BQQW6D\/grid\?cell=CELL00"/);
    const merged = { ...compartment(1, [], "A3-B4"), rowSpan: 2, colSpan: 2 };
    const html = render([merged], [], { initialCell: "CELL01" });
    expect(html).toContain("Split A3-B4");
    expect(html).not.toContain("Merge with other cells");
    expect(html).toMatch(/href="\/places\/BQQW6D\/grid\?cell=CELL01"/);
  });

  it("says what a merged compartment was merged from, empty or not", () => {
    const empty = {
      ...compartment(1, [], "A3-B4"),
      rowSpan: 2,
      colSpan: 2,
      mergedFrom: ["A3", "B3", "A4", "B4"],
    };
    expect(render([empty], [], { initialCell: "CELL01" })).toContain(
      "Empty · merged from 4 cells",
    );
    const held = { ...empty, items: [DRAWN(1)] };
    expect(render([held], [], { initialCell: "CELL01" })).toContain(
      "Merged from 4 cells",
    );
    // A compartment merged before cells were hidden counts its span.
    const old = { ...empty, mergedFrom: null };
    expect(render([old], [], { initialCell: "CELL01" })).toContain(
      "Empty · merged from 4 cells",
    );
  });

  it("shows the line for a scanned hidden cell above the map (in view on arrival, not below the fold), and only then", () => {
    const notice = {
      coverId: "c0c0c0c0-0000-4000-8000-000000000001",
      text: "B3 is part of A3-B4 now. Split A3-B4 to bring B3 back.",
    };
    const merged = { ...compartment(1, [], "A3-B4"), rowSpan: 2, colSpan: 2 };
    const shown = render([compartment(0, []), merged], [], {
      initialCell: "CELL01",
      hiddenNotice: notice,
    });
    expect(shown).toContain(notice.text);
    expect(shown.indexOf(notice.text)).toBeLessThan(
      shown.indexOf('compartments"'),
    );
    expect(shown.indexOf(notice.text)).toBeLessThan(
      shown.indexOf("Merge or split compartments"),
    );
    // Another compartment is selected: no line.
    const other = render([compartment(0, []), merged], [], {
      initialCell: "CELL00",
      hiddenNotice: notice,
    });
    expect(other).not.toContain(notice.text);
  });
});

describe("Loose contents on the box page (design-spec amendment 42)", () => {
  const data = (lines: string[], hasPhoto = false) => ({
    locationId: "b0b0b0b0-0000-4000-8000-000000000001",
    lines,
    rev: lines.length > 0 ? 1 : 0,
    linesUpdatedAt: lines.length > 0 ? "2026-11-03T10:12:00.000Z" : null,
    linesUpdatedOn: lines.length > 0 ? "3 Nov 2026" : null,
    photo: hasPhoto
      ? {
          id: "22222222-2222-4222-8222-222222222222",
          url: "/media/22222222-2222-4222-8222-222222222222/full.jpg",
          thumbUrl: "/media/22222222-2222-4222-8222-222222222222/thumb.webp",
          width: 1200,
          height: 900,
          addedAt: "2026-11-03T10:05:00.000Z",
          addedOn: "3 Nov 2026",
        }
      : null,
    suggestion: null,
    reading: null,
    editable: true,
  });
  const box = (
    contents: ReturnType<typeof data>,
    kept: CompartmentItem[] = [],
  ) =>
    render([compartment(0, [DRAWN(1)])], kept, {
      looseContents: { vision: "on", data: contents },
    });

  it("is drawn exactly as before when the page gives it no loose contents", () => {
    expect(render([compartment(0, [DRAWN(1)])])).not.toContain(
      "Loose contents",
    );
  });

  it("has the card, empty, with its sentence and buttons, just above the summary line", () => {
    const html = box(data([]));
    expect(html).toMatch(/<h2[^>]*>Loose contents<\/h2>/);
    expect(html).toContain("Things kept here without counting");
    expect(html).toContain("Take photo");
    expect(html).toContain("Type a list");
    expect(html.indexOf("Loose contents")).toBeLessThan(html.indexOf("1 part"));
  });

  it("with a list sits after 'Kept in the box itself' and before the summary line", () => {
    const html = box(data(["Cables", "Cable ties"], true), [PLAIN(9)]);
    const kept = html.indexOf("Kept in the box itself");
    const own = html.indexOf(">Loose contents</h2>");
    expect(kept).toBeGreaterThan(0);
    expect(own).toBeGreaterThan(kept);
    expect(html).toContain("Cable ties");
    expect(html).toContain('aria-label="Open the photo of Box 06"');
  });

  it("a compartment's card is not a Loose contents card: none is drawn for a selected cell", () => {
    const html = render([compartment(0, [DRAWN(1)])], [], {
      initialCell: "A1",
      looseContents: { vision: "on", data: data([]) },
    });
    // One card, the box's own: the compartment card is headed Compartment.
    expect(html.match(/>Loose contents<\/h2>/g)).toHaveLength(1);
  });
});

describe("the low chip in the box page's list", () => {
  it("says DEFAULT for a part that follows the default minimum and MIN for one with its own", () => {
    const html = listOf(
      render([
        compartment(0, [
          item(1, "Spacer", "M3", {
            qty: 4,
            state: "low",
            minQtyInForce: 10,
          }),
          item(2, "Washer", "M4", {
            qty: 4,
            state: "low",
            minQty: 5,
            minQtyInForce: 5,
          }),
        ]),
      ]),
    );
    expect(html).toContain("Low · default 10");
    expect(html).toContain("Low · min 5");
  });
});

describe("the box page under Add here (design-spec amendment 50)", () => {
  const card = {
    locationId: "b0b0b0b0-0000-4000-8000-000000000001",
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
  };
  const outside = (html: string) =>
    html.replace(/<dialog[\s\S]*?<\/dialog>/g, "");
  const buttonTag = (html: string, words: string) =>
    [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)]
      .filter((m) => m[2]?.includes(words))
      .map((m) => m[1] ?? "");

  it("is quiet: with a photo and no list the card has no accent button (on the base 'Read the photo' is one)", () => {
    const html = render([compartment(0, [DRAWN(1)])], [], {
      looseContents: { vision: "on", data: card },
    });
    const read = buttonTag(html, "Read the photo");
    expect(read).toHaveLength(1);
    expect(read[0]).not.toContain("bg-accent");
  });

  it("keeps the card's Put something here for a selected cell, with no provider (the fallback)", () => {
    const html = render([compartment(0, [DRAWN(1)])], [], {
      initialCell: "CELL00",
    });
    expect(outside(html)).toContain("Put something here");
  });

  it("keeps the card's Put something here inside a provider too, and draws the sheet without a trigger", () => {
    const html = render(
      [compartment(0, [DRAWN(1)])],
      [],
      { initialCell: "CELL00" },
      {},
    );
    expect(outside(html)).toContain("Put something here");
    expect(html).toContain("Add to Box 06");
  });

  it("offers Run of sizes and the chosen compartment in the sheet", () => {
    const html = render(
      [compartment(0, [DRAWN(1)])],
      [],
      { initialCell: "CELL00" },
      { initial: { add: true } },
    );
    expect(html).toContain('href="/inventory/run?place=BQQW6D"');
    expect(html).toContain("Something in A1");
    expect(html).not.toContain("Something in one compartment");
  });

  it("with no compartment chosen the second row is blocked and says to tap the map first", () => {
    const html = render(
      [compartment(0, [DRAWN(1)])],
      [],
      {},
      { initial: { add: true } },
    );
    expect(html).toContain("Something in one compartment");
    expect(html).toContain("Tap its compartment on the map first");
  });

  it("with no compartments at all the second row says to edit the box", () => {
    const html = render([], [], {}, { initial: { add: true } });
    expect(html).toContain("Add compartments first: Edit the box");
  });

  it("an archived box's sheet is a warning, and its Check is a button with no check address", () => {
    const archived = { name: "Box 06", own: true, code: "BQQW6D" };
    const html = render(
      [compartment(0, [DRAWN(1)])],
      [],
      { archived },
      { initial: { add: true } },
    );
    expect(html).toContain(
      "Box 06 is archived, so nothing can be added here. Unarchive it first.",
    );
    expect(html).not.toContain("/inventory/run");
    expect(outside(html)).not.toContain("/check/start");
    expect(buttonTag(outside(html), "Check")).toHaveLength(1);
  });

  it("an archived box keeps the card's Put something here, and it opens the warning, not the put-here sheet (no search, no photo, no Add by hand)", () => {
    const archived = { name: "Box 06", own: true, code: "BQQW6D" };
    const html = render(
      [compartment(0, [DRAWN(1)])],
      [],
      { archived, initialCell: "A1" },
      { initial: { add: true } },
    );
    // The button stays (amendment 43), and says what it is.
    expect(buttonTag(outside(html), "Put something here")).toHaveLength(1);
    expect(outside(html)).toMatch(
      /<button[^>]*aria-haspopup="dialog"[^>]*>(?:<svg[\s\S]*?<\/svg>)?Put something here<\/button>/,
    );
    // Its press shows the Add sheet's warning: no sheet of its own is drawn.
    expect(html).toContain("Box 06 is archived, so nothing can be added here");
    expect(html).not.toContain("Put something in Box 06");
    expect(html).not.toContain("Search items");
    expect(html).not.toContain("Take photo");
    expect(html).not.toContain("Add by hand");
    expect(html).not.toContain("/inventory/new");
  });

  it("a live box still has the card's sheet with Add by hand", () => {
    const html = render(
      [compartment(0, [DRAWN(1)])],
      [],
      { initialCell: "A1" },
      { initial: { sheet: "put-here" } },
    );
    expect(html).toContain("Put something in Box 06 / A1");
    expect(html).toContain("/inventory/new?place=CELL00");
  });
});
