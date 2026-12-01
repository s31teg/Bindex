import { describe, expect, it } from "vitest";
import { leftText } from "./left-text";

const item = (over: Partial<Parameters<typeof leftText>[0]> = {}) => ({
  quantity: 6,
  state: "low" as const,
  min: 20,
  minByDefault: false,
  ...over,
});

describe("leftText, the Take out toast's stock sentence", () => {
  it("says None left at 0, whatever the minimum", () => {
    expect(leftText(item({ quantity: 0, state: "out" }))).toBe("None left.");
    expect(
      leftText(
        item({ quantity: 0, state: "out", min: 10, minByDefault: true }),
      ),
    ).toBe("None left.");
  });

  it("says only the count when it is not low", () => {
    expect(leftText(item({ quantity: 60, state: "ok" }))).toBe("60 left.");
    expect(
      leftText(
        item({ quantity: 60, state: "ok", min: 10, minByDefault: true }),
      ),
    ).toBe("60 left.");
  });

  it("names an own minimum", () => {
    expect(leftText(item())).toBe("6 left. Low, minimum 20.");
  });

  it("names the default minimum as the default", () => {
    expect(leftText(item({ min: 10, minByDefault: true }))).toBe(
      "6 left. Low, default minimum 10.",
    );
  });

  it("names nothing when no minimum is known, and never prints a minimum of 0", () => {
    expect(leftText(item({ min: null }))).toBe("6 left. Low.");
    expect(leftText(item({ min: 0 }))).toBe("6 left. Low.");
  });
});
