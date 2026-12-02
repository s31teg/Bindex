import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui";
import {
  ItemLabelSheet,
  LabelSheetFailure,
  LabelSheetLoading,
} from "./item-label-sheet";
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
// The sheet raises a toast when it closes itself, so it needs the provider the shell mounts.
const renderSheet = (node: React.ReactElement) =>
  render(<ToastProvider>{node}</ToastProvider>);

const insert: CompartmentItem = {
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

describe("ItemLabelSheet", () => {
  it("is a Print label button named for its item, with the printer icon", () => {
    const html = renderSheet(<ItemLabelSheet item={insert} />);
    expect(html).toContain(
      'aria-label="Print label for Heat-set insert M3×5×4"',
    );
    expect(html).toContain(">Print label<");
    expect(html).toContain("lucide-printer");
    expect(html).toContain('aria-haspopup="dialog"');
  });

  // Whether it loads nothing until opened is an effect, which a static render
  // never runs: e2e/26-box-part-label.spec.ts counts the requests.
  it("is titled Part label for a part and Tool label for a tool, and renders no body while closed", () => {
    const part = renderSheet(<ItemLabelSheet item={insert} />);
    expect(part).toContain(">Part label<");
    expect(part).not.toContain("data-skeleton");
    const tool = renderSheet(
      <ItemLabelSheet item={{ ...insert, kind: "tool", spec: null }} />,
    );
    expect(tool).toContain(">Tool label<");
    expect(tool).toContain('aria-label="Print label for Heat-set insert"');
  });
});

describe("the sheet while it loads and when the load fails", () => {
  it("says it is loading in words, in a status region", () => {
    const html = render(<LabelSheetLoading />);
    expect(html).toMatch(/^<output/);
    expect(html).toContain("Loading the label…");
    expect(html).toContain("data-skeleton");
  });

  it("shows the action's message and a Try again button", () => {
    const html = render(
      <LabelSheetFailure
        failure={{ message: "Something went wrong.", signInHref: null }}
        onTryAgain={() => {}}
      />,
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("The label could not be loaded.");
    expect(html).toContain("Something went wrong.");
    expect(html).toContain(">Try again<");
    expect(html).not.toContain(">Sign in<");
  });

  it("offers a link to sign in, and no Try again that could never work, when the session is gone", () => {
    const html = render(
      <LabelSheetFailure
        failure={{
          message: "Sign in to continue",
          signInHref: "/login?next=%2Fplaces%2FABC123",
        }}
        onTryAgain={() => {}}
      />,
    );
    expect(html).toContain(
      "The label could not be loaded. Sign in to continue.",
    );
    expect(html).toContain('href="/login?next=%2Fplaces%2FABC123"');
    expect(html).toContain(">Sign in<");
    expect(html).not.toContain("Try again");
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
