import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Breadcrumb } from "./breadcrumb";
import { Card } from "./card";
import { EmptyState } from "./empty-state";
import { InverseBar } from "./inverse-bar";
import { KeyValue, KeyValueList } from "./key-value-list";
import { Skeleton } from "./skeleton";
import { VisuallyHidden } from "./visually-hidden";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("Card", () => {
  it("is a flat label card: surface, 1 px wall border, radius 10", () => {
    const html = render(<Card>x</Card>);
    expect(html).toMatch(/^<section/);
    for (const cls of ["bg-surface", "border-wall", "rounded-lg", "p-4"]) {
      expect(html).toContain(cls);
    }
    expect(html).not.toContain("shadow");
  });

  it("renders the eyebrow as a heading", () => {
    const html = render(<Card eyebrow="Reorder">x</Card>);
    expect(html).toMatch(/<h2 class="type-caps-label[^"]*">Reorder<\/h2>/);
    expect(
      render(
        <Card eyebrow="A" headingLevel={3}>
          x
        </Card>,
      ),
    ).toContain("<h3");
  });
});

describe("InverseBar", () => {
  it("is an ink strip with a caps title and a count", () => {
    const html = render(
      <InverseBar meta="24 cells">Box 03 · Garage shelf 2</InverseBar>,
    );
    expect(html).toContain("bg-inverse");
    expect(html).toContain("text-on-inverse");
    expect(html).toContain("type-caps-title");
    expect(html).toContain("text-muted-on-inverse");
    expect(html).toContain("24 cells");
  });
});

describe("KeyValueList", () => {
  it("is a definition list with a dt/dd pair per row", () => {
    const html = render(
      <KeyValueList>
        <KeyValue label="Supplier">Bambu Lab</KeyValue>
        <KeyValue label="Product code" mono>
          AB012
        </KeyValue>
      </KeyValueList>,
    );
    expect(html).toMatch(/^<dl/);
    expect(html.match(/<dt/g)).toHaveLength(2);
    expect(html.match(/<dd/g)).toHaveLength(2);
    expect(html).toMatch(/<dd[^>]*type-spec[^>]*>AB012</);
    expect(html).toMatch(/<dd[^>]*type-body[^>]*>Bambu Lab</);
  });
});

describe("Breadcrumb", () => {
  const items = [
    { label: "Office", href: "/places/office" },
    { label: "Shelf A", href: "/places/shelf-a" },
    { label: "Box 01", href: "/places/box-01" },
    { label: "B2" },
  ];

  it("is a nav landmark with an ordered list", () => {
    const html = render(<Breadcrumb items={items} />);
    expect(html).toContain('<nav aria-label="Location"');
    expect(html).toContain("<ol");
  });

  it("earlier items are links, the last is the current page", () => {
    const html = render(<Breadcrumb items={items} />);
    expect(html.match(/<a /g)).toHaveLength(3);
    expect(html).toContain('href="/places/box-01"');
    expect(html).toMatch(/aria-current="location"[^>]*>B2</);
    expect(html).not.toMatch(/<a [^>]*>B2</);
  });

  it("separates with a hidden slash and keeps links 44 px tall", () => {
    const html = render(<Breadcrumb items={items} />);
    expect(html.match(/aria-hidden="true"[^>]*>\/</g)).toHaveLength(3);
    expect(html).toContain("min-h-11");
  });

  it("never splits the box from its compartment, and a slash never starts a line alone", () => {
    const html = render(<Breadcrumb items={items} />);
    // Office, Shelf A, then "/ Box 01 / B2" as one unit that does not wrap inside.
    expect(html.match(/<li /g)).toHaveLength(3);
    const last = html
      .match(/<li[^>]*whitespace-nowrap[^>]*>.*?<\/li>/g)
      ?.at(-1);
    expect(last).toMatch(/Box 01<\/a><span[^>]*>\/<\/span><span[^>]*>B2</);
    // The slash leads the step it introduces, so it wraps with it.
    expect(html).toMatch(
      /<li[^>]*><span aria-hidden="true"[^>]*>\/<\/span><a[^>]*>Shelf A</,
    );
  });

  it("makes every link as wide as its text and gives it a 44 x 44 px target with a pseudo-element, so the layout has no gap of its own", () => {
    const html = render(<Breadcrumb items={items} />);
    const links = html.match(/<a [^>]*>/g) ?? [];
    expect(links).toHaveLength(3);
    for (const link of links) {
      // The box is the text: no minimum width, no centring, no padding.
      expect(link).not.toMatch(/(^|[\s"])min-w-11/);
      expect(link).not.toMatch(/(^|[\s"])(justify-|px-|p-|w-)/);
      expect(link).toMatch(/(^|[\s"])min-h-11/);
      // The target: centred on the text, at least 44 px wide, the row's height.
      for (const cls of [
        "relative",
        "after:absolute",
        "after:inset-y-0",
        "after:left-1/2",
        "after:-translate-x-1/2",
        "after:min-w-11",
        "after:w-full",
      ]) {
        expect(link, cls).toContain(cls);
      }
      // flex-none: a link in a tight row never gives up width and clips its text.
      expect(link).toContain("flex-none");
    }
  });

  it("puts the same space either side of every slash", () => {
    const html = render(<Breadcrumb items={items} />);
    // Between the units (the list) and inside a unit: one gap, the same.
    expect(html.match(/gap-x-4/g)?.length).toBeGreaterThanOrEqual(4);
    expect(html).not.toMatch(/gap-x-2/);
    // No margin or padding on a slash or a link that would make one side wider.
    for (const slash of html.match(/<span aria-hidden="true"[^>]*>/g) ?? []) {
      expect(slash).not.toMatch(/(^|[\s"])(m|p)[xlr]?-/);
    }
  });
});

describe("EmptyState", () => {
  it("shows the bin, a title, an explanation and an action", () => {
    const html = render(
      <EmptyState
        title="Nothing is low"
        action={<button type="button">Show all items</button>}
      >
        Every part is above its minimum.
      </EmptyState>,
    );
    expect(html).toContain("<svg");
    expect(html).not.toContain("<rect"); // the bin without its module
    expect(html).toMatch(/<h2 class="type-h3">Nothing is low<\/h2>/);
    expect(html).toContain("Every part is above its minimum.");
    expect(html).toContain("Show all items");
    expect(html).toContain("border-wall");
  });

  it("bare drops the border and radius", () => {
    const html = render(<EmptyState title="x" bare />);
    expect(html).not.toContain("border-wall");
    expect(html).not.toContain("rounded-lg");
  });
});

describe("Skeleton and VisuallyHidden", () => {
  it("skeleton is a quiet, hidden block", () => {
    const html = render(<Skeleton className="h-5 w-32" />);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("bg-surface-2");
    expect(html).not.toContain("animate");
  });

  it("visually hidden keeps text in the markup", () => {
    const html = render(<VisuallyHidden>Search inventory</VisuallyHidden>);
    expect(html).toContain("sr-only");
    expect(html).toContain("Search inventory");
  });
});
