import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PLACE_COLUMNS_GRID } from "@/components/places/place-columns";
import { TreeSkeleton } from "./_tree";

vi.mock("@/server/auth/guards", () => ({ requireUserOrRedirect: vi.fn() }));
vi.mock("./_data", () => ({}));
vi.mock("@/components/places/add-place", () => ({
  AddBoxButton: () => null,
  AddPlaceButton: () => null,
}));

const blocks = (html: string) => html.match(/data-skeleton/g)?.length ?? 0;

describe("TreeSkeleton", () => {
  it("is six blocks and no breakpoint without columns", () => {
    const html = renderToStaticMarkup(<TreeSkeleton />);
    expect(blocks(html)).toBe(6);
    expect(html).not.toContain("lg:hidden");
  });

  it("with columns: the six blocks under 1024 px, then buttons and a grid of three", () => {
    const html = renderToStaticMarkup(<TreeSkeleton columns />);
    expect(blocks(html)).toBe(10);
    const [small, wide] = html.split("hidden lg:flex");
    expect(small).toContain("lg:hidden");
    expect(blocks(small)).toBe(6);
    expect(wide.match(/h-11/g)).toHaveLength(1);
    expect(wide.match(/h-72/g)).toHaveLength(3);
    expect(wide).toContain(PLACE_COLUMNS_GRID);
  });
});
