import { describe, expect, it } from "vitest";
import { pickHeading } from "./focus-heading";

describe("pickHeading", () => {
  it("picks the visible h1 that says the name, not the hidden twin", () => {
    expect(
      pickHeading(
        [
          { text: "Box 07", visible: false },
          { text: "Box 07", visible: true },
        ],
        "Box 07",
      ),
    ).toBe(1);
  });

  it("ignores another page's heading and finds nothing before the page has arrived", () => {
    expect(pickHeading([{ text: "Wall rack", visible: true }], "Box 07")).toBe(
      -1,
    );
    expect(pickHeading([], "Box 07")).toBe(-1);
  });

  it("matches a name with white space around it", () => {
    expect(pickHeading([{ text: " Box 07\n", visible: true }], "Box 07")).toBe(
      0,
    );
  });
});
