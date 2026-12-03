import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PlaceToolNotHereScreen } from "@/components/status/place-tool-screens";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);
const spare = {
  id: "11111111-1111-4111-8111-111111111111",
  code: "4BQRA3",
  name: "Spare box",
};

describe("PlaceToolNotHereScreen", () => {
  const grid = render(<PlaceToolNotHereScreen place={spare} tool="grid" />);
  const bins = render(<PlaceToolNotHereScreen place={spare} tool="bins" />);

  it("says what the box lacks for the grid page, in its fixed words", () => {
    expect(grid).toContain(">Merge or split</h1>");
    expect(grid).toContain("Spare box has no compartments to merge or split");
    expect(grid).toContain(
      "Merge and split are for an organiser box with a grid.",
    );
    expect(grid).not.toContain("No place with that code");
  });

  it("says what the place lacks for the bins page, in its fixed words", () => {
    expect(bins).toContain(">Arrange bins</h1>");
    expect(bins).toContain("Spare box has no bins to arrange");
    expect(bins).toContain(
      "Arrange bins is for a drawer, shelf or other place with a Gridfinity grid. Add one on its page.",
    );
    expect(bins).not.toContain("No place with that code");
  });

  it("offers the place, and Back goes to it by name", () => {
    for (const html of [grid, bins]) {
      expect(html).toContain("Open Spare box");
      expect(html).toContain('href="/places/4BQRA3"');
      expect(html).toContain('aria-label="Back to Spare box"');
    }
  });

  it("falls back to the id when a place has no code yet", () => {
    const html = render(
      <PlaceToolNotHereScreen place={{ ...spare, code: null }} tool="grid" />,
    );
    expect(html).toContain(`href="/places/${spare.id}"`);
  });
});
