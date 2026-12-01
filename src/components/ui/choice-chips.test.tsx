import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ChoiceChips } from "./choice-chips";
import { SegmentedControl } from "./segmented-control";

const items = [
  { value: "all", label: "All sizes", href: "/inventory" },
  {
    value: "M3",
    label: "M3",
    detail: "18",
    detailLabel: "18 items",
    href: "/inventory?size=M3",
  },
  {
    value: "M4",
    label: "M4",
    detail: "2",
    detailLabel: "2 items",
    href: "/inventory?size=M4",
  },
];

const render = (value: string) =>
  renderToStaticMarkup(
    <ChoiceChips label="Size" value={value} items={items} />,
  );

describe("ChoiceChips with a label wider than the row", () => {
  const long = "Upper shelf above the long bench beside the window";
  const html = renderToStaticMarkup(
    <ChoiceChips
      label="Where it goes"
      value="a"
      onChange={() => {}}
      items={[
        { value: "a", label: long, detail: "40", detailLabel: "40" },
        { value: "b", label: "Box 01 / B2", detail: "132", detailLabel: "132" },
        { value: "other", label: "Another place\u2026" },
      ]}
    />,
  );

  it("is never wider than its row, and cuts the label with an ellipsis, not the quantity", () => {
    expect(html).toContain("max-w-full");
    // The label is the cut part; the quantity beside it stays whole.
    expect(html).toMatch(
      new RegExp(`<span class="min-w-0 truncate">${long}</span>`),
    );
    expect(html).toMatch(/<span[^>]*class="type-small [^"]*"[^>]*>40</);
    // A chip with no quantity is cut the same way.
    expect(html).toMatch(
      /<span class="min-w-0 truncate">Another place\u2026<\/span>/,
    );
  });

  it("shrinks the path far faster than the own name, and lets a long own name be cut too (S2)", () => {
    const own = "Upper shelf above the long bench beside the window";
    const long = renderToStaticMarkup(
      <ChoiceChips
        label="Where it goes"
        value="a"
        onChange={() => {}}
        items={[
          {
            value: "a",
            label: `Shop / ${own}`,
            keep: ` / ${own}`,
            detail: "132",
            detailLabel: "132",
          },
        ]}
      />,
    );
    // Both parts may shrink to nothing and both truncate; the own name has the default factor of 1 (a factor below
    // 1 would never cut it), the path a factor so large that it gives way first.
    expect(long).toContain(
      `<span class="min-w-0 shrink-[1000] truncate">Shop</span><span class="min-w-0 shrink truncate whitespace-pre"> / ${own}</span>`,
    );
    expect(long).not.toContain("shrink-[0.001]");
    // The quantity is a sibling of the pair, not inside it, so nothing the pair does can paint over it.
    expect(long).toMatch(
      /<\/span><\/span><span[^>]*class="type-small [^"]*"[^>]*>132</,
    );
  });

  it("is still named by its whole label and its quantity", () => {
    expect(html).toContain(`aria-label="${long}, 40"`);
  });
});

describe("ChoiceChips with a cut label", () => {
  it("is named by its whole spoken label, not the cut one shown", () => {
    const html = renderToStaticMarkup(
      <ChoiceChips
        label="Category"
        value="all"
        items={[
          {
            value: "long",
            label: "Plastic storage boxes a\u2026",
            spokenLabel: "Plastic storage boxes and organisers",
            detail: "3",
            detailLabel: "3 items",
            href: "/inventory?category=long",
          },
        ]}
      />,
    );
    expect(html).toContain(
      'aria-label="Plastic storage boxes and organisers, 3 items"',
    );
    expect(html).toContain("Plastic storage boxes a\u2026");
  });
});

describe("ChoiceChips", () => {
  it("is a group named Size with a link for each chip", () => {
    const html = render("all");
    expect(html).toContain("<legend");
    expect(html).toMatch(/<legend[^>]*sr-only[^>]*>Size</);
    expect(html.match(/<a /g)).toHaveLength(3);
    expect(html).toContain('href="/inventory?size=M3"');
  });

  it("marks the chosen chip with aria-current and ink, never blue", () => {
    const html = render("M3");
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
    expect(html).toContain("bg-inverse");
    expect(html).toContain("text-on-inverse");
    expect(html).not.toContain("bg-accent");
    expect(html).not.toContain("text-accent");
    const chosen = /<a[^>]*aria-current="true"[^>]*>/.exec(html)?.[0] ?? "";
    expect(chosen).toContain("bg-inverse");
    expect(chosen).toContain('href="/inventory?size=M3"');
  });

  it("shows the count quietly, hides it from screen readers and names the link with it", () => {
    const html = render("all");
    expect(html).toMatch(
      /<span aria-hidden="true" class="type-small text-muted">18<\/span>/,
    );
    expect(html).toContain('aria-label="M3, 18 items"');
    expect(html).toContain('aria-label="M4, 2 items"');
    // The chip with no count keeps its own words as its name.
    expect(html).not.toContain('aria-label="All sizes');
    // The count of the chosen chip is on the ink fill.
    expect(render("M3")).toMatch(
      /<span aria-hidden="true" class="type-small text-on-inverse">18<\/span>/,
    );
  });

  it("a static chip, which has no role to name, carries the spoken count as hidden text", () => {
    const html = renderToStaticMarkup(
      <ChoiceChips
        label="Size"
        value="M3"
        items={items.map(({ href: _href, ...item }) => item)}
      />,
    );
    expect(html).toContain('<span class="sr-only">, 18 items</span>');
    expect(html).not.toContain("aria-label=");
  });

  it("is 44 px high, never shrinks, and is one scrolling line under 1024 px that wraps from it", () => {
    const html = render("all");
    expect(html).toContain("h-11");
    expect(html).toContain("min-w-11");
    expect(html).toContain("flex-none");
    expect(html).toContain("overflow-x-auto");
    expect(html).toContain("lg:flex-wrap");
    expect(html).toContain("lg:overflow-visible");
    expect(html).not.toMatch(/(^|\s)flex-wrap/);
  });
});

describe("ChoiceChips with an item that keeps the end of its label", () => {
  const box = "Assortment box of small brass fittings";
  const html = renderToStaticMarkup(
    <ChoiceChips
      label="Where it goes"
      value="a1"
      onChange={() => {}}
      items={[
        {
          value: "a1",
          label: `${box} / A1`,
          keep: " / A1",
          detail: "140",
          detailLabel: "140",
        },
        {
          value: "a2",
          label: `${box} / A2`,
          keep: " / A2",
          detail: "35",
          detailLabel: "35",
        },
        { value: "other", label: "Another place\u2026" },
      ]}
    />,
  );

  it("cuts the path with an ellipsis and never the place's own name beside it", () => {
    for (const name of ["A1", "A2"]) {
      expect(html).toContain(
        `<span class="min-w-0 shrink-[1000] truncate">${box}</span><span class="min-w-0 shrink truncate whitespace-pre"> / ${name}</span>`,
      );
    }
    // The quantity still sits after the label, whole.
    expect(html).toMatch(/<span[^>]*class="type-small [^"]*"[^>]*>140</);
  });

  it("is still named by its whole label and its quantity", () => {
    expect(html).toContain(`aria-label="${box} / A1, 140"`);
    expect(html).toContain(`aria-label="${box} / A2, 35"`);
  });

  it("draws an item with no keep exactly as before, and ignores a keep that is not the end of the label", () => {
    expect(html).toContain(
      '<span class="min-w-0 truncate">Another place\u2026</span>',
    );
    const odd = renderToStaticMarkup(
      <ChoiceChips
        label="Size"
        value="a"
        onChange={() => {}}
        items={[{ value: "a", label: "Upper shelf", keep: " / A1" }]}
      />,
    );
    expect(odd).toContain('<span class="min-w-0 truncate">Upper shelf</span>');
    expect(odd).not.toContain("shrink-[1000]");
  });

  it("changes nothing for a joined group, which never cuts a label", () => {
    const joined = renderToStaticMarkup(
      <SegmentedControl
        label="Mode"
        value="a"
        onChange={() => {}}
        items={[{ value: "a", label: "Box / A1", keep: " / A1" }]}
      />,
    );
    expect(joined).not.toContain("truncate");
    expect(joined).not.toContain("shrink-[1000]");
  });
});
