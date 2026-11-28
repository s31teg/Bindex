import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  PLACE_ACTION_ORDER,
  PLACE_ACTIONS,
  PlaceActions,
  PlaceEditButton,
  placeActionClass,
  placeActionKeys,
} from "./place-actions";

describe("place actions", () => {
  it("has one fixed order, each action with an icon and a label", () => {
    expect(placeActionKeys("place").map((k) => PLACE_ACTIONS[k].label)).toEqual(
      [
        "Add part here",
        "Add tool here",
        "Add place inside",
        "Add organiser box here",
        "Start stock check",
        "Print place label",
        "Edit",
      ],
    );
    for (const key of [...PLACE_ACTION_ORDER, "print-box" as const]) {
      expect(PLACE_ACTIONS[key].icon).toBeTruthy();
    }
  });

  it("says what the label action prints: the box's label on a box, the place's on any other place", () => {
    expect(PLACE_ACTIONS["print-box"].label).toBe("Print box label");
    expect(PLACE_ACTIONS.print.label).toBe("Print place label");
    // A box keeps the slot of the label action, so the order is the same.
    const place = placeActionKeys("place");
    const box = placeActionKeys("box");
    expect(box).toHaveLength(place.length);
    expect(box.indexOf("print-box")).toBe(place.indexOf("print"));
    expect(box).not.toContain("print");
    expect(place).not.toContain("print-box");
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
    for (const key of PLACE_ACTION_ORDER) {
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
