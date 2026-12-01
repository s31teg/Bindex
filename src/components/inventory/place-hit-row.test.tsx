import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  PlaceHitList,
  PlaceHitRow,
  type PlaceHitRowProps,
} from "./place-hit-row";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

const row = (over: Partial<PlaceHitRowProps> = {}): PlaceHitRowProps => ({
  href: "/places/B4B4B4?find=power%20bank#loose",
  photo: null,
  tile: "B4",
  title: "Drawer 2 / Bin 4",
  detail: "Power bank",
  more: "4 more",
  label: "Drawer 2 / Bin 4: Power bank, and 4 more things",
  ...over,
});

describe("PlaceHitRow", () => {
  it("is one link at least 72 px tall with the path, the found lines and a chevron", () => {
    const html = render(<PlaceHitRow {...row()} />);
    expect(html).toContain('href="/places/B4B4B4?find=power%20bank#loose"');
    expect(html).toContain("min-h-18");
    expect(html).toContain("Drawer 2 / Bin 4");
    expect(html).toContain("Power bank");
    expect(html).toContain("4 more");
    expect(html).toContain("lucide-chevron-right");
    expect(html.match(/<a /g)).toHaveLength(1);
  });

  it("is spoken as one name", () => {
    expect(render(<PlaceHitRow {...row()} />)).toContain(
      'aria-label="Drawer 2 / Bin 4: Power bank, and 4 more things"',
    );
  });

  it("draws the outlined code tile when the place has no photo", () => {
    const html = render(<PlaceHitRow {...row()} />);
    expect(html).toContain(">B4<");
    expect(html).toContain("border-wall");
    expect(html).not.toContain("<img");
  });

  it("draws the 48 px photo thumbnail instead of the tile when it has one", () => {
    const html = render(
      <PlaceHitRow {...row({ photo: { thumbUrl: "/media/p1/thumb.webp" } })} />,
    );
    expect(html).toContain('src="/media/p1/thumb.webp"');
    expect(html).toContain("size-12");
    expect(html).not.toContain(">B4<");
  });

  it("states the found lines in smallStrong and the rest in muted small", () => {
    const html = render(<PlaceHitRow {...row()} />);
    expect(html).toMatch(/type-small-strong[^>]*>Power bank</);
    expect(html).toMatch(/text-muted[^>]*> · 4 more</);
  });

  it("has no more when the list has no other line, and can state its line in small", () => {
    const html = render(
      <PlaceHitRow {...row({ more: undefined, detailWeight: "regular" })} />,
    );
    expect(html).not.toContain("more<");
    expect(html).not.toContain("type-small-strong");
  });

  it("cuts line 2 to one line, unless the row may wrap it (a bag's row), when it keeps three", () => {
    expect(render(<PlaceHitRow {...row()} />)).not.toContain("line-clamp-3");
    const wrapped = render(
      <PlaceHitRow {...row({ wrapDetail: true, detailWeight: "regular" })} />,
    );
    expect(wrapped).toContain("line-clamp-3 break-words text-muted");
    expect(wrapped).not.toContain("truncate text-muted");
    // The title is still one line.
    expect(wrapped).toMatch(/type-body-strong truncate/);
  });

  it("draws no glyph, quantity or chip", () => {
    const html = render(<PlaceHitRow {...row()} />);
    for (const word of ["stock-glyph", "data-chip", "LOW", "OUT"]) {
      expect(html).not.toContain(word);
    }
    expect(html).not.toMatch(/type-qty/);
    expect(html.match(/<svg/g)).toHaveLength(1);
  });
});

describe("PlaceHitList", () => {
  const rows = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      row({ href: `/places/P${i}?find=x#loose`, title: `Place ${i}` }),
    );

  it("lists up to three places with no 'Show all' row", () => {
    const html = render(<PlaceHitList rows={rows(3)} />);
    expect(html.match(/<li class="m-0 flex">/g)).toHaveLength(3);
    expect(html).not.toContain("Show all");
  });

  it("shows three and puts the rest behind a row that names every place", () => {
    const html = render(<PlaceHitList rows={rows(7)} />);
    expect(html).toContain("Show all 7 places");
    const [before, after] = html.split("<details");
    expect(before?.match(/Place \d/g)).toEqual([
      "Place 0",
      "Place 1",
      "Place 2",
    ]);
    expect(after?.match(/Place \d/g)).toEqual([
      "Place 3",
      "Place 4",
      "Place 5",
      "Place 6",
    ]);
    expect(html).toContain("min-h-11");
  });
});
