import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WhereItSits } from "./where-it-sits";

const render = (over: Partial<React.ComponentProps<typeof WhereItSits>> = {}) =>
  renderToStaticMarkup(
    <WhereItSits
      gridName="Drawer 2"
      gridHref="/places/AAAAAA"
      arrangeHref="/places/AAAAAA/bins"
      rows={12}
      cols={18}
      others={[
        { rowIdx: 0, colIdx: 0, rowSpan: 10, colSpan: 2 },
        { rowIdx: 0, colIdx: 2, rowSpan: 10, colSpan: 2 },
      ]}
      bin={{ rowIdx: 0, colIdx: 0, rowSpan: 10, colSpan: 2 }}
      place="A1-A5"
      {...over}
    />,
  );

describe("where it sits", () => {
  it("draws the bin in blue in its real shape, the others in surface and the rest dashed", () => {
    const html = render();
    expect(html).toContain("Where it sits");
    expect(html).toContain("bg-accent");
    // A 1 x 5 bin is one block five tracks tall, and so is the bin beside it,
    // not five separate cells each.
    expect((html.match(/data-where="bin"/g) ?? []).length).toBe(1);
    expect((html.match(/data-where="other"/g) ?? []).length).toBe(1);
    expect(html).toMatch(/data-where="bin"[^>]*grid-row:1 \/ span 5/);
    expect(html).toContain("Drawer 2 / A1-A5");
    expect(html).toContain("Open Drawer 2");
    expect(html).toContain('href="/places/AAAAAA"');
  });

  it("draws a half bin in its own half track", () => {
    const html = render({
      others: [{ rowIdx: 4, colIdx: 11, rowSpan: 2, colSpan: 1 }],
      bin: { rowIdx: 4, colIdx: 11, rowSpan: 2, colSpan: 1 },
      place: "F3, right half",
    });
    expect((html.match(/data-where="bin"/g) ?? []).length).toBe(1);
    expect(html).toContain("Drawer 2 / F3, right half");
    // Unit F is split: 10 tracks across (the other 8 units whole).
    expect(html).toContain("repeat(10, minmax(0, 1fr))");
  });

  it("says a bin off the grid is off it, and links to Arrange bins", () => {
    const html = render({ bin: null, place: null });
    expect(html).toContain("Off the grid in Drawer 2.");
    expect(html).toContain("Arrange bins in Drawer 2");
    expect(html).toContain('href="/places/AAAAAA/bins"');
    expect(html).not.toContain("data-where");
  });
});
