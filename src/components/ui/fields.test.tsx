import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Select } from "./select";
import { TextArea } from "./text-area";
import { TextField } from "./text-field";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);
const attr = (html: string, name: string) =>
  html.match(new RegExp(`${name}="([^"]*)"`))?.[1];

describe("TextField", () => {
  it("pairs the label with the input by id", () => {
    const html = render(<TextField label="Name" defaultValue="x" />);
    const forId = html.match(/<label for="([^"]+)"/)?.[1];
    expect(forId).toBeTruthy();
    expect(html).toContain(`<input`);
    expect(html).toContain(`id="${forId}"`);
    expect(html).toContain(">Name</label>");
  });

  it("never uses a fixed id: two fields get different ids", () => {
    const html = render(
      <>
        <TextField label="A" />
        <TextField label="B" />
      </>,
    );
    const ids = [...html.matchAll(/<input[^>]* id="([^"]+)"/g)].map(
      (m) => m[1],
    );
    expect(new Set(ids).size).toBe(2);
  });

  it("links help text with aria-describedby", () => {
    const html = render(<TextField label="Name" help="Up to 24 characters." />);
    const describedBy = attr(html, "aria-describedby");
    expect(describedBy).toBeTruthy();
    expect(html).toContain(`id="${describedBy}"`);
    expect(html).toContain("Up to 24 characters.");
    expect(html).not.toContain("aria-invalid");
  });

  it("an error sets aria-invalid, links the message and swaps the border", () => {
    const html = render(
      <TextField label="Pack size" help="help" error="Enter a whole number." />,
    );
    expect(html).toContain('aria-invalid="true"');
    const describedBy = attr(html, "aria-describedby");
    expect(html).toContain(`id="${describedBy}"`);
    expect(describedBy).toMatch(/error$/);
    expect(html).toContain("Enter a whole number.");
    expect(html).not.toContain(">help<");
    expect(html).toContain("border-danger-text");
    expect(html).toContain("<svg");
  });

  it("is 48 px with a 16 px body-size input, mono on request", () => {
    const html = render(<TextField label="Pack size" mono />);
    expect(html).toContain("h-12");
    // The role is Martian Mono 16/24, 400, width 75: pinned against tokens.json in globals.test.ts.
    expect(html).toContain("type-mono-field");
    expect(html).not.toContain("text-[16px]");
    expect(render(<TextField label="Name" />)).toContain("type-body");
  });

  it("disabled keeps the wall border and uses explicit token colours", () => {
    const html = render(<TextField label="Product code" disabled />);
    expect(html).toContain("disabled");
    expect(html).toContain("disabled:bg-surface-2");
    expect(html).toContain("disabled:text-muted");
    expect(html).toContain("border-wall");
  });
});

describe("TextArea", () => {
  it("renders a textarea wired like TextField", () => {
    const html = render(
      <TextArea label="Notes" help="Optional." error="Too long." />,
    );
    expect(html).toMatch(/<textarea[^>]*aria-invalid="true"/);
    expect(attr(html, "aria-describedby")).toMatch(/error$/);
    expect(html).toContain("min-h-24");
  });
});

describe("Select", () => {
  it("is a native select with a label and a decorative chevron", () => {
    const html = render(
      <Select label="Location" defaultValue="b">
        <option value="a">Box 03 / A3-C4</option>
        <option value="b">Box 01 / B2</option>
      </Select>,
    );
    expect(html).toContain("<select");
    expect(html).toContain("appearance-none");
    expect(html).toMatch(/<label for="[^"]+"[^>]*>Location<\/label>/);
    expect(html).toContain("<option");
    expect(html).toContain("<svg");
  });

  it("disabled select explains itself through help", () => {
    const html = render(
      <Select label="Compartment" disabled help="Pick a box first.">
        <option>Choose a box first</option>
      </Select>,
    );
    expect(html).toMatch(/<select[^>]*disabled/);
    expect(attr(html, "aria-describedby")).toMatch(/help$/);
    expect(html).toContain("Pick a box first.");
  });

  it("an error sets aria-invalid", () => {
    const html = render(
      <Select label="Location" error="Choose a place.">
        <option>x</option>
      </Select>,
    );
    expect(html).toContain('aria-invalid="true"');
  });
});
