import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui";
import { AddGridButton } from "./add-grid";
import { PlaceActionsProvider } from "./add-here";
import { BinGridPreview } from "./grid-preview";

vi.mock("@/app/(app)/places/bin-actions", () => ({
  addBinGrid: async () => ({ ok: false }),
  removeBinGrid: async () => ({ ok: false }),
}));

describe("Add a grid", () => {
  it("is a button with its label, one column wide", () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <AddGridButton placeId="p" placeName="Drawer 2" />
      </ToastProvider>,
    );
    expect(html).toContain("Add a grid");
    expect(html).toContain('aria-haspopup="dialog"');
  });
});

describe("Add a grid, opened from Add here", () => {
  const outsideDialogs = (html: string) =>
    html.replace(/<dialog[\s\S]*?<\/dialog>/g, "");
  const render = (
    initial?: Parameters<typeof PlaceActionsProvider>[0]["initial"],
  ) =>
    renderToStaticMarkup(
      <ToastProvider>
        <PlaceActionsProvider initial={initial}>
          <AddGridButton sheet="add-grid" placeId="p" placeName="Drawer 2" />
        </PlaceActionsProvider>
      </ToastProvider>,
    );

  it("draws no button of its own, and keeps its sheet's title in the first HTML", () => {
    const html = render();
    expect(html).toContain("Add a grid to Drawer 2");
    expect(outsideDialogs(html)).not.toContain("<button");
    expect(html).not.toContain("<form");
  });

  it("opens when the page says this sheet is open", () => {
    const html = render({ sheet: "add-grid" });
    expect(html).toContain("<form");
    expect(html).toContain("Units across");
  });

  it("stays shut while another sheet is open", () => {
    expect(render({ sheet: "add-place" })).not.toContain("<form");
  });

  it("with no page, renders without throwing and draws no button", () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <AddGridButton sheet="add-grid" placeId="p" placeName="Drawer 2" />
      </ToastProvider>,
    );
    expect(outsideDialogs(html)).not.toContain("<button");
  });

  it("without a sheet key it is its own button, as before (the control)", () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <AddGridButton placeId="p" placeName="Drawer 2" />
      </ToastProvider>,
    );
    expect(outsideDialogs(html)).toContain("<button");
  });
});

describe("the grid preview", () => {
  it("draws every unit dashed, with a half column at the right half as wide", () => {
    const html = renderToStaticMarkup(
      <BinGridPreview
        across={9.5}
        deep={6}
        caption="9.5 units across (A–J, J half) × 6 front to back · 57 free units"
      />,
    );
    expect(html).toContain(
      "grid-template-columns:1fr 1fr 1fr 1fr 1fr 1fr 1fr 1fr 1fr 0.5fr",
    );
    expect(html).toContain("grid-template-rows:1fr 1fr 1fr 1fr 1fr 1fr");
    expect((html.match(/border-dashed/g) ?? []).length).toBe(60);
    expect(html).toContain("57 free units");
  });

  it("draws a half row at the front", () => {
    const html = renderToStaticMarkup(
      <BinGridPreview across={9} deep={6.5} caption="x" />,
    );
    expect(html).toContain("grid-template-rows:1fr 1fr 1fr 1fr 1fr 1fr 0.5fr");
  });
});
