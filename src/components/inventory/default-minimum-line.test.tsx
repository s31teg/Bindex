import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DefaultMinimumLine } from "./default-minimum-line";

const render = () =>
  renderToStaticMarkup(
    <DefaultMinimumLine value={10} editHref="/i/7K2Q9X/edit" />,
  );

describe("DefaultMinimumLine", () => {
  it("says why the part is low, in the card's small role", () => {
    const html = render();
    expect(html).toContain(
      '<p class="type-small m-0">Low at or below 10, the default minimum.</p>',
    );
  });

  it("links to the part's edit page with its own words, as a 44 px secondary link", () => {
    const html = render();
    const link = html.match(/<a [^>]*>Set its own minimum<\/a>/)?.[0] ?? "";
    expect(link).toContain('href="/i/7K2Q9X/edit"');
    expect(link).toContain("min-w-11");
    expect(link).toContain("h-11");
    expect(link).toContain("border-wall bg-surface");
    expect(link).not.toContain("w-full");
    expect(link).not.toContain("block");
    expect(html).not.toContain("bg-accent");
  });

  it("wraps, so at 320 px the link drops under the sentence", () => {
    expect(render()).toMatch(
      /^<div class="flex flex-wrap items-center gap-x-3 gap-y-2">/,
    );
  });
});
