import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TextField } from "./text-field";
import { AddressField, CodeField, SpecField } from "./typed-fields";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("typed fields leave what is typed exactly as typed", () => {
  it("SpecField and CodeField: upper-case keys, no autocorrect or spellcheck, monospaced", () => {
    for (const html of [
      render(<SpecField label="Spec" />),
      render(<CodeField label="Product code" />),
    ]) {
      expect(html).toContain('autoCapitalize="characters"');
      expect(html).toContain('autoCorrect="off"');
      expect(html).toContain('spellCheck="false"');
      expect(html).toContain('autoComplete="off"');
      expect(html).toContain('enterKeyHint="next"');
    }
  });

  it("cannot be overridden into a looser keyboard", () => {
    const html = render(
      <SpecField
        label="Spec"
        {...({ autoCapitalize: "words", spellCheck: true } as object)}
      />,
    );
    expect(html).toContain('autoCapitalize="characters"');
    expect(html).toContain('spellCheck="false"');
  });

  it("AddressField: lower case, no autocorrect, the URL keyboard", () => {
    const html = render(<AddressField label="Address" mono />);
    expect(html).toContain('autoCapitalize="none"');
    expect(html).toContain('autoCorrect="off"');
    expect(html).toContain('spellCheck="false"');
    expect(html).toContain('inputMode="url"');
  });

  it("every text field has a return key hint, which the last field of a form changes", () => {
    expect(render(<TextField label="Name" />)).toContain('enterKeyHint="next"');
    expect(render(<TextField label="Name" enterKeyHint="done" />)).toContain(
      'enterKeyHint="done"',
    );
  });
});
