import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ChoiceChips } from "./choice-chips";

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
