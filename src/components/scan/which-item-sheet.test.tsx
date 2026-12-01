import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { insertItem } from "./put-away-fixtures";
import type { ScanItem } from "./types";
import {
  WhichItemSheet,
  type WhichItemSheetProps,
  type WhichItemState,
} from "./which-item-sheet";
import {
  addByHandHref,
  addItemHref,
  findNone,
  placeParagraph,
  unknownParagraph,
} from "./which-model";

vi.mock("@/app/(app)/scan/actions", () => ({
  findItemsToPair: async () => ({ ok: true, data: { items: [] } }),
}));

const noop = () => {};
const magnet: ScanItem = {
  ...insertItem,
  id: "55555555-5555-4555-8555-555555555555",
  name: "Disc magnet",
  spec: "6×3",
  quantity: 40,
  location: "Box 03 / A1",
};
const hexNut: ScanItem = {
  ...insertItem,
  id: "66666666-6666-4666-8666-666666666666",
  name: "Hex nut",
  spec: "M3",
  quantity: 210,
  location: "Box 01 / D1",
};

const render = (
  state: WhichItemState,
  over: Partial<WhichItemSheetProps> = {},
) =>
  renderToStaticMarkup(
    <WhichItemSheet
      state={state}
      error={null}
      onChoose={noop}
      onScanLabel={noop}
      onClose={noop}
      {...over}
    />,
  );
const words = (html: string) =>
  html
    .replace(/<\/?span[^>]*>/g, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

const unknown = (
  over: Partial<Extract<WhichItemState, { variant: "unknown" }>> = {},
): WhichItemState => ({
  variant: "unknown",
  text: "5012345678924",
  inPhotos: [],
  mightBe: [],
  rememberable: true,
  ...over,
});

describe("M32 for a barcode nothing carries", () => {
  it("asks which item it is, says what Bindex will do, and holds the barcode in the code role", () => {
    const html = render(unknown());
    expect(words(html)).toContain("Which item is this?");
    expect(words(html)).toContain(
      "Bindex does not know the barcode 5012345678924 yet. Choose the item it belongs to, and Bindex will remember it.",
    );
    expect(html).toMatch(
      /<span class="type-code text-ink">5012345678924<\/span>/,
    );
  });

  it("offers a search, the Bindex label, Add it to Bindex and Add by hand instead, and no primary", () => {
    const html = render(unknown());
    expect(words(html)).toContain("Find the item");
    expect(html).toContain('type="search"');
    expect(html).toContain('enterKeyHint="search"');
    expect(words(html)).toContain("Scan its Bindex label");
    expect(words(html)).toContain("Not in Bindex yet?");
    expect(words(html)).toContain("Add it to Bindex");
    expect(words(html)).toContain("Add by hand instead");
    expect(html).not.toContain("border-accent bg-accent");
    // The 52 px choices and the 44 px link.
    expect(html).toMatch(
      /data-size="lg"[^>]*>(?:(?!<\/a>)[\s\S])*Add it to Bindex/,
    );
    expect(html).toMatch(
      /data-size="md"[^>]*>(?:(?!<\/a>)[\s\S])*Add by hand instead/,
    );
  });

  it("carries the barcode to the Add screens, URL-encoded, back to the scanner", () => {
    const html = render(unknown({ text: "BX-4417 M3" }));
    expect(addItemHref("BX-4417 M3")).toBe(
      "/add?barcode=BX-4417%20M3&back=scan",
    );
    expect(addByHandHref("BX-4417 M3")).toBe(
      "/inventory/new?barcode=BX-4417%20M3&back=scan",
    );
    expect(html).toContain('href="/add?barcode=BX-4417%20M3&amp;back=scan"');
    expect(html).toContain(
      'href="/inventory/new?barcode=BX-4417%20M3&amp;back=scan"',
    );
  });

  it("says DEFAULT in the chip of an item low by the default minimum, and MIN for an own one", () => {
    const byDefault: ScanItem = {
      ...magnet,
      state: "low",
      quantity: 6,
      min: 10,
      minByDefault: true,
    };
    const own: ScanItem = { ...hexNut, state: "low", quantity: 6, min: 20 };
    const html = render(unknown({ inPhotos: [byDefault], mightBe: [own] }));
    expect(words(html)).toContain("Low · default 10");
    expect(words(html)).toContain("Low · min 20");
  });

  it("lists the items whose photos show it first, with why, as buttons, then the loose matches", () => {
    const html = render(unknown({ inPhotos: [magnet], mightBe: [hexNut] }));
    expect(html).toMatch(
      /<h3 class="type-caps-label[^"]*">In its photos<\/h3>/,
    );
    expect(html).toMatch(/<h3 class="type-caps-label[^"]*">Might be<\/h3>/);
    expect(html.indexOf("In its photos")).toBeLessThan(
      html.indexOf("Might be"),
    );
    expect(words(html)).toContain("The barcode is in its photo.");
    expect(html).toMatch(/<li[^>]*><button type="button"/);
    expect(words(html)).toContain("Disc magnet");
    expect(words(html)).toContain("Hex nut");
    // Nothing is offered under a heading it has no rows for.
    const bare = render(unknown());
    expect(bare).not.toContain("In its photos");
    expect(bare).not.toContain("Might be");
  });

  it("shows the refusal of a choice under the paragraph, as an alert", () => {
    const html = render(unknown(), {
      error:
        "Heat-set insert M3×5×4 already has 20 barcodes. Remove one before adding another.",
    });
    expect(html).toMatch(
      /role="alert"[^>]*>Heat-set insert M3×5×4 already has 20 barcodes/,
    );
    expect(html.indexOf("Bindex does not know")).toBeLessThan(
      html.indexOf("already has 20"),
    );
  });

  it("has the search words of Put something here", () => {
    expect(findNone(" magnet ")).toBe('No item matches "magnet".');
  });
});

describe("M32 in its cannot-remember form", () => {
  const html = render(unknown({ text: "123456", rememberable: false }));

  it("says why in its own paragraph and offers the search only", () => {
    expect(words(html)).toContain(
      "No Bindex label has the code 123456. If it is printed on the packet, Bindex cannot remember it as a barcode, because it reads like a Bindex label code. Find the item to put it away.",
    );
    expect(words(html)).toContain("Find the item");
    expect(words(html)).not.toContain("Scan its Bindex label");
    expect(words(html)).not.toContain("Add it to Bindex");
    expect(words(html)).not.toContain("Add by hand instead");
    expect(unknownParagraph("123456", false).code).toBe("123456");
  });
});

describe("M32 after a place's label", () => {
  const place = { name: "A1", short: "Box 03 / A1" };

  it("lists the items kept there for the owner to choose, with one row", () => {
    const html = render({
      variant: "place",
      text: "5012345678924",
      place,
      items: [magnet],
    });
    expect(words(html)).toContain(
      "Box 03 / A1 holds 1 item. Choose it if the barcode 5012345678924 is its.",
    );
    expect(words(html)).toContain("Disc magnet");
    expect(html).toMatch(/<li[^>]*><button type="button"/);
  });

  it("says the same for two, and has the rows and Close and nothing else", () => {
    const html = render({
      variant: "place",
      text: "5012345678924",
      place,
      items: [magnet, hexNut],
    });
    expect(words(html)).toContain(
      "Box 03 / A1 holds 2 items. Choose the one with the barcode 5012345678924.",
    );
    expect(words(html)).not.toContain("Find the item");
    expect(words(html)).not.toContain("Scan its Bindex label");
    expect(words(html)).not.toContain("Add it to Bindex");
    expect(placeParagraph(place, 2, "5012345678924").before).toContain(
      "holds 2 items",
    );
    expect(html).toContain('aria-label="Close"');
  });
});
