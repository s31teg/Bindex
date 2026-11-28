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

  it("makes the item name a 44 px link", () => {
    const html = render(<ReorderList entries={[linked]} />);
    expect(html).toMatch(/<a class="[^"]*min-h-11[^"]*" href="\/i\/7K2Q9X"/);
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
