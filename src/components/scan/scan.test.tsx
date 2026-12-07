import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { type FrameCrop, liveCrop } from "./geometry";
import { ManualEntry } from "./manual-entry";
import { type Marker, placeMarkers } from "./markers";
import { FocusRing, ScanOverlay } from "./scan-overlay";
import { isSheetResult } from "./scan-sheet";
import { oneView } from "./take-out-fixtures";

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

  it("leads with the typed code when the decoder is down: a photo needs the same decoder, so it comes second", () => {
    const html = renderToStaticMarkup(
      <ManualEntry
        reason="The code reader could not be loaded, so type the code printed on the label, or try again."
        lead="code"
        onRetryCamera={() => {}}
        onSubmitText={() => {}}
        onPhoto={() => {}}
      />,
    );
    expect(html).toContain("Type the code");
    expect(html).not.toContain("Or type the code");
    expect(html).toContain("Try a photo of the label");
    expect(html).not.toContain("Take a photo of the label");
    expect(html.indexOf("Type the code")).toBeLessThan(
      html.indexOf("Try a photo of the label"),
    );
    expect(html.indexOf("Try a photo of the label")).toBeLessThan(
      html.indexOf("Try the camera again"),
    );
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

  it("does not open Look up's sheet for Take out's answer: it has a sheet of its own", () => {
    expect(isSheetResult({ kind: "take-item", view: oneView })).toBe(false);
  });
});

describe("ScanOverlay", () => {
  const crop = liveCrop(
    { width: 1920, height: 1080 },
    { width: 576, height: 576 },
  ) as FrameCrop;
  const marker = (
    key: string,
    role: Marker["role"],
    x: number,
    y: number,
    label: string | null = key,
    current = true,
  ): Marker => ({
    key,
    value: label ? `https://bindex.example.com/I/${label}` : key,
    label,
    role,
    candidate: role !== "outside",
    current,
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
      marker("5012345678955", "outside", 100, 100, null),
    ]);
    expect(html).toContain('aria-label="Bindex label AAAAAA"');
    expect(html).toContain('aria-label="Barcode 5012345678955"');
    expect(html.match(/<button/g)).toHaveLength(2);
    // 60 decoded px are 36 px on this box (0.6 each): the target is raised to 44.
    expect(html).toContain("width:44px;height:44px");
  });

  it("draws the found marker in Index Blue, heavier, with corner brackets and a tint; the others in the frame colour, thinner and dashed outside", () => {
    const html = render([
      marker("AAAAAA", "found", 480, 480),
      marker("BBBBBB", "square", 400, 480),
      marker("CCCCCC", "outside", 100, 100),
    ]);
    expect(html).toContain('stroke-width="4"');
    expect(html).toContain('class="stroke-accent fill-accent/15"');
    expect(html).toContain('stroke-width="3"');
    expect(html).toContain('stroke-width="2"');
    expect(html).toContain('stroke-dasharray="6 4"');
    // Index Blue marks the one marker that will be taken: its outline and its brackets, and nothing else.
    expect(html.match(/stroke-accent/g)).toHaveLength(2);
    expect(html).toContain('data-marker-role="found"');
    expect(html).toContain('data-marker-role="outside"');
  });

  it("gives the found marker a shape the others do not have, so colour is not the only difference", () => {
    const html = render([
      marker("AAAAAA", "found", 480, 480),
      marker("BBBBBB", "square", 400, 480),
      marker("CCCCCC", "outside", 100, 100),
    ]);
    expect(html.match(/data-marker-brackets=/g)).toHaveLength(1);
    expect(html).toContain('data-marker-brackets="AAAAAA"');
    // Only the found marker is tinted.
    expect(html.match(/fill-accent/g)).toHaveLength(1);
  });

  it("draws a marker of an older reading without a button, so it answers no tap", () => {
    const html = render([
      marker("AAAAAA", "square", 400, 480, "AAAAAA", true),
      marker("BBBBBB", "square", 300, 480, "BBBBBB", false),
    ]);
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).toContain('data-marker="AAAAAA"');
    expect(html).not.toContain('data-marker="BBBBBB"');
    // Both are still outlined.
    expect(html).toContain('data-marker-outline="BBBBBB"');
  });

  it("clips the button of a target that overlaps another's, to the part it keeps", () => {
    // Two codes 14 view px apart: 60 decoded px are 36 view px here, and their 44 px targets overlap.
    const html = render([
      marker("AAAAAA", "square", 470, 480),
      marker("BBBBBB", "square", 495, 480),
    ]);
    expect(html.match(/clip-path:path\(/g)).toHaveLength(2);
  });

  it("draws the focus ring of a clipped target in the picture, around the pieces the button keeps (S9d)", () => {
    const placed = placeMarkers(
      [
        marker("AAAAAA", "square", 470, 480),
        marker("BBBBBB", "square", 495, 480),
      ],
      { width: 576, height: 576 },
    );
    const clipped = placed[0];
    expect(clipped?.hit).not.toBeNull();
    const html = renderToStaticMarkup(
      <svg>
        <title>ring</title>
        <FocusRing placed={clipped} />
      </svg>,
    );
    const pieces = clipped?.hit?.length ?? 0;
    expect(pieces).toBeGreaterThan(0);
    expect(html.match(/data-marker-ring="AAAAAA"/g)).toHaveLength(pieces);
    expect(html).toContain("var(--focus)");
    // A whole target needs no ring of this kind: its own outline shows.
    expect(
      renderToStaticMarkup(
        <svg>
          <title>ring</title>
          <FocusRing
            placed={{ ...(clipped as NonNullable<typeof clipped>), hit: null }}
          />
        </svg>,
      ),
    ).not.toContain("data-marker-ring");
  });
});
