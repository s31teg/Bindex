import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LOCATION_KINDS } from "@/lib/domain";
import { KindIcon } from "./kind-icon";

// The icon of a kind is a lucide icon whose class carries its name.
const ICON_OF: Record<(typeof LOCATION_KINDS)[number], string> = {
  room: "map-pin",
  cabinet: "layout-grid",
  drawer: "archive",
  shelf: "map-pin",
  box: "layout-grid",
  compartment: "layout-grid",
  other: "map-pin",
  storage_box: "package-open",
  bag: "shopping-bag",
};

describe("the icon of a place kind", () => {
  it.each(LOCATION_KINDS)("%s has an icon of the published set", (kind) => {
    const html = renderToStaticMarkup(<KindIcon kind={kind} />);
    expect(html).toMatch(/^<svg /);
    expect(html).toContain(`lucide-${ICON_OF[kind]}`);
    expect(html).toContain('aria-hidden="true"');
  });

  it("a storage box is the open package and a bag is the shopping bag", () => {
    expect(renderToStaticMarkup(<KindIcon kind="storage_box" />)).toContain(
      "lucide-package-open",
    );
    expect(renderToStaticMarkup(<KindIcon kind="bag" />)).toContain(
      "lucide-shopping-bag",
    );
  });
});
