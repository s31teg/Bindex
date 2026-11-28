import { describe, expect, it } from "vitest";
import { type FrameCrop, liveCrop, type Point } from "./geometry";
import {
  captionFor,
  hitAreas,
  MARKER_TTL_MS,
  type Marker,
  markerName,
  placeMarkers,
  type Sighted,
  targetRect,
  updateMarkers,
} from "./markers";

const crop = liveCrop({ width: 1920, height: 1080 }) as FrameCrop;
const view = { width: 576, height: 576 };

/** A frame-space square of `side` decoded pixels, centred at (x, y). */
function frameBox(x: number, y: number, side = 100): Point[] {
  const h = side / 2;
  return [
    { x: x - h, y: y - h },
    { x: x + h, y: y - h },
    { x: x + h, y: y + h },
    { x: x - h, y: y + h },
  ];
}

function sighted(
  key: string,
  role: Sighted["role"] = "outside",
  x = 480,
  y = 480,
): Sighted {
  return {
    key,
    value: `https://bindex.example.com/I/${key}`,
    label: key,
    role,
    frame: frameBox(x, y),
    crop,
  };
}

describe("updateMarkers: when a marker goes", () => {
  it("shows every code of a reading", () => {
    const next = updateMarkers(
      [],
      [sighted("AAAAAA"), sighted("BBBBBB")],
      1000,
    );
    expect(next.map((m) => m.key)).toEqual(["AAAAAA", "BBBBBB"]);
    expect(next.every((m) => m.seenAt === 1000)).toBe(true);
  });

  it("keeps a code the reading missed for half a second, then drops it", () => {
    expect(MARKER_TTL_MS).toBe(500);
    const first = updateMarkers([], [sighted("AAAAAA")], 1000);
    const at499 = updateMarkers(first, [], 1499);
    expect(at499.map((m) => m.key)).toEqual(["AAAAAA"]);
    const at500 = updateMarkers(first, [], 1500);
    expect(at500).toEqual([]);
  });

  it("renews a code that is found again, and moves it to where it was just found", () => {
    const first = updateMarkers(
      [],
      [sighted("AAAAAA", "outside", 100, 100)],
      0,
    );
    const second = updateMarkers(
      first,
      [sighted("AAAAAA", "found", 300, 300)],
      400,
    );
    const third = updateMarkers(second, [], 850);
    expect(third).toHaveLength(1);
    expect(third[0]?.role).toBe("found");
    expect(third[0]?.frame).toEqual(frameBox(300, 300));
    expect(updateMarkers(second, [], 900)).toEqual([]);
  });

  it("ages each code on its own", () => {
    const first = updateMarkers([], [sighted("AAAAAA"), sighted("BBBBBB")], 0);
    const second = updateMarkers(first, [sighted("BBBBBB")], 300);
    const third = updateMarkers(second, [sighted("BBBBBB")], 600);
    expect(third.map((m) => m.key)).toEqual(["BBBBBB"]);
  });

  it("keeps the list order of codes that stay", () => {
    const first = updateMarkers([], [sighted("AAAAAA"), sighted("BBBBBB")], 0);
    const second = updateMarkers(
      first,
      [sighted("BBBBBB"), sighted("AAAAAA"), sighted("CCCCCC")],
      100,
    );
    expect(second.map((m) => m.key)).toEqual(["AAAAAA", "BBBBBB", "CCCCCC"]);
  });
});

describe("targetRect: 44 x 44 px at least", () => {
  it("is 44 x 44 around a code that is small on the screen", () => {
    const outline = [
      { x: 290, y: 290 },
      { x: 300, y: 290 },
      { x: 300, y: 300 },
      { x: 290, y: 300 },
    ];
    expect(targetRect(outline, view)).toEqual({
      left: 273,
      top: 273,
      width: 44,
      height: 44,
    });
  });

  it("is the code's own box when that is larger", () => {
    const outline = [
      { x: 200, y: 200 },
      { x: 300, y: 200 },
      { x: 300, y: 270 },
      { x: 200, y: 270 },
    ];
    expect(targetRect(outline, view)).toEqual({
      left: 200,
      top: 200,
      width: 100,
      height: 70,
    });
  });

  it("is moved inside the view for a code at the edge, so it can be reached whole", () => {
    const outline = [
      { x: -5, y: 560 },
      { x: 5, y: 560 },
      { x: 5, y: 575 },
      { x: -5, y: 575 },
    ];
    const rect = targetRect(outline, view);
    expect(rect.left).toBe(0);
    expect(rect.top).toBe(532);
    expect(rect.width).toBe(44);
    expect(rect.height).toBe(44);
  });
});

describe("hitAreas: overlapping targets", () => {
  const rect = (left: number, top: number, side = 44) => ({
    left,
    top,
    width: side,
    height: side,
  });

  it("leaves a target that overlaps nothing whole", () => {
    expect(
      hitAreas(
        [rect(0, 0), rect(200, 0)],
        [
          { x: 22, y: 22 },
          { x: 222, y: 22 },
        ],
      ),
    ).toEqual([null, null]);
  });

  it("splits the overlap of two targets between the two codes", () => {
    // Codes 30 px apart, a 44 px target each: they overlap by 14 px.
    const centres = [
      { x: 22, y: 22 },
      { x: 52, y: 22 },
    ];
    const [left, right] = hitAreas([rect(0, 0), rect(30, 0)], centres);
    expect(left).toEqual([
      { x: 0, y: 0 },
      { x: 37, y: 0 },
      { x: 37, y: 44 },
      { x: 0, y: 44 },
    ]);
    // The right target is clipped on its left side at x = 37 (7 px into itself).
    expect(right).toEqual([
      { x: 7, y: 0 },
      { x: 44, y: 0 },
      { x: 44, y: 44 },
      { x: 7, y: 44 },
    ]);
  });

  it("gives every point to the code it is nearest to, and each code's own middle to itself", () => {
    const centres = [
      { x: 22, y: 22 },
      { x: 40, y: 30 },
      { x: 30, y: 52 },
    ];
    const rects = centres.map((c) => rect(c.x - 22, c.y - 22));
    const areas = hitAreas(rects, centres);
    const inside = (polygon: Point[], p: Point) => {
      // convex polygon, any winding: all cross products share a sign
      let sign = 0;
      for (let i = 0; i < polygon.length; i++) {
        const a = polygon[i] as Point;
        const b = polygon[(i + 1) % polygon.length] as Point;
        const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
        if (Math.abs(cross) < 1e-9) continue;
        const s = Math.sign(cross);
        if (sign === 0) sign = s;
        if (s !== sign) return false;
      }
      return true;
    };
    centres.forEach((centre, index) => {
      const area = areas[index];
      const origin = rects[index] as ReturnType<typeof rect>;
      expect(area).not.toBeNull();
      expect(
        inside(area as Point[], {
          x: centre.x - origin.left,
          y: centre.y - origin.top,
        }),
      ).toBe(true);
      // And no other code's middle lies inside this one's area.
      centres.forEach((other, otherIndex) => {
        if (otherIndex === index) return;
        expect(
          inside(area as Point[], {
            x: other.x - origin.left,
            y: other.y - origin.top,
          }),
        ).toBe(false);
      });
    });
  });

  it("leaves two codes with the same middle both whole rather than losing one", () => {
    const centre = { x: 22, y: 22 };
    expect(hitAreas([rect(0, 0), rect(0, 0)], [centre, centre])).toEqual([
      null,
      null,
    ]);
  });
});

describe("placeMarkers", () => {
  it("maps each outline from the frame to the view and gives every marker a 44 px target", () => {
    const markers: Marker[] = [
      { ...sighted("AAAAAA", "found", 480, 480), seenAt: 0 },
      { ...sighted("BBBBBB", "outside", 100, 100), seenAt: 0 },
    ];
    const [first, second] = placeMarkers(markers, view);
    // The frame's middle is the middle of the 576 px box; 100 frame px are 60 px (1.125 video px each, 0.5333 on screen).
    expect(first?.outline[0]?.x).toBeCloseTo(288 - 30, 6);
    expect(first?.outline[2]?.y).toBeCloseTo(288 + 30, 6);
    expect(first?.target.width).toBeGreaterThanOrEqual(44);
    expect(second?.target.height).toBeGreaterThanOrEqual(44);
    expect(first?.hit).toBeNull();
    expect(second?.hit).toBeNull();
  });
});

describe("markerName", () => {
  it("is the short code for a Bindex label", () => {
    expect(markerName({ label: "7K2Q9X", value: "https://x/I/7K2Q9X" })).toBe(
      "Bindex label 7K2Q9X",
    );
  });

  it("is the text of any other code, cut when long", () => {
    expect(markerName({ label: null, value: "5901234123457" })).toBe(
      "Barcode 5901234123457",
    );
    expect(
      markerName({ label: null, value: "0123456789012345678901234567890" }),
    ).toBe("Barcode 012345678901234567890123…");
  });
});

describe("captionFor: what the camera sees, in words", () => {
  const m = (role: Marker["role"], label: string | null = "AAAAAA") => ({
    role,
    label,
  });

  it("says nothing is there yet", () => {
    expect(captionFor([])).toBe("Point at a Bindex label");
  });

  it("says the camera is starting, or that a lookup is running, before anything else", () => {
    expect(captionFor([m("found")], { starting: true })).toBe(
      "Starting the camera",
    );
    expect(captionFor([m("found")], { busy: true })).toBe("Looking up");
  });

  it("names the one label found", () => {
    expect(captionFor([m("found", "7K2Q9X")])).toBe("Found label 7K2Q9X.");
    expect(captionFor([m("found", null)])).toBe("Found a barcode.");
  });

  it("says when other codes are outside the square", () => {
    expect(captionFor([m("found", "7K2Q9X"), m("outside", "BBBBBB")])).toBe(
      "Found label 7K2Q9X. Other codes are outside the square.",
    );
  });

  it("says several are in the square, and what to do", () => {
    expect(captionFor([m("square", "AAAAAA"), m("square", "BBBBBB")])).toBe(
      "2 labels in the square. Move closer so that one is in the square, or tap the one you want.",
    );
    expect(captionFor([m("square", null), m("square", "BBBBBB")])).toContain(
      "2 codes in the square",
    );
  });

  it("says a label is outside the square", () => {
    expect(captionFor([m("outside", "7K2Q9X")])).toBe(
      "Label 7K2Q9X is outside the square. Move it into the square, or tap it.",
    );
    expect(captionFor([m("outside", null)])).toBe(
      "A barcode is outside the square. Move it into the square, or tap it.",
    );
    expect(captionFor([m("outside"), m("outside", "BBBBBB")])).toBe(
      "2 labels outside the square. Move one into the square, or tap the one you want.",
    );
  });
});
