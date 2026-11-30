import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PrinterView } from "@/components/printing/types";
import { ToastProvider } from "@/components/ui";
import { TestSection } from "./test-section";

vi.mock("./actions", () => ({
  calibrateAction: async () => ({ ok: false }),
  cancelAllAction: async () => ({ ok: false }),
  printGlyphTestAction: async () => ({ ok: false }),
  printTestLabelAction: async () => ({ ok: false }),
}));

const printer = {
  id: "p1",
  name: "ZD420d",
  host: "192.0.2.10",
  port: 9100,
} as PrinterView;

const html = renderToStaticMarkup(
  <ToastProvider>
    <TestSection printer={printer} />
  </ToastProvider>,
);

const named = (name: string) =>
  [...html.matchAll(/<button\b[^>]*>(?:(?!<\/button>)[\s\S])*<\/button>/g)]
    .map((m) => m[0])
    .filter((button) => button.includes(`>${name}</button>`));

describe("Settings > Printer, the Test card", () => {
  it("draws Print test label twice: 44 px in the card from 1024 px, 52 px in the phone's action bar", () => {
    const [card, bar] = named("Print test label");
    expect(named("Print test label")).toHaveLength(2);
    // The card's button: 44 px, and not drawn below 1024 px (the bar has it there).
    expect(card).toContain('data-size="md"');
    expect(card).toContain("h-11");
    expect(card).toContain("max-lg:hidden");
    expect(card).not.toContain("h-13");
    // The bar's button: 52 px, in the group that is hidden from 1024 px.
    expect(bar).toContain('data-size="lg"');
    expect(bar).toContain("h-13");
    expect(bar).not.toContain("max-lg:hidden");
    expect(html).toMatch(
      /class="lg:hidden"><div[^>]*aria-label="Test label"[^>]*>[\s\S]*Print test label/,
    );
  });

  it("puts the primary in one row with the three secondaries, all 44 px", () => {
    const row = html.slice(
      html.indexOf("sm:flex-wrap"),
      html.indexOf("</div>", html.indexOf("sm:flex-wrap")),
    );
    const sizes = [...row.matchAll(/data-size="(md|lg)"/g)].map((m) => m[1]);
    expect(sizes).toEqual(["md", "md", "md", "md"]);
    expect(row.indexOf("Print test label")).toBeLessThan(
      row.indexOf("Print character test"),
    );
    // The card's row holds exactly one wrapper level: no div around the primary.
    expect(row).not.toContain("<div");
  });
});
