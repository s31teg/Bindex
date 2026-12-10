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
const STYLES = ["slope", "overhang"] as const;

describe("the Gridfinity bin's values", () => {
  it("accepts the defaults: 2 x 1 x 6 units, a lip, the label on the front over a slope", () => {
    const v = mustCheck({});
    expect(v).toEqual({
      grid_x: 2,
      grid_y: 1,
      height_u: 6,
      lip: "yes",
      wall: 0.95,
      label_edge: "front",
      label_style: "slope",
      label_w: 35,
      label_d: 15,
      label_margin: 1,
      shelf_thick: 1.2,
    });
    expect(dimensionsText(v)).toBe("2 x 1 x 6 units");
    expect(millimetresText(v)).toBe("83.5 x 41.5 x 46.4 mm");
    expect(fileStem(v)).toBe("bindex-gridfinity-bin-2x1x6-label-front-slope");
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
      buildMesh(mustCheck({ label_style: "overhang", label_d: 5 })),
    ).volume;
    const deeper = measureMesh(
      buildMesh(mustCheck({ label_style: "overhang", label_d: 15 })),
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
              { wall: 0.8, shelf_thick: 0.6, label_margin: 0 },
              { wall: 2, shelf_thick: 3, label_d: 8, label_w: 20 },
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
    expect(made).toBeGreaterThanOrEqual(250);
    expect(searched).toBeGreaterThanOrEqual(150);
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
