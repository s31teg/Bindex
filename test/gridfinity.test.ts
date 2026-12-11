import { describe, expect, it } from "vitest";
import {
  buildAssembled,
  buildDivider,
  buildMesh,
  buildPlate,
} from "../site/gridfinity/geometry.js";
import {
  type BinValues,
  checkValues,
  defaultValues,
  deriveValues,
  dimensionsText,
  fileStem,
  millimetresText,
  PARAMETERS,
  readAddress,
  writeAddress,
} from "../site/gridfinity/params.js";
import { measureMesh } from "../site/insert/geometry.js";
import { STL_TRIANGLE_BYTES, writeStl } from "../site/insert/stl.js";
import { writeThreeMf } from "../site/insert/threemf.js";
import { checkMesh, findCrossings, isClean } from "./helpers/mesh-check";

/**
 * The margin these tests' numbers are written for. The default (1.2 mm, so
 * that a 35 mm label fits the edge of a bin one unit wide) is tested by name,
 * and the sweep over many sizes uses it.
 */
const MARGIN = { label_margin: 1 };

function mustCheck(values: Record<string, unknown>): BinValues {
  const result = checkValues({ ...defaultValues(), ...MARGIN, ...values });
  if (!result.ok) {
    throw new Error(result.problems.map((p) => p.message).join(" "));
  }
  return result.values;
}

function problems(values: Record<string, unknown>) {
  const result = checkValues({ ...defaultValues(), ...MARGIN, ...values });
  return result.ok ? [] : result.problems;
}

const EDGES = ["front", "back", "left", "right"] as const;
const STYLES = ["slope", "overhang", "scoop"] as const;

describe("the Gridfinity bin's values", () => {
  it("accepts the defaults: 2 x 1 x 6 units, a lip, the label on the front over a slope, in a pocket", () => {
    const checked = checkValues({});
    if (!checked.ok) throw new Error("the defaults are refused");
    const v = checked.values;
    expect(v).toEqual({
      grid_x: 2,
      grid_y: 1,
      height_u: 6,
      lip: "yes",
      wall: 0.95,
      label_edge: "front",
      shelf_width: "full",
      label_align: "middle",
      label_style: "slope",
      scoop_r: 8,
      label_w: 35,
      label_d: 15,
      label_margin: 1.2,
      shelf_thick: 1.2,
      label_pocket: "yes",
      pocket_clear: 0.3,
      pocket_depth: 0.4,
      pocket_r: 1,
      grooves: "no",
      divider_thick: 1.2,
      groove_fit: 0.2,
    });
    expect(dimensionsText(v)).toBe("2 x 1 x 6 units");
    expect(millimetresText(v)).toBe("83.5 x 41.5 x 46.4 mm");
    expect(fileStem(v)).toBe(
      "bindex-gridfinity-bin-2x1x6-label-front-slope-pocket",
    );
    expect(
      fileStem(mustCheck({ label_pocket: "no", label_style: "scoop" })),
    ).toBe("bindex-gridfinity-bin-2x1x6-label-front-scoop");
  });

  it("works out the outside from the grid: 42 mm units less 0.5 mm, 7 mm height units, 4.4 mm of lip", () => {
    const d = deriveValues(mustCheck({ grid_x: 3, grid_y: 2, height_u: 4 }));
    expect(d.out_w).toBeCloseTo(125.5, 9);
    expect(d.out_d).toBeCloseTo(83.5, 9);
    expect(d.out_h).toBeCloseTo(32.4, 9);
    const plain = deriveValues(mustCheck({ height_u: 4, lip: "no" }));
    expect(plain.out_h).toBe(28);
  });

  it("makes the shelf as deep as the label, its margins and the part the lip covers", () => {
    const withLip = deriveValues(mustCheck({}));
    expect(withLip.under_lip).toBeCloseTo(1.65, 9);
    expect(withLip.shelf_d).toBeCloseTo(1.65 + 15 + 2, 9);
    expect(withLip.shelf_z).toBeCloseTo(42 - 1.65, 9);
    const noLip = deriveValues(mustCheck({ lip: "no" }));
    expect(noLip.shelf_d).toBe(17);
    expect(noLip.shelf_z).toBe(42);
  });

  it("reads typed text, a decimal comma included, and refuses what is not a number, not whole or out of range", () => {
    expect(mustCheck({ wall: "1,2", grid_x: " 3 " })).toMatchObject({
      wall: 1.2,
      grid_x: 3,
    });
    expect(problems({ grid_x: "two" })[0]).toMatchObject({
      field: "grid_x",
      message: "Units wide must be a number.",
    });
    expect(problems({ grid_x: 1.5 })[0].message).toBe(
      "Units wide must be a whole number.",
    );
    expect(problems({ grid_y: 9 })[0].message).toBe(
      "Units deep must be from 1 to 8.",
    );
    expect(problems({ wall: 3 })[0].message).toBe(
      "Wall thickness must be from 0.8 to 2 mm.",
    );
    expect(problems({ label_edge: "top" })[0].message).toBe(
      "Label edge must be one of: Front, Back, Left, Right.",
    );
    expect(problems({ nonsense: 1 })[0].message).toBe(
      '"nonsense" is not one of the bin\'s values.',
    );
  });

  it("refuses a label wider than its edge, and says which way to go", () => {
    // One unit: 41.5 outside, 39.6 inside, less 2 and the two margins.
    expect(problems({ grid_x: 1, label_w: 35.6 })).toEqual([]);
    const [problem] = problems({ grid_x: 1, label_w: 36 });
    expect(problem.field).toBe("label_w");
    expect(problem.message).toBe(
      'The label is 36 mm wide, but the front edge has room for 35.6 mm. Make "Units wide" larger, or the label or its margin smaller.',
    );
    // On a side edge the length is the bin's depth.
    expect(
      problems({ grid_x: 3, grid_y: 1, label_edge: "left" })[0]?.message,
    ).toBeUndefined();
    expect(
      problems({ grid_x: 3, grid_y: 1, label_edge: "left", label_w: 40 })[0]
        .message,
    ).toContain('Make "Units deep" larger');
  });

  it("refuses a shelf that would leave less than 10 mm of the bin open", () => {
    // 39.6 inside, less 10 open, 1.65 under the lip and two margins: 25.95.
    expect(problems({ label_d: 25.9 })).toEqual([]);
    const [problem] = problems({ label_d: 26 });
    expect(problem.field).toBe("label_d");
    expect(problem.message).toBe(
      'The shelf would leave less than 10 mm of the bin open. The label can be 25.95 mm deep here. Make "Units deep" larger, or the label or its margin smaller.',
    );
  });

  it("refuses an overhang with less than 5 mm under it, and lets the slope through", () => {
    // Two units high with a lip: the shelf is at 12.35, its underside at 11.15, the floor at 7.
    expect(problems({ height_u: 2, label_style: "slope" })).toEqual([]);
    expect(problems({ height_u: 2, label_style: "overhang" })[0]).toMatchObject(
      {
        field: "height_u",
        message:
          'An overhanging shelf needs 5 mm of room under it, and this bin leaves 4.15 mm. Make "Units high" larger, the shelf thinner, or choose the slope.',
      },
    );
    expect(
      problems({ height_u: 2, label_style: "overhang", lip: "no" }),
    ).toEqual([]);
    expect(problems({ height_u: 2, shelf_thick: 5 })[0].message).toBe(
      'The shelf would reach the bin\'s floor. Make "Units high" larger or the shelf thinner.',
    );
  });

  it("keeps in the address only what differs from the defaults, and reads it back", () => {
    const typed = Object.fromEntries(
      PARAMETERS.map((p) => [p.name, String(p.default)]),
    );
    expect(writeAddress(typed)).toBe("");
    const changed = {
      ...typed,
      grid_x: "3",
      label_edge: "left",
      label_style: "overhang",
      wall: "1,2",
    };
    const query = writeAddress(changed);
    expect(query).toBe(
      "?grid_x=3&wall=1%2C2&label_edge=left&label_style=overhang",
    );
    expect(readAddress(query)).toEqual({
      grid_x: "3",
      wall: "1,2",
      label_edge: "left",
      label_style: "overhang",
    });
    expect(readAddress("?other=1&grid_y=")).toEqual({ grid_y: "" });
  });
});

describe("the Gridfinity bin's mesh", () => {
  it("is one closed, clean solid of the stated outside size at the defaults", () => {
    const v = mustCheck({});
    const mesh = buildMesh(v);
    expect(isClean(checkMesh(mesh))).toBe(true);
    const m = measureMesh(mesh);
    expect(m.bbox.min[0]).toBeCloseTo(-41.75, 9);
    expect(m.bbox.max[0]).toBeCloseTo(41.75, 9);
    expect(m.bbox.min[1]).toBeCloseTo(-20.75, 9);
    expect(m.bbox.max[1]).toBeCloseTo(20.75, 9);
    expect(m.bbox.min[2]).toBe(0);
    expect(m.bbox.max[2]).toBeCloseTo(46.4, 9);
    expect(findCrossings(mesh).count).toBe(0);
  });

  it("puts the label's shelf on the chosen edge: the bin's weight moves towards it", () => {
    const centre = (edge: (typeof EDGES)[number]) =>
      measureMesh(
        buildMesh(mustCheck({ grid_x: 2, grid_y: 2, label_edge: edge })),
      ).centreOfMass;
    expect(centre("front")[1]).toBeLessThan(-1);
    expect(Math.abs(centre("front")[0])).toBeLessThan(1e-6);
    expect(centre("back")[1]).toBeGreaterThan(1);
    expect(centre("left")[0]).toBeLessThan(-1);
    expect(Math.abs(centre("left")[1])).toBeLessThan(1e-6);
    expect(centre("right")[0]).toBeGreaterThan(1);
    // The four are one shape turned: the same volume.
    const volumes = EDGES.map(
      (edge) =>
        measureMesh(
          buildMesh(mustCheck({ grid_x: 2, grid_y: 2, label_edge: edge })),
        ).volume,
    );
    for (const volume of volumes) expect(volume).toBeCloseTo(volumes[0], 6);
  });

  it("has a flat shelf at the stated height in both styles, and the slope holds more plastic than the overhang", () => {
    const flatAt = (values: Record<string, unknown>) => {
      const v = mustCheck(values);
      const d = deriveValues(v);
      const mesh = buildMesh(v);
      // The shelf's free edge, on the middle line of the bin.
      const edgeY = -d.out_d / 2 + v.wall + d.shelf_d;
      let found = false;
      for (let i = 0; i < mesh.vertexCount; i++) {
        const y = mesh.positions[3 * i + 1];
        const z = mesh.positions[3 * i + 2];
        if (Math.abs(y - edgeY) < 1e-6 && Math.abs(z - d.shelf_z) < 1e-6) {
          found = true;
        }
      }
      return { found, volume: measureMesh(mesh).volume };
    };
    const slope = flatAt({ label_style: "slope" });
    const overhang = flatAt({ label_style: "overhang" });
    expect(slope.found).toBe(true);
    expect(overhang.found).toBe(true);
    expect(slope.volume).toBeGreaterThan(overhang.volume + 5000);
    // The overhang is the wall and a plate: the plate's volume, near enough.
    const d = deriveValues(mustCheck({}));
    const plate = d.edge_in * d.shelf_d * 1.2;
    const bare = measureMesh(
      buildMesh(
        mustCheck({ label_style: "overhang", label_d: 5, label_pocket: "no" }),
      ),
    ).volume;
    const deeper = measureMesh(
      buildMesh(
        mustCheck({ label_style: "overhang", label_d: 15, label_pocket: "no" }),
      ),
    ).volume;
    expect(deeper - bare).toBeGreaterThan(0.9 * (plate * (10 / d.shelf_d)));
    expect(deeper - bare).toBeLessThan(1.1 * (plate * (10 / d.shelf_d)));
  });

  it("in a low bin the slope ends on the floor and the bin is still a clean solid", () => {
    const mesh = buildMesh(mustCheck({ height_u: 3 }));
    expect(isClean(checkMesh(mesh))).toBe(true);
    expect(findCrossings(mesh).count).toBe(0);
  });

  /**
   * Every edge, style and lip over many sizes, each with every one of
   * `extras`: what is not a clean solid of the right size, or has a face
   * through another, is a failure.
   */
  function sweep(extras: Record<string, unknown>[]) {
    const failures: string[] = [];
    let made = 0;
    let searched = 0;
    const sizes = [
      [1, 1, 2],
      [1, 1, 6],
      [1, 2, 3],
      [2, 1, 4],
      [2, 2, 5],
      [3, 1, 6],
      [3, 2, 8],
      [1, 4, 7],
      [4, 3, 12],
      [8, 8, 20],
    ];
    for (const [grid_x, grid_y, height_u] of sizes) {
      for (const label_edge of EDGES) {
        for (const label_style of STYLES) {
          for (const lip of ["yes", "no"]) {
            for (const extra of extras) {
              const values = {
                grid_x,
                grid_y,
                height_u,
                label_edge,
                label_style,
                lip,
                ...extra,
              };
              const result = checkValues({ ...defaultValues(), ...values });
              if (!result.ok) continue;
              made++;
              const mesh = buildMesh(result.values);
              const name = JSON.stringify(values);
              const report = checkMesh(mesh);
              if (!isClean(report)) {
                failures.push(`${name}: ${JSON.stringify(report)}`);
                continue;
              }
              const d = deriveValues(result.values);
              const { bbox } = measureMesh(mesh);
              const size = [
                bbox.max[0] - bbox.min[0],
                bbox.max[1] - bbox.min[1],
                bbox.max[2] - bbox.min[2],
              ];
              if (
                Math.abs(size[0] - d.out_w) > 1e-9 ||
                Math.abs(size[1] - d.out_d) > 1e-9 ||
                Math.abs(size[2] - d.out_h) > 1e-9
              ) {
                failures.push(`${name}: size ${size.join(" x ")}`);
              }
              if (grid_x * grid_y <= 6) {
                searched++;
                const crossings = findCrossings(mesh);
                if (crossings.count > 0) {
                  failures.push(
                    `${name}: ${crossings.count} crossing pairs, for example ${crossings.examples[0]}`,
                  );
                }
              }
            }
          }
        }
      }
    }
    return { failures, made, searched };
  }

  // Two tests, so that neither runs for minutes on a slow machine.
  it("is a clean solid of the right size for every edge, style and lip over many sizes, with no face through another", () => {
    const { failures, made, searched } = sweep([
      {},
      { label_pocket: "no", shelf_width: "label" },
      {
        pocket_r: 0,
        scoop_r: 0,
        shelf_width: "label",
        label_align: "left",
        label_w: 20,
      },
      {
        shelf_width: "label",
        label_align: "right",
        label_w: 12,
        label_pocket: "no",
      },
      { label_align: "left", label_w: 20, label_margin: 2 },
      {
        wall: 0.8,
        shelf_thick: 0.6,
        label_margin: 0,
        label_pocket: "no",
      },
      {
        wall: 2,
        shelf_thick: 3,
        label_d: 8,
        label_w: 20,
        label_margin: 2,
        scoop_r: 3,
        pocket_r: 3,
        pocket_depth: 1.5,
        shelf_width: "label",
        label_align: "right",
      },
    ]);
    expect(failures).toEqual([]);
    expect(made).toBeGreaterThanOrEqual(1400);
    expect(searched).toBeGreaterThanOrEqual(1000);
  }, 240_000);

  it("is as clean with grooves on its grid lines, over the same sizes", () => {
    const { failures, made, searched } = sweep([
      { grooves: "yes" },
      {
        grooves: "yes",
        shelf_width: "label",
        label_w: 12,
        label_pocket: "no",
      },
      {
        grooves: "yes",
        shelf_width: "label",
        label_align: "left",
        label_w: 20,
        divider_thick: 3,
        groove_fit: 1,
      },
      {
        grooves: "yes",
        shelf_width: "label",
        label_align: "right",
        label_w: 20,
        wall: 2,
        label_d: 8,
        scoop_r: 3,
        groove_fit: 0,
      },
    ]);
    expect(failures).toEqual([]);
    expect(made).toBeGreaterThanOrEqual(800);
    expect(searched).toBeGreaterThanOrEqual(600);
  }, 240_000);

  it("has feet of the Gridfinity section under every unit: 35.6 mm at the bottom, 37.2 mm above the first chamfer", () => {
    const mesh = buildMesh(mustCheck({ grid_x: 2, grid_y: 1 }));
    const xsAt = (z: number) => {
      const xs: number[] = [];
      for (let i = 0; i < mesh.vertexCount; i++) {
        if (Math.abs(mesh.positions[3 * i + 2] - z) < 1e-9) {
          xs.push(mesh.positions[3 * i]);
        }
      }
      return xs;
    };
    // Two feet, centred at -21 and +21.
    const bottom = xsAt(0);
    expect(Math.min(...bottom)).toBeCloseTo(-21 - 17.8, 9);
    expect(Math.max(...bottom)).toBeCloseTo(21 + 17.8, 9);
    expect(bottom.filter((x) => Math.abs(x) < 3).length).toBe(0);
    const step = xsAt(0.8);
    expect(Math.min(...step)).toBeCloseTo(-21 - 18.6, 9);
    expect(xsAt(2.6).length).toBe(step.length);
  });

  it("writes as STL and as 3MF", () => {
    const v = mustCheck({});
    const mesh = buildMesh(v);
    const stl = writeStl(mesh, dimensionsText(v));
    expect(stl.length).toBe(84 + STL_TRIANGLE_BYTES * mesh.triangleCount);
    const threeMf = writeThreeMf(mesh, dimensionsText(v));
    expect(new TextDecoder().decode(threeMf.slice(0, 2))).toBe("PK");
  });
});

describe("the scoop under the label", () => {
  it("is refused when its curve is taller than the block, or leaves less than 10 mm of floor", () => {
    // Defaults: the shelf at 40.35, the floor at 7, 39.6 inside, an 18.65 shelf.
    expect(problems({ label_style: "scoop" })).toEqual([]);
    expect(problems({ label_style: "scoop", scoop_r: 10.95 })).toEqual([]);
    expect(problems({ label_style: "scoop", scoop_r: 11 })[0]).toMatchObject({
      field: "scoop_r",
      message:
        'The scoop would leave less than 10 mm of the floor open. Its radius can be 10.95 mm here. Make "Units deep" larger, or the radius or the label smaller.',
    });
    expect(
      problems({ label_style: "scoop", grid_y: 3, height_u: 2, scoop_r: 5 })[0],
    ).toMatchObject({
      field: "scoop_r",
      message:
        'The scoop\'s curve is taller than the block under the shelf. It can be 4.35 mm here. Make "Units high" larger or the radius smaller.',
    });
    // The radius is not looked at for the other two.
    expect(problems({ label_style: "slope", scoop_r: 90 })).toEqual([]);
  });

  it("drops straight from the shelf's edge and meets the floor one radius further in", () => {
    const v = mustCheck({ label_style: "scoop", grid_y: 2, scoop_r: 12 });
    const d = deriveValues(v);
    const mesh = buildMesh(v);
    expect(isClean(checkMesh(mesh))).toBe(true);
    expect(findCrossings(mesh).count).toBe(0);
    const edgeY = -d.out_d / 2 + v.wall + d.shelf_d;
    const onMiddle: [number, number][] = [];
    for (let i = 0; i < mesh.vertexCount; i++) {
      onMiddle.push([mesh.positions[3 * i + 1], mesh.positions[3 * i + 2]]);
    }
    const has = (y: number, z: number) =>
      onMiddle.some(
        ([py, pz]) => Math.abs(py - y) < 1e-6 && Math.abs(pz - z) < 1e-6,
      );
    // The top of the curve is straight under the shelf's edge; its foot is on the floor.
    expect(has(edgeY, d.shelf_z)).toBe(true);
    expect(has(edgeY, 7 + 12)).toBe(true);
    expect(has(edgeY + 12, 7)).toBe(true);
    // Half way round the quarter circle.
    const k = 12 * (1 - Math.SQRT1_2);
    expect(has(edgeY + k, 7 + k)).toBe(true);
    // A solid block: more plastic than the slope, which is more than the overhang.
    const volume = (label_style: string) =>
      measureMesh(buildMesh(mustCheck({ label_style, grid_y: 2, scoop_r: 12 })))
        .volume;
    expect(volume("scoop")).toBeGreaterThan(volume("slope"));
    expect(volume("slope")).toBeGreaterThan(volume("overhang"));
  });

  it("with no radius is a plain block down to the floor", () => {
    const mesh = buildMesh(mustCheck({ label_style: "scoop", scoop_r: 0 }));
    expect(isClean(checkMesh(mesh))).toBe(true);
  });
});

describe("the label's pocket", () => {
  it("takes out the label's size plus the gap, to the pocket's depth, whatever is under the shelf", () => {
    for (const label_style of STYLES) {
      for (const lip of ["yes", "no"]) {
        const flat = measureMesh(
          buildMesh(mustCheck({ label_style, lip, label_pocket: "no" })),
        ).volume;
        const square = measureMesh(
          buildMesh(mustCheck({ label_style, lip, pocket_r: 0 })),
        ).volume;
        expect(flat - square, `${label_style} ${lip}`).toBeCloseTo(
          35.6 * 15.6 * 0.4,
          6,
        );
        // Rounded corners leave a little more plastic.
        const round = measureMesh(
          buildMesh(mustCheck({ label_style, lip, pocket_r: 3 })),
        ).volume;
        expect(round).toBeGreaterThan(square);
        expect(round - square).toBeLessThan((4 - Math.PI) * 9 * 0.4 + 0.2);
      }
    }
  });

  it("sits where the label does: clear of the lip, centred along the edge, on the chosen edge", () => {
    const v = mustCheck({ grid_x: 3, grid_y: 2, label_edge: "right" });
    const d = deriveValues(v);
    expect(d.pocket_near).toBeCloseTo(1.65 + 1 - 0.3, 9);
    expect(d.pocket_far).toBeCloseTo(1.65 + 1 + 15 + 0.3, 9);
    const mesh = buildMesh(v);
    const bedZ = d.shelf_z - 0.4;
    const xs: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i < mesh.vertexCount; i++) {
      if (Math.abs(mesh.positions[3 * i + 2] - bedZ) < 1e-9) {
        xs.push(mesh.positions[3 * i]);
        ys.push(mesh.positions[3 * i + 1]);
      }
    }
    const wall = d.out_w / 2 - v.wall;
    expect(Math.max(...xs)).toBeCloseTo(wall - d.pocket_near, 9);
    expect(Math.min(...xs)).toBeCloseTo(wall - d.pocket_far, 9);
    expect(Math.min(...ys)).toBeCloseTo(-17.8, 9);
    expect(Math.max(...ys)).toBeCloseTo(17.8, 9);
  });

  it("is refused with too little margin, too deep for the shelf, corners too round, or cutting the bin's corners", () => {
    expect(problems({ label_margin: 0.6 })[0]).toMatchObject({
      field: "label_margin",
      message:
        "With a pocket, the margin must be at least 0.7 mm: the gap round the label and 0.4 mm of shelf round the pocket.",
    });
    expect(problems({ label_margin: 0.6, label_pocket: "no" })).toEqual([]);
    expect(problems({ pocket_depth: 0.9 })[0]).toMatchObject({
      field: "pocket_depth",
      message:
        "The pocket would leave less than 0.4 mm of shelf under the label. Make the shelf thicker or the pocket shallower.",
    });
    // The scoop's block is solid, so the same pocket is fine there.
    expect(problems({ pocket_depth: 0.9, label_style: "scoop" })).toEqual([]);
    expect(problems({ pocket_r: 8 })[0]).toMatchObject({
      field: "pocket_r",
      message:
        "The pocket's corners can be rounded by 7.8 mm at most, half its shorter side.",
    });
    // One unit, no lip, a thin wall: the pocket's corner reaches the bin's rounded corner.
    const corner = { grid_x: 1, lip: "no", wall: 0.8, label_margin: 0.7 };
    expect(problems(corner)[0]).toMatchObject({
      field: "label_w",
      rule: "pocket-corner",
    });
    expect(problems({ ...corner, label_pocket: "no" })).toEqual([]);
    // The default label in a one-unit bin keeps its pocket.
    expect(problems({ grid_x: 1 })).toEqual([]);
    expect(problems({ grid_x: 1, lip: "no" })).toEqual([]);
  });
});

describe("a shelf only as wide as the label", () => {
  const bin = { grid_x: 3, grid_y: 2, label_pocket: "no" };

  it("is the label and its margins wide, in the middle, or run up to the left or right wall", () => {
    // Three units: 125.5 outside, 123.6 inside; the label 35 and a margin of 1 each side.
    const middle = deriveValues(mustCheck({ ...bin, shelf_width: "label" }));
    expect(middle.tab_from).toBeCloseTo(61.8 - 18.5, 9);
    expect(middle.tab_to).toBeCloseTo(61.8 + 18.5, 9);
    expect([middle.flush_l, middle.flush_r]).toEqual([false, false]);
    const left = deriveValues(
      mustCheck({ ...bin, shelf_width: "label", label_align: "left" }),
    );
    expect([left.tab_from, left.tab_to]).toEqual([0, 37]);
    expect([left.flush_l, left.flush_r]).toEqual([true, false]);
    expect(left.label_c).toBeCloseTo(18.5, 9);
    const right = deriveValues(
      mustCheck({ ...bin, shelf_width: "label", label_align: "right" }),
    );
    expect(right.tab_from).toBeCloseTo(123.6 - 37, 9);
    expect(right.tab_to).toBeCloseTo(123.6, 9);
    expect([right.flush_l, right.flush_r]).toEqual([false, true]);
    // The whole edge is from wall to wall wherever the label is.
    const full = deriveValues(mustCheck({ ...bin, label_align: "left" }));
    expect(full.tab_from).toBe(0);
    expect(full.tab_to).toBeCloseTo(123.6, 9);
    expect([full.flush_l, full.flush_r]).toEqual([true, true]);
    // In a one-unit bin the label's shelf nearly fills the edge: it runs to both walls.
    const one = deriveValues(mustCheck({ grid_x: 1, shelf_width: "label" }));
    expect([one.flush_l, one.flush_r]).toEqual([true, true]);
  });

  it("holds less plastic than the whole edge, the same at the left as at the right, and leans to its side", () => {
    for (const label_style of STYLES) {
      const measure = (values: Record<string, unknown>) =>
        measureMesh(buildMesh(mustCheck({ ...bin, label_style, ...values })));
      const full = measure({});
      const middle = measure({ shelf_width: "label" });
      const left = measure({ shelf_width: "label", label_align: "left" });
      const right = measure({ shelf_width: "label", label_align: "right" });
      expect(middle.volume, label_style).toBeLessThan(full.volume - 500);
      expect(left.volume).toBeCloseTo(right.volume, 6);
      expect(Math.abs(middle.centreOfMass[0])).toBeLessThan(1e-6);
      expect(left.centreOfMass[0]).toBeLessThan(-0.2);
      expect(right.centreOfMass[0]).toBeCloseTo(-left.centreOfMass[0], 6);
    }
  });

  it("as an overhang is a plate of the tab's size", () => {
    const volume = (values: Record<string, unknown>) =>
      measureMesh(
        buildMesh(
          mustCheck({ ...bin, label_style: "overhang", lip: "no", ...values }),
        ),
      ).volume;
    const small = volume({ shelf_width: "label", label_w: 5, label_margin: 0 });
    const tab = volume({ shelf_width: "label", label_w: 45, label_margin: 0 });
    // 40 mm more shelf, 15 mm deep, 1.2 mm thick.
    expect(tab - small).toBeCloseTo(40 * 15 * 1.2, 6);
  });

  it("left and right are as the label's edge is faced from outside the bin", () => {
    const lean = (label_edge: string, label_align: string) =>
      measureMesh(
        buildMesh(
          mustCheck({
            grid_x: 3,
            grid_y: 3,
            label_pocket: "no",
            shelf_width: "label",
            label_edge,
            label_align,
          }),
        ),
      ).centreOfMass;
    // Front, seen from the front: left is the smaller X.
    expect(lean("front", "left")[0]).toBeLessThan(-0.2);
    // Back, seen from behind: left is the larger X.
    expect(lean("back", "left")[0]).toBeGreaterThan(0.2);
    // The right-hand edge, seen from the right: left is the front (smaller Y).
    expect(lean("right", "left")[1]).toBeLessThan(-0.2);
    // The left-hand edge, seen from the left: left is the back.
    expect(lean("left", "left")[1]).toBeGreaterThan(0.2);
  });

  it("carries the pocket with it, and names the file for it", () => {
    const v = mustCheck({
      grid_x: 3,
      shelf_width: "label",
      label_align: "right",
    });
    const d = deriveValues(v);
    const mesh = buildMesh(v);
    expect(isClean(checkMesh(mesh))).toBe(true);
    const bedZ = d.shelf_z - 0.4;
    const xs: number[] = [];
    for (let i = 0; i < mesh.vertexCount; i++) {
      if (Math.abs(mesh.positions[3 * i + 2] - bedZ) < 1e-9) {
        xs.push(mesh.positions[3 * i]);
      }
    }
    const wall = d.out_w / 2 - v.wall;
    // The label is a margin from the right wall; the pocket a gap wider.
    expect(Math.max(...xs)).toBeCloseTo(wall - 1 + 0.3, 9);
    expect(Math.min(...xs)).toBeCloseTo(wall - 1 - 35 - 0.3, 9);
    expect(fileStem(v)).toBe(
      "bindex-gridfinity-bin-3x1x6-label-front-slope-tab-right-pocket",
    );
  });
});

/**
 * The section of a rib that is rounded into the wall: a 0.8 mm tip, and a
 * square of the rib's height less the quarter circle (in six pieces) that
 * rounds the compartment's corner.
 */
function roundedRib(out: number) {
  return 0.8 * out + out * out - 6 * ((out * out) / 2) * Math.sin(Math.PI / 12);
}

describe("the margin round the label", () => {
  it("is 1.2 mm, which leaves 0.9 mm of shelf round the pocket", () => {
    const result = checkValues({});
    if (!result.ok) throw new Error("the defaults are refused");
    const v = result.values;
    const d = deriveValues(v);
    expect(v.label_margin).toBe(1.2);
    // The shelf: 1.65 under the lip, the 15 mm label and 1.2 on each side.
    expect(d.shelf_d).toBeCloseTo(1.65 + 15 + 2.4, 9);
    expect(d.pocket_near - d.under_lip).toBeCloseTo(0.9, 9);
    expect(d.shelf_d - d.pocket_far).toBeCloseTo(0.9, 9);
  });

  it("lets a 35 mm label sit on the edge of a bin one unit wide", () => {
    expect(checkValues({ grid_x: 1 }).ok).toBe(true);
    expect(checkValues({ grid_x: 3, label_edge: "left" }).ok).toBe(true);
  });

  it("a 1.8 mm margin still frees both lines beside a 35 mm label in the middle of a 3 x 3 bin, with a narrower rib next to the shelf", () => {
    const result = checkValues({
      grid_x: 3,
      grid_y: 3,
      grooves: "yes",
      shelf_width: "label",
      label_pocket: "no",
      label_margin: 1.8,
    });
    if (!result.ok) throw new Error("refused");
    const v = result.values;
    const d = deriveValues(v);
    expect(d.grooves_away).toHaveLength(2);
    expect(d.grooves_along).toHaveLength(2);
    const mesh = buildMesh(v);
    expect(isClean(checkMesh(mesh))).toBe(true);
    expect(findCrossings(mesh).count).toBe(0);
    // The shelf starts 42.5 mm from the wall and the slot ends at 41.6: less
    // the 0.4 mm gap, the rib between them is 0.5 mm wide.
    const plain = measureMesh(buildMesh({ ...v, grooves: "no" }));
    const ribs =
      (14 * roundedRib(d.rib_out) + 2 * 0.5 * d.rib_out) * (d.shelf_z - 7);
    expect(measureMesh(mesh).volume - plain.volume).toBeCloseTo(ribs, 6);
  });
});

describe("grooves for dividers on the grid lines", () => {
  it("are off by default, and with them every grid line clear of the label gets one", () => {
    expect(deriveValues(mustCheck({ grid_x: 3, grid_y: 3 }))).toMatchObject({
      grooves_along: [],
      grooves_away: [],
    });
    // Three units: lines 42 and 84 mm from the outside less the 0.25 mm of
    // clearance, so 40.8 and 82.8 mm from the inside of a 0.95 mm wall.
    const full = deriveValues(
      mustCheck({ grid_x: 3, grid_y: 3, grooves: "yes" }),
    );
    expect(full.grooves_along.map((n) => Math.round(n * 100) / 100)).toEqual([
      40.8, 82.8,
    ]);
    // A shelf along the whole edge leaves no wall for a line that ends at it.
    expect(full.grooves_away).toEqual([]);
    // A shelf only as wide as the label leaves the lines beside it free.
    const tab = deriveValues(
      mustCheck({ grid_x: 3, grid_y: 3, grooves: "yes", shelf_width: "label" }),
    );
    expect(tab.grooves_away).toHaveLength(2);
    expect(tab.grooves_along).toHaveLength(2);
    // At the left, the label covers the first line.
    const left = deriveValues(
      mustCheck({
        grid_x: 3,
        grid_y: 3,
        grooves: "yes",
        shelf_width: "label",
        label_align: "left",
        label_w: 45,
      }),
    );
    expect(left.grooves_away).toHaveLength(1);
    // A deep label with a scoop reaches past the first line along the edge.
    const deep = deriveValues(
      mustCheck({
        grid_x: 1,
        grid_y: 3,
        grooves: "yes",
        label_d: 28,
        label_style: "scoop",
      }),
    );
    expect(deep.grooves_along).toHaveLength(1);
    // One unit has no line.
    expect(
      deriveValues(mustCheck({ grid_x: 1, grid_y: 1, grooves: "yes" })),
    ).toMatchObject({ grooves_along: [], grooves_away: [] });
  });

  it("adds two ribs at each end of a line, from the floor to the top of the wall, rounded into the wall", () => {
    for (const lip of ["yes", "no"]) {
      const base = {
        grid_x: 1,
        grid_y: 3,
        lip,
        label_pocket: "no",
      };
      const plain = measureMesh(buildMesh(mustCheck(base)));
      const v = mustCheck({ ...base, grooves: "yes" });
      const d = deriveValues(v);
      const mesh = buildMesh(v);
      expect(isClean(checkMesh(mesh))).toBe(true);
      expect(findCrossings(mesh).count).toBe(0);
      // Past the lip by 1.5 mm, so that a divider goes in from above, and
      // at least the radius of the bin's inside corners (3.75 less the wall).
      expect(d.rib_out).toBeCloseTo(lip === "yes" ? 2.6 - 0.95 + 1.5 : 2.8, 9);
      // Two lines, two ends each, two ribs at each end, each rounded into
      // the wall like the bin's own corners.
      const ribs = 8 * roundedRib(d.rib_out) * (d.shelf_z - 7);
      expect(measureMesh(mesh).volume - plain.volume).toBeCloseTo(ribs, 6);
    }
  });

  it("stand on both walls a line ends at, also beside a shelf only as wide as the label", () => {
    const v = mustCheck({
      grid_x: 3,
      grid_y: 3,
      grooves: "yes",
      shelf_width: "label",
      label_pocket: "no",
    });
    const d = deriveValues(v);
    const plain = measureMesh(buildMesh({ ...v, grooves: "no" }));
    const mesh = buildMesh(v);
    expect(isClean(checkMesh(mesh))).toBe(true);
    expect(findCrossings(mesh).count).toBe(0);
    // Four lines, two ends each, two ribs at each end. The two ribs next to
    // the label's shelf have no room to be rounded: they are 1.2 mm square.
    const ribs =
      (14 * roundedRib(d.rib_out) + 2 * 1.2 * d.rib_out) * (d.shelf_z - 7);
    expect(measureMesh(mesh).volume - plain.volume).toBeCloseTo(ribs, 6);
    // The ribs are the same on both sides: the bin stays balanced side to side.
    expect(Math.abs(measureMesh(mesh).centreOfMass[0])).toBeLessThan(1e-6);
  });

  it("leaves a slot the divider's thickness and its play wide", () => {
    const v = mustCheck({
      grid_x: 1,
      grid_y: 2,
      grooves: "yes",
      divider_thick: 2,
      groove_fit: 0.3,
    });
    const d = deriveValues(v);
    const mesh = buildMesh(v);
    // The ribs' inner faces are the only vertices that far from the wall.
    const x = d.out_w / 2 - v.wall - d.rib_out;
    const ys = new Set<number>();
    for (let i = 0; i < mesh.vertexCount; i++) {
      if (Math.abs(mesh.positions[3 * i] - x) < 1e-9) {
        ys.add(Math.round(mesh.positions[3 * i + 1] * 1000) / 1000);
      }
    }
    // The line is at the middle of a two-unit bin; the ribs' 0.8 mm tips
    // on each side of a 2.6 mm slot.
    expect([...ys].sort((a, b) => a - b)).toEqual([-2.1, -1.3, 1.3, 2.1]);
  });

  it("makes a divider that goes in past the lip", () => {
    const v = mustCheck({ grid_x: 1, grid_y: 3, grooves: "yes" });
    const d = deriveValues(v);
    // Inside 39.6 wide; the lip reaches 1.65 over each wall, and 0.25 of play.
    expect(d.divider_along).toBeCloseTo(39.6 - 2 * 1.65 - 0.5, 9);
    expect(d.divider_h).toBeCloseTo(42 - 1.65 - 7 - 0.25, 9);
    const mesh = buildDivider(v, "along");
    expect(isClean(checkMesh(mesh))).toBe(true);
    const { bbox, volume } = measureMesh(mesh);
    expect(bbox.max[0] - bbox.min[0]).toBeCloseTo(d.divider_along, 9);
    expect(bbox.max[1] - bbox.min[1]).toBeCloseTo(d.divider_h, 9);
    expect(bbox.max[2] - bbox.min[2]).toBeCloseTo(1.2, 9);
    expect(volume).toBeCloseTo(d.divider_along * d.divider_h * 1.2, 6);
    const away = buildDivider(v, "away");
    const size = measureMesh(away).bbox;
    expect(size.max[0] - size.min[0]).toBeCloseTo(d.divider_away, 9);
    expect(fileStem(v)).toBe(
      "bindex-gridfinity-bin-1x3x6-label-front-slope-pocket-grooves",
    );
  });

  it("slots the dividers half way where they cross: four of them make nine compartments in a 3 x 3 bin", () => {
    const v = mustCheck({
      grid_x: 3,
      grid_y: 3,
      grooves: "yes",
      shelf_width: "label",
    });
    const d = deriveValues(v);
    expect(d.slot_w).toBeCloseTo(1.6, 9);
    expect(d.slot_d).toBeCloseTo(d.divider_h / 2 + 0.25, 9);
    for (const which of ["along", "away"] as const) {
      const mesh = buildDivider(v, which);
      expect(isClean(checkMesh(mesh))).toBe(true);
      const length = which === "along" ? d.divider_along : d.divider_away;
      // Two slots out of the plate.
      expect(measureMesh(mesh).volume).toBeCloseTo(
        (length * d.divider_h - 2 * d.slot_w * d.slot_d) * 1.2,
        6,
      );
      // One kind is slotted from the top, the other from the bottom.
      const { centreOfMass } = measureMesh(mesh);
      if (which === "along") expect(centreOfMass[1]).toBeLessThan(-0.01);
      else expect(centreOfMass[1]).toBeGreaterThan(0.01);
    }
    // A divider with nothing to cross is a plain plate.
    const lone = mustCheck({ grid_x: 3, grid_y: 3, grooves: "yes" });
    const plain = deriveValues(lone);
    expect(measureMesh(buildDivider(lone, "along")).volume).toBeCloseTo(
      plain.divider_along * plain.divider_h * 1.2,
      6,
    );
  });

  it("puts a divider for every groove in the file, flat beside the bin, and in the preview, standing in the bin", () => {
    for (const label_edge of EDGES) {
      const v = mustCheck({
        grid_x: 3,
        grid_y: 2,
        grooves: "yes",
        shelf_width: "label",
        label_align: "left",
        label_w: 20,
        label_edge,
      });
      const d = deriveValues(v);
      const count = d.grooves_along.length + d.grooves_away.length;
      expect(count).toBe(3);
      const bin = measureMesh(buildMesh(v));
      const dividers =
        d.grooves_along.length * measureMesh(buildDivider(v, "along")).volume +
        d.grooves_away.length * measureMesh(buildDivider(v, "away")).volume;
      const plate = buildPlate(v);
      expect(isClean(checkMesh(plate))).toBe(true);
      expect(findCrossings(plate).count).toBe(0);
      const flat = measureMesh(plate);
      expect(flat.volume).toBeCloseTo(bin.volume + dividers, 6);
      // Everything stands on the plate, and nothing is higher than the bin.
      expect(flat.bbox.min[2]).toBe(0);
      expect(flat.bbox.max[2]).toBeCloseTo(d.out_h, 9);
      // The dividers lie outside the bin's footprint.
      expect(flat.bbox.max[0]).toBeGreaterThan(d.out_w / 2 + 5);
      expect(flat.bbox.max[1]).toBeGreaterThan(d.out_d / 2 + 5);

      const shown = buildAssembled(v);
      expect(isClean(checkMesh(shown))).toBe(true);
      const standing = measureMesh(shown);
      expect(standing.volume).toBeCloseTo(bin.volume + dividers, 6);
      // The dividers are inside the bin: it is no larger than the bin alone.
      for (let axis = 0; axis < 3; axis++) {
        expect(standing.bbox.min[axis]).toBeCloseTo(bin.bbox.min[axis], 9);
        expect(standing.bbox.max[axis]).toBeCloseTo(bin.bbox.max[axis], 9);
      }
      // No divider goes through the bin or through another divider.
      expect(findCrossings(shown).count).toBe(0);
    }
    // Without grooves, both are the bin alone.
    const none = mustCheck({});
    expect(buildPlate(none).triangleCount).toBe(buildMesh(none).triangleCount);
    expect(buildAssembled(none).triangleCount).toBe(
      buildMesh(none).triangleCount,
    );
  });
});
