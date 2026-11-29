import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui";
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
    qty: 10,
    minQty: null,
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

function render(compartments: BoxCompartment[], loose: CompartmentItem[] = []) {
  return renderToStaticMarkup(
    <ToastProvider>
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
      />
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
