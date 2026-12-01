import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FilterChips } from "./filter-chips";
import { SegmentedControl } from "./segmented-control";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

const items = [
  { value: "all", label: "All" },
  { value: "parts", label: "Parts" },
  { value: "tools", label: "Tools" },
  { value: "low", label: "Low 3" },
];

const noop = () => {};

const linkItems = items.map((item) => ({
  ...item,
  href: `/inventory?kind=${item.value}`,
}));

describe("SegmentedControl", () => {
  it("passes dense to its segments (4 px at the sides), and is not dense without it", () => {
    const dense = render(
      <SegmentedControl
        items={items}
        value="all"
        label="Filter"
        onChange={noop}
        dense
      />,
    );
    expect(dense.match(/px-1 /g)).toHaveLength(4);
    expect(dense).not.toContain(" px-2 ");
    const plain = render(
      <SegmentedControl
        items={items}
        value="all"
        label="Filter"
        onChange={noop}
      />,
    );
    expect(plain.match(/ px-2 /g)).toHaveLength(4);
  });

  it("keeps each label whole with nowrap, and lets it wrap without it", () => {
    const plain = render(
      <SegmentedControl
        items={items}
        value="all"
        label="Filter"
        onChange={noop}
      />,
    );
    expect(plain.match(/whitespace-normal/g)).toHaveLength(4);
    expect(plain).not.toContain("whitespace-nowrap");
    const whole = render(
      <SegmentedControl
        items={items}
        value="all"
        label="Filter"
        onChange={noop}
        nowrap
      />,
    );
    expect(whole.match(/whitespace-nowrap/g)).toHaveLength(4);
    expect(whole).not.toContain("whitespace-normal");
  });

  it("is a named group of buttons with exactly one pressed", () => {
    const html = render(
      <SegmentedControl
        items={items}
        value="all"
        label="Filter inventory"
        onChange={noop}
      />,
    );
    expect(html).toContain("<fieldset");
    expect(html).toContain("Filter inventory");
    expect(html.match(/<button /g)).toHaveLength(4);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(3);
    expect(html).toMatch(/aria-pressed="true"[^>]*>All</);
  });

  it("fills only the selected one with ink", () => {
    const html = render(
      <SegmentedControl
        items={items}
        value="parts"
        label="Filter"
        onChange={noop}
      />,
    );
    expect(html.match(/bg-inverse text-on-inverse/g)).toHaveLength(1);
    expect(html).toMatch(/bg-inverse text-on-inverse[^>]*>Parts</);
  });

  it("each segment is at least 44 px", () => {
    const html = render(
      <SegmentedControl
        items={items}
        value="all"
        label="Filter"
        onChange={noop}
      />,
    );
    expect(html.match(/min-h-11 min-w-min/g)).toHaveLength(4);
    expect(html.match(/min-w-11/g)).toHaveLength(4);
  });

  it("a label too long for its share wraps instead of overflowing (320 px)", () => {
    const html = render(
      <SegmentedControl
        items={items}
        value="all"
        label="Filter"
        onChange={noop}
      />,
    );
    expect(html.match(/whitespace-normal/g)).toHaveLength(4);
    expect(html).not.toContain("whitespace-nowrap");
  });

  it("works as links: <a href> with aria-current on the selected one", () => {
    const html = render(
      <SegmentedControl items={linkItems} value="tools" label="Filter" />,
    );
    expect(html).not.toContain("<button");
    expect(html.match(/<a /g)).toHaveLength(4);
    expect(html).toContain('href="/inventory?kind=tools"');
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-current="true"[^>]*>Tools</);
    expect(html).not.toContain("aria-pressed");
  });
});

describe("a group with neither onChange nor href", () => {
  it("renders static spans with aria-current, never buttons that do nothing", () => {
    for (const html of [
      render(<SegmentedControl items={items} value="all" label="Filter" />),
      render(<FilterChips items={items} value="all" label="Filter" />),
    ]) {
      expect(html).not.toContain("<button");
      expect(html).not.toContain("aria-pressed");
      expect(html).not.toContain("<a ");
      expect(html.match(/<span /g)).toHaveLength(4);
      expect(html.match(/aria-current="true"/g)).toHaveLength(1);
      expect(html).toMatch(/aria-current="true"[^>]*>All</);
      expect(html).not.toContain("active:bg-surface-2");
    }
  });

  it("an item with an href is still a link inside a group without onChange", () => {
    const html = render(
      <SegmentedControl
        items={[
          { value: "a", label: "A", href: "/a" },
          { value: "b", label: "B" },
        ]}
        value="a"
        label="Mixed"
      />,
    );
    expect(html.match(/<a /g)).toHaveLength(1);
    expect(html.match(/<span /g)).toHaveLength(1);
  });
});

describe("FilterChips", () => {
  it("is one row of equal-width segments in a wall frame, with the same single-select semantics", () => {
    const html = render(
      <FilterChips
        items={items}
        value="low"
        label="Filter inventory"
        onChange={noop}
      />,
    );
    expect(html.match(/<button /g)).toHaveLength(4);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Low 3</);
    // One row, never wrapped: a frame with dividers, no flex-wrap, tight padding.
    expect(html).toContain("divide-x");
    expect(html).not.toContain("flex-wrap");
    expect(html).toContain("flex-1");
    expect(html).toContain("px-1");
  });

  it("works as links", () => {
    const html = render(
      <FilterChips items={linkItems} value="all" label="Filter" />,
    );
    expect(html.match(/<a /g)).toHaveLength(4);
    expect(html).toMatch(/aria-current="true"[^>]*>All</);
  });
});
