import { describe, expect, it } from "vitest";
import { formatWhen, linesText, uncountedText, willChangeText } from "./format";

describe("formatWhen", () => {
  const now = new Date(2026, 10, 27, 16, 0);

  it("is the app's date format: the time today, the weekday this week, the date after", () => {
    expect(formatWhen(new Date(2026, 10, 27, 15, 29), now)).toBe("Today 15:29");
    expect(formatWhen(new Date(2026, 10, 24, 9, 5), now)).toBe("Tue 09:05");
    expect(formatWhen(new Date(2026, 10, 12, 9, 5), now)).toBe("12 Nov");
  });

  it("takes an ISO string, as a check's dates arrive", () => {
    const iso = new Date(2026, 10, 27, 15, 31).toISOString();
    expect(formatWhen(iso, now)).toBe("Today 15:31");
  });

  it("never prints the year the old way", () => {
    expect(formatWhen(new Date(2026, 10, 12), now)).not.toMatch(/2026/);
  });
});

describe("uncountedText", () => {
  it("agrees in number: left as it was, left as they were", () => {
    expect(uncountedText(1)).toBe(
      "1 line was not counted and was left as it was.",
    );
    expect(uncountedText(2)).toBe(
      "2 lines were not counted and were left as they were.",
    );
  });
});

describe("linesText", () => {
  it("counts lines", () => {
    expect(linesText(1)).toBe("1 line");
    expect(linesText(9)).toBe("9 lines");
  });
});

describe("willChangeText", () => {
  it("counts lines, not items, and has the right form for one line", () => {
    expect(willChangeText(1)).toBe(
      "1 line will change. Each change is written to the item's history.",
    );
    expect(willChangeText(2)).toBe(
      "2 lines will change. Each change is written to the item's history.",
    );
    expect(willChangeText(0)).toBe(
      "No stock will change. The check is closed.",
    );
    expect(willChangeText(2)).not.toContain("item will");
  });
});
