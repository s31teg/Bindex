import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DrawerOpenRow, DrawerRow } from "./drawer-row";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("DrawerRow", () => {
  it("is a 72 px link with an outlined code tile, name, summary and chevron", () => {
    const html = render(
      <DrawerRow
        code="D1"
        name="Drivers"
        summary="Empty"
        href="/places/drawer-1"
      />,
    );
    expect(html).toContain('href="/places/drawer-1"');
    expect(html).toContain("min-h-18");
    expect(html).toContain("border-wall");
    expect(html).not.toContain("bg-inverse");
    expect(html).toContain(">D1<");
    expect(html).toContain("Drivers");
    expect(html).toContain(">Empty<");
    expect(html).toContain("lucide-chevron-right");
  });

  it("a current drawer has the tint, the 8 px marker and aria-current", () => {
    const html = render(
      <DrawerRow
        code="D2"
        name="Hex & Torx"
        summary="3 tools"
        href="/places/drawer-2"
        current
      />,
    );
    expect(html).toContain('aria-current="true"');
    expect(html).toContain("bg-accent-quiet");
    expect(html).toContain("data-row-marker");
  });

  it("the expandable variant is a disclosure holding its children", () => {
    const html = render(
      <DrawerRow code="D2" name="Hex & Torx" summary="3 tools" defaultOpen>
        <p>child content</p>
      </DrawerRow>,
    );
    expect(html).toContain("<details");
    expect(html).toContain(" open");
    expect(html).toContain("<summary");
    expect(html).toContain("child content");
    expect(html).not.toContain("<a ");
  });

  it("says what kind of place a row is, not always Drawer", () => {
    const shelf = render(
      <DrawerRow
        code="S1"
        name="Shelf 1"
        kind="Shelf"
        summary="Empty"
        href="/p/1"
      />,
    );
    expect(shelf).toContain("Shelf S1,");
    expect(shelf).not.toContain("Drawer S1");
    const box = render(
      <DrawerRow
        code="B01"
        name="Box 01"
        kind="Organiser box"
        summary="Empty"
        href="/p/2"
      />,
    );
    expect(box).toContain("Organiser box B01,");
    // Without a kind it is still a drawer row.
    expect(
      render(<DrawerRow code="D2" name="Hex" summary="Empty" href="/p/3" />),
    ).toContain("Drawer D2,");
  });

  it("the open row at the foot of a drawer is a whole-row link with a chevron, 72 px tall", () => {
    const html = render(
      <ul>
        <DrawerOpenRow href="/places/drawer-2" name="Drawer 2" />
      </ul>,
    );
    expect(html).toContain('href="/places/drawer-2"');
    expect(html).toContain("Open Drawer 2");
    expect(html).toContain("lucide-chevron-right");
    expect(html).toContain("min-h-18");
    // One link around the label and the chevron, not a button inside a row.
    expect(html.match(/<a /g)).toHaveLength(1);
    expect(html).not.toContain("<button");
    expect(html).not.toContain("justify-start");
  });
});
