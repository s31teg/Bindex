import { describe, expect, it } from "vitest";
import { buildMesh } from "../site/gridfinity/geometry.js";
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

function mustCheck(values: Record<string, unknown>): BinValues {
  const result = checkValues({ ...defaultValues(), ...values });
  if (!result.ok) {
    throw new Error(result.problems.map((p) => p.message).join(" "));
  }
  return result.values;
}

function problems(values: Record<string, unknown>) {
  const result = checkValues({ ...defaultValues(), ...values });
  return result.ok ? [] : result.problems;
}

const EDGES = ["front", "back", "left", "right"] as const;
const STYLES = ["slope", "overhang", "scoop"] as const;

describe("the Gridfinity bin's values", () => {
  it("accepts the defaults: 2 x 1 x 6 units, a lip, the label on the front over a slope, in a pocket", () => {
    const v = mustCheck({});
    expect(v).toEqual({
      grid_x: 2,
      grid_y: 1,
      height_u: 6,
      lip: "yes",
      wall: 0.95,
      label_edge: "front",
      label_style: "slope",
      scoop_r: 8,
      label_w: 35,
      label_d: 15,
      label_margin: 1,
      shelf_thick: 1.2,
      label_pocket: "yes",
      pocket_clear: 0.3,
      pocket_depth: 0.4,
      pocket_r: 1,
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

  it("is a clean solid of the right size for every edge, style and lip over many sizes, with no face through another", () => {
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
            for (const extra of [
              {},
              { label_pocket: "no" },
              { pocket_r: 0, scoop_r: 0 },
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
                scoop_r: 3,
                pocket_r: 3,
                pocket_depth: 1.5,
              },
            ]) {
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
    expect(failures).toEqual([]);
    expect(made).toBeGreaterThanOrEqual(1000);
    expect(searched).toBeGreaterThanOrEqual(600);
  }, 120_000);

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
