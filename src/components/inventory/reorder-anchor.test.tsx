import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { REORDER_HASH, ReorderScope, ReorderTarget } from "./reorder-anchor";

describe("the reorder card's id", () => {
  it("names the card `reorder` inside the item page's scope, so /i/<code>#reorder lands on it with the script off", () => {
    const html = renderToStaticMarkup(
      <ReorderScope>
        <ReorderTarget>card</ReorderTarget>
      </ReorderScope>,
    );
    expect(REORDER_HASH).toBe("#reorder");
    expect(html).toContain('id="reorder"');
  });

  it("carries no id outside a scope (the desktop panel's copy), so a document never holds two", () => {
    const html = renderToStaticMarkup(<ReorderTarget>card</ReorderTarget>);
    expect(html).not.toContain("id=");
  });
});
