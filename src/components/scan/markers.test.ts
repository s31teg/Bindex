import { describe, expect, it } from "vitest";
import {
  centreOf,
  type FrameCrop,
  liveCrop,
  type Point,
  type Rect,
} from "./geometry";
import {
  AWAY_SECONDS,
  bracketPath,
  captionFor,
  clipPathOf,
  hitAreas,
  type Marker,
  markerAt,
  markerName,
  placeMarkers,
  targetRect,
  waitCaption,
} from "./markers";

const view = { width: 576, height: 576 };
const crop = liveCrop({ width: 1920, height: 1080 }, view) as FrameCrop;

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

function marker(
  key: string,
  role: Marker["role"] = "outside",
  x = 480,
  y = 480,
  current = true,
): Marker {
  return {
    key,
    value: `https://bindex.example.com/I/${key}`,
    label: key,
    role,
    candidate: role !== "outside",
    current,
    frame: frameBox(x, y),
    crop,
    seenAt: 0,
  };
}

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

/** True when the point is inside the convex polygon (any winding), edges included. */
function inside(polygon: readonly Point[], p: Point): boolean {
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
}

const inRect = (rect: Rect, p: Point) =>
  p.x >= rect.left &&
  p.x <= rect.left + rect.width &&
  p.y >= rect.top &&
  p.y <= rect.top + rect.height;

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

  it("splits the overlap of two targets between the two codes, and nothing else", () => {
    // Codes 30 px apart, a 44 px target each: they overlap by 14 px (x from 30 to 44).
    const centres = [
      { x: 22, y: 22 },
      { x: 52, y: 22 },
    ];
    const [left, right] = hitAreas([rect(0, 0), rect(30, 0)], centres);
    const covers = (pieces: Point[][] | null | undefined, p: Point) =>
      (pieces ?? []).some((piece) => inside(piece, p));
    // The left target keeps x up to the middle line of the overlap (x = 37) ...
    expect(covers(left, { x: 36, y: 20 })).toBe(true);
    expect(covers(left, { x: 38, y: 20 })).toBe(false);
    // ... and all of what it does not share: the part under 30 is whole.
    expect(covers(left, { x: 1, y: 1 })).toBe(true);
    expect(covers(left, { x: 29, y: 43 })).toBe(true);
    // The right target (relative to its own corner at x = 30) starts at x = 37, which is 7 in.
    expect(covers(right, { x: 8, y: 20 })).toBe(true);
    expect(covers(right, { x: 6, y: 20 })).toBe(false);
    expect(covers(right, { x: 43, y: 43 })).toBe(true);
  });

  it("a code keeps all of its own outline that is not in another target, and the nearer code's button where they overlap", () => {
    // A 200 px code at (100, 100) and a small code just beside its right edge. The old rule cut
    // the big code's target at the line between the two middles (x = 155), taking part of the big
    // code's own top and bottom edges away from it; the overlap is only x from 188 to 200.
    const outlines = [
      { x: 100, y: 100, size: 200 },
      { x: 210, y: 100, size: 20 },
    ];
    const rects = outlines.map((o) =>
      targetRect(
        [
          { x: o.x - o.size / 2, y: o.y - o.size / 2 },
          { x: o.x + o.size / 2, y: o.y - o.size / 2 },
          { x: o.x + o.size / 2, y: o.y + o.size / 2 },
          { x: o.x - o.size / 2, y: o.y + o.size / 2 },
        ],
        { width: 1000, height: 1000 },
      ),
    );
    const centres = outlines.map((o) => ({ x: o.x, y: o.y }));
    const areas = hitAreas(rects, centres);
    const owner = (p: Point) =>
      areas.findIndex((area, index) => {
        const target = rects[index] as Rect;
        const local = { x: p.x - target.left, y: p.y - target.top };
        return area === null
          ? inRect(
              { left: 0, top: 0, width: target.width, height: target.height },
              local,
            )
          : area.some((piece) => inside(piece, local));
      });
    // The big code's top edge between x = 155 and x = 188 is its own.
    expect(owner({ x: 170, y: 1 })).toBe(0);
    expect(owner({ x: 187, y: 199 })).toBe(0);
    // Its middle and its far corners are its own.
    expect(owner({ x: 100, y: 100 })).toBe(0);
    expect(owner({ x: 1, y: 1 })).toBe(0);
    // Inside the overlap (x from 188 to 200, y from 78 to 122) every point is nearer the small
    // code's middle (the line between the middles is x = 155), so it is the small code's.
    expect(owner({ x: 190, y: 100 })).toBe(1);
    expect(owner({ x: 199, y: 100 })).toBe(1);
    // Just above and below the overlap, still on the big code's right edge, the big code's.
    expect(owner({ x: 199, y: 70 })).toBe(0);
    expect(owner({ x: 199, y: 130 })).toBe(0);
    // The small code's middle is its own.
    expect(owner({ x: 210, y: 100 })).toBe(1);
  });

  it("is a partition, and every point goes to the code it is nearest to where targets overlap (random layouts)", () => {
    // A small seeded generator: the same layouts every run.
    let seed = 12345;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    const big = { width: 1000, height: 1000 };
    for (let layout = 0; layout < 60; layout++) {
      const count = 2 + Math.floor(random() * 3);
      const codes = Array.from({ length: count }, () => {
        const size = 12 + random() * 170;
        const x = 200 + random() * 240;
        const y = 200 + random() * 240;
        // A little rotation, as a phone held at an angle sees a label.
        const angle = (random() - 0.5) * 0.6;
        const corners = [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ].map(([cx, cy]) => ({
          x:
            x +
            ((cx as number) * Math.cos(angle) -
              (cy as number) * Math.sin(angle)) *
              (size / 2),
          y:
            y +
            ((cx as number) * Math.sin(angle) +
              (cy as number) * Math.cos(angle)) *
              (size / 2),
        }));
        return { corners, centre: { x, y } };
      });
      const rects = codes.map((code) => targetRect(code.corners, big));
      const centres = codes.map((code) => ({
        x: code.corners.reduce((sum, p) => sum + p.x, 0) / 4,
        y: code.corners.reduce((sum, p) => sum + p.y, 0) / 4,
      }));
      const areas = hitAreas(rects, centres);
      const ownersOf = (p: Point) =>
        rects.flatMap((target, index) => {
          const local = { x: p.x - target.left, y: p.y - target.top };
          const area = areas[index];
          const owns =
            area === null || area === undefined
              ? inRect(
                  {
                    left: 0,
                    top: 0,
                    width: target.width,
                    height: target.height,
                  },
                  local,
                )
              : area.some((piece) => inside(piece, local));
          return owns ? [index] : [];
        });
      const expected = (p: Point) => {
        const containing = rects.flatMap((target, index) =>
          inRect(target, p) ? [index] : [],
        );
        return containing.sort(
          (a, b) =>
            Math.hypot(
              p.x - (centres[a] as Point).x,
              p.y - (centres[a] as Point).y,
            ) -
            Math.hypot(
              p.x - (centres[b] as Point).x,
              p.y - (centres[b] as Point).y,
            ),
        )[0];
      };
      // 1. Every point of every target has exactly one owner: the one it is nearest to among the targets that hold it.
      for (let sample = 0; sample < 400; sample++) {
        const p = { x: 100 + random() * 450, y: 100 + random() * 450 };
        const owners = ownersOf(p);
        const want = expected(p);
        if (want === undefined) {
          expect(owners).toEqual([]);
        } else {
          expect(owners, `layout ${layout}, point ${p.x},${p.y}`).toEqual([
            want,
          ]);
        }
      }
      // 2. Every point of a code's own outline reaches its own button or, inside an overlap, the nearer code's.
      codes.forEach((code, index) => {
        for (let edge = 0; edge < 4; edge++) {
          const a = code.corners[edge] as Point;
          const b = code.corners[(edge + 1) % 4] as Point;
          for (const t of [0.02, 0.2, 0.5, 0.8, 0.98]) {
            const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
            const owners = ownersOf(p);
            expect(owners, `layout ${layout}, outline ${index}`).toEqual([
              expected(p),
            ]);
            const held = rects.flatMap((target, i) =>
              inRect(target, p) ? [i] : [],
            );
            if (held.length === 1) expect(owners).toEqual([index]);
          }
        }
        // A code's own middle is always its own.
        expect(ownersOf(centres[index] as Point)).toEqual([index]);
      });
    }
  });

  it("leaves two codes with the same middle both whole rather than losing one", () => {
    const centre = { x: 22, y: 22 };
    expect(hitAreas([rect(0, 0), rect(0, 0)], [centre, centre])).toEqual([
      null,
      null,
    ]);
  });
});

describe("clipPathOf", () => {
  it("is nothing for a whole target and a path of the pieces otherwise", () => {
    expect(clipPathOf(null)).toBeUndefined();
    expect(
      clipPathOf([
        [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 5 },
        ],
        [
          { x: 20, y: 0 },
          { x: 30, y: 0 },
          { x: 30, y: 5 },
        ],
      ]),
    ).toBe(
      'path("M0.00 0.00L10.00 0.00L10.00 5.00ZM20.00 0.00L30.00 0.00L30.00 5.00Z")',
    );
  });
});

describe("placeMarkers", () => {
  it("maps each outline from the frame to the view and gives every marker a 44 px target", () => {
    const markers: Marker[] = [
      marker("AAAAAA", "found", 480, 480),
      marker("BBBBBB", "outside", 100, 100),
    ];
    const [first, second] = placeMarkers(markers, view);
    // The frame's middle is the middle of the 576 px box; 100 frame px are 60 px (1.125 video px each, 0.5333 on screen).
    expect(first?.outline[0]?.x).toBeCloseTo(288 - 30, 6);
    expect(first?.outline[2]?.y).toBeCloseTo(288 + 30, 6);
    expect(first?.target.width).toBeGreaterThanOrEqual(44);
    expect(second?.target.height).toBeGreaterThanOrEqual(44);
    expect(first?.hit).toBeNull();
    expect(second?.hit).toBeNull();
    expect(first?.tappable).toBe(true);
  });

  it("answers taps only for the codes of the latest reading, and an older marker has no button", () => {
    const fresh = marker("AAAAAA", "found", 480, 480, true);
    const stale = marker("BBBBBB", "square", 100, 100, false);
    const [first, second] = placeMarkers([fresh, stale], view);
    expect(first?.tappable).toBe(true);
    expect(second?.tappable).toBe(false);
    expect(second?.hit).toBeNull();
    // Still outlined: the marker is drawn, it just has no target.
    expect(second?.outline).toHaveLength(4);
  });
});

describe("a stale neighbour keeps its area as a dead zone (T3)", () => {
  // Two small labels side by side, 40 frame px apart (about 21 px on the screen, a 53 px label each): their targets overlap.
  const live = marker("AAAAAA", "square", 400, 480, true);
  const gone = marker("BBBBBB", "square", 440, 480, false);
  const between = (placed: ReturnType<typeof placeMarkers>) => {
    const [a, b] = placed;
    const ca = centreOf(a?.outline ?? []);
    const cb = centreOf(b?.outline ?? []);
    return { ca, cb, mid: { x: (ca.x + cb.x) / 2, y: ca.y } };
  };

  it("takes part in sharing the overlap: the live marker's button gives up the half nearer the stale one", () => {
    const placed = placeMarkers([live, gone], view);
    const [a] = placed;
    expect(a?.tappable).toBe(true);
    // Its button is clipped: it no longer covers the part of its target that belongs to the stale marker.
    expect(a?.hit).not.toBeNull();
    expect(placed[1]?.tappable).toBe(false);
  });

  it("a tap on the live label reaches it, a tap on the stale label reaches nothing", () => {
    const placed = placeMarkers([live, gone], view);
    const { ca, cb } = between(placed);
    expect(markerAt(placed, ca)?.key).toBe("AAAAAA");
    // Aimed at the label the latest reading missed: nothing is taken, and above all not its neighbour.
    expect(markerAt(placed, cb)).toBeNull();
    // Just on the stale label's side of the line between them: still nothing.
    const toward = {
      x: cb.x - (cb.x - ca.x) * 0.2,
      y: cb.y,
    };
    expect(markerAt(placed, toward)).toBeNull();
  });

  it("without the stale marker the live one answers a tap on that spot (the old behaviour is what made it reach the neighbour)", () => {
    const alone = placeMarkers([live], view);
    const both = placeMarkers([live, gone], view);
    const { cb } = between(both);
    expect(markerAt(alone, cb)?.key).toBe("AAAAAA");
    expect(markerAt(both, cb)).toBeNull();
  });

  it("the same holds whichever order the markers come in, and for a marker that is drawn only (an outside one)", () => {
    const outsider = marker("BBBBBB", "outside", 440, 480, false);
    for (const list of [
      [live, outsider],
      [outsider, live],
    ]) {
      const placed = placeMarkers(list, view);
      const centreOfKey = (key: string) =>
        centreOf(
          placed.find((entry) => entry.marker.key === key)?.outline ?? [],
        );
      expect(markerAt(placed, centreOfKey("AAAAAA"))?.key).toBe("AAAAAA");
      expect(markerAt(placed, centreOfKey("BBBBBB"))).toBeNull();
    }
  });

  it("two live labels still share the overlap: each tap on a label's middle reaches that label", () => {
    const other = marker("BBBBBB", "square", 440, 480, true);
    const placed = placeMarkers([live, other], view);
    const { ca, cb } = between(placed);
    expect(markerAt(placed, ca)?.key).toBe("AAAAAA");
    expect(markerAt(placed, cb)?.key).toBe("BBBBBB");
  });
});

describe("bracketPath", () => {
  it("draws four corner brackets just outside the outline's box", () => {
    const outline = [
      { x: 100, y: 100 },
      { x: 200, y: 100 },
      { x: 200, y: 200 },
      { x: 100, y: 200 },
    ];
    const path = bracketPath(outline);
    expect(path.match(/M/g)).toHaveLength(4);
    // 8 px outside the box: left 92, top 92, right 208, bottom 208; arms of 30 px capped to 28.
    expect(path).toContain("M92.0 120.0V92.0H120.0");
    expect(path).toContain("M180.0 92.0H208.0V120.0");
    expect(path).toContain("M208.0 180.0V208.0H180.0");
    expect(path).toContain("M120.0 208.0H92.0V180.0");
  });

  it("keeps the arms short on a small code", () => {
    const small = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 20 },
      { x: 0, y: 20 },
    ];
    expect(bracketPath(small)).toContain("M-8.0 6.0V-8.0H6.0");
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
  const m = (
    role: Marker["role"],
    label: string | null = "AAAAAA",
    candidate = role !== "outside",
  ) => ({ role, label, candidate });

  it("says nothing is there yet", () => {
    expect(captionFor([])).toBe("Point at a Bindex label");
  });

  it("has its own idle caption in Put away, and the other modes keep theirs", () => {
    expect(captionFor([], { mode: "put" })).toBe(
      "Point at a packet's barcode or a Bindex label",
    );
    for (const mode of ["look", "take", "count"] as const) {
      expect(captionFor([], { mode })).toBe("Point at a Bindex label");
    }
  });

  it("replaces the idle caption by the wait's while Put away waits, and a code in view still leads", () => {
    expect(
      captionFor([], {
        mode: "put",
        waiting: { kind: "place", itemName: "Wing nut M6" },
      }),
    ).toBe("Scan the label of the place where Wing nut M6 goes.");
    expect(captionFor([], { mode: "put", waiting: { kind: "label" } })).toBe(
      "Scan the Bindex label of the item, or of the place it lives in.",
    );
    expect(
      captionFor([m("found", "7K2Q9X")], {
        mode: "put",
        waiting: { kind: "label" },
      }),
    ).toBe("Found label 7K2Q9X.");
    expect(waitCaption({ kind: "label" })).toContain("Bindex label");
  });

  it("keeps the wait's sentence while only the packet's barcode is in view, since 'tap it to look again' would send it as the label", () => {
    const place = { kind: "place", itemName: "Wing nut M6" } as const;
    const label = { kind: "label" } as const;
    for (const markers of [
      [{ ...m("found", null), after: "ok" as const }],
      [{ ...m("found", null), held: true }],
      [{ ...m("outside", null), after: "ok" as const }],
      [m("square", null), m("outside", null)],
    ]) {
      for (const waiting of [place, label]) {
        const caption = captionFor(markers, { mode: "put", waiting });
        expect(caption).toBe(waitCaption(waiting));
        expect(caption).not.toContain("tap it");
      }
    }
    // A Bindex label in view still leads, and the other modes and an idle Put away are unchanged.
    expect(
      captionFor(
        [{ ...m("found", null), after: "ok" }, m("square", "7K2Q9X")],
        {
          mode: "put",
          waiting: label,
        },
      ),
    ).not.toBe(waitCaption(label));
    expect(
      captionFor([{ ...m("found", null), after: "ok" }], { mode: "put" }),
    ).toContain("was looked up");
  });

  it("uses the Look up words for a code that was looked up or is held in Put away, because a scan there only looks up", () => {
    expect(
      captionFor([{ ...m("found", "7K2Q9X"), after: "ok" }], { mode: "put" }),
    ).toBe(
      "Label 7K2Q9X was looked up. To look again, tap it after a moment, or take it out of the picture for 4 seconds and bring it back.",
    );
    expect(
      captionFor([{ ...m("found", null), held: true }], { mode: "put" }),
    ).toBe(
      "That barcode counts as already seen, so it is not looked up by itself. To look it up, tap it, or take it out of the picture for 4 seconds and bring it back.",
    );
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

  it("says that a label that counts as already seen is held, and what to do (a tap, or out of the picture and back)", () => {
    const held = (label: string | null, mode?: "take" | "look") =>
      captionFor([{ ...m("found", label), held: true }], mode ? { mode } : {});
    expect(held("7K2Q9X")).toBe(
      "Label 7K2Q9X counts as already seen, so it is not taken by itself. To take it, tap it, or take it out of the picture for 4 seconds and bring it back.",
    );
    expect(held(null)).toBe(
      "That barcode counts as already seen, so it is not taken by itself. To take it, tap it, or take it out of the picture for 4 seconds and bring it back.",
    );
    expect(held("7K2Q9X", "look")).toBe(
      "Label 7K2Q9X counts as already seen, so it is not looked up by itself. To look it up, tap it, or take it out of the picture for 4 seconds and bring it back.",
    );
    // What happened to a taken label is said instead; a label that is not held is only found.
    expect(
      captionFor([{ ...m("found", "7K2Q9X"), held: true, after: "ok" }]),
    ).toContain("One taken from label 7K2Q9X.");
    expect(captionFor([{ ...m("found", "7K2Q9X"), held: false }])).toBe(
      "Found label 7K2Q9X.",
    );
  });

  it("says when other codes are outside the square", () => {
    expect(captionFor([m("found", "7K2Q9X"), m("outside", "BBBBBB")])).toBe(
      "Found label 7K2Q9X. Other codes are outside the square.",
    );
  });

  it("does not say a code beside the found label is outside the square when it is in it", () => {
    // A barcode in the square next to a label: not a candidate, so it is not "outside".
    expect(captionFor([m("found", "7K2Q9X"), m("square", null, false)])).toBe(
      "Found label 7K2Q9X. Tap another code to take that one instead.",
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

  it("counts only what can be taken: a barcode beside two labels is not a third code", () => {
    expect(
      captionFor([
        m("square", "AAAAAA"),
        m("square", "BBBBBB"),
        m("square", null, false),
      ]),
    ).toBe(
      "2 labels in the square. Move closer so that one is in the square, or tap the one you want.",
    );
  });

  it("says 1 label, not 1 labels", () => {
    expect(captionFor([m("square", "AAAAAA")])).toBe(
      "1 label in the square. Hold the phone still, or tap it.",
    );
    expect(captionFor([m("square", null)])).toBe(
      "1 code in the square. Hold the phone still, or tap it.",
    );
  });

  describe("after a take, a label that stays in view is not 'Found' again (T8)", () => {
    const done = (
      after: "ok" | "refused" | "unknown",
      label: string | null = "7K2Q9X",
    ) => ({ ...m("found", label), after });

    it("says that one was taken and how to take another", () => {
      expect(captionFor([done("ok")], { mode: "take" })).toBe(
        "One taken from label 7K2Q9X. To take another, tap it after a moment, or take it out of the picture for 4 seconds and bring it back.",
      );
      expect(captionFor([done("ok", null)], { mode: "take" })).toBe(
        "One taken from that barcode. To take another, tap it after a moment, or take it out of the picture for 4 seconds and bring it back.",
      );
    });

    it("says nothing was taken when the server said no, and that it is not sure when no answer came", () => {
      expect(captionFor([done("refused")], { mode: "take" })).toBe(
        "Nothing was taken from label 7K2Q9X. To try again, tap it after a moment, or take it out of the picture for 4 seconds and bring it back.",
      );
      expect(captionFor([done("unknown")], { mode: "take" })).toBe(
        "Not sure that one was taken from label 7K2Q9X. To try again, tap it after a moment, or take it out of the picture for 4 seconds and bring it back; within two minutes it is not taken twice.",
      );
    });

    it("does not say 'taken' in Look up or Count", () => {
      for (const mode of ["look", "count"] as const) {
        expect(captionFor([done("ok")], { mode })).toBe(
          "Label 7K2Q9X was looked up. To look again, tap it after a moment, or take it out of the picture for 4 seconds and bring it back.",
        );
      }
    });

    it("says it for a label tapped outside the square too, and still says 'Found' for one that was not taken", () => {
      expect(
        captionFor([{ ...m("outside", "7K2Q9X"), after: "ok" }], {
          mode: "take",
        }),
      ).toContain("One taken from label 7K2Q9X.");
      expect(captionFor([m("found", "7K2Q9X")], { mode: "take" })).toBe(
        "Found label 7K2Q9X.",
      );
    });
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

describe("a point inside a code's own outline is its own, whatever size its neighbour is (F4)", () => {
  // In this view a frame pixel is 0.6 screen pixels, so a code of `side` screen pixels is drawn from a frame box of side / 0.6.
  const FRAME_PER_VIEW = 1 / 0.6;
  const viewMarker = (
    key: string,
    x: number,
    y: number,
    side: number,
    current: boolean,
  ): Marker => ({
    ...marker(key, "square", x * FRAME_PER_VIEW, y * FRAME_PER_VIEW, current),
    frame: frameBox(
      x * FRAME_PER_VIEW,
      y * FRAME_PER_VIEW,
      side * FRAME_PER_VIEW,
    ),
  });

  /** Every point strictly inside a square outline of `side` px centred at (x, y), on a 0.5 px grid. */
  function pointsInside(x: number, y: number, side: number): Point[] {
    const out: Point[] = [];
    for (let px = x - side / 2 + 0.25; px < x + side / 2; px += 0.5) {
      for (let py = y - side / 2 + 0.25; py < y + side / 2; py += 0.5) {
        out.push({ x: px, y: py });
      }
    }
    return out;
  }

  const PAIRS = [
    { big: 144, small: 36, gap: 1 },
    { big: 60, small: 20, gap: 2 },
    { big: 80, small: 20, gap: 4 },
    { big: 60, small: 30, gap: 2 },
    { big: 100, small: 12, gap: 0.5 },
  ];

  it.each(
    PAIRS,
  )("a $big px label with a $small px one $gap px away: every point of the large outline reaches the large label's button when it is live", ({
    big,
    small,
    gap,
  }) => {
    const bx = 200;
    const sx = bx + big / 2 + gap + small / 2;
    const placed = placeMarkers(
      [
        viewMarker("AAAAAA", bx, 300, big, true),
        viewMarker("BBBBBB", sx, 300, small, true),
      ],
      view,
    );
    // The small label's target does reach into the large outline: that is the case this is about.
    expect(placed[1]?.target.left).toBeLessThan(bx + big / 2);
    for (const point of pointsInside(bx, 300, big)) {
      expect(markerAt(placed, point)?.key).toBe("AAAAAA");
    }
    // And the small one keeps its own outline.
    for (const point of pointsInside(sx, 300, small)) {
      expect(markerAt(placed, point)?.key).toBe("BBBBBB");
    }
  });

  it.each(
    PAIRS,
  )("a $big px label with a $small px one $gap px away: a point inside the stale large outline reaches nothing, never the small neighbour", ({
    big,
    small,
    gap,
  }) => {
    const bx = 200;
    const sx = bx + big / 2 + gap + small / 2;
    const placed = placeMarkers(
      [
        viewMarker("AAAAAA", bx, 300, big, false),
        viewMarker("BBBBBB", sx, 300, small, true),
      ],
      view,
    );
    for (const point of pointsInside(bx, 300, big)) {
      expect(markerAt(placed, point)).toBeNull();
    }
    for (const point of pointsInside(sx, 300, small)) {
      expect(markerAt(placed, point)?.key).toBe("BBBBBB");
    }
  });

  it("the small label may be on either side, above or below, and in either order", () => {
    for (const [dx, dy] of [
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const big = 90;
      const small = 20;
      const sx = 200 + dx * (big / 2 + 2 + small / 2);
      const sy = 300 + dy * (big / 2 + 2 + small / 2);
      const a = viewMarker("AAAAAA", 200, 300, big, true);
      const b = viewMarker("BBBBBB", sx, sy, small, true);
      for (const list of [
        [a, b],
        [b, a],
      ]) {
        const placed = placeMarkers(list, view);
        for (const point of pointsInside(200, 300, big)) {
          expect(markerAt(placed, point)?.key).toBe("AAAAAA");
        }
      }
    }
  });

  it("outside both outlines, the overlap of the targets is still shared by which code is nearer", () => {
    const big = 60;
    const small = 20;
    const sx = 200 + big / 2 + 2 + small / 2;
    const placed = placeMarkers(
      [
        viewMarker("AAAAAA", 200, 300, big, true),
        viewMarker("BBBBBB", sx, 300, small, true),
      ],
      view,
    );
    // 5 px above the small outline is inside its 44 px target and outside both outlines.
    const above = { x: sx, y: 300 - small / 2 - 5 };
    expect(markerAt(placed, above)?.key).toBe("BBBBBB");
  });

  it("two outlines that overlap are shared by which centre is nearer, not left to the first in the list", () => {
    const placed = placeMarkers(
      [
        viewMarker("AAAAAA", 200, 300, 60, true),
        viewMarker("BBBBBB", 215, 300, 20, true),
      ],
      view,
    );
    expect(markerAt(placed, { x: 200, y: 300 })?.key).toBe("AAAAAA");
    expect(markerAt(placed, { x: 215, y: 300 })?.key).toBe("BBBBBB");
  });
});

describe("the words say what works (F8)", () => {
  it("name the picture, not the square: a label that stays on the screen is the same sighting", () => {
    const sentence = captionFor(
      [{ role: "found", label: "7K2Q9X", candidate: true, after: "ok" }],
      { mode: "take" },
    );
    expect(sentence).toContain("tap it after a moment");
    expect(sentence).toContain("out of the picture for 4 seconds");
    expect(sentence).not.toContain("move it away");
    expect(AWAY_SECONDS).toBe(4);
  });
});
