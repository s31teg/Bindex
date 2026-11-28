import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  PLACE_ACTIONS,
  type PlaceActionKey,
  PlaceActions,
  PlaceEditButton,
  placeActionClass,
} from "./place-actions";

describe("place actions", () => {
  it("gives every action an icon and a label, and the label action says what it prints", () => {
    for (const action of Object.values(PLACE_ACTIONS)) {
      expect(action.icon).toBeTruthy();
      expect(action.label).not.toBe("");
    }
    expect(PLACE_ACTIONS["print-box"].label).toBe("Print box label");
    expect(PLACE_ACTIONS.print.label).toBe("Print place label");
  });

  it("is a two-column grid on a phone and a wrapping row from 640 px", () => {
    const html = renderToStaticMarkup(
      <PlaceActions>
        <span />
      </PlaceActions>,
    );
    expect(html).toContain("grid grid-cols-2 gap-2");
    expect(html).toContain("sm:flex sm:flex-wrap");
  });

  it("makes every button fill its cell, and spans the labels that need two columns", () => {
    for (const key of Object.keys(PLACE_ACTIONS) as PlaceActionKey[]) {
      expect(placeActionClass(key)).toContain("w-full");
      expect(placeActionClass(key)).toContain("sm:w-auto");
    }
    expect(placeActionClass("add-box")).toContain("col-span-2");
    expect(placeActionClass("check")).toContain("col-span-2");
    expect(placeActionClass("edit")).not.toContain("col-span-2");
    // Measured at 320 px (a 140 px column) and 360 px (160 px): neither label
    // fits one column, so each spans both rather than wrap or be cut.
    expect(placeActionClass("print")).toContain("col-span-2");
    expect(placeActionClass("print-box")).toContain("col-span-2");
  });

  it("the Edit button keeps 'Edit' in its name, and says Done while open", () => {
    const closed = renderToStaticMarkup(
      <PlaceEditButton open={false} onToggle={() => {}} noun="box" pressed />,
    );
    expect(closed).toContain('aria-label="Edit box"');
    expect(closed).toContain(">Edit<");
    const open = renderToStaticMarkup(
      <PlaceEditButton open onToggle={() => {}} noun="box" pressed />,
    );
    expect(open).toContain('aria-label="Done editing"');
    expect(open).toContain(">Done<");
    expect(open).toContain('aria-pressed="true"');
  });
});
