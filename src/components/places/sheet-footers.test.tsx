import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui";
import { footerSizes } from "@/components/ui/test-utils";
import { AddBagsButton } from "./add-bags";
import { AddBoxButton, AddPlaceButton } from "./add-place";
import { PutHere } from "./put-here";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/places",
}));
vi.mock("@/app/(app)/places/bags-actions", () => ({
  addBagsAction: async () => ({ ok: false }),
  undoAddBagsAction: async () => ({ ok: false }),
}));
vi.mock("@/app/(app)/places/actions", () => ({
  createBox: async () => ({ ok: false }),
  createPlace: async () => ({ ok: false }),
  giveItemThisHome: async () => ({ ok: false }),
  searchItemsToPlace: async () => ({ ok: false }),
  loadBoxMap: async () => ({ ok: false }),
}));

const render = (node: React.ReactElement) =>
  renderToStaticMarkup(<ToastProvider>{node}</ToastProvider>);

// A sheet's buttons are 52 px, Cancel included (amendment 40).
describe("the places' sheet footers", () => {
  it("Add place: Cancel and Add place are both 52 px", () => {
    const html = render(<AddPlaceButton options={[]} />);
    expect(html).toContain(">Add place</button>");
    expect(footerSizes(html)).toEqual(["lg", "lg"]);
  });

  it("Add organiser box: Cancel and Add box are both 52 px", () => {
    const html = render(<AddBoxButton options={[]} />);
    expect(html).toContain(">Add box</button>");
    expect(footerSizes(html)).toEqual(["lg", "lg"]);
  });

  it("Add bags: Cancel and Add 1 bag are both 52 px", () => {
    const html = render(
      <AddBagsButton box={{ id: "b", name: "Box 07" }} nextNumber={1} />,
    );
    expect(html).toContain(">Add 1 bag</button>");
    expect(footerSizes(html)).toEqual(["lg", "lg"]);
  });

  it("Put something here: the sheet's Cancel is 52 px under the 52 px choices", () => {
    const html = render(
      <PutHere
        locationId="l1"
        placeName="B2"
        newItemHref="/inventory/new?place=B2"
        visionEnabled={false}
      />,
    );
    expect(footerSizes(html)).toEqual(["lg"]);
  });
});
