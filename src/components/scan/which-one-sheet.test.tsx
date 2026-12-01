import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { insertItem } from "./put-away-fixtures";
import type { ScanItem } from "./types";
import { whichOneLine } from "./which-model";
import { WhichOneSheet, type WhichOneState } from "./which-one-sheet";

const noop = () => {};
const nut = (
  name: string,
  spec: string,
  location: string,
  quantity: number,
  id: string,
): ScanItem => ({
  ...insertItem,
  id,
  name,
  spec,
  location,
  quantity,
});
const m3 = nut(
  "Hex nut",
  "M3",
  "Box 01 / D1",
  210,
  "66666666-6666-4666-8666-666666666666",
);
const m4 = nut(
  "Hex nut",
  "M4",
  "Box 01 / D2",
  95,
  "77777777-7777-4777-8777-777777777777",
);

const render = (state: WhichOneState) =>
  renderToStaticMarkup(
    <WhichOneSheet
      state={state}
      onChoose={noop}
      onNone={noop}
      onClose={noop}
    />,
  );
const words = (html: string) =>
  html
    .replace(/<\/?span[^>]*>/g, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

describe("M33's chips", () => {
  it("say DEFAULT for an item low by the default minimum, and MIN for one low by its own", () => {
    const byDefault: ScanItem = {
      ...m3,
      state: "low",
      quantity: 6,
      min: 10,
      minByDefault: true,
    };
    const own: ScanItem = { ...m4, state: "low", quantity: 6, min: 20 };
    const html = render({
      text: "5012345678917",
      carried: true,
      items: [byDefault, own],
      total: 2,
    });
    expect(words(html)).toContain("Low · default 10");
    expect(words(html)).toContain("Low · min 20");
  });
});

describe("M33 for a barcode several items carry", () => {
  const html = render({
    text: "5012345678917",
    carried: true,
    items: [m3, m4],
    total: 2,
  });

  it("asks which one came in and counts them", () => {
    expect(words(html)).toContain("Which one came in?");
    expect(words(html)).toContain("2 items have the barcode 5012345678917.");
    expect(html).toMatch(
      /<span class="type-code text-ink">5012345678917<\/span>/,
    );
  });

  it("lists the carriers as buttons that name the item, its size, its place and its quantity", () => {
    expect(html.match(/<li[^>]*><button type="button"/g)).toHaveLength(2);
    for (const part of [
      "Hex nut",
      "M3",
      "M4",
      "Box 01 / D1",
      "210",
      "Box 01 / D2",
      "95",
    ]) {
      expect(words(html)).toContain(part);
    }
    expect(words(html)).toContain("Box 01 / D1");
  });

  it("says the barcode stays on all of them, and has None of these as a 52 px choice", () => {
    expect(words(html)).toContain(
      "The barcode stays on all of them. To take it off one, open that item's page.",
    );
    expect(html).toMatch(/data-size="lg"[^>]*>None of these</);
    expect(html).not.toContain("border-accent bg-accent");
  });

  it("says how many are shown for a longer list", () => {
    expect(
      whichOneLine({ carried: true, total: 7, shown: 5, text: "5012345678917" })
        .after,
    ).toBe(".  Showing 5.".replace("  ", " "));
    const long = render({
      text: "5012345678917",
      carried: true,
      items: [m3, m4],
      total: 7,
    });
    expect(words(long)).toContain(
      "7 items have the barcode 5012345678917. Showing 2.",
    );
  });
});

describe("M33 for words", () => {
  const html = render({
    text: "insert",
    carried: false,
    items: [m3, m4],
    total: 2,
  });

  it("says how many items match and has the rows and Close only", () => {
    expect(words(html)).toContain("2 items match insert.");
    expect(words(html)).not.toContain("None of these");
    expect(words(html)).not.toContain("The barcode stays on all of them");
    expect(html).toContain('aria-label="Close"');
  });

  it("says Showing for a longer list", () => {
    expect(
      whichOneLine({ carried: false, total: 7, shown: 5, text: "insert" }),
    ).toEqual({
      before: "7 items match",
      code: "insert",
      after: ". Showing 5.",
    });
  });
});
