import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui";
import { AddBagsButton, AddBagsFields } from "./add-bags";
import { PlaceActionsProvider } from "./add-here";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/places/4F7HQX",
}));
vi.mock("@/app/(app)/places/bags-actions", () => ({
  addBagsAction: async () => ({ ok: false }),
  undoAddBagsAction: async () => ({ ok: false }),
}));

const noop = () => {};
const labels = (html: string) =>
  [...html.matchAll(/<label[^>]*>([^<]*)<\/label>/g)].map((m) => m[1]);

describe("the fields of Add bags", () => {
  it("are labelled with the names they will get, from the number the server read", () => {
    const html = renderToStaticMarkup(
      <AddBagsFields nextNumber={5} count={3} typed={[]} onType={noop} />,
    );
    expect(labels(html)).toEqual(["Bag 5", "Bag 6", "Bag 7"]);
    expect(html).toContain('placeholder="What is in it, like USB cables"');
    expect(html).toContain('maxLength="60"');
  });

  it("show one field per bag counted, and each field keeps what was typed", () => {
    const html = renderToStaticMarkup(
      <AddBagsFields
        nextNumber={1}
        count={2}
        typed={["USB cables", "", "SD cards"]}
        onType={noop}
      />,
    );
    expect(labels(html)).toEqual(["Bag 1", "Bag 2"]);
    expect(html).toContain('value="USB cables"');
    // The third field is hidden by the count, its text is not shown or sent.
    expect(html).not.toContain("SD cards");
  });

  it("says what the label prints under a field whose text is cut, and nothing for the others", () => {
    const html = renderToStaticMarkup(
      <AddBagsFields
        nextNumber={1}
        count={2}
        typed={["USB cables", "USB cables and adapters"]}
        chars={18}
        onType={noop}
      />,
    );
    expect(html).toContain("Its 35 × 15 mm label prints “USB CABLES AND A..”.");
    expect(html.match(/label prints/g)).toHaveLength(1);
    // Every hint is a polite live region that is always there.
    expect(html.match(/aria-live="polite"/g)).toHaveLength(2);
  });

  it("cuts at 17 characters for a printer at the spec's glyph ratio", () => {
    const html = renderToStaticMarkup(
      <AddBagsFields
        nextNumber={1}
        count={1}
        typed={["USB cables and adapters"]}
        chars={17}
        onType={noop}
      />,
    );
    expect(html).toContain("“USB CABLES AND..”");
  });

  it("shows a description's error under its field", () => {
    const html = renderToStaticMarkup(
      <AddBagsFields
        nextNumber={1}
        count={2}
        typed={[]}
        errors={{ 1: "A description can be at most 60 characters." }}
        onType={noop}
      />,
    );
    expect(html).toContain("A description can be at most 60 characters.");
    expect(html.match(/aria-invalid="true"/g)).toHaveLength(1);
  });

  it("ends on the keyboard's Done and goes Next before it", () => {
    const html = renderToStaticMarkup(
      <AddBagsFields nextNumber={1} count={3} typed={[]} onType={noop} />,
    );
    expect(
      [...html.matchAll(/enterKeyHint="(\w+)"/g)].map((m) => m[1]),
    ).toEqual(["next", "next", "done"]);
  });
});

describe("the Add bags button", () => {
  it("is a secondary button named Add bags that opens a dialog", () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <AddBagsButton box={{ id: "b", name: "Box 07" }} nextNumber={1} />
      </ToastProvider>,
    );
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain("Add bags");
    expect(html).toContain("Add bags to Box 07");
    expect(html).toContain(
      "Each bag gets the next number and a label of its own. Type what is in each, or leave it for later.",
    );
    expect(html).toContain("Add 1 bag");
  });
});

describe("Add bags, opened from Add here", () => {
  const outsideDialogs = (html: string) =>
    html.replace(/<dialog[\s\S]*?<\/dialog>/g, "");
  const render = (
    sheet?: "add-bags",
    initial?: Parameters<typeof PlaceActionsProvider>[0]["initial"],
  ) =>
    renderToStaticMarkup(
      <ToastProvider>
        <PlaceActionsProvider initial={initial}>
          <AddBagsButton
            sheet={sheet}
            box={{ id: "b", name: "Box 07" }}
            nextNumber={1}
          />
        </PlaceActionsProvider>
      </ToastProvider>,
    );

  it("draws no button of its own, and keeps its sheet's title and footer in the first HTML", () => {
    const html = render("add-bags");
    expect(html).toContain("<dialog");
    expect(html).toContain("Add bags to Box 07");
    expect(html).toContain("Add 1 bag");
    expect(outsideDialogs(html)).not.toContain("<button");
    expect(outsideDialogs(html)).not.toContain("<a ");
  });

  it("without the key it is its own button, as in the empty state (the control)", () => {
    expect(outsideDialogs(render())).toContain("<button");
    expect(outsideDialogs(render())).toContain("Add bags");
  });

  it("is closed until the page opens it, and stays shut while another sheet is open", () => {
    expect(render("add-bags")).not.toContain("<form");
    expect(render("add-bags", { sheet: "add-bags" })).toContain("<form");
    expect(render("add-bags", { sheet: "add-grid" })).not.toContain("<form");
    expect(render("add-bags", { add: true })).not.toContain("<form");
  });

  it("with no page, renders without throwing and draws no button", () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <AddBagsButton
          sheet="add-bags"
          box={{ id: "b", name: "Box 07" }}
          nextNumber={1}
        />
      </ToastProvider>,
    );
    expect(outsideDialogs(html)).not.toContain("<button");
  });
});
