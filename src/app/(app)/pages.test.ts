import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  usePathname: () => "/settings",
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
}));

const render = async (
  load: () => Promise<{ default: () => React.ReactElement }>,
) => renderToStaticMarkup(createElement((await load()).default));

describe("More", () => {
  it("lists Labels, Reorder, every settings section, the version and Sign out", async () => {
    const html = await render(() => import("./more/page"));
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
    expect(html).toContain(">More</h1>");
  });

  it("starts with a phone header at 56 px", async () => {
    expect(await render(() => import("./more/page"))).toContain("min-h-14");
  });
});

describe("Settings", () => {
  it("lists the five sections for the phone and goes back to More", async () => {
    const html = await render(() => import("./settings/page"));
    for (const href of [
      "/settings/printer",
      "/settings/labels",
      "/settings/api",
      "/settings/account",
    ]) {
      expect(html).toContain(`href="${href}"`);
    }
    expect(html).toContain('href="/more"');
    expect(html).toContain(">Settings</h1>");
  });

  it("shows the sections the way More does: a 72 px row with an icon and a chevron, so they read as links", async () => {
    const html = await render(() => import("./settings/page"));
    const rows = html.match(/<a[^>]*min-h-18[^>]*>[\s\S]*?<\/a>/g) ?? [];
    expect(rows).toHaveLength(5);
    for (const row of rows) {
      expect(row).toContain("<svg");
      expect(row).toContain("lucide-chevron-right");
    }
    // The label queue and its settings have different names.
    expect(html).toContain("Label settings");
  });
});

describe("root page", () => {
  it("redirects / to /inventory", async () => {
    const page = (await import("../page")).default;
    expect(() => page()).toThrow(/NEXT_REDIRECT/);
  });
});
