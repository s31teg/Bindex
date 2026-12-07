import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QuantityStepper } from "./quantity-stepper";
import { isAriaDisabled, isDisabled } from "./test-utils";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);
const minusTag = (html: string) =>
  html.match(/<button[^>]*aria-label="Remove 1"[^>]*>/)?.[0] ?? "";
const plusTag = (html: string) =>
  html.match(/<button[^>]*aria-label="Add 1"[^>]*>/)?.[0] ?? "";

describe("QuantityStepper", () => {
  it("renders minus, a numeric input and plus at 52 px", () => {
    const html = render(<QuantityStepper defaultValue={46} />);
    expect(html).toContain("h-13");
    expect(html).toContain('inputMode="numeric"');
    expect(html).toContain('value="46"');
    expect(minusTag(html)).toContain('type="button"');
    expect(plusTag(html)).toContain('type="button"');
  });

  it("marks its 52 px frame data-stepper, so the height check counts it as one control", () => {
    const html = render(<QuantityStepper defaultValue={1} />);
    expect(html).toMatch(/<div data-stepper="" class="[^"]*\bh-13\b/);
  });

  it("labels the input for screen readers", () => {
    const html = render(<QuantityStepper defaultValue={1} label="Pack size" />);
    expect(html).toMatch(/<label for="([^"]+)">Pack size<\/label>/);
    const id = html.match(/<label for="([^"]+)"/)?.[1];
    expect(html).toContain(`id="${id}"`);
  });

  it("marks minus aria-disabled at 0 without the disabled attribute, so focus stays", () => {
    const html = render(<QuantityStepper defaultValue={0} />);
    expect(html).toContain('value="0"');
    expect(isAriaDisabled(minusTag(html))).toBe(true);
    expect(isDisabled(minusTag(html))).toBe(false);
    expect(isAriaDisabled(plusTag(html))).toBe(false);
    expect(isDisabled(plusTag(html))).toBe(false);
  });

  it("leaves minus fully live above 0", () => {
    const tag = minusTag(render(<QuantityStepper defaultValue={1} />));
    expect(isAriaDisabled(tag)).toBe(false);
    expect(isDisabled(tag)).toBe(false);
  });

  it("is a spinbutton with its value and bounds", () => {
    const html = render(<QuantityStepper defaultValue={46} max={99} />);
    const input = html.match(/<input[^>]*>/)?.[0] ?? "";
    expect(input).toContain('role="spinbutton"');
    expect(input).toContain('aria-valuenow="46"');
    expect(input).toContain('aria-valuemin="0"');
    expect(input).toContain('aria-valuemax="99"');
  });

  it("states no upper bound when there is none", () => {
    const html = render(<QuantityStepper defaultValue={5} />);
    expect(html.match(/<input[^>]*>/)?.[0]).not.toContain("aria-valuemax");
  });

  it("really disables every control when the whole stepper is disabled", () => {
    const html = render(<QuantityStepper defaultValue={5} disabled />);
    expect(isDisabled(minusTag(html))).toBe(true);
    expect(isDisabled(plusTag(html))).toBe(true);
    expect(isDisabled(html.match(/<input[^>]*>/)?.[0])).toBe(true);
  });

  it("never renders a negative value, controlled or not", () => {
    for (const html of [
      render(<QuantityStepper value={-3} />),
      render(<QuantityStepper defaultValue={-3} />),
      render(<QuantityStepper value={Number.NaN} />),
    ]) {
      expect(html).toContain('value="0"');
      expect(html).not.toContain('value="-');
      expect(isAriaDisabled(minusTag(html))).toBe(true);
    }
  });

  it("rounds a fractional value down to a whole number", () => {
    expect(render(<QuantityStepper value={4.9} />)).toContain('value="4"');
  });

  it("controlled value wins over defaultValue", () => {
    const html = render(<QuantityStepper value={7} defaultValue={2} />);
    expect(html).toContain('value="7"');
  });

  it("names the buttons after the step", () => {
    const html = render(<QuantityStepper defaultValue={10} step={5} />);
    expect(html).toContain('aria-label="Remove 5"');
    expect(html).toContain('aria-label="Add 5"');
  });

  it("marks plus aria-disabled at the maximum", () => {
    const html = render(<QuantityStepper defaultValue={9} max={9} />);
    expect(isAriaDisabled(plusTag(html))).toBe(true);
    expect(isDisabled(plusTag(html))).toBe(false);
  });

  it("posts the number under the given name", () => {
    expect(render(<QuantityStepper defaultValue={3} name="qty" />)).toContain(
      'name="qty"',
    );
  });
});

describe("QuantityStepper button names", () => {
  it("can name the buttons after the number they change, so two steppers on a screen are told apart", () => {
    const html = renderToStaticMarkup(
      <QuantityStepper
        label="Copies"
        defaultValue={1}
        stepLabels={{ down: "Fewer copies", up: "More copies" }}
      />,
    );
    expect(html).toContain('aria-label="Fewer copies"');
    expect(html).toContain('aria-label="More copies"');
    expect(html).not.toContain("Remove 1");
  });
});

describe("QuantityStepper onOverMax", () => {
  it("draws the same stepper, with no invalid mark, until a number above the maximum is typed", () => {
    const html = renderToStaticMarkup(
      <QuantityStepper
        label="How many came in"
        value={20}
        max={100_000}
        onOverMax={() => {}}
      />,
    );
    expect(html).toContain('value="20"');
    expect(html).toContain('aria-valuemax="100000"');
    expect(html).not.toContain("aria-invalid");
  });
});

describe("QuantityStepper min", () => {
  it("states its minimum, and never shows a number below it", () => {
    const html = renderToStaticMarkup(
      <QuantityStepper
        label="How many to take out"
        value={0}
        min={1}
        max={40}
        onOverMax={() => {}}
      />,
    );
    expect(html).toContain('aria-valuemin="1"');
    expect(html).toContain('aria-valuenow="1"');
    expect(html).toContain('value="1"');
  });

  it("marks minus aria-disabled at the minimum, not disabled, and plus live", () => {
    const html = renderToStaticMarkup(
      <QuantityStepper value={1} min={1} max={40} />,
    );
    expect(isAriaDisabled(minusTag(html))).toBe(true);
    expect(isDisabled(minusTag(html))).toBe(false);
    expect(isAriaDisabled(plusTag(html))).toBe(false);
  });

  it("leaves minus live above the minimum", () => {
    const html = renderToStaticMarkup(
      <QuantityStepper value={2} min={1} max={40} />,
    );
    expect(isAriaDisabled(minusTag(html))).toBe(false);
  });

  it("is 0 as before when no minimum is given", () => {
    const html = renderToStaticMarkup(<QuantityStepper value={0} max={40} />);
    expect(html).toContain('aria-valuemin="0"');
    expect(html).toContain('value="0"');
  });

  it("draws holdOver like any stepper until a number is kept as typed (the hold itself is proved in the browser)", () => {
    const plain = renderToStaticMarkup(
      <QuantityStepper value={3} min={1} max={40} onOverMax={() => {}} />,
    );
    const held = renderToStaticMarkup(
      <QuantityStepper
        value={3}
        min={1}
        max={40}
        onOverMax={() => {}}
        holdOver
      />,
    );
    expect(held).toBe(plain);
  });
});
