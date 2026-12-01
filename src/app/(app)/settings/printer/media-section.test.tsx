import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PrinterView } from "@/components/printing/types";
import type { LabelSize } from "@/lib/labels/sizes";
import {
  APPLY_LARGE_ROLL_WARNING,
  adoptSavedRoll,
  MediaSection,
} from "./media-section";

vi.mock("./actions", () => ({
  applyMediaAction: async () => ({ ok: false }),
  saveMediaAction: async () => ({ ok: false }),
  setRollAction: async () => ({ ok: false }),
}));

const printer = {
  id: "p1",
  name: "Workshop Zebra",
  host: "192.0.2.10",
  port: 9100,
  dpmm: 8,
  labelWidthMm: 35,
  labelHeightMm: 15,
  mediaTracking: "gap",
  darkness: null,
  speed: null,
  info: null,
} as unknown as PrinterView;

const render = (props: { largeLabels?: boolean; roll?: LabelSize } = {}) =>
  renderToStaticMarkup(<MediaSection printer={printer} {...props} />);

const POINTER =
  "Bindex prints only 35 × 15 mm labels. The switch for 50 × 40 mm labels is in Label settings, under Label sizes.";
const WARNING =
  "The 50 × 40 mm roll is in. Apply to printer sends the 35 × 15 mm roll's size: untick “Save in the printer”, or apply it with the small roll in.";

describe("the Media card with the second size off", () => {
  const html = render();

  it("begins with the pointer and the 44 px link to Label settings", () => {
    expect(html).toContain(
      `<p class="type-small m-0 text-muted">${POINTER}</p>`,
    );
    const link = /<a [^>]*href="\/settings\/labels"[^>]*>([^<]*)<\/a>/.exec(
      html,
    );
    expect(link?.[1]).toBe("Turn on 50 × 40 mm labels");
    expect(link?.[0]).toContain("min-h-11");
    expect(html.indexOf(POINTER)).toBeLessThan(html.indexOf("Width (mm)"));
  });

  it("has no roll control and no warning", () => {
    expect(html).not.toContain("Roll in this printer");
    expect(html).not.toContain("roll is in");
    expect(html).not.toContain(">50 × 40 mm</button>");
  });

  it("is the same whatever the roll prop says", () => {
    expect(render({ largeLabels: false, roll: "50x40" })).toBe(html);
  });
});

describe("the Media card with the second size on", () => {
  it("shows the roll control and no pointer or warning for the 35 x 15 mm roll", () => {
    const html = render({ largeLabels: true, roll: "35x15" });
    expect(html).toContain("Roll in this printer");
    expect(html).not.toContain(POINTER);
    expect(html).not.toContain("Turn on 50 × 40 mm labels");
    expect(html).not.toContain("Apply to printer sends");
  });

  it("marks the 50 x 40 mm segment pressed for that roll", () => {
    const html = render({ largeLabels: true, roll: "50x40" });
    const segment = (label: string) =>
      [...html.matchAll(/<button\b[^>]*>(?:(?!<\/button>)[\s\S])*<\/button>/g)]
        .map((m) => m[0])
        .find((button) => button.includes(`>${label}</`));
    expect(segment("50 × 40 mm")).toContain('aria-pressed="true"');
    expect(segment("35 × 15 mm")).toContain('aria-pressed="false"');
  });

  it("warns, with the icon and in words, above the Apply button while the 50 x 40 mm roll is in", () => {
    expect(APPLY_LARGE_ROLL_WARNING).toBe(WARNING);
    const html = render({ largeLabels: true, roll: "50x40" });
    expect(html).toContain(WARNING.replace(/'/g, "&#x27;"));
    const at = html.indexOf("Apply to printer sends");
    expect(at).toBeGreaterThan(-1);
    // The warning paragraph carries the alert-triangle icon.
    const paragraph = html.slice(
      html.lastIndexOf("<p ", at),
      html.indexOf("</p>", at),
    );
    expect(paragraph).toContain("lucide-triangle-alert");
    // Above the buttons, which stay.
    expect(at).toBeLessThan(html.indexOf(">Apply to printer</button>"));
    expect(html).toContain(">Apply to printer</button>");
    expect(html).toContain(">Save</button>");
  });
});

describe("adoptSavedRoll", () => {
  it("takes a roll saved elsewhere unless this card is saving one", () => {
    expect(adoptSavedRoll("50x40", "35x15", false)).toBe(true);
    expect(adoptSavedRoll("35x15", "50x40", false)).toBe(true);
    expect(adoptSavedRoll("50x40", "35x15", true)).toBe(false);
    expect(adoptSavedRoll("35x15", "35x15", false)).toBe(false);
    expect(adoptSavedRoll("50x40", "50x40", true)).toBe(false);
  });
});
