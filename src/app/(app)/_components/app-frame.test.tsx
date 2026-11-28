import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AppFrame } from "./app-frame";

const frame = () => (
  <AppFrame
    sidebar={<nav>sidebar</nav>}
    topBar={<div>topbar</div>}
    tabBar={<nav>tabs</nav>}
  >
    <h1>Inventory</h1>
  </AppFrame>
);
const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("AppFrame", () => {
  const html = render(frame());

  it("points the skip link at the main landmark by a generated id", () => {
    const href = html.match(/<a href="#([^"]+)"/)?.[1];
    const mainId = html.match(/<main[^>]*\sid="([^"]+)"/)?.[1];
    expect(href).toBeTruthy();
    expect(mainId).toBe(href);
  });

  it("never uses a fixed id (amendment 13)", () => {
    expect(html).not.toContain('id="main"');
    expect(html).not.toContain('href="#main"');
  });

  it("generates a different id per rendered frame", () => {
    const a = html.match(/<main[^>]*\sid="([^"]+)"/)?.[1];
    // Two frames in one tree must not share an id.
    const both = render(
      <>
        {frame()}
        {frame()}
      </>,
    );
    const ids = [...both.matchAll(/<main[^>]*\sid="([^"]+)"/g)].map(
      (m) => m[1],
    );
    expect(ids).toHaveLength(2);
    expect(ids[0]).not.toBe(ids[1]);
    expect(a).toBeTruthy();
  });

  it("makes main focusable by script, so the skip link moves focus", () => {
    expect(html).toMatch(/<main[^>]*tabindex="-1"/);
  });

  it("puts the slots in place and keeps one main landmark", () => {
    expect(html.match(/<main/g)).toHaveLength(1);
    expect(html).toContain("sidebar");
    expect(html).toContain("topbar");
    expect(html).toContain("tabs");
    expect(html).toContain(">Inventory</h1>");
  });

  it("keeps the skip link at least 44 px when it is focused, with its padding back", () => {
    // not-sr-only resets the padding, so the padding is set again on focus.
    const link = html.match(/<a href="#[^"]+"[^>]*class="([^"]*)"/)?.[1] ?? "";
    expect(link).toContain("focus:not-sr-only");
    expect(link).toContain("focus:min-h-11");
    expect(link).toContain("focus:min-w-11");
    expect(link).toContain("focus:py-3");
    expect(link).toContain("focus:px-4");
    expect(link.indexOf("focus:not-sr-only")).toBeLessThan(
      link.indexOf("focus:px-4"),
    );
  });

  it("reserves room under the page for the tab bar and a fixed action bar, and keeps clear of the sensor housing", () => {
    const main = html.match(/<main[^>]*class="([^"]*)"/)?.[1] ?? "";
    // With the tab bar: bar + inset + 16 px + the action bar's published height.
    expect(main).toContain(
      "pb-[calc(4rem+env(safe-area-inset-bottom)+1rem+var(--action-bar-offset,0px))]",
    );
    // Without it (a full-screen flow): the inset + 16 px + the action bar.
    expect(main).toContain(
      "group-has-[[data-no-tab-bar]]/frame:pb-[calc(env(safe-area-inset-bottom)+1rem+var(--action-bar-offset,0px))]",
    );
    expect(main).toContain("pl-[env(safe-area-inset-left)]");
    expect(main).toContain("pr-[env(safe-area-inset-right)]");
  });
});
