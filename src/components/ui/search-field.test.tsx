import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SearchField } from "./search-field";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("SearchField", () => {
  it("is a search input with a hidden label and the default placeholder", () => {
    const html = render(<SearchField label="Search inventory" />);
    expect(html).toContain('type="search"');
    expect(html).toContain('placeholder="Name, spec or code"');
    const id = html.match(/<label for="([^"]+)"/)?.[1];
    expect(html).toContain(`id="${id}"`);
    expect(html).toContain("sr-only");
    expect(html).toContain(">Search inventory</label>");
  });

  it("is 48 px tall with a 16 px (body) input", () => {
    const html = render(<SearchField label="Search" />);
    expect(html).toContain("h-12");
    expect(html).toContain("type-body");
  });

  it("shows the result count in the code role", () => {
    const html = render(
      <SearchField label="Search" value="m3" readOnly resultCount="3 parts" />,
    );
    expect(html).toContain("type-code");
    expect(html).toContain(">3 parts<");
  });

  it("announces the result count: a polite, atomic <output> live region", () => {
    const html = render(
      <SearchField
        label="Search"
        value="m3"
        readOnly
        resultCount="4 results"
      />,
    );
    const output = html.match(/<output[^>]*>[^<]*<\/output>/)?.[0] ?? "";
    expect(output).toContain('aria-live="polite"');
    expect(output).toContain('aria-atomic="true"');
    expect(output).toContain(">4 results<");
  });

  it("keeps the live region mounted, empty, when there is no count yet", () => {
    const html = render(<SearchField label="Search" />);
    expect(html).toMatch(/<output[^>]*aria-live="polite"[^>]*><\/output>/);
  });

  it("shows a 44 px clear button only with a value and a handler", () => {
    const withValue = render(
      <SearchField label="Search" value="m3" readOnly onClear={() => {}} />,
    );
    expect(withValue).toContain('aria-label="Clear search"');
    expect(withValue).toContain("size-11");
    expect(
      render(
        <SearchField label="Search" value="" readOnly onClear={() => {}} />,
      ),
    ).not.toContain("Clear search");
    expect(
      render(<SearchField label="Search" value="m3" readOnly />),
    ).not.toContain("Clear search");
  });
});
