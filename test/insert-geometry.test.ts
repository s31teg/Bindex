import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  buildMesh,
  crossSection,
  measureMesh,
  SECTION_POINT_COUNT,
  sectionStations,
} from "../site/insert/geometry.js";
import {
  checkValues,
  defaultValues,
  deriveValues,
  PARAMETERS,
} from "../site/insert/params.js";
import {
  checkMesh,
  findCrossings,
  halfVolume,
  isClean,
  maxDistanceToSurface,
  type Point,
  samplePoints,
  vertex,
} from "./helpers/mesh-check";
import { referenceVolume } from "./helpers/reference-volume";

// The figures of the original design at the default dimensions.
const REFERENCE = {
  volume: 42552.318,
  area: 9170.059,
  centreOfMass: [0, 10.4819, 18.2989],
  bboxMin: [-26.7, 0, 0],
  bboxMax: [26.7, 36.6, 39.5],
};

const reference = JSON.parse(
  readFileSync(
    new URL("./fixtures/scoop-insert-reference-mesh.json", import.meta.url),
    "utf8",
  ),
) as { coords: number[]; indices: number[] };

type Values = Record<string, number>;

function mustBuild(values: Values) {
  return buildMesh(values);
}

describe("the generated shape at the default dimensions", () => {
  const mesh = mustBuild({});
  const m = measureMesh(mesh);

  it("is one closed, outward-facing surface", () => {
    const report = checkMesh(mesh);
    expect(report.badEdges).toBe(0);
    expect(report.zeroAreaTriangles).toBe(0);
    expect(report.repeatedPoints).toBe(0);
    expect(report.signedVolume).toBeGreaterThan(0);
    expect(isClean(report)).toBe(true);
  });

  it("has the original volume within 0.05 %", () => {
    expect(Math.abs(m.volume / REFERENCE.volume - 1)).toBeLessThan(0.0005);
    // It is in fact much closer than that.
    expect(Math.abs(m.volume / REFERENCE.volume - 1)).toBeLessThan(0.0001);
  });

  it("has the original surface area within 0.1 %", () => {
    expect(Math.abs(m.area / REFERENCE.area - 1)).toBeLessThan(0.001);
    expect(Math.abs(m.area / REFERENCE.area - 1)).toBeLessThan(0.0002);
  });

  it("has the original centre of mass within 0.02 mm", () => {
    for (let k = 0; k < 3; k++) {
      expect(
        Math.abs(m.centreOfMass[k] - REFERENCE.centreOfMass[k]),
      ).toBeLessThan(0.02);
    }
    expect(Math.abs(m.centreOfMass[0])).toBeLessThan(1e-4);
  });

  it("has exactly the original bounding box", () => {
    for (let k = 0; k < 3; k++) {
      expect(m.bbox.min[k]).toBeCloseTo(REFERENCE.bboxMin[k], 9);
      expect(m.bbox.max[k]).toBeCloseTo(REFERENCE.bboxMax[k], 9);
    }
  });

  it("agrees with the independent calculation of the volume", () => {
    const second = referenceVolume(defaultValues() as unknown as Values, 0.05);
    expect(Math.abs(m.volume / second - 1)).toBeLessThan(0.0005);
    // The independent figure is itself close to the design's.
    expect(Math.abs(second / REFERENCE.volume - 1)).toBeLessThan(0.0005);
  });

  it("lies within 0.05 mm of the reference mesh, and the reference within 0.05 mm of it", () => {
    const refMesh = { positions: reference.coords, indices: reference.indices };
    expect(reference.indices.length / 3).toBe(700);
    // Every generated vertex is near the reference surface.
    const generatedPoints: Point[] = [];
    for (let i = 0; i < mesh.vertexCount; i++)
      generatedPoints.push(vertex(mesh, i));
    const toReference = maxDistanceToSurface(generatedPoints, refMesh);
    // Every reference point (corners and triangle centres) is near the generated surface.
    const fromReference = maxDistanceToSurface(samplePoints(refMesh), mesh);
    expect(toReference).toBeLessThan(0.05);
    expect(fromReference).toBeLessThan(0.05);
  });

  it("has a fixed count of points in every cross-section, and sections at the jumps in pairs", () => {
    const values = defaultValues();
    const stations = sectionStations(values);
    for (const s of stations) {
      expect(crossSection(values, s.x, s.side)).toHaveLength(
        2 * SECTION_POINT_COUNT,
      );
    }
    // The pocket's side walls (+-17.8) are the only jumps at the defaults.
    const jumps = stations
      .filter((s) => s.side !== 0)
      .map((s) => `${s.x}:${s.side}`);
    expect(jumps).toEqual(["-17.8:-1", "-17.8:1", "17.8:-1", "17.8:1"]);
    // Where a feature is absent its points coincide: no pocket beyond the wall.
    const outside = crossSection(values, 20);
    const inside = crossSection(values, 0);
    const shelf = SECTION_POINT_COUNT - 5; // back top of the pocket
    expect(outside[2 * (shelf + 1) + 1]).toBe(outside[2 * shelf + 1]);
    expect(inside[2 * (shelf + 1) + 1]).toBeCloseTo(39.5 - 0.4, 12);
  });

  it("matches the design's feature points: the chamfer's end on the side face and the pocket's floor", () => {
    const values = defaultValues();
    const side = crossSection(values, 26.7);
    // The bottom's last point is where the chamfer plane meets the scoop: (30.6839, 1).
    const lastBottom = 11;
    expect(side[2 * lastBottom]).toBeCloseTo(2.5, 9);
    expect(side[2 * lastBottom + 1]).toBeCloseTo(1, 9);
    expect(side[2 * 12]).toBeCloseTo(30.6839, 3);
    expect(side[2 * 12 + 1]).toBeCloseTo(1, 9);
    // The section at the middle is the bin's side profile.
    const mid = crossSection(values, 0);
    expect(mid[0]).toBe(0);
    expect(mid[1]).toBe(1);
    expect(mid[2 * 11]).toBeCloseTo(1, 12);
    expect(mid[2 * 11 + 1]).toBeCloseTo(0, 12);
    expect(mid[2 * 12]).toBeCloseTo(36.6, 9);
    expect(mid[2 * (12 + 63)]).toBeCloseTo(18.6, 9);
    expect(mid[2 * (12 + 63) + 1]).toBeCloseTo(18, 9);
  });
});

// A tiny deterministic random generator, so the sweep is the same every run.
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomSet(random: () => number): Values {
  const values: Values = {};
  for (const p of PARAMETERS) {
    const pick = random();
    let value: number;
    if (pick < 0.12) value = p.min;
    else if (pick < 0.22) value = p.max;
    else if (pick < 0.3 && p.min === 0) value = 0;
    else if (pick < 0.55) value = p.default * (0.6 + 0.8 * random());
    else value = p.min + (p.max - p.min) * random() ** 2;
    values[p.name] =
      Math.round(Math.min(p.max, Math.max(p.min, value)) * 100) / 100;
  }
  return values;
}

/** The largest (or smallest) value of one field the checker accepts, the rest at the defaults. */
function extreme(name: string, direction: "max" | "min"): Values | null {
  const p = PARAMETERS.find((q) => q.name === name);
  if (!p) throw new Error(name);
  const base = defaultValues() as unknown as Values;
  const edge = direction === "max" ? p.max : p.min;
  if (checkValues({ ...base, [name]: edge }).ok)
    return { ...base, [name]: edge };
  // Bisect between the default (accepted) and the edge.
  let good = p.default;
  let bad = edge;
  for (let i = 0; i < 60; i++) {
    const mid = (good + bad) / 2;
    if (checkValues({ ...base, [name]: mid }).ok) good = mid;
    else bad = mid;
  }
  return { ...base, [name]: good };
}

/** Hand-picked sets that the sweep must include. */
function handPicked(): { name: string; values: Values }[] {
  const d = defaultValues() as unknown as Values;
  const sets: { name: string; values: Values }[] = [
    { name: "defaults", values: { ...d } },
    {
      name: "no roundings, chamfer or pocket",
      values: {
        ...d,
        corner_r: 0,
        base_chamfer: 0,
        top_fillet: 0,
        label_recess: 0,
        label_corner_r: 0,
      },
    },
    { name: "corner_r 0", values: { ...d, corner_r: 0 } },
    { name: "base_chamfer 0", values: { ...d, base_chamfer: 0 } },
    { name: "top_fillet 0", values: { ...d, top_fillet: 0 } },
    { name: "label_recess 0", values: { ...d, label_recess: 0 } },
    { name: "label_corner_r 0", values: { ...d, label_corner_r: 0 } },
    {
      name: "chamfer larger than the corner radius",
      values: { ...d, corner_r: 1, base_chamfer: 3 },
    },
    {
      name: "chamfer equal to the corner radius",
      values: { ...d, corner_r: 2.5, base_chamfer: 2.5 },
    },
    {
      name: "chamfer much larger than the corner radius",
      values: { ...d, corner_r: 0.5, base_chamfer: 5 },
    },
    { name: "corner radius half the width", values: { ...d, corner_r: 26.7 } },
    {
      name: "long narrow bin",
      values: {
        ...d,
        box_in_w: 20,
        box_in_d: 200,
        box_in_h: 60,
        label_w: 12,
        label_h: 8,
        scoop_r: 40,
        corner_r: 3,
      },
    },
    {
      name: "short wide bin",
      values: {
        ...d,
        box_in_w: 200,
        box_in_d: 40,
        box_in_h: 25,
        label_w: 80,
        scoop_r: 12,
      },
    },
    {
      name: "shallowest bin",
      values: {
        ...d,
        box_in_w: 30,
        box_in_d: 10,
        box_in_h: 20,
        label_w: 10,
        label_h: 3,
        label_clear: 0,
        label_margin: 1,
        label_recess: 0.3,
        label_corner_r: 0.5,
        scoop_r: 5,
        corner_r: 2,
        base_chamfer: 1,
        top_fillet: 0.3,
      },
    },
    {
      name: "narrowest bin with full-half-width corners",
      values: {
        ...d,
        box_in_w: 10,
        fit_clear: 0,
        label_w: 5,
        label_h: 9,
        label_clear: 0,
        corner_r: 5,
        base_chamfer: 2.5,
        label_corner_r: 0,
      },
    },
    {
      name: "corner radius at its limit with a large top rounding",
      values: {
        ...d,
        box_in_w: 100,
        top_fillet: 2,
        label_margin: 2.5,
        corner_r: 18.6 + 5 - 2 - 0.5 - 0.5 - 0.5 - 0.5,
      },
    },
    {
      name: "base chamfer at its limit on a narrow insert",
      values: {
        ...d,
        box_in_w: 10,
        fit_clear: 0,
        label_w: 5,
        label_clear: 0,
        corner_r: 0,
        base_chamfer: 2.5,
      },
    },
    {
      name: "smallest bin",
      values: {
        ...d,
        box_in_w: 12,
        box_in_d: 50,
        box_in_h: 12,
        fit_clear: 0.5,
        top_drop: 1,
        label_w: 5,
        label_h: 3,
        scoop_r: 5,
        corner_r: 1,
        base_chamfer: 1,
        label_recess: 0.3,
      },
    },
    {
      name: "pocket nearly as wide as the insert",
      values: { ...d, label_w: 51, label_clear: 0.2 },
    },
    {
      name: "fit_clear 0, top_drop 0",
      values: { ...d, fit_clear: 0, top_drop: 0 },
    },
    { name: "deep pocket", values: { ...d, label_recess: 5 } },
    {
      name: "largest everything that fits",
      values: {
        ...d,
        box_in_w: 300,
        box_in_d: 300,
        box_in_h: 200,
        scoop_r: 150,
        label_w: 250,
        label_h: 100,
        label_margin: 10,
        base_chamfer: 5,
        top_fillet: 5,
        corner_r: 50,
        label_recess: 5,
        label_corner_r: 10,
        label_clear: 2,
        fit_clear: 3,
        top_drop: 10,
      },
    },
  ];
  for (const p of PARAMETERS) {
    for (const direction of ["min", "max"] as const) {
      const values = extreme(p.name, direction);
      if (values) sets.push({ name: `${p.name} at its ${direction}`, values });
    }
  }
  return sets;
}

function isAccepted(values: Values) {
  return checkValues(values).ok;
}

describe("a sweep of parameter sets the checker accepts", () => {
  const accepted: { name: string; values: Values }[] = [];
  for (const set of handPicked()) {
    if (isAccepted(set.values)) accepted.push(set);
  }
  const random = mulberry32(20261128);
  let attempts = 0;
  while (accepted.length < 360 && attempts < 20000) {
    attempts++;
    const values = randomSet(random);
    if (isAccepted(values))
      accepted.push({ name: `random ${attempts}`, values });
  }

  it("covers the cases that matter", () => {
    expect(accepted.length).toBeGreaterThanOrEqual(300);
    const has = (test: (v: Values) => boolean) =>
      accepted.some((s) => test(s.values));
    expect(has((v) => v.corner_r === 0)).toBe(true);
    expect(has((v) => v.base_chamfer === 0)).toBe(true);
    expect(has((v) => v.label_recess === 0)).toBe(true);
    expect(has((v) => v.label_corner_r === 0)).toBe(true);
    expect(has((v) => v.top_fillet === 0)).toBe(true);
    expect(has((v) => v.base_chamfer > v.corner_r && v.corner_r > 0)).toBe(
      true,
    );
    expect(has((v) => v.box_in_w <= 30 && v.box_in_d >= 100)).toBe(true);
    expect(has((v) => v.box_in_w >= 150 && v.box_in_d <= 60)).toBe(true);
    // The largest and smallest allowed values of every field.
    const missing: string[] = [];
    for (const p of PARAMETERS) {
      for (const edge of [p.min, p.max]) {
        if (!has((v) => v[p.name] === edge)) missing.push(`${p.name} ${edge}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it(
    "makes a clean mesh, with the volume the independent calculation gives, the right box and symmetric",
    { timeout: 600_000 },
    () => {
      const failures: string[] = [];
      for (const { name, values } of accepted) {
        const checked = checkValues(values);
        if (!checked.ok) continue;
        const v = checked.values;
        const mesh = mustBuild(values);
        const report = checkMesh(mesh);
        const tag = `${name} ${JSON.stringify(values)}`;
        if (!isClean(report)) {
          failures.push(`${tag}: not clean ${JSON.stringify(report)}`);
          continue;
        }
        const m = measureMesh(mesh);
        // A coarser grid for a bigger insert, finer for a small scoop or a low one.
        const step = Math.min(
          0.5,
          v.scoop_r / 25,
          v.ins_h / 50,
          Math.max(0.1, Math.max(v.ins_w, v.shelf_d + v.scoop_r) / 400),
        );
        const second = referenceVolume(values, step);
        if (Math.abs(m.volume / second - 1) > 0.002) {
          failures.push(`${tag}: volume ${m.volume} against ${second}`);
        }
        const want = [v.ins_w, v.shelf_d + v.scoop_r, v.ins_h];
        for (let k = 0; k < 3; k++) {
          const size = m.bbox.max[k] - m.bbox.min[k];
          if (Math.abs(size - want[k]) > 1e-9)
            failures.push(`${tag}: size ${k} ${size} not ${want[k]}`);
        }
        if (
          Math.abs(m.bbox.min[0] + v.ins_w / 2) > 1e-9 ||
          Math.abs(m.bbox.min[1]) > 1e-9 ||
          Math.abs(m.bbox.min[2]) > 1e-9
        ) {
          failures.push(
            `${tag}: box does not start at the origin ${JSON.stringify(m.bbox)}`,
          );
        }
        const left = halfVolume(mesh, -1);
        const right = halfVolume(mesh, 1);
        if (Math.abs(left - right) > 1e-6 * m.volume) {
          failures.push(`${tag}: left ${left} right ${right}`);
        }
        if (Math.abs(m.centreOfMass[0]) > 1e-6 * v.ins_w + 1e-9) {
          failures.push(`${tag}: centre of mass x ${m.centreOfMass[0]}`);
        }
      }
      expect(failures).toEqual([]);
    },
  );

  it(
    "has no faces that cross each other, in the hand-picked sets and a share of the random ones",
    { timeout: 300_000 },
    () => {
      const failures: string[] = [];
      const sets = [
        ...accepted.filter((s) => !s.name.startsWith("random")),
        ...accepted.filter((s) => s.name.startsWith("random")).slice(0, 80),
      ];
      expect(sets.length).toBeGreaterThanOrEqual(60);
      for (const { name, values } of sets) {
        const crossings = findCrossings(mustBuild(values));
        if (crossings.count > 0) {
          failures.push(
            `${name} ${JSON.stringify(values)}: ${crossings.count} crossing pairs, for example ${crossings.examples[0]}`,
          );
        }
      }
      expect(failures).toEqual([]);
    },
  );

  it("is mirror symmetric point for point", () => {
    for (const { values } of accepted.slice(0, 40)) {
      const mesh = mustBuild(values);
      const key = (x: number, y: number, z: number) =>
        `${Math.round(x * 1e6)},${Math.round(y * 1e6)},${Math.round(z * 1e6)}`;
      const own = new Set<string>();
      for (let i = 0; i < mesh.vertexCount; i++) {
        const [x, y, z] = vertex(mesh, i);
        own.add(key(x, y, z));
      }
      for (let i = 0; i < mesh.vertexCount; i++) {
        const [x, y, z] = vertex(mesh, i);
        expect(own.has(key(-x, y, z))).toBe(true);
      }
    }
  });

  it("builds from the checker's own values and the derived values agree with the owner's figures", () => {
    const checked = checkValues({});
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect(checked.values.ins_w).toBeCloseTo(53.4, 12);
    expect(checked.values.ins_h).toBeCloseTo(39.5, 12);
    expect(checked.values.shelf_d).toBeCloseTo(18.6, 12);
    expect(deriveValues(defaultValues())).toEqual({
      ins_w: checked.values.ins_w,
      ins_h: checked.values.ins_h,
      shelf_d: checked.values.shelf_d,
    });
    expect(buildMesh(checked.values).triangleCount).toBe(
      mustBuild({}).triangleCount,
    );
  });

  it("refuses to build a set the checker refuses", () => {
    expect(() => buildMesh({ scoop_r: 39 })).toThrow(/scoop radius/);
  });
});

describe("the limits that keep the faces from crossing", () => {
  const d = defaultValues() as unknown as Values;

  it("finds a crossing when there is one, and none in a plain solid", () => {
    // Two triangles, one through the other.
    const crossed = {
      positions: [
        0, 0, 0, 2, 0, 0, 0, 2, 0, 0.5, 0.5, -1, 0.5, 0.5, 1, 1.5, 1.5, 0,
      ],
      indices: [0, 1, 2, 3, 4, 5],
    };
    expect(findCrossings(crossed).count).toBe(1);
    // A tetrahedron: only shared edges and corners.
    const tetra = {
      positions: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1],
      indices: [0, 2, 1, 0, 1, 3, 1, 2, 3, 0, 3, 2],
    };
    expect(findCrossings(tetra).count).toBe(0);
  });

  it("refuses a front corner that reaches the rounding of the shelf's back edge", () => {
    // The set the review found: it used to be accepted and to fold over itself.
    const wide = { ...d, box_in_w: 100, top_fillet: 2, label_margin: 2.5 };
    for (const corner_r of [19.5, 18.2, 18.12]) {
      const r = checkValues({ ...wide, corner_r });
      expect(r.ok, `corner_r ${corner_r}`).toBe(false);
      expect(r.problems.map((p) => p.rule)).toEqual(["corner-shelf"]);
    }
    // shelf_d is 20.6 here and the rounding is 2 mm: 18.1 is the most.
    expect(checkValues({ ...wide, corner_r: 18.1 }).ok).toBe(true);
    expect(checkValues({ ...wide, corner_r: 18.11 }).ok).toBe(false);
  });

  // Searching a mesh for crossing faces is slow: on a small CI machine this
  // took 34 s, more than the suite's 30 s limit for one test.
  it(
    "makes a mesh with no crossing faces on both sides of the corner limit and the chamfer limit",
    {
      timeout: 300_000,
    },
    () => {
      const sets: Values[] = [];
      // Corner radius at the limit, for several roundings and shelf depths.
      for (const top_fillet of [0, 0.8, 2, 5]) {
        for (const label_h of [3, 15, 40]) {
          for (const label_margin of [1, 2.5, 5.5]) {
            const base = {
              ...d,
              box_in_w: 100,
              box_in_d: 200,
              label_h,
              label_margin,
              label_w: 30,
              top_fillet,
              label_corner_r: 0.5,
            };
            const shelf = label_h + 0.6 + 2 * label_margin;
            const limit = shelf - Math.max(1, top_fillet + 0.5);
            for (const corner_r of [limit, limit - 0.4]) {
              const set = {
                ...base,
                corner_r: Math.floor(corner_r * 100) / 100,
              };
              if (checkValues(set).ok) sets.push(set);
            }
          }
        }
      }
      // Base chamfer at the limit for several widths.
      for (const box_in_w of [10.6, 12, 20, 54]) {
        const ins_w = box_in_w - 0.6;
        const set = {
          ...d,
          box_in_w,
          label_w: 5,
          label_corner_r: 0,
          corner_r: 0,
          base_chamfer: Math.min(5, Math.floor(((ins_w - 5) / 2) * 100) / 100),
        };
        if (checkValues(set).ok) sets.push(set);
      }
      expect(sets.length).toBeGreaterThanOrEqual(30);
      const failures: string[] = [];
      for (const set of sets) {
        const mesh = mustBuild(set);
        const crossings = findCrossings(mesh);
        if (crossings.count > 0 || !isClean(checkMesh(mesh))) {
          failures.push(
            `${JSON.stringify(set)}: ${crossings.count} ${crossings.examples[0]}`,
          );
        }
        const second = referenceVolume(set, 0.2);
        const m = measureMesh(mesh);
        if (Math.abs(m.volume / second - 1) > 0.002) {
          failures.push(
            `${JSON.stringify(set)}: volume ${m.volume} against ${second}`,
          );
        }
      }
      expect(failures).toEqual([]);
    },
  );

  it("leaves a flat base at least 5 mm wide", () => {
    // A 10 mm insert with a 5 mm chamfer each side would be a roof.
    const roof = {
      ...d,
      box_in_w: 10,
      fit_clear: 0,
      base_chamfer: 5,
      corner_r: 0,
      label_w: 5,
      label_clear: 0,
    };
    const r = checkValues(roof);
    expect(r.ok).toBe(false);
    expect(r.problems.map((p) => p.rule)).toEqual(["chamfer-width"]);
    expect(r.problems[0].field).toBe("base_chamfer");
    expect(checkValues({ ...roof, base_chamfer: 2.5 }).ok).toBe(true);
    expect(checkValues({ ...roof, base_chamfer: 2.51 }).ok).toBe(false);
    // The bottom of the accepted insert touches the floor over a strip.
    const mesh = mustBuild({ ...roof, base_chamfer: 2.5 });
    let onFloor = 0;
    let minX = Infinity;
    let maxX = -Infinity;
    for (let i = 0; i < mesh.vertexCount; i++) {
      const [x, , z] = vertex(mesh, i);
      if (z === 0) {
        onFloor++;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
      }
    }
    expect(onFloor).toBeGreaterThan(0);
    expect(maxX - minX).toBeGreaterThanOrEqual(5 - 1e-9);
  });
});
