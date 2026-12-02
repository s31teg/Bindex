import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui";
import { PlaceActionsProvider } from "./add-here";
import { PutHere } from "./put-here";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/places/BQQW6D",
}));
vi.mock("@/app/(app)/places/actions", () => ({
  giveItemThisHome: async () => ({ ok: false }),
  searchItemsToPlace: async () => ({ ok: false }),
}));

const outsideDialogs = (html: string) =>
  html.replace(/<dialog[\s\S]*?<\/dialog>/g, "");

const put = (sheet?: "put-here") => (
  <PutHere
    locationId="l1"
    placeName="B2"
    newItemHref="/inventory/new?place=B2"
    visionEnabled={false}
    sheet={sheet}
  />
);
const inPage = (
  node: React.ReactNode,
  initial?: Parameters<typeof PlaceActionsProvider>[0]["initial"],
) =>
  renderToStaticMarkup(
    <ToastProvider>
      <PlaceActionsProvider initial={initial}>{node}</PlaceActionsProvider>
    </ToastProvider>,
  );
const alone = (node: React.ReactNode) =>
  renderToStaticMarkup(<ToastProvider>{node}</ToastProvider>);

describe("Put something here, opened from Add here", () => {
  it("keeps the card's button inside a page, with a sheet key", () => {
    const outside = outsideDialogs(inPage(put("put-here")));
    expect(outside).toContain("Put something here");
    expect(outside).toContain("<button");
  });

  it("keeps the card's button with a sheet key and no page, and with no key", () => {
    expect(outsideDialogs(alone(put("put-here")))).toContain(
      "Put something here",
    );
    expect(outsideDialogs(alone(put()))).toContain("Put something here");
  });

  it("is closed until the page opens it, and its title is in the first HTML", () => {
    const html = inPage(put("put-here"));
    expect(html).toContain("Put something in B2");
    expect(html).not.toContain("Search items");
  });

  it("opens when the page says this sheet is open", () => {
    const html = inPage(put("put-here"), { sheet: "put-here" });
    expect(html).toContain("Search items");
    expect(html).toContain("Add a new item here");
  });

  it("stays shut while another sheet is open, or while the Add sheet is", () => {
    expect(inPage(put("put-here"), { sheet: "add-place" })).not.toContain(
      "Search items",
    );
    expect(inPage(put("put-here"), { add: true })).not.toContain(
      "Search items",
    );
  });

  it("with no key it keeps its own state: shut at rest, as before", () => {
    expect(alone(put())).not.toContain("Search items");
    expect(inPage(put(), { sheet: "put-here" })).not.toContain("Search items");
  });
});
