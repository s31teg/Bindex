import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PrinterView } from "@/components/printing/types";
import { ToastProvider } from "@/components/ui";
import type { LabelSize } from "@/lib/labels/sizes";
import { TestSection, testRollLine } from "./test-section";

vi.mock("./actions", () => ({
  calibrateAction: async () => ({ ok: false }),
  cancelAllAction: async () => ({ ok: false }),
  printGlyphTestAction: async () => ({ ok: false }),
  printTestLabelAction: async () => ({ ok: false }),
}));

const printer = {
  id: "p1",
  name: "Workshop Zebra",
  host: "192.0.2.10",
  port: 9100,
} as PrinterView;

const render = (props: { largeLabels?: boolean; roll?: LabelSize } = {}) =>
  renderToStaticMarkup(
    <ToastProvider>
      <TestSection printer={printer} {...props} />
    </ToastProvider>,
  );

const SMALL =
  "Workshop Zebra has the 35 × 15 mm roll in, so the test label and the character test print at 35 × 15 mm.";
const LARGE =
  "Workshop Zebra has the 50 × 40 mm roll in, so the test label and the character test print at 50 × 40 mm. The offsets under Fine tuning do not move them.";
const MUTED =
  "The printer does not confirm what it prints, so look at the label that comes out.";

describe("the Test card's line naming the roll", () => {
  it("testRollLine: nothing while the second size is off, the sentences of the contract otherwise", () => {
    expect(testRollLine("Workshop Zebra", false, "35x15")).toBeNull();
    expect(testRollLine("Workshop Zebra", false, "50x40")).toBeNull();
    expect(testRollLine("Workshop Zebra", true, "35x15")).toBe(SMALL);
    expect(testRollLine("Workshop Zebra", true, "50x40")).toBe(LARGE);
  });

  it("with the second size off the markup is that of the card without the props", () => {
    expect(render({ largeLabels: false, roll: "50x40" })).toBe(render());
    expect(render()).not.toContain("roll in");
  });

  it("on with the 35 x 15 mm roll: the sentence, in ink, before the muted sentence and outside the button row", () => {
    const html = render({ largeLabels: true, roll: "35x15" });
    expect(html).toContain(`<p class="type-small">${SMALL}</p>`);
    expect(html).not.toContain("do not move them");
    expect(html.indexOf(SMALL)).toBeLessThan(html.indexOf(MUTED));
    expect(html.indexOf(SMALL)).toBeLessThan(html.indexOf("sm:flex-wrap"));
  });

  it("on with the 50 x 40 mm roll: the sentence names the roll and says the offsets do not move the tests", () => {
    const html = render({ largeLabels: true, roll: "50x40" });
    expect(html).toContain(`<p class="type-small">${LARGE}</p>`);
    expect(html.indexOf(LARGE)).toBeLessThan(html.indexOf(MUTED));
    expect(html.indexOf(LARGE)).toBeLessThan(html.indexOf("sm:flex-wrap"));
  });

  it("keeps one Print test label in the row and one in the phone's bar, whatever the roll, and four md buttons in the row", () => {
    for (const props of [
      {},
      { largeLabels: true, roll: "35x15" as const },
      { largeLabels: true, roll: "50x40" as const },
    ]) {
      const html = render(props);
      expect(html.match(/>Print test label</g)).toHaveLength(2);
      expect(html.match(/>Print character test</g)).toHaveLength(1);
      const row = html.slice(
        html.indexOf("sm:flex-wrap"),
        html.indexOf("</div>", html.indexOf("sm:flex-wrap")),
      );
      expect(
        [...row.matchAll(/data-size="(md|lg)"/g)].map((m) => m[1]),
      ).toEqual(["md", "md", "md", "md"]);
      expect(html).toContain('aria-label="Test label"');
    }
  });
});
