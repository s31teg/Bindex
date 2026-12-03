import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui";
import { ItemLine, unitOf } from "./item-line";
import type { CompartmentItem } from "./model";

vi.mock("@/app/(app)/labels/actions", () => ({
  loadLabelBlockAction: async () => ({ ok: false }),
  printLabelAction: async () => ({ ok: false }),
  saveLabelQtyAction: async () => ({ ok: false }),
}));
vi.mock("@/app/(app)/places/actions", () => ({
  takeOut: async () => ({ ok: false }),
  undoTakeOut: async () => ({ ok: false }),
}));

const part: CompartmentItem = {
  itemId: "11111111-1111-4111-8111-111111111111",
  name: "Heat-set insert",
  spec: "M3×5×4",
  pictureChoice: null,
  qty: 132,
  minQty: null,
  minQtyInForce: null,
  state: "ok",
  unit: "pcs",
  kind: "part",
  href: "/i/7K2Q9X",
};
const tool: CompartmentItem = {
  ...part,
  itemId: "22222222-2222-4222-8222-222222222222",
  name: "Calipers",
  spec: null,
  qty: 1,
  kind: "tool",
  href: "/i/4TLM2P",
};

const render = (item: CompartmentItem) =>
  renderToStaticMarkup(
    <ToastProvider>
      <ItemLine item={item} locationId="loc" placeName="Drawer 2 / Bin 1" />
    </ToastProvider>,
  );

describe("unitOf", () => {
  it("is nothing for a tool, pcs for a part with no unit, and the unit otherwise", () => {
    expect(unitOf({ kind: "tool", unit: "pcs" })).toBeUndefined();
    expect(unitOf({ kind: "tool", unit: null })).toBeUndefined();
    expect(unitOf({ kind: "part", unit: null })).toBe("pcs");
    expect(unitOf({ kind: "part", unit: "" })).toBe("pcs");
    expect(unitOf({ kind: "part", unit: "pcs" })).toBe("pcs");
    expect(unitOf({ kind: "part", unit: "m" })).toBe("m");
  });
});

describe("ItemLine's Open link", () => {
  /** The words a screen reader hears for a link: its text, the sr-only included, tags dropped. */
  const heard = (html: string) =>
    html
      .replace(/<[^>]+>/g, "")
      .replace(/&amp;/g, "&")
      .replace(/\s+/g, " ");
  const link = (html: string) =>
    /<a [^>]*href="\/i\/[^"]*"[^>]*>[\s\S]*?<\/a>/.exec(html)?.[0] ?? "";

  it("says which item it opens: 'Open Heat-set insert M3×5×4', the visible word still 'Open'", () => {
    const anchor = link(render(part));
    expect(anchor).toContain('href="/i/7K2Q9X"');
    expect(anchor).toContain(
      'Open<span class="sr-only"> Heat-set insert M3×5×4</span>',
    );
    expect(heard(anchor).trim()).toBe("Open Heat-set insert M3×5×4");
  });

  it("an item with no spec is named without a trailing space", () => {
    expect(heard(link(render(tool))).trim()).toBe("Open Calipers");
  });
});

describe("ItemLine quantity", () => {
  it("shows a tool's count with no unit, as a tool's count is shown everywhere else", () => {
    const html = render(tool);
    expect(html).not.toContain("pcs");
    expect(html).toMatch(/>1<\/span>/);
  });

  it("shows a part's count with its unit", () => {
    expect(render(part)).toContain(">pcs<");
    expect(render({ ...part, unit: "m" })).toContain(">m<");
  });
});

describe("ItemLine low chip", () => {
  const low: CompartmentItem = { ...part, qty: 6, state: "low" };

  it("says DEFAULT when the part follows the default minimum", () => {
    const html = render({ ...low, minQtyInForce: 10 });
    expect(html).toContain("Low · default 10");
    expect(html).not.toContain("Low · min");
  });

  it("says MIN for an own minimum, as before", () => {
    const html = render({ ...low, minQty: 20, minQtyInForce: 20 });
    expect(html).toContain("Low · min 20");
    expect(html).not.toContain("default");
  });
});
