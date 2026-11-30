import { describe, expect, it } from "vitest";
import { HEIGHT_MESSAGE } from "@/lib/bin-grid";
import { binRefusal, gridSizeRefusal, undoBinRefusal } from "./bin-refusals";

/** The sentences of the bin services (design section 7), as a runner hands them to the screen. */
const SENTENCES: { reason: string; message: string }[] = [
  {
    reason: "organiser",
    message:
      "Box 01 is an organiser box; change its compartments with Merge or split.",
  },
  { reason: "no-grid", message: "Drawer 2 has no grid. Add a grid first." },
  {
    reason: "outside",
    message: "A1-A6 does not fit: the grid is 6 units front to back.",
  },
  {
    reason: "overlap",
    message: "Bin 4 does not fit at D4-E5: Bin 3 is in the way.",
  },
  {
    reason: "taken",
    message: "That place on the grid is taken now; try again.",
  },
  {
    reason: "holds-stock",
    message:
      "Bin 1 still holds 2.5 mm hex driver. Put it in another bin first.",
  },
  {
    reason: "in-use",
    message: "Bin 1 is in use now. Lift it out or remove it instead.",
  },
  {
    reason: "bins-on-grid",
    message: "Lift the bins off the grid first: 12 bins sit on it.",
  },
  {
    reason: "bins-in-the-way",
    message:
      "Cannot shrink to 8 × 6: Bin 8 and Bin 12 sit in column I. Move or lift them out first.",
  },
  {
    reason: "half-at-left",
    message:
      "A half unit can be added or removed only at the right or the front. Choose Right, or add a whole unit at the left.",
  },
  {
    reason: "half-at-back",
    message:
      "A half unit can be added or removed only at the right or the front. Choose Front, or add a whole unit at the back.",
  },
  { reason: "archived", message: "Drawer 2 is archived. Unarchive it first." },
  {
    reason: "restore-taken",
    message: "D4-E5 is taken now, so Bin 4 cannot go back there.",
  },
  { reason: "height", message: HEIGHT_MESSAGE },
];

describe("a refused change", () => {
  it.each(SENTENCES)("says the service's own sentence for $reason", ({
    reason,
    message,
  }) => {
    expect(binRefusal({ message, details: { reason } })).toEqual({
      text: message,
    });
    expect(gridSizeRefusal({ message })).toBe(message);
  });

  it("ends every sentence with a full stop", () => {
    expect(binRefusal({ message: "Could not reach it" }).text).toBe(
      "Could not reach it.",
    );
  });

  it("links an open stock check to the check", () => {
    const line = binRefusal({
      message:
        "A stock check of Drawer 2 is open. Finish or abandon it, then move the bin.",
      details: { reason: "open-check", checkId: "abc" },
    });
    expect(line.text).toBe(
      "A stock check of Drawer 2 is open. Finish or abandon it, then move the bin.",
    );
    expect(line.link).toEqual({ href: "/check/abc", label: "Open the check" });
  });

  it("says that it was the undo that was refused, and why", () => {
    expect(
      undoBinRefusal({
        message: "D4-E5 is taken now, so Bin 4 cannot go back there.",
        details: { reason: "restore-taken" },
      }).text,
    ).toBe("Cannot undo: D4-E5 is taken now, so Bin 4 cannot go back there.");
  });
});
