import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { spokenKind } from "./model";
import { PlaceName } from "./place-name";

const spoken = (html: string) =>
  /<span class="sr-only">([^<]*)<\/span>/.exec(html)?.[1];

describe("PlaceName", () => {
  it("says a bag's name once: 'Bag 1', never 'Bag Bag 1'", () => {
    const html = renderToStaticMarkup(<PlaceName kind="bag" name="Bag 1" />);
    expect(spoken(html)).toBeUndefined();
    expect(html).toContain("Bag 1");
  });

  it("still says the kind before a name that does not begin with it", () => {
    expect(
      spoken(
        renderToStaticMarkup(<PlaceName kind="storage_box" name="Box 07" />),
      ),
    ).toBe("Storage box ");
    expect(
      spoken(renderToStaticMarkup(<PlaceName kind="bag" name="SD cards" />)),
    ).toBe("Bag ");
  });

  it("leaves an existing kind as it was", () => {
    expect(
      spoken(renderToStaticMarkup(<PlaceName kind="drawer" name="Drawer 2" />)),
    ).toBe("Drawer ");
    expect(
      spoken(renderToStaticMarkup(<PlaceName kind="box" name="Box 01" />)),
    ).toBe("Organiser box ");
    expect(
      spoken(renderToStaticMarkup(<PlaceName kind="box" bin name="Bin 4" />)),
    ).toBe("Bin ");
  });
});

describe("spokenKind", () => {
  it("skips the word only for the two new kinds, and only at the start of the name", () => {
    expect(spokenKind({ kind: "bag", name: "Bag 12" })).toBe("");
    expect(spokenKind({ kind: "bag", name: "bag" })).toBe("");
    expect(spokenKind({ kind: "bag", name: "Bag7" })).toBe("");
    expect(spokenKind({ kind: "storage_box", name: "Storage box 12" })).toBe(
      "",
    );
    expect(spokenKind({ kind: "bag", name: "Baggage" })).toBe("Bag");
    expect(spokenKind({ kind: "drawer", name: "Drawer 2" })).toBe("Drawer");
  });
});
