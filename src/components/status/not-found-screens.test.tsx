import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NOTHING_CHOSEN } from "@/app/(app)/labels/print/resolve";
import PlaceNotFound from "@/app/(app)/places/[code]/not-found";
import ItemNotFound from "@/app/i/[code]/not-found";
import RootNotFound from "@/app/not-found";
import {
  ItemNotFoundScreen,
  PageNotFoundScreen,
  PlaceNotFoundScreen,
} from "@/components/status/not-found-screens";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("not-found screens inside the app", () => {
  const item = render(<ItemNotFound />);
  const place = render(<PlaceNotFound />);

  it("both are an empty state with one secondary button, never a blue primary", () => {
    for (const html of [item, place]) {
      expect(html).toContain("<h2");
      expect(html.match(/<a [^>]*border-wall[^>]*>/g)).toHaveLength(
        // The header's Back link is an icon button; only the empty state has a bordered button.
        1,
      );
      expect(html).not.toContain("border-accent bg-accent");
    }
  });

  it("both header the page with the section's name, and go back to it", () => {
    expect(item).toContain(">Inventory</h1>");
    expect(item).toContain('href="/inventory"');
    expect(place).toContain(">Places</h1>");
    expect(place).toContain('href="/places"');
  });
});

describe("the screens a streaming page returns as a value", () => {
  it("are the screens of the not-found files, word for word", () => {
    expect(render(<ItemNotFoundScreen />)).toBe(render(<ItemNotFound />));
    expect(render(<PlaceNotFoundScreen />)).toBe(render(<PlaceNotFound />));
    expect(render(<PageNotFoundScreen />)).toBe(render(<RootNotFound />));
  });

  it("show the page-not-found screen as a div inside the shell's main, and as the main on its own", () => {
    const alone = render(<PageNotFoundScreen />);
    const inside = render(<PageNotFoundScreen insideShell />);
    expect(alone).toContain("<main");
    expect(inside).not.toContain("<main");
    expect(inside.replace(/<\/?div/g, "<x").replace(/<\/?main/g, "<x")).toBe(
      alone.replace(/<\/?div/g, "<x").replace(/<\/?main/g, "<x"),
    );
  });
});

describe("/labels/print with nothing chosen", () => {
  it("is said as an empty state's sentence, not as an error", () => {
    expect(NOTHING_CHOSEN).toBe(
      "Choose a label to print from an item, a place or Labels.",
    );
  });
});
