import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui";
import { ItemStock, type ItemStockProps } from "./item-stock";

vi.mock("@/app/i/[code]/actions", () => ({
  adjustStockAction: async () => ({ ok: false }),
  moveStockAction: async () => ({ ok: false }),
  setCountAction: async () => ({ ok: false }),
  undoMovementAction: async () => ({ ok: false }),
}));

const place = {
  locationId: "22222222-2222-4222-8222-222222222222",
  path: "Office / Shelf A / Box 06 / E1",
  label: "Box 06 / E1",
  quantity: 5,
  crumbs: [],
};

function render(
  over: Partial<ItemStockProps> = {},
  children?: React.ReactNode,
) {
  return renderToStaticMarkup(
    <ToastProvider>
      <ItemStock
        itemId="11111111-1111-4111-8111-111111111111"
        kind="part"
        unit="pcs"
        minQtyInForce={null}
        minByDefault={false}
        packQty={null}
        places={[place]}
        destinations={[]}
        editHref="/i/7K2Q9X/edit"
        {...over}
      >
        {children}
      </ItemStock>
    </ToastProvider>,
  );
}

describe("ItemStock's low chip", () => {
  it("says DEFAULT when the minimum in force is the default minimum, worked out from the quantity shown", () => {
    const html = render({ minQtyInForce: 10, minByDefault: true });
    expect(html).toContain("Low · default 10");
    expect(html).not.toContain("Low · min");
    expect(html).toContain('aria-label="Low stock"');
  });

  it("says MIN for an own minimum", () => {
    const html = render({ minQtyInForce: 20, minByDefault: false });
    expect(html).toContain("Low · min 20");
    expect(html).not.toContain("default");
  });

  it("shows no chip above the minimum in force, and none when no minimum is in force", () => {
    expect(render({ minQtyInForce: 4, minByDefault: true })).not.toContain(
      "Low",
    );
    expect(render({ minQtyInForce: null })).not.toContain("Low");
  });

  it("adds nothing else to the Quantity block: the markup differs from the own-minimum page by the chip's word alone", () => {
    const byDefault = render({ minQtyInForce: 10, minByDefault: true });
    const own = render({ minQtyInForce: 10, minByDefault: false });
    expect(byDefault.replace("Low · default 10", "X")).toBe(
      own.replace("Low · min 10", "X"),
    );
  });

  it("draws the Reorder card it is given after the Quantity block, never inside it", () => {
    const html = render(
      { minQtyInForce: 10, minByDefault: true },
      <p>Reorder card</p>,
    );
    expect(html.indexOf("Reorder card")).toBeGreaterThan(
      html.indexOf("Low · default 10"),
    );
  });
});
