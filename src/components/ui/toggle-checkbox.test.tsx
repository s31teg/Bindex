import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Checkbox } from "./checkbox";
import { Toggle, toggleClasses } from "./toggle";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("Toggle", () => {
  it("is a switch named by its visible label", () => {
    const html = render(<Toggle label="Auto-print" defaultChecked />);
    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-checked="true"');
    const labelledBy = html.match(/aria-labelledby="([^"]+)"/)?.[1];
    expect(html).toContain(`id="${labelledBy}"`);
    expect(html).toContain(">Auto-print<");
  });

  it("busy looks disabled and ignores the press, but is not natively disabled, so focus stays", () => {
    const html = render(<Toggle label="Bag" checked busy />);
    expect(html).toContain('aria-disabled="true"');
    expect(html).not.toMatch(/ disabled(=|>| )/);
    expect(html).toContain("bg-muted");
    expect(render(<Toggle label="Bag" disabled />)).toMatch(/ disabled=""/);
  });

  it("is off by default, with the knob on the left", () => {
    const html = render(<Toggle label="Ask first" />);
    expect(html).toContain('aria-checked="false"');
    expect(html).toContain("justify-start");
  });

  it("controlled checked wins and the on track is the inverse fill", () => {
    const html = render(<Toggle label="x" checked defaultChecked={false} />);
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain("bg-inverse");
    expect(html).toContain("justify-end");
  });

  it("is a 52 x 44 target", () => {
    const html = render(<Toggle label="x" />);
    expect(html).toContain("h-11 w-13");
  });

  it("can be disabled", () => {
    expect(render(<Toggle label="x" disabled />)).toMatch(
      /<button[^>]*disabled/,
    );
  });

  it("draws disabled-on as a filled muted track with a surface knob on the right", () => {
    const html = render(<Toggle label="x" disabled defaultChecked />);
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain("bg-muted");
    expect(html).toContain("bg-surface");
    expect(html).toContain("justify-end");
    expect(html).not.toContain("bg-inverse");
    expect(html).not.toContain("bg-on-inverse");
    expect(html).not.toContain("bg-surface-2");
  });

  it("keeps the four states apart: disabled on and disabled off differ in fill and side", () => {
    const states = [
      toggleClasses(true, false),
      toggleClasses(false, false),
      toggleClasses(true, true),
      toggleClasses(false, true),
    ];
    expect(new Set(states.map((s) => `${s.track}|${s.knob}`)).size).toBe(4);
    expect(toggleClasses(true, true).track).toContain("bg-muted");
    expect(toggleClasses(true, true).knob).toBe("bg-surface");
    expect(toggleClasses(false, true).track).toContain("bg-surface-2");
    expect(toggleClasses(false, true).track).toContain("justify-start");
  });

  it("never uses line for a control border", () => {
    for (const on of [true, false]) {
      for (const disabled of [true, false]) {
        expect(toggleClasses(on, disabled).track).not.toContain("border-line");
      }
    }
  });

  it("submits its name only when on", () => {
    expect(render(<Toggle label="x" name="bag" defaultChecked />)).toContain(
      'type="hidden" name="bag"',
    );
    expect(render(<Toggle label="x" name="bag" />)).not.toContain('name="bag"');
  });
});

describe("Checkbox", () => {
  it("is a real checkbox input inside a label of at least 44 px", () => {
    const html = render(<Checkbox defaultChecked>Include tools</Checkbox>);
    expect(html).toMatch(/^<label[^>]*min-h-11/);
    expect(html).toContain('type="checkbox"');
    expect(html).toContain("checked");
    expect(html).toContain("Include tools");
  });

  it("draws a 20 px box with a 1 px wall border and an ink fill when checked", () => {
    const html = render(<Checkbox>Has link</Checkbox>);
    expect(html).toContain("size-5");
    expect(html).toContain("border-wall");
    expect(html).toContain("checked:bg-inverse");
    expect(html).toContain("text-on-inverse");
    expect(html).toContain("<svg"); // the tick
  });

  it("passes disabled through", () => {
    expect(render(<Checkbox disabled>x</Checkbox>)).toMatch(
      /<input[^>]*disabled/,
    );
  });
});
