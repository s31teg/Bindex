import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { formatAmount, isBlocked, QuickAmounts } from "./quick-amounts";
import { isAriaDisabled, isDisabled } from "./test-utils";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("formatAmount", () => {
  it("uses a true minus sign and an explicit plus", () => {
    expect(formatAmount(-5)).toBe("−5");
    expect(formatAmount(20)).toBe("+20");
    expect(formatAmount(-1)).not.toContain("-");
  });
});

describe("QuickAmounts", () => {
  it("renders one 44 px button per amount in a named group", () => {
    const html = render(<QuickAmounts amounts={[-5, -1, 1, 10, 50]} />);
    expect(html.match(/<button /g)).toHaveLength(5);
    expect(html).toContain("<legend");
    expect(html).toContain("Quick amounts");
    expect(html).toContain("h-11");
    for (const text of ["−5", "−1", "+1", "+10", "+50"]) {
      expect(html).toContain(`>${text}</button>`);
    }
  });

  it("sets its figures in the amount role, not a one-off size", () => {
    const html = render(<QuickAmounts amounts={[-1, -5, -10, 20]} />);
    const buttons = html.match(/<button[^>]*>/g) ?? [];
    expect(buttons).toHaveLength(4);
    for (const button of buttons) {
      expect(button).toContain("type-amount");
      expect(button).not.toContain("text-[16px]");
    }
  });

  it("lays out as many columns as there are amounts", () => {
    expect(render(<QuickAmounts amounts={[-1, 1]} />)).toContain(
      "repeat(2, minmax(0, 1fr))",
    );
  });

  it("disables an amount that would take the quantity below 0", () => {
    const html = render(<QuickAmounts amounts={[-5, -1, 1]} current={3} />);
    const buttons = html.match(/<button[^>]*>[^<]*<\/button>/g) ?? [];
    expect(isAriaDisabled(buttons[0])).toBe(true); // -5 from 3
    expect(isAriaDisabled(buttons[1])).toBe(false); // -1 from 3
    expect(isAriaDisabled(buttons[2])).toBe(false);
    expect(buttons.some((button) => isDisabled(button))).toBe(false);
  });

  it("disables every minus amount at 0", () => {
    const html = render(<QuickAmounts amounts={[-1, 1]} current={0} />);
    const buttons = html.match(/<button[^>]*>[^<]*<\/button>/g) ?? [];
    expect(isAriaDisabled(buttons[0])).toBe(true);
    expect(isAriaDisabled(buttons[1])).toBe(false);
  });

  it("recomputes after a change: the same amount is blocked as the quantity falls", () => {
    // current 6: -5 is allowed; after taking 5 out, current 1: -5 is blocked.
    expect(isBlocked(-5, 6)).toBe(false);
    expect(isBlocked(-5, 6 - 5)).toBe(true);
    expect(isBlocked(-1, 1)).toBe(false);
    expect(isBlocked(-1, 0)).toBe(true);
    expect(isBlocked(20)).toBe(false);
  });
});
