import { describe, expect, it } from "vitest";
import { pickButton } from "./focus-action";

describe("pickButton", () => {
  it("is the first visible button with the label, whatever its spacing", () => {
    expect(
      pickButton(
        [
          { text: "Print labels", visible: true },
          { text: " Add bags ", visible: false },
          { text: "Add bags", visible: true },
        ],
        "Add bags",
      ),
    ).toBe(2);
  });

  it("is -1 when none shows", () => {
    expect(pickButton([{ text: "Add bags", visible: false }], "Add bags")).toBe(
      -1,
    );
    expect(pickButton([], "Add bags")).toBe(-1);
  });
});
