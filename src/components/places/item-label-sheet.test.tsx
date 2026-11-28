import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui";
import { ItemLabelSheet } from "./item-label-sheet";
import { ItemLine } from "./item-line";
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

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

const insert: CompartmentItem = {
  itemId: "11111111-1111-4111-8111-111111111111",
  name: "Heat-set insert",
  spec: "M3×5×4",
  qty: 132,
  minQty: null,
  state: "ok",
  unit: "pcs",
  kind: "part",
  href: "/i/7K2Q9X",
};

describe("ItemLabelSheet", () => {
  it("is a Print label button named for its item, with the printer icon", () => {
    const html = render(<ItemLabelSheet item={insert} />);
    expect(html).toContain(
      'aria-label="Print label for Heat-set insert M3×5×4"',
    );
    expect(html).toContain(">Print label<");
    expect(html).toContain("lucide-printer");
    expect(html).toContain('aria-haspopup="dialog"');
  });

  it("is titled Part label for a part and Tool label for a tool, and loads nothing until opened", () => {
    const part = render(<ItemLabelSheet item={insert} />);
    expect(part).toContain(">Part label<");
    expect(part).not.toContain("data-skeleton");
    const tool = render(
      <ItemLabelSheet item={{ ...insert, kind: "tool", spec: null }} />,
    );
    expect(tool).toContain(">Tool label<");
    expect(tool).toContain('aria-label="Print label for Heat-set insert"');
  });
});

describe("ItemLine", () => {
  it("has Open and Take out 1 side by side, and Print label full width under them", () => {
    const html = render(
      <ToastProvider>
        <ItemLine item={insert} locationId="loc" placeName="Box 02 / B2" />
      </ToastProvider>,
    );
    const open = html.indexOf(">Open<");
    const takeOut = html.indexOf(">Take out 1<");
    const print = html.indexOf(">Print label<");
    expect(open).toBeGreaterThan(0);
    expect(takeOut).toBeGreaterThan(open);
    expect(print).toBeGreaterThan(takeOut);
    const button = html.slice(html.lastIndexOf("<button", print), print);
    expect(button).toContain("w-full");
    expect(button).toContain("border-wall bg-surface"); // secondary
  });
});
