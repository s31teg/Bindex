import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

describe("More", () => {
  it("lists labels, reorder, the five settings sections, the version and Sign out", async () => {
    const { default: Page } = await import("./page");
    const html = renderToStaticMarkup(createElement(Page));
    for (const href of [
      "/labels",
      "/reorder",
      "/settings/printer",
      "/settings/labels",
      "/settings/reorder",
      "/settings/api",
      "/settings/account",
    ]) {
      expect(html).toContain(`href="${href}"`);
    }
    expect(html).toContain("Sign out");
    expect(html).toMatch(/Bindex \d+\.\d+\.\d+/);
  });

  it("gives every row at least 72 px of height, Sign out included", async () => {
    const { default: Page } = await import("./page");
    const html = renderToStaticMarkup(createElement(Page));
    const rows = html.match(/<(?:a|button)[^>]*min-h-\d+[^>]*>/g) ?? [];
    // Labels, Reorder, five settings sections, Sign out.
    expect(rows).toHaveLength(8);
    for (const row of rows) expect(row).toContain("min-h-18");
  });
});
