import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui";
import type { PlaceOption } from "@/lib/place-options";
import { PlaceActionsProvider } from "./add-here";
import { AddBoxButton, AddPlaceButton } from "./add-place";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/places",
}));
vi.mock("@/app/(app)/places/actions", () => ({
  createBox: async () => ({ ok: false }),
  createPlace: async () => ({ ok: false }),
}));

const crate: PlaceOption = {
  id: "11111111-1111-4111-8111-111111111111",
  code: "BQQW6D",
  kind: "storage_box",
  name: "Box 07",
  description: null,
  path: "Garage / Box 07",
  boxId: null,
  gridKind: null,
  depth: 1,
};

/** The page without its dialogs: what is left is a trigger, if the component draws one. */
const outsideDialogs = (html: string) =>
  html.replace(/<dialog[\s\S]*?<\/dialog>/g, "");

const withProvider = (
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

describe("Add place and Add organiser box, opened from Add here", () => {
  it("with no sheet key each is its own button, as before (the control)", () => {
    expect(
      outsideDialogs(alone(<AddPlaceButton options={[crate]} />)),
    ).toContain("<button");
    expect(outsideDialogs(alone(<AddBoxButton options={[crate]} />))).toContain(
      "<button",
    );
    expect(
      outsideDialogs(withProvider(<AddPlaceButton options={[crate]} />)),
    ).toContain("<button");
  });

  it("with a sheet key inside a page, draws no button and no link of its own", () => {
    for (const html of [
      withProvider(<AddPlaceButton sheet="add-place" options={[crate]} />),
      withProvider(<AddBoxButton sheet="add-box" options={[crate]} />),
    ]) {
      expect(html).toContain("<dialog");
      const outside = outsideDialogs(html);
      expect(outside).not.toContain("<button");
      expect(outside).not.toContain("<a ");
    }
  });

  it("with a sheet key and no page, renders without throwing and draws no button", () => {
    for (const html of [
      alone(<AddPlaceButton sheet="add-place" options={[crate]} />),
      alone(<AddBoxButton sheet="add-box" options={[crate]} />),
    ]) {
      expect(html).toContain("<dialog");
      expect(outsideDialogs(html)).not.toContain("<button");
    }
  });

  it("is closed until the page opens it: no form, and its title in the shell", () => {
    const html = withProvider(
      <AddPlaceButton
        sheet="add-place"
        options={[crate]}
        parentId={crate.id}
      />,
    );
    expect(html).toContain("Add place inside Box 07");
    expect(html).not.toContain("<form");
  });

  it("opens when the page says so, and starts on the kind that suits where it goes", () => {
    const html = withProvider(
      <AddPlaceButton
        sheet="add-place"
        options={[crate]}
        parentId={crate.id}
      />,
      { sheet: "add-place" },
    );
    expect(html).toContain("<form");
    expect(html).toContain('<option value="bag" selected="">');
    expect(html).toContain("use Add here, then Bags.");
    expect(html).not.toContain("use Add bags");
  });

  it("does not open when the page has another sheet open", () => {
    const html = withProvider(
      <AddPlaceButton sheet="add-place" options={[crate]} />,
      { sheet: "add-box" },
    );
    expect(html).not.toContain("<form");
  });

  it("the Add organiser box sheet sends a baseplate to Add here, then Grid", () => {
    const html = withProvider(
      <AddBoxButton sheet="add-box" options={[crate]} />,
      { sheet: "add-box" },
    );
    expect(html).toContain("<form");
    expect(html).toContain(
      "A Gridfinity baseplate? Open its drawer, then Add here, then Grid.",
    );
    expect(html).not.toContain("choose Add a grid");
  });
});
