import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { type FrameCrop, liveCrop } from "./geometry";
import { ManualEntry } from "./manual-entry";
import type { Marker } from "./markers";
import { ScanOverlay } from "./scan-overlay";
import { isSheetResult } from "./scan-sheet";

describe("ManualEntry", () => {
  it("offers a photo of the label and a field for the code", () => {
    const html = renderToStaticMarkup(
      <ManualEntry
        reason="The camera only works on a secure (https) address, and this one is not."
        onSubmitText={() => {}}
        onPhoto={() => {}}
      />,
    );
    expect(html).toContain("The camera only works on a secure (https) address");
    expect(html).toContain("Take a photo of the label");
    expect(html).toContain('type="file"');
    expect(html).toContain('accept="image/*"');
    expect(html).toContain('capture="environment"');
    expect(html).toContain("Or type the code");
    expect(html).toContain("Find");
    expect(html).not.toContain("Try the camera again");
  });

  it("offers a retry only when given one, and shows a problem with the last try", () => {
    const html = renderToStaticMarkup(
      <ManualEntry
        onRetryCamera={() => {}}
        onSubmitText={() => {}}
        onPhoto={() => {}}
        message="No label found in that photo."
      />,
    );
    expect(html).toContain("Try the camera again");
    expect(html).toContain('role="alert"');
    expect(html).toContain("No label found in that photo.");
  });
});

describe("isSheetResult", () => {
  it("opens the sheet for items, matches, unknown labels and Count with no check, never for navigation", () => {
    expect(isSheetResult({ kind: "unknown-label", code: "ABC123" })).toBe(true);
    expect(isSheetResult({ kind: "no-check", subject: "x", start: null })).toBe(
      true,
    );
    expect(
      isSheetResult({
        kind: "place",
        place: {
          id: "1",
          name: "Box",
          path: "Box",
          code: null,
          href: "/places/1",
        },
      }),
    ).toBe(false);
    expect(
      isSheetResult({ kind: "count-line", href: "/check/1", label: "x" }),
    ).toBe(false);
  });
});

describe("ScanOverlay", () => {
  const crop = liveCrop({ width: 1920, height: 1080 }) as FrameCrop;
  const marker = (
    key: string,
    role: Marker["role"],
    x: number,
    y: number,
    label: string | null = key,
  ): Marker => ({
    key,
    value: label ? `https://bindex.example.com/I/${label}` : key,
    label,
    role,
    crop,
    seenAt: 0,
    frame: [
      { x: x - 30, y: y - 30 },
      { x: x + 30, y: y - 30 },
      { x: x + 30, y: y + 30 },
      { x: x - 30, y: y + 30 },
    ],
  });
  const render = (markers: Marker[]) =>
    renderToStaticMarkup(
      <ScanOverlay
        markers={markers}
        view={{ width: 576, height: 576 }}
        onPick={() => {}}
      />,
    );

  it("draws the square of corner brackets as measured, 200 px in the middle", () => {
    const html = render([]);
    expect(html).toContain("data-scan-square");
    expect(html).toContain("left:188px;top:188px;width:200px;height:200px");
    expect(html.match(/border-scanner-frame/g)).toHaveLength(4);
  });

  it("draws nothing until the box has a size", () => {
    expect(
      renderToStaticMarkup(
        <ScanOverlay
          markers={[]}
          view={{ width: 0, height: 0 }}
          onPick={() => {}}
        />,
      ),
    ).toBe("");
  });

  it("gives each marker a button named for its code, with a 44 px target", () => {
    const html = render([
      marker("AAAAAA", "found", 480, 480),
      marker("5901234123457", "outside", 100, 100, null),
    ]);
    expect(html).toContain('aria-label="Bindex label AAAAAA"');
    expect(html).toContain('aria-label="Barcode 5901234123457"');
    expect(html.match(/<button/g)).toHaveLength(2);
    // 60 decoded px are 36 px on this box (0.6 each): the target is raised to 44.
    expect(html).toContain("width:44px;height:44px");
  });

  it("draws the found marker in Index Blue and heavier, and the others in the frame colour, thinner and dashed outside", () => {
    const html = render([
      marker("AAAAAA", "found", 480, 480),
      marker("BBBBBB", "square", 400, 480),
      marker("CCCCCC", "outside", 100, 100),
    ]);
    expect(html).toContain('stroke-width="4"');
    expect(html).toContain('class="stroke-accent"');
    expect(html).toContain('stroke-width="3"');
    expect(html).toContain('stroke-width="2"');
    expect(html).toContain('stroke-dasharray="6 4"');
    // Index Blue is used once: for the one marker that will be taken.
    expect(html.match(/stroke-accent/g)).toHaveLength(1);
    expect(html).toContain('data-marker-role="found"');
    expect(html).toContain('data-marker-role="outside"');
  });
});
