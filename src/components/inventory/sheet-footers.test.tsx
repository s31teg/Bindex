import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui";
import { footerSizes } from "@/components/ui/test-utils";
import { ItemMenuFooter } from "./item-menu";
import { MoveSheet } from "./move-sheet";
import { SupplierLinkSheet } from "./supplier-link-sheet";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/i/7K2Q9X",
}));
vi.mock("@/app/i/[code]/actions", () => ({
  archiveItemAction: async () => ({ ok: false }),
  deleteItemAction: async () => ({ ok: false }),
  unarchiveItemAction: async () => ({ ok: false }),
  findStoreLinkAction: async () => ({ ok: false }),
  saveSupplierLinkAction: async () => ({ ok: false }),
}));
vi.mock("@/app/(app)/places/actions", () => ({
  loadBoxMap: async () => ({ ok: false }),
}));

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

// A sheet's buttons are 52 px, Cancel included, so a footer is one height (amendment 40).
describe("the item page's sheet footers", () => {
  it.each([
    ["archive", "Archive"],
    ["delete", "Delete"],
  ] as const)("the %s step: Cancel and %s are both 52 px", (step, verb) => {
    const html = render(
      <div data-modal-footer="">
        <ItemMenuFooter
          step={step}
          pending={false}
          onCancel={() => {}}
          onArchive={() => {}}
          onDelete={() => {}}
        />
      </div>,
    );
    expect(html).toContain(">Cancel</button>");
    expect(html).toContain(`>${verb}</button>`);
    expect(footerSizes(html)).toEqual(["lg", "lg"]);
  });

  it("Move: Cancel and Move are both 52 px", () => {
    const html = render(
      <MoveSheet
        open={false}
        place={{
          locationId: "l1",
          path: "Office / Box 01 / B2",
          label: "Box 01 / B2",
          quantity: 5,
          crumbs: [],
        }}
        destinations={[]}
        unit="pcs"
        onClose={() => {}}
        onMove={() => {}}
      />,
    );
    expect(html).toContain(">Move</button>");
    expect(footerSizes(html)).toEqual(["lg", "lg"]);
  });

  it("Add store link: Cancel and Save are both 52 px", () => {
    const html = render(
      <ToastProvider>
        <SupplierLinkSheet itemId="i1" />
      </ToastProvider>,
    );
    expect(html).toContain(">Save</button>");
    expect(footerSizes(html)).toEqual(["lg", "lg"]);
  });
});
