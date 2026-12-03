import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReorderList } from "./reorder-lines";
import type { ReorderEntry } from "./reorder-text";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

const linked: ReorderEntry = {
  itemId: "1",
  code: "7K2Q9X",
  name: "Socket cap screw",
  spec: "M3×23",
  unit: "pcs",
  quantity: 6,
  minQty: 10,
  minQtyInForce: 10,
  state: "low",
  supplier: {
    supplier: "Bambu Lab",
    productName: "Socket cap screw M3×23",
    productCode: "AA003",
    url: "https://store.example.com/p/aa003",
    packQty: 10,
  },
  packQty: 10,
  packsToBuy: 1,
};

const bare: ReorderEntry = {
  ...linked,
  itemId: "2",
  code: "AAAAAA",
  name: "Button head screw",
  state: "out",
  quantity: 0,
  supplier: null,
  packQty: null,
  packsToBuy: null,
};

describe("ReorderList", () => {
  it("shows supplier, code, pack size, packs to buy and a store page link", () => {
    const html = render(<ReorderList entries={[linked]} />);
    for (const text of [
      "Bambu Lab",
      "AA003",
      "Pack of 10",
      "Buy 1 pack of 10 (10 pcs)",
      "Open store page",
      "Low · min 10",
    ]) {
      expect(html).toContain(text);
    }
    expect(html).toContain('href="https://store.example.com/p/aa003"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("says 'minimum 10' for an own minimum and 'default minimum 10' for the default, each with its chip", () => {
    const own = render(<ReorderList entries={[linked]} />);
    expect(own).toContain("6 pcs left, minimum 10");
    expect(own).toContain("Low · min 10");
    expect(own).not.toContain("default");

    const byDefault = render(
      <ReorderList entries={[{ ...linked, minQty: null }]} />,
    );
    expect(byDefault).toContain("6 pcs left, default minimum 10");
    expect(byDefault).toContain("Low · default 10");
    expect(byDefault).not.toContain("Low · min");
  });

  it("says no minimum when none is in force, and 'default minimum' on an out line too", () => {
    const none = render(
      <ReorderList
        entries={[{ ...bare, minQty: null, minQtyInForce: null }]}
      />,
    );
    expect(none).toContain("0 pcs left");
    expect(none).not.toContain("minimum");
    const out = render(
      <ReorderList entries={[{ ...bare, minQty: null, minQtyInForce: 10 }]} />,
    );
    expect(out).toContain("0 pcs left, default minimum 10");
    expect(out).toContain("Out");
  });

  it("makes the item name a 44 px link", () => {
    const html = render(<ReorderList entries={[linked]} />);
    expect(html).toMatch(/<a class="[^"]*min-h-11[^"]*" href="\/i\/7K2Q9X"/);
  });

  it("names the list it is on in the item's link and in Add store link", () => {
    const html = render(
      <ReorderList entries={[linked, bare]} from="/reorder?show=links" />,
    );
    expect(html).toContain('href="/i/7K2Q9X?from=%2Freorder%3Fshow%3Dlinks"');
    expect(html).toContain(
      'href="/i/AAAAAA?from=%2Freorder%3Fshow%3Dlinks#reorder"',
    );
  });

  it("tells two rows of one name apart by their size, for a screen reader, in the link", () => {
    const html = render(<ReorderList entries={[linked]} />);
    expect(html).toMatch(
      />Socket cap screw<span class="sr-only"> M3×23<\/span><\/a>/,
    );
    // The visible size line stays.
    expect(html).toContain('<span class="type-spec text-muted">M3×23</span>');
  });

  it("sends an item with no store link to its page to add one", () => {
    const html = render(<ReorderList entries={[bare]} />);
    expect(html).toContain("No store link yet.");
    expect(html).toContain('href="/i/AAAAAA#reorder"');
    expect(html).toContain("Add store link");
    expect(html).not.toContain("Open store page");
    expect(html).toContain("Out");
  });

  it("never links a store address that is not http or https", () => {
    const html = render(
      <ReorderList
        entries={[
          {
            ...linked,
            supplier: {
              ...(linked.supplier as NonNullable<typeof linked.supplier>),
              url: "javascript:alert(1)",
            },
          },
        ]}
      />,
    );
    expect(html).not.toContain("javascript:");
  });
});
