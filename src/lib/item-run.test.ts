import { describe, expect, it } from "vitest";
import {
  addRow,
  cellLabels,
  chooseSplit,
  defaultMaterial,
  defaultName,
  doneHref,
  emptyCount,
  fillCandidates,
  finishesOf,
  nextLine,
  type PlaceAction,
  type Placing,
  parseDoneParams,
  parseRunParams,
  placeReducer,
  proposeNames,
  RUN_KIND_IDS,
  RUN_STEPS,
  type RunCompartment,
  type RunExisting,
  type RunKindId,
  type RunLine,
  readsBack,
  runHref,
  runLines,
  type Sibling,
  startPlacing,
  suggestBox,
  type TickGrid,
  tableKeyOf,
  tickGrid,
  toggleColumn,
  toggleTick,
  toRunInput,
} from "@/lib/item-run";
import { KIND_IDS } from "@/lib/part-kind/kinds";
import { readPart } from "@/lib/part-kind/read";
import { formatSpec } from "@/lib/spec";
import {
  buildTables,
  isTablePlace,
  type RunSplit,
  type TableMember,
  tablePlace,
  variantKey,
} from "@/lib/variant-table";

// --- Helpers -------------------------------------------------------------------------

/** What an item of the owner's is to the run: where it sits, read through the real reader. */
function existingOf(
  name: string,
  spec: string | null,
  extra: { material?: string | null; code?: string; quantity?: number } = {},
): RunExisting {
  const reading = readPart({
    kind: "part",
    name,
    spec,
    material: extra.material ?? null,
  });
  const place = reading ? tablePlace(reading) : null;
  if (!place || !isTablePlace(place)) {
    throw new Error(`${name} ${spec} does not sit in a cell`);
  }
  return {
    key: variantKey(place),
    rowKey: place.rowKey,
    colKey: place.colKey,
    code: extra.code ?? null,
    quantity: extra.quantity ?? 0,
    name,
  };
}

function siblingOf(
  name: string,
  spec: string | null,
  material: string | null = null,
): Sibling {
  const reading = readPart({ kind: "part", name, spec, material });
  const place = reading ? tablePlace(reading) : null;
  if (!place || !isTablePlace(place)) {
    throw new Error(`${name} ${spec} does not sit in a cell`);
  }
  return { name, split: place.split, colKey: place.colKey };
}

const freeKeys = (grid: TickGrid) =>
  new Set(
    grid.cells
      .flat()
      .flatMap((cell) => (cell.state === "free" ? [cell.key] : [])),
  );

function cellOf(grid: TickGrid, rowKey: string, colKey: string) {
  const cell = grid.cells
    .flat()
    .find((c) => c.rowKey === rowKey && c.colKey === colKey);
  if (!cell) throw new Error(`no cell ${rowKey} ${colKey}`);
  return cell;
}

/** Every split of every kind that a run offers (chips and defaults). */
function allSplits(kind: RunKindId): RunSplit[] {
  const finishes = finishesOf(kind);
  switch (kind) {
    case "machine-screw":
      return ["M2", "M2.5", "M3", "M4", "M5", "M6", "M8", "M10"].flatMap(
        (thread) => finishes.map((finish) => ({ thread, finish })),
      );
    case "nut":
    case "washer":
      return finishes.map((finish) => ({ finish }));
    case "ferrule":
      return [{ form: "insulated" }, { form: "bare" }];
    case "crimp-terminal":
      return (["ring", "fork", "butt", "female", "male"] as const).map(
        (type) => ({ type }),
      );
    default:
      return [{}];
  }
}

// --- The address ---------------------------------------------------------------------

describe("the address", () => {
  it("parseRunParams keeps what is valid and drops the rest", () => {
    expect(parseRunParams({})).toEqual({
      place: null,
      kind: null,
      step: "what",
    });
    expect(
      parseRunParams({ place: "ab12cd", kind: "nut", step: "which" }),
    ).toEqual({ place: "AB12CD", kind: "nut", step: "which" });
    // a bad kind, a bad step, a place that is no code
    expect(
      parseRunParams({ place: "not a code!", kind: "bolt", step: "finish" }),
    ).toEqual({ place: null, kind: null, step: "what" });
    // an id passes, in lower case
    expect(
      parseRunParams({ place: "0A1B2C3D-0000-4000-8000-000000000001" }).place,
    ).toBe("0a1b2c3d-0000-4000-8000-000000000001");
    // the first of repeated values
    expect(
      parseRunParams({ kind: ["washer", "nut"], step: ["check"] }),
    ).toEqual({
      place: null,
      kind: "washer",
      step: "check",
    });
    // each part is kept or dropped on its own
    expect(
      parseRunParams({ place: "AB12CD", kind: "x", step: "where" }),
    ).toEqual({
      place: "AB12CD",
      kind: null,
      step: "where",
    });
  });

  it("RUN_KIND_IDS is KIND_IDS.slice(0, 7)", () => {
    expect([...RUN_KIND_IDS]).toEqual(KIND_IDS.slice(0, 7));
  });

  it("parseRunParams refuses a kind that is not offered", () => {
    for (const kind of KIND_IDS.slice(7)) {
      expect(parseRunParams({ kind }).kind).toBeNull();
    }
    expect(parseRunParams({ kind: "dowel-pin" }).kind).toBeNull();
    expect(parseRunParams({ kind: "magnet", step: "which" })).toEqual({
      place: null,
      kind: null,
      step: "which",
    });
  });

  it("parseRunParams(runHref(x)) gives x back, for every kind and step", () => {
    const place = "AB12CD";
    for (const kind of RUN_KIND_IDS) {
      for (const step of RUN_STEPS) {
        for (const p of [place, null]) {
          const href = runHref({ place: p, kind, step });
          const query = Object.fromEntries(
            new URL(href, "https://x.test").searchParams,
          );
          expect(parseRunParams(query)).toEqual({ place: p, kind, step });
        }
      }
    }
    expect(runHref({})).toBe("/inventory/run");
    expect(runHref({ step: "what" })).toBe("/inventory/run");
    expect(runHref({ place: "AB12CD" })).toBe("/inventory/run?place=AB12CD");
    expect(runHref({ place: "AB12CD", kind: "nut", step: "which" })).toBe(
      "/inventory/run?place=AB12CD&kind=nut&step=which",
    );
  });

  it("doneHref and parseDoneParams agree", () => {
    const input = {
      added: ["AB12CD", "EF34GH"],
      had: ["JK56MN"],
      place: "PQ78RS",
      retry: true,
    };
    const href = doneHref(input);
    expect(href).toBe(
      "/inventory/run/done?added=AB12CD,EF34GH&had=JK56MN&place=PQ78RS&retry=1",
    );
    const query = Object.fromEntries(
      new URL(href, "https://x.test").searchParams,
    );
    expect(parseDoneParams(query)).toEqual(input);
    expect(doneHref({ added: [], had: [], place: null, retry: false })).toBe(
      "/inventory/run/done",
    );
    expect(
      parseDoneParams({ added: "ab12cd,zzz,AB12CD,,ef34gh", retry: "0" }),
    ).toEqual({
      added: ["AB12CD", "EF34GH"],
      had: [],
      place: null,
      retry: false,
    });
  });
});

// --- The tick grid ---------------------------------------------------------------------

describe("the tick grid", () => {
  it("marks what the owner has and offers the everyday sizes with the owner's own", () => {
    const split = { thread: "M4", finish: "plain" };
    const existing = [
      existingOf("BHCS Machine Screw", "M4×10", {
        code: "AAAAAA",
        quantity: 14,
      }),
      existingOf("BHCS Machine Screw", "M4×14", {
        code: "BBBBBB",
        quantity: 3,
      }),
    ];
    const grid = tickGrid("machine-screw", split, existing, ["22"]);
    expect(grid.cols.map((c) => c.label)).toEqual(["BHCS", "SHCS", "FHCS"]);
    // the everyday lengths of M4, the owner's 14 and the typed 22, in order
    expect(grid.rows.map((r) => r.key)).toEqual([
      "6",
      "8",
      "10",
      "12",
      "14",
      "16",
      "20",
      "22",
      "25",
      "30",
      "35",
      "40",
    ]);
    expect(grid.rows.map((r) => r.label).slice(0, 2)).toEqual(["×6", "×8"]);
    expect(cellOf(grid, "10", "bhcs")).toMatchObject({
      state: "have",
      have: { code: "AAAAAA", quantity: 14 },
    });
    expect(cellOf(grid, "14", "bhcs").state).toBe("have");
    expect(cellOf(grid, "10", "shcs").state).toBe("free");
    expect(cellOf(grid, "22", "fhcs").state).toBe("free");
    // every cell key is the variant key of the table it belongs to
    expect(cellOf(grid, "10", "bhcs").key).toBe(existing[0]?.key);
    expect(
      grid.cells
        .flat()
        .every((c) => c.key.startsWith("machine-screw|M4|plain|")),
    ).toBe(true);
    // an item of another split is not in this grid
    const other = tickGrid(
      "machine-screw",
      split,
      [existingOf("SHCS Machine Screw", "M3×12")],
      [],
    );
    expect(other.cells.flat().every((c) => c.state === "free")).toBe(true);
    expect(other.rows.map((r) => r.key)).not.toContain("12.5");
  });

  it("a thread with no list of lengths has only the owner's and the typed ones", () => {
    const grid = tickGrid(
      "machine-screw",
      { thread: "M12", finish: "plain" },
      [],
      [],
    );
    expect(grid.rows).toEqual([]);
    const typed = tickGrid(
      "machine-screw",
      { thread: "M12", finish: "plain" },
      [],
      ["40", "30", "40", "x"],
    );
    expect(typed.rows.map((r) => r.key)).toEqual(["30", "40"]);
  });

  it("levers offer the four rows always, and another count only under No number", () => {
    const empty = tickGrid("lever-connector", {}, [], []);
    expect(empty.rows.map((r) => r.label)).toEqual([
      "221",
      "221",
      "222",
      "No number",
    ]);
    expect(empty.rows.map((r) => r.sub)).toEqual([
      "4 mm²",
      "6 mm²",
      undefined,
      undefined,
    ]);
    expect(empty.cols.map((c) => c.label)).toEqual(["2-way", "3-way", "5-way"]);
    expect(empty.cells.flat().every((c) => c.state === "free")).toBe(true);

    const four = existingOf("Lever connector", "4-way", { quantity: 6 });
    expect(four.rowKey).toBe("none");
    const grid = tickGrid("lever-connector", {}, [four], []);
    expect(grid.cols.map((c) => c.label)).toEqual([
      "2-way",
      "3-way",
      "5-way",
      "4-way",
    ]);
    expect(cellOf(grid, "none", "4").state).toBe("have");
    // 4-way exists only under No number: the numbered rows cannot be made
    expect(cellOf(grid, "221-4", "4").state).toBe("none");
    expect(cellOf(grid, "221-6", "4").state).toBe("none");
    expect(cellOf(grid, "222", "4").state).toBe("none");
    expect(cellOf(grid, "221-4", "3").state).toBe("free");
    // a numbered item the owner has shows as a number
    const numbered = existingOf("Wago 221-413", null, {
      quantity: 50,
      code: "CCCCCC",
    });
    const withNumbered = tickGrid("lever-connector", {}, [numbered], []);
    expect(cellOf(withNumbered, "221-4", "3")).toMatchObject({
      state: "have",
      have: { quantity: 50 },
    });
    // there is nothing to type for a lever
    expect(addRow("lever-connector", {}, "7")).toEqual({
      error: expect.any(String),
    });
  });

  it("offers the rows and columns of every other kind", () => {
    const nuts = tickGrid("nut", { finish: "plain" }, [], []);
    expect(nuts.cols.map((c) => c.label)).toEqual([
      "Hex",
      "Nyloc",
      "Square",
      "Flange",
      "Thin",
      "Wing",
      "Dome",
    ]);
    expect(nuts.rows.map((r) => r.key)).toEqual([
      "M2",
      "M2.5",
      "M3",
      "M4",
      "M5",
      "M6",
      "M8",
      "M10",
    ]);
    const washers = tickGrid("washer", { finish: "nylon" }, [], ["M12"]);
    expect(washers.cols.map((c) => c.label)).toEqual([
      "Flat",
      "Spring",
      "Large",
      "Serrated",
    ]);
    expect(washers.rows.map((r) => r.key).slice(-2)).toEqual(["M10", "M12"]);
    const ferrules = tickGrid("ferrule", { form: "insulated" }, [], []);
    expect(ferrules.cols.map((c) => c.label)).toEqual(["Single", "Twin"]);
    expect(ferrules.rows.map((r) => r.label)).toEqual([
      "0.5 mm²",
      "0.75 mm²",
      "1 mm²",
      "1.5 mm²",
      "2.5 mm²",
      "4 mm²",
      "6 mm²",
    ]);
    expect(
      tickGrid("ferrule", { form: "bare" }, [], []).cols.map((c) => c.label),
    ).toEqual(["Single"]);
    expect(
      tickGrid("crimp-terminal", { type: "ring" }, [], []).cols.map(
        (c) => c.label,
      ),
    ).toEqual(["Red", "Blue", "Yellow"]);
    expect(
      tickGrid("crimp-terminal", { type: "butt" }, [], []).rows.map(
        (r) => r.label,
      ),
    ).toEqual(["Splice"]);
    expect(
      tickGrid("crimp-terminal", { type: "female" }, [], ["9.5"]).rows.map(
        (r) => r.label,
      ),
    ).toEqual(["2.8 mm", "4.8 mm", "6.3 mm", "9.5 mm"]);
    const inserts = tickGrid(
      "insert",
      {},
      [existingOf("Heat-set insert", "M3×5×4", { material: "Brass" })],
      ["M2×4×3"],
    );
    expect(inserts.rows.map((r) => r.label)).toEqual(["M2×4×3", "M3×5×4"]);
    expect(inserts.cols.map((c) => c.label)).toEqual(["Count"]);
    expect(inserts.cells.flat().map((c) => c.state)).toEqual(["free", "have"]);
  });

  it("the axes are those the table shows for the same variants", () => {
    for (const kind of RUN_KIND_IDS) {
      for (const split of allSplits(kind)) {
        const grid = tickGrid(
          kind,
          split,
          [],
          kind === "insert" ? ["M3×5×4", "M2.5×6×4", "M4×8×5"] : [],
        );
        const lines = runLines(grid, freeKeys(grid), {}, null);
        const members: TableMember[] = lines.map((line, i) => ({
          id: String(i),
          code: null,
          kind: "part",
          name: line.name,
          spec: line.spec,
          material: line.material,
          pictureChoice: null,
          quantity: 1,
          minQty: null,
          state: "ok",
          place: null,
          placeCount: 0,
        }));
        const [table, ...more] = buildTables(members, {
          narrowed: false,
          elsewhere: new Set(),
        });
        expect(more, `${kind} ${JSON.stringify(split)}`).toEqual([]);
        expect(
          table?.rows.map((r) => [r.key, r.label, r.sub, r.spoken]),
        ).toEqual(grid.rows.map((r) => [r.key, r.label, r.sub, r.spoken]));
        expect(table?.cols.map((c) => [c.key, c.label, c.spoken])).toEqual(
          grid.cols.map((c) => [c.key, c.label, c.spoken]),
        );
        expect(table?.tableKey).toBe(tableKeyOf(kind, split));
      }
    }
  });

  it("All ticks every free cell of a column, and unticks them when all are ticked", () => {
    const grid = tickGrid(
      "machine-screw",
      { thread: "M4", finish: "plain" },
      [existingOf("SHCS Machine Screw", "M4×10", { quantity: 5 })],
      [],
    );
    const shcs = 1;
    const free = grid.cells.flatMap((row) =>
      row[shcs]?.state === "free" ? [row[shcs]?.key as string] : [],
    );
    expect(free).toHaveLength(9); // ten lengths, one of them owned
    const all = toggleColumn(grid, shcs, new Set());
    expect([...all].sort()).toEqual([...free].sort());
    // some ticked: ticks the rest
    const some = toggleColumn(grid, shcs, new Set([free[0] as string]));
    expect(some.size).toBe(9);
    // all ticked: unticks them, and keeps ticks of other columns
    const other = grid.cells[0]?.[0]?.key as string;
    const cleared = toggleColumn(grid, shcs, new Set([...all, other]));
    expect([...cleared]).toEqual([other]);
    // a single tick flips
    expect(toggleTick(new Set(["a"]), "b")).toEqual(new Set(["a", "b"]));
    expect(toggleTick(new Set(["a", "b"]), "a")).toEqual(new Set(["b"]));
    // the input is never changed
    const input = new Set(["a"]);
    toggleTick(input, "b");
    expect(input).toEqual(new Set(["a"]));
  });
});

describe("cellLabels", () => {
  it("speaks a female crimp terminal as the item is named (spade, not blade)", () => {
    const grid = tickGrid("crimp-terminal", { type: "female" }, [], []);
    const spoken = [...cellLabels(grid).values()];
    expect(spoken.length).toBeGreaterThan(0);
    for (const label of spoken) {
      expect(label).toMatch(/female spade/i);
      expect(label).not.toMatch(/blade/i);
    }
    const male = [
      ...cellLabels(
        tickGrid("crimp-terminal", { type: "male" }, [], []),
      ).values(),
    ];
    for (const label of male) expect(label).toMatch(/male blade/i);
    expect(defaultName("crimp-terminal", { type: "female" }, "red")).toBe(
      "Red female spade",
    );
  });

  it("names every crossing that can be made, free or already there, and none that cannot", () => {
    const grid = tickGrid(
      "machine-screw",
      { thread: "M4", finish: "plain" },
      [existingOf("BHCS Machine Screw", "M4×10", { quantity: 14 })],
      [],
    );
    const labels = cellLabels(grid);
    const labelOf = (rowKey: string, colKey: string) =>
      labels.get(cellOf(grid, rowKey, colKey).key);
    expect(labelOf("6", "shcs")).toBe("SHCS M4×6");
    expect(labelOf("10", "bhcs")).toBe("BHCS M4×10");
    expect(labels.size).toBe(grid.rows.length * grid.cols.length);

    const levers = tickGrid("lever-connector", {}, [], []);
    const leverLabels = cellLabels(levers);
    expect(leverLabels.size).toBe(levers.rows.length * levers.cols.length);
    const withFour = tickGrid(
      "lever-connector",
      {},
      [existingOf("Lever connector", "4-way")],
      [],
    );
    const none = withFour.cells.flat().filter((cell) => cell.state === "none");
    expect(none.length).toBeGreaterThan(0);
    for (const cell of none) {
      expect(cellLabels(withFour).has(cell.key)).toBe(false);
    }
  });
});

describe("addRow", () => {
  it("accepts and refuses with the sentences of 4.10", () => {
    const screw = { thread: "M4", finish: "plain" };
    expect(addRow("machine-screw", screw, "14")).toEqual({ rowKey: "14" });
    expect(addRow("machine-screw", screw, " 22 mm ")).toEqual({ rowKey: "22" });
    expect(addRow("machine-screw", screw, "300")).toEqual({ rowKey: "300" });
    for (const bad of ["", "abc", "0", "1", "301", "12.5", "-4"]) {
      expect(addRow("machine-screw", screw, bad), bad).toEqual({
        error: "Type a length in mm, such as 14.",
      });
    }
    expect(addRow("nut", { finish: "plain" }, "M12")).toEqual({
      rowKey: "M12",
    });
    expect(addRow("washer", { finish: "plain" }, "12")).toEqual({
      rowKey: "M12",
    });
    expect(addRow("nut", { finish: "plain" }, "m2.50")).toEqual({
      rowKey: "M2.5",
    });
    for (const bad of ["", "M", "M123", "thread", "M0"]) {
      expect(addRow("nut", { finish: "plain" }, bad), bad).toEqual({
        error: "Type a thread such as M12.",
      });
    }
    expect(addRow("insert", {}, "m3 x 5 x 4")).toEqual({ rowKey: "M3×5×4" });
    // a grade after the size is not part of the row
    expect(addRow("insert", {}, "M3×5×4 A2")).toEqual({ rowKey: "M3×5×4" });
    // an insert's size has three dimensions: no more, no fewer
    for (const bad of [
      "",
      "5",
      "brass",
      "M3×5×4 half",
      "M3",
      "M3x5",
      "M3x4 A2",
      "M3x5x4x9",
    ]) {
      expect(addRow("insert", {}, bad), bad).toEqual({
        error: "Type a size such as M3×5×4.",
      });
    }
    expect(addRow("ferrule", { form: "insulated" }, "0.75")).toEqual({
      rowKey: "0.75",
    });
    expect(addRow("ferrule", { form: "insulated" }, "0,75 mm²")).toEqual({
      rowKey: "0.75",
    });
    expect(addRow("ferrule", { form: "insulated" }, "10")).toEqual({
      rowKey: "10",
    });
    for (const bad of ["", "0.7", "3", "abc"]) {
      expect(addRow("ferrule", { form: "insulated" }, bad), bad).toEqual({
        error: "Type a size such as 0.75.",
      });
    }
    expect(addRow("crimp-terminal", { type: "ring" }, "m4")).toEqual({
      rowKey: "M4",
    });
    expect(addRow("crimp-terminal", { type: "fork" }, "3.5")).toEqual({
      rowKey: "M3.5",
    });
    for (const bad of ["", "M", "abc", "M4.25"]) {
      expect(addRow("crimp-terminal", { type: "ring" }, bad), bad).toEqual({
        error: "Type a stud such as M4.",
      });
    }
    expect(addRow("crimp-terminal", { type: "female" }, "9.5")).toEqual({
      rowKey: "9.5",
    });
    expect(addRow("crimp-terminal", { type: "male" }, "6.3 mm")).toEqual({
      rowKey: "6.3",
    });
    for (const bad of ["", "5", "6.4", "abc"]) {
      expect(addRow("crimp-terminal", { type: "male" }, bad), bad).toEqual({
        error: "Type a tab width: 2.8, 4.8, 6.3 or 9.5.",
      });
    }
    // a butt splice has one row and nothing to type
    expect(addRow("crimp-terminal", { type: "butt" }, "4")).toEqual({
      error: expect.any(String),
    });
  });

  it("a row it accepts is one the grid offers and every line of it reads back", () => {
    const cases: [RunKindId, RunSplit, string][] = [
      ["machine-screw", { thread: "M4", finish: "plain" }, "14"],
      ["machine-screw", { thread: "M12", finish: "black" }, "75"],
      ["nut", { finish: "plain" }, "M12"],
      ["washer", { finish: "brass" }, "M14"],
      ["insert", {}, "M3×5×4 A2"],
      ["insert", {}, "m6 x 9.5 x 8"],
      ["ferrule", { form: "insulated" }, "10"],
      ["crimp-terminal", { type: "fork" }, "M3.5"],
      ["crimp-terminal", { type: "female" }, "9.5"],
    ];
    for (const [kind, split, text] of cases) {
      const added = addRow(kind, split, text);
      if ("error" in added) throw new Error(`${kind} ${text}: ${added.error}`);
      const grid = tickGrid(kind, split, [], [added.rowKey]);
      const row = grid.rows.find(
        (r) => r.key === (kind === "insert" ? r.key : added.rowKey),
      );
      expect(row, `${kind} ${text}`).toBeDefined();
      const lines = runLines(grid, freeKeys(grid), {}, null);
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines)
        expect(readsBack(line), `${kind} ${text} ${line.label}`).toBe(true);
    }
  });
});

// --- Names -----------------------------------------------------------------------------

describe("names", () => {
  const m4 = { thread: "M4", finish: "plain" };
  const ticks = (
    kind: RunKindId,
    split: RunSplit,
    keys: [string, string][],
  ) => {
    const grid = tickGrid(kind, split, [], []);
    return keys.map(([r, c]) => cellOf(grid, r, c));
  };

  it("a sibling in the same column and split is copied", () => {
    const siblings = [
      siblingOf("Socket Head Cap Screw", "M4×12"),
      siblingOf("Socket Head Cap Screw", "M4×16"),
      siblingOf("Socket Cap Screw", "M4×20"),
      siblingOf("Stainless SHCS Machine Screw", "M3×12"),
    ];
    const names = proposeNames(
      "machine-screw",
      m4,
      ticks("machine-screw", m4, [
        ["6", "shcs"],
        ["8", "shcs"],
      ]),
      siblings,
    );
    expect(names).toEqual({
      shcs: { name: "Socket Head Cap Screw", source: "sibling" },
    });
    // ties go to the first by localeCompare
    const tied = proposeNames(
      "machine-screw",
      m4,
      ticks("machine-screw", m4, [["6", "shcs"]]),
      [
        siblingOf("SHCS Screw", "M4×12"),
        siblingOf("Socket Cap Screw", "M4×16"),
      ],
    );
    expect(tied.shcs?.name).toBe("SHCS Screw");
  });

  it("names are counted without regard to case, and the commoner spelling is written", () => {
    const hex = (siblings: string[]) =>
      proposeNames(
        "nut",
        { finish: "plain" },
        ticks("nut", { finish: "plain" }, [["M4", "hex"]]),
        siblings.map((name) => siblingOf(name, "M5")),
      ).hex;
    // one of each: the capital spelling, not the one localeCompare puts first
    expect(hex(["Hex Nut", "hex nut"])).toEqual({
      name: "Hex Nut",
      source: "sibling",
    });
    // two of one spelling and one of the other make three of one name, written as most often
    expect(hex(["hex nut", "Hex Nut", "hex nut"])?.name).toBe("hex nut");
    // another name with two items is still beaten by a name with three
    expect(
      hex(["Hex Nut", "hex nut", "Hex Nut", "Steel Hex Nut", "Steel Hex Nut"])
        ?.name,
    ).toBe("Hex Nut");
  });

  it("a sibling in the same column of another split is copied", () => {
    const siblings = [siblingOf("Stainless SHCS Machine Screw", "M3×12")];
    const names = proposeNames(
      "machine-screw",
      m4,
      ticks("machine-screw", m4, [["6", "shcs"]]),
      siblings,
    );
    expect(names.shcs).toEqual({
      name: "Stainless SHCS Machine Screw",
      source: "sibling",
    });
    // another column is not a sibling of this one
    const hex = proposeNames(
      "nut",
      { finish: "plain" },
      ticks("nut", { finish: "plain" }, [["M4", "hex"]]),
      [siblingOf("Nyloc Lock Nut", "M4")],
    );
    expect(hex.hex).toEqual({ name: "Hex Nut", source: "default" });
    // inserts take the one group
    const insert = proposeNames(
      "insert",
      {},
      [cellOf(tickGrid("insert", {}, [], ["M3×5×4"]), "m3x5x4", "count")],
      [siblingOf("Brass Heat-set insert", "M3×5×4", "Brass")],
    );
    expect(insert.insert).toEqual({
      name: "Brass Heat-set insert",
      source: "sibling",
    });
  });

  it("a head word is swapped (BHCS to SHCS)", () => {
    const siblings = [
      siblingOf("Stainless BHCS Machine Screw", "M4×12"),
      siblingOf("Stainless BHCS Machine Screw", "M4×16"),
    ];
    const names = proposeNames(
      "machine-screw",
      m4,
      ticks("machine-screw", m4, [
        ["6", "shcs"],
        ["8", "fhcs"],
      ]),
      siblings,
    );
    expect(names).toEqual({
      shcs: {
        name: "Stainless SHCS Machine Screw",
        source: "swapped",
        from: "Stainless BHCS Machine Screw",
      },
      fhcs: {
        name: "Stainless FHCS Machine Screw",
        source: "swapped",
        from: "Stainless BHCS Machine Screw",
      },
    });
    // the same split first, then any split
    const split = proposeNames(
      "machine-screw",
      m4,
      ticks("machine-screw", m4, [["6", "shcs"]]),
      [
        siblingOf("Zinc BHCS Machine Screw", "M3×12"),
        siblingOf("Stainless BHCS Machine Screw", "M4×12"),
      ],
    );
    expect(split.shcs?.from).toBe("Stainless BHCS Machine Screw");
    const any = proposeNames(
      "machine-screw",
      m4,
      ticks("machine-screw", m4, [["6", "shcs"]]),
      [siblingOf("Stainless BHCS Machine Screw", "M3×12")],
    );
    expect(any.shcs?.from).toBe("Stainless BHCS Machine Screw");
    // nuts have nothing to swap
    const nut = proposeNames(
      "nut",
      { finish: "plain" },
      ticks("nut", { finish: "plain" }, [["M4", "nyloc"]]),
      [siblingOf("Hex Nut", "M4")],
    );
    expect(nut.nyloc).toEqual({ name: "Nyloc Nut", source: "default" });
  });

  it("a run of nyloc nuts takes the name of the owner's self-locking nut", () => {
    const named = proposeNames(
      "nut",
      { finish: "plain" },
      ticks("nut", { finish: "plain" }, [
        ["M4", "nyloc"],
        ["M5", "nyloc"],
      ]),
      [siblingOf("Self Locking Nut", "M3", "Carbon Steel")],
    );
    expect(named.nyloc).toEqual({
      name: "Self Locking Nut",
      source: "sibling",
    });
    // a self-locking nut that says it is all metal sits in no column: not a sibling
    expect(() => siblingOf("Metal Self Locking Nut", "M3")).toThrow();
  });

  it("a sibling with a digit or that does not read back is passed over", () => {
    // digits: the owner's bag names are shop names, not names to copy
    const bag = [
      siblingOf("M4x12 SHCS Machine Screw (20PCS) - AA059", "M4×12"),
      siblingOf("SHCS Machine Screw 20PCS", "M4×16"),
    ];
    const names = proposeNames(
      "machine-screw",
      m4,
      ticks("machine-screw", m4, [["6", "shcs"]]),
      bag,
    );
    expect(names.shcs).toEqual({
      name: "SHCS Machine Screw",
      source: "default",
    });
    // a name that would read back as another finish
    const black = proposeNames(
      "machine-screw",
      m4,
      ticks("machine-screw", m4, [["6", "shcs"]]),
      [siblingOf("Black SHCS Machine Screw", "M4×12", "Black oxide")],
    );
    expect(black.shcs).toEqual({
      name: "SHCS Machine Screw",
      source: "default",
    });
    // and a swapped name that does not read back is passed over too
    const swapped = proposeNames(
      "machine-screw",
      m4,
      ticks("machine-screw", m4, [["6", "shcs"]]),
      [siblingOf("Black BHCS Machine Screw", "M4×12")],
    );
    expect(swapped.shcs?.source).toBe("default");
    // no sibling at all
    expect(
      proposeNames(
        "machine-screw",
        m4,
        ticks("machine-screw", m4, [["6", "bhcs"]]),
        [],
      ).bhcs,
    ).toEqual({
      name: "BHCS Machine Screw",
      source: "default",
    });
  });

  it("the default of every kind and column", () => {
    const expected: [RunKindId, RunSplit, string, string][] = [
      ["machine-screw", {}, "bhcs", "BHCS Machine Screw"],
      ["machine-screw", {}, "shcs", "SHCS Machine Screw"],
      ["machine-screw", {}, "fhcs", "FHCS Machine Screw"],
      ["nut", {}, "hex", "Hex Nut"],
      ["nut", {}, "nyloc", "Nyloc Nut"],
      ["nut", {}, "square", "Square Nut"],
      ["nut", {}, "flange", "Flange Nut"],
      ["nut", {}, "thin", "Thin Nut"],
      ["nut", {}, "wing", "Wing Nut"],
      ["nut", {}, "dome", "Dome Nut"],
      ["washer", {}, "flat", "Flat Washer"],
      ["washer", {}, "spring", "Spring Washer"],
      ["washer", {}, "large", "Large Washer"],
      ["washer", {}, "serrated", "Serrated Washer"],
      ["insert", {}, "insert", "Heat-set insert"],
      ["lever-connector", {}, "numbered", "Wago lever connector"],
      ["lever-connector", {}, "none", "Lever connector"],
      ["ferrule", { form: "insulated" }, "single", "Bootlace ferrule"],
      ["ferrule", { form: "insulated" }, "twin", "Twin ferrule"],
      ["ferrule", { form: "bare" }, "single", "Uninsulated ferrule"],
      ["crimp-terminal", { type: "ring" }, "red", "Red ring terminal"],
      ["crimp-terminal", { type: "ring" }, "blue", "Blue ring terminal"],
      ["crimp-terminal", { type: "ring" }, "yellow", "Yellow ring terminal"],
      ["crimp-terminal", { type: "fork" }, "red", "Red fork terminal"],
      ["crimp-terminal", { type: "butt" }, "blue", "Blue butt splice"],
      ["crimp-terminal", { type: "female" }, "yellow", "Yellow female spade"],
      ["crimp-terminal", { type: "male" }, "red", "Red male blade"],
    ];
    for (const [kind, split, group, name] of expected) {
      expect(defaultName(kind, split, group), `${kind} ${group}`).toBe(name);
    }
    // the materials written when the field is empty
    expect(defaultMaterial("machine-screw", { finish: "plain" })).toBeNull();
    expect(defaultMaterial("machine-screw", { finish: "black" })).toBe(
      "Black oxide",
    );
    expect(defaultMaterial("machine-screw", { finish: "brass" })).toBe("Brass");
    expect(defaultMaterial("nut", { finish: "nylon" })).toBe("Nylon");
    expect(defaultMaterial("insert", {})).toBe("Brass");
    expect(defaultMaterial("ferrule", { form: "bare" })).toBeNull();
    expect(defaultMaterial("lever-connector", {})).toBeNull();
    // and the sizes written (4.10 "Size text written")
    const spec = (
      kind: RunKindId,
      split: RunSplit,
      row: string,
      col: string,
    ) => {
      const grid = tickGrid(kind, split, [], kind === "insert" ? [row] : []);
      const line = runLines(
        grid,
        new Set([
          cellOf(grid, kind === "insert" ? (grid.rows[0]?.key ?? "") : row, col)
            .key,
        ]),
        {},
        null,
      )[0];
      return line?.spec;
    };
    expect(
      spec("machine-screw", { thread: "M4", finish: "plain" }, "6", "shcs"),
    ).toBe("M4×6");
    expect(spec("nut", { finish: "plain" }, "M3", "hex")).toBe("M3");
    expect(spec("insert", {}, "M3×5×4", "count")).toBe("M3×5×4");
    expect(spec("lever-connector", {}, "221-4", "5")).toBe("221-415");
    expect(spec("lever-connector", {}, "none", "3")).toBe("3-way");
    expect(spec("ferrule", { form: "insulated" }, "0.75", "single")).toBe(
      "0.75 mm²",
    );
    expect(spec("ferrule", { form: "insulated" }, "0.75", "twin")).toBe(
      "2 x 0.75 mm²",
    );
    expect(spec("crimp-terminal", { type: "ring" }, "M4", "red")).toBe("M4");
    expect(spec("crimp-terminal", { type: "female" }, "6.3", "red")).toBe(
      "6.3 mm",
    );
    expect(spec("crimp-terminal", { type: "butt" }, "all", "red")).toBeNull();
  });
});

describe("every offered cell reads back", () => {
  it("every offered cell of every kind and split reads back as its variant", () => {
    let count = 0;
    for (const kind of RUN_KIND_IDS) {
      for (const split of allSplits(kind)) {
        const added =
          kind === "insert"
            ? ["M3×5×4", "M2×4×3", "M2.5×5×4", "M5×8×6", "M6×9.5×8"]
            : [];
        const grid = tickGrid(kind, split, [], added);
        const keys = freeKeys(grid);
        expect(keys.size, `${kind} ${JSON.stringify(split)}`).toBeGreaterThan(
          0,
        );
        const lines = runLines(grid, keys, {}, null);
        expect(lines).toHaveLength(keys.size);
        expect(new Set(lines.map((l) => l.key)).size).toBe(lines.length);
        for (const line of lines) {
          count++;
          const where = `${kind} ${JSON.stringify(split)} ${line.label}`;
          expect(readsBack(line), where).toBe(true);
          // as stored: createItem writes the size in its display form
          expect(
            readsBack({
              ...line,
              spec: line.spec === null ? null : formatSpec(line.spec),
            }),
            `${where} (stored)`,
          ).toBe(true);
          expect(keys.has(line.key)).toBe(true);
          expect(line.kind).toBe("part");
        }
      }
    }
    // the specification asks for 159 lines or more
    expect(count).toBeGreaterThanOrEqual(159);
  });

  it("a typed material is written with its whitespace collapsed", () => {
    const grid = tickGrid("machine-screw", { thread: "M4" }, [], []);
    const keys = new Set([cellOf(grid, "6", "shcs").key]);
    for (const typed of ["Black  oxide", " Black\toxide ", "Black \n oxide"]) {
      expect(runLines(grid, keys, {}, typed)[0]?.material).toBe("Black oxide");
    }
    expect(runLines(grid, keys, {}, "  ")[0]?.material).toBeNull();
  });

  it("a typed material that changes the finish fails readsBack", () => {
    const split = { thread: "M4", finish: "plain" };
    const grid = tickGrid("machine-screw", split, [], []);
    const keys = new Set([
      cellOf(grid, "6", "shcs").key,
      cellOf(grid, "8", "shcs").key,
    ]);
    // a plain metal word keeps the finish
    for (const lines of [
      runLines(grid, keys, {}, "Stainless steel A2"),
      runLines(grid, keys, {}, ""),
    ]) {
      expect(lines.every(readsBack)).toBe(true);
    }
    // a material of another finish does not
    for (const material of [
      "Black oxide",
      "Brass",
      "Nylon",
      "Anodised aluminium",
    ]) {
      const lines = runLines(grid, keys, {}, material);
      expect(lines[0]?.material).toBe(material);
      expect(
        lines.some((l) => !readsBack(l)),
        material,
      ).toBe(true);
    }
    // and the same material on the finish it names reads back
    const black = tickGrid(
      "machine-screw",
      { thread: "M4", finish: "black" },
      [],
      [],
    );
    const blackLines = runLines(
      black,
      new Set([cellOf(black, "6", "shcs").key]),
      {},
      "Black oxide",
    );
    expect(blackLines.every(readsBack)).toBe(true);
    // a name that reads as another variant fails too
    const wrongName = runLines(grid, keys, { shcs: "Button Head Screw" }, null);
    expect(wrongName.every((l) => !readsBack(l))).toBe(true);
  });
});

describe("runLines", () => {
  it("orders column by column, each smallest first", () => {
    const grid = tickGrid(
      "machine-screw",
      { thread: "M4", finish: "plain" },
      [],
      ["14"],
    );
    const ticked = new Set([
      cellOf(grid, "30", "shcs").key,
      cellOf(grid, "6", "fhcs").key,
      cellOf(grid, "14", "shcs").key,
      cellOf(grid, "8", "bhcs").key,
      cellOf(grid, "6", "shcs").key,
      cellOf(grid, "10", "bhcs").key,
    ]);
    const lines = runLines(grid, ticked, { shcs: "SHCS Screw" }, null);
    expect(lines.map((l) => l.label)).toEqual([
      "BHCS M4×8",
      "BHCS M4×10",
      "SHCS M4×6",
      "SHCS M4×14",
      "SHCS M4×30",
      "FHCS M4×6",
    ]);
    expect(lines.map((l) => l.name)).toEqual([
      "BHCS Machine Screw",
      "BHCS Machine Screw",
      "SHCS Screw",
      "SHCS Screw",
      "SHCS Screw",
      "FHCS Machine Screw",
    ]);
    expect(lines.map((l) => l.short)).toEqual([
      "M4×8",
      "M4×10",
      "M4×6",
      "M4×14",
      "M4×30",
      "M4×6",
    ]);
    expect(lines.every((l) => l.material === null)).toBe(true);
    // a cell the owner has is never a line, ticked or not
    const have = tickGrid(
      "machine-screw",
      { thread: "M4", finish: "plain" },
      [existingOf("SHCS Machine Screw", "M4×6")],
      [],
    );
    expect(
      runLines(have, new Set([cellOf(have, "6", "shcs").key]), {}, null),
    ).toEqual([]);
    // a typed material goes on every line, in place of the finish's word
    const black = tickGrid(
      "machine-screw",
      { thread: "M4", finish: "black" },
      [],
      [],
    );
    const key = new Set([cellOf(black, "6", "bhcs").key]);
    expect(runLines(black, key, {}, null)[0]?.material).toBe("Black oxide");
    expect(runLines(black, key, {}, "  Blackened steel ")[0]?.material).toBe(
      "Blackened steel",
    );
  });

  it("the lines of the other kinds carry their own labels and sizes", () => {
    const levers = tickGrid("lever-connector", {}, [], []);
    const lines = runLines(
      levers,
      new Set([
        cellOf(levers, "221-4", "2").key,
        cellOf(levers, "none", "3").key,
        cellOf(levers, "222", "5").key,
      ]),
      {},
      null,
    );
    expect(lines.map((l) => [l.name, l.spec, l.label])).toEqual([
      ["Wago lever connector", "221-412", "221-412"],
      ["Lever connector", "3-way", "Lever connector 3-way"],
      ["Wago lever connector", "222-415", "222-415"],
    ]);
    const butt = tickGrid("crimp-terminal", { type: "butt" }, [], []);
    const line = runLines(
      butt,
      new Set([cellOf(butt, "all", "red").key]),
      {},
      null,
    )[0];
    expect(line).toMatchObject({
      name: "Red butt splice",
      spec: null,
      short: "Splice",
      label: "Red butt splice",
    });
  });
});

// --- The split and the box --------------------------------------------------------------

describe("the defaults", () => {
  const sib = (
    thread: string,
    boxId: string | null,
  ): Sibling & { boxId: string | null } => ({
    name: "SHCS Machine Screw",
    split: { thread, finish: "plain" },
    colKey: "shcs",
    boxId,
  });

  it("chooseSplit: the most common thread in the box, else overall, else M3", () => {
    const siblings = [
      sib("M3", "a"),
      sib("M3", "a"),
      sib("M4", "b"),
      sib("M4", "b"),
      sib("M4", "b"),
      sib("M5", null),
    ];
    expect(chooseSplit("machine-screw", siblings, "a")).toEqual({
      thread: "M3",
      finish: "plain",
    });
    expect(chooseSplit("machine-screw", siblings, "b")).toEqual({
      thread: "M4",
      finish: "plain",
    });
    // a box with none of the kind: the most common overall
    expect(chooseSplit("machine-screw", siblings, "c")).toEqual({
      thread: "M4",
      finish: "plain",
    });
    expect(chooseSplit("machine-screw", siblings, null)).toEqual({
      thread: "M4",
      finish: "plain",
    });
    // nothing at all
    expect(chooseSplit("machine-screw", [], "a")).toEqual({
      thread: "M3",
      finish: "plain",
    });
    // a tie goes to the smaller thread
    expect(
      chooseSplit("machine-screw", [sib("M10", null), sib("M4", null)], null)
        .thread,
    ).toBe("M4");
    // the others
    expect(chooseSplit("nut", siblings, "a")).toEqual({ finish: "plain" });
    expect(chooseSplit("washer", [], null)).toEqual({ finish: "plain" });
    expect(chooseSplit("insert", [], null)).toEqual({ finish: "plain" });
    expect(chooseSplit("ferrule", [], null)).toEqual({ form: "insulated" });
    expect(chooseSplit("crimp-terminal", [], null)).toEqual({ type: "ring" });
    expect(chooseSplit("lever-connector", [], null)).toEqual({});
  });

  it("suggestBox: the box with most of the kind", () => {
    expect(suggestBox([])).toBeNull();
    expect(suggestBox([{ boxId: null, boxName: null }])).toBeNull();
    expect(
      suggestBox([
        { boxId: "a", boxName: "Box 05" },
        { boxId: "b", boxName: "Box 06" },
        { boxId: "b", boxName: "Box 06" },
        { boxId: null, boxName: null },
        { boxId: null, boxName: null },
        { boxId: null, boxName: null },
      ]),
    ).toBe("b");
    // a tie goes to the box named first
    expect(
      suggestBox([
        { boxId: "z", boxName: "Box 01" },
        { boxId: "a", boxName: "Box 02" },
      ]),
    ).toBe("z");
  });
});

// --- Placing -----------------------------------------------------------------------------

const cells = (n: number, cols = 3, used: number[] = []): RunCompartment[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `c${i}`,
    name: `${String.fromCharCode(65 + (i % cols))}${Math.floor(i / cols) + 1}`,
    rowIdx: Math.floor(i / cols),
    colIdx: i % cols,
    used: used.includes(i),
    holds: used.includes(i) ? `Hex Nut M${i}` : null,
  }));

const run = (state: Placing, ...actions: PlaceAction[]) =>
  actions.reduce(placeReducer, state);
const tap = (compartment: RunCompartment): PlaceAction => ({
  type: "tap",
  compartment,
});

describe("placeReducer", () => {
  const map = cells(6, 3, [1]);
  const queue = ["k1", "k2", "k3", "k4"];

  it("tap places the next waiting line, with its number in the queue", () => {
    const state = run(
      startPlacing(queue),
      tap(map[0] as RunCompartment),
      tap(map[2] as RunCompartment),
    );
    expect(state.placed).toEqual({
      k1: { locationId: "c0", share: false, order: 1 },
      k2: { locationId: "c2", share: false, order: 2 },
    });
    expect(state.history.map((h) => h.type)).toEqual(["place", "place"]);
  });

  it("tap on a placed one gives the line back to its place in the order", () => {
    const first = run(
      startPlacing(queue),
      tap(map[0] as RunCompartment),
      tap(map[2] as RunCompartment),
      tap(map[3] as RunCompartment),
    );
    const back = placeReducer(first, tap(map[2] as RunCompartment));
    expect(Object.keys(back.placed)).toEqual(["k1", "k3"]);
    // k2 waits again, and is the next to be placed (not k4)
    const again = placeReducer(back, tap(map[4] as RunCompartment));
    expect(again.placed.k2).toEqual({
      locationId: "c4",
      share: false,
      order: 2,
    });
    expect(again.placed.k3?.order).toBe(3);
  });

  it("a tap on a compartment two lines share gives back the latest of them", () => {
    // Two lines in one compartment (the state after a refusal and "Put it there too").
    const shared: Placing = {
      ...startPlacing(queue),
      placed: {
        k1: { locationId: "c1", share: true, order: 1 },
        k2: { locationId: "c1", share: true, order: 2 },
      },
    };
    const back = placeReducer(shared, tap(map[1] as RunCompartment));
    expect(Object.keys(back.placed)).toEqual(["k1"]);
    expect(placeReducer(back, tap(map[1] as RunCompartment)).placed).toEqual(
      {},
    );
  });

  it("fillCandidates are the empty ones after the last placed, and Fill takes just those", () => {
    const state = run(startPlacing(queue), tap(map[3] as RunCompartment));
    expect(fillCandidates(state, map).map((c) => c.id)).toEqual(["c4", "c5"]);
    expect(
      fillCandidates(run(state, { type: "fill", compartments: map }), map),
    ).toEqual([]);
    // every empty one is before the last placed: nothing to fill, and Fill changes nothing
    const late = run(startPlacing(queue), tap(map[5] as RunCompartment));
    expect(fillCandidates(late, map)).toEqual([]);
    expect(placeReducer(late, { type: "fill", compartments: map })).toEqual(
      late,
    );
  });

  it("a used one asks, confirm shares, cancel keeps the queue", () => {
    const asked = run(startPlacing(queue), tap(map[1] as RunCompartment));
    expect(asked.pending).toEqual({
      key: "k1",
      locationId: "c1",
      holds: "Hex Nut M1",
    });
    expect(asked.placed).toEqual({});
    // a tap while the question is open does nothing
    expect(placeReducer(asked, tap(map[0] as RunCompartment))).toBe(asked);
    const cancelled = placeReducer(asked, { type: "cancel" });
    expect(cancelled.pending).toBeNull();
    expect(cancelled.placed).toEqual({});
    expect(cancelled.history).toEqual([]);
    expect(placeReducer(cancelled, { type: "cancel" })).toBe(cancelled);
    const shared = placeReducer(asked, { type: "confirm" });
    expect(shared.pending).toBeNull();
    expect(shared.placed.k1).toEqual({
      locationId: "c1",
      share: true,
      order: 1,
    });
    // a confirm with no question does nothing
    expect(placeReducer(shared, { type: "confirm" })).toBe(shared);
    // tapping the shared compartment gives its line back
    expect(placeReducer(shared, tap(map[1] as RunCompartment)).placed).toEqual(
      {},
    );
  });

  it("a second line may share a compartment this run placed only through the sheet", () => {
    const one = run(startPlacing(queue), tap(map[0] as RunCompartment));
    // the compartment is placed by this run: a tap gives it back, it never doubles
    expect(
      Object.keys(placeReducer(one, tap(map[0] as RunCompartment)).placed),
    ).toEqual([]);
  });

  it("undo walks back, one step at a time", () => {
    let state = run(
      startPlacing(queue),
      tap(map[0] as RunCompartment),
      { type: "skip" },
      tap(map[2] as RunCompartment),
      tap(map[0] as RunCompartment), // gives k1 back
    );
    expect(Object.keys(state.placed)).toEqual(["k3"]);
    expect([...state.skipped]).toEqual(["k2"]);
    state = placeReducer(state, { type: "undo" }); // takes the give-back back
    expect(state.placed.k1).toEqual({
      locationId: "c0",
      share: false,
      order: 1,
    });
    state = placeReducer(state, { type: "undo" }); // k3 unplaced
    expect(Object.keys(state.placed)).toEqual(["k1"]);
    state = placeReducer(state, { type: "undo" }); // the skip
    expect([...state.skipped]).toEqual([]);
    state = placeReducer(state, { type: "undo" });
    expect(state.placed).toEqual({});
    expect(placeReducer(state, { type: "undo" })).toBe(state);
    // undo while a question is open closes the question only
    const asked = run(
      startPlacing(queue),
      tap(map[0] as RunCompartment),
      tap(map[1] as RunCompartment),
    );
    const undone = placeReducer(asked, { type: "undo" });
    expect(undone.pending).toBeNull();
    expect(Object.keys(undone.placed)).toEqual(["k1"]);
  });

  it("skip gives the current line no place, and does nothing when none waits", () => {
    let state = run(
      startPlacing(["a", "b"]),
      { type: "skip" },
      { type: "skip" },
    );
    expect([...state.skipped]).toEqual(["a", "b"]);
    expect(placeReducer(state, { type: "skip" })).toBe(state);
    expect(placeReducer(state, tap(map[0] as RunCompartment))).toBe(state);
    state = run(startPlacing(["a", "b"]), tap(map[0] as RunCompartment), {
      type: "skip",
    });
    expect(state.placed.a?.locationId).toBe("c0");
    expect([...state.skipped]).toEqual(["b"]);
  });

  it("release gives one line back whichever compartment it is in, and undo puts it back", () => {
    const first = run(
      startPlacing(queue),
      tap(map[0] as RunCompartment),
      tap(map[2] as RunCompartment),
    );
    const released = placeReducer(first, { type: "release", key: "k1" });
    expect(Object.keys(released.placed)).toEqual(["k2"]);
    expect(nextLine(released)).toBe("k1");
    expect(placeReducer(released, { type: "release", key: "k1" })).toBe(
      released,
    );
    const undone = placeReducer(released, { type: "undo" });
    expect(undone.placed.k1).toEqual({
      locationId: "c0",
      share: false,
      order: 1,
    });
  });

  it("share turns a placed line into a shared one, and ignores a line that is not placed", () => {
    const first = run(startPlacing(queue), tap(map[0] as RunCompartment));
    const shared = placeReducer(first, { type: "share", key: "k1" });
    expect(shared.placed.k1?.share).toBe(true);
    expect(shared.history).toEqual(first.history);
    expect(placeReducer(first, { type: "share", key: "k9" })).toBe(first);
  });

  it("reset starts again", () => {
    const state = run(startPlacing(queue), tap(map[0] as RunCompartment));
    expect(placeReducer(state, { type: "reset", queue: ["x"] })).toEqual(
      startPlacing(["x"]),
    );
  });

  it("fill goes row by row after the last placed, passes used and placed, takes a merged compartment once, leaves what does not fit waiting", () => {
    // 2 rows of 3, B1 holds something. Three lines.
    const grid = cells(6, 3, [1]);
    const shuffled = [
      grid[4],
      grid[0],
      grid[5],
      grid[2],
      grid[1],
      grid[3],
    ] as RunCompartment[];
    const fromStart = placeReducer(startPlacing(["a", "b", "c"]), {
      type: "fill",
      compartments: shuffled,
    });
    expect(
      Object.fromEntries(
        Object.entries(fromStart.placed).map(([k, v]) => [k, v.locationId]),
      ),
    ).toEqual({
      a: "c0",
      b: "c2",
      c: "c3",
    });
    expect(fromStart.history.map((h) => h.type)).toEqual([
      "place",
      "place",
      "place",
    ]);
    // after the last compartment this run placed
    const after = run(
      startPlacing(["a", "b", "c"]),
      tap(grid[2] as RunCompartment),
      { type: "fill", compartments: grid },
    );
    expect(
      Object.fromEntries(
        Object.entries(after.placed).map(([k, v]) => [k, v.locationId]),
      ),
    ).toEqual({
      a: "c2",
      b: "c3",
      c: "c4",
    });
    // what does not fit stays waiting
    const short = placeReducer(startPlacing(["a", "b", "c", "d", "e", "f"]), {
      type: "fill",
      compartments: grid,
    });
    expect(Object.keys(short.placed)).toEqual(["a", "b", "c", "d", "e"]);
    expect(short.queue.filter((k) => !short.placed[k])).toEqual(["f"]);
    // skipped lines stay skipped; none waiting changes nothing
    const skipped = run(
      startPlacing(["a", "b"]),
      { type: "skip" },
      { type: "fill", compartments: grid },
    );
    expect(Object.keys(skipped.placed)).toEqual(["b"]);
    expect(placeReducer(skipped, { type: "fill", compartments: grid })).toBe(
      skipped,
    );
    // a merged compartment is one entry in the list: one line goes to it
    const merged: RunCompartment[] = [
      {
        id: "m",
        name: "A1-B2",
        rowIdx: 0,
        colIdx: 0,
        used: false,
        holds: null,
      },
      { id: "n", name: "C1", rowIdx: 0, colIdx: 2, used: false, holds: null },
    ];
    const both = placeReducer(startPlacing(["a", "b", "c"]), {
      type: "fill",
      compartments: merged,
    });
    expect(
      Object.fromEntries(
        Object.entries(both.placed).map(([k, v]) => [k, v.locationId]),
      ),
    ).toEqual({ a: "m", b: "n" });
    // no question open while filling
    const asked = run(startPlacing(["a"]), tap(grid[1] as RunCompartment));
    expect(placeReducer(asked, { type: "fill", compartments: grid })).toBe(
      asked,
    );
  });

  it("emptyCount", () => {
    const grid = cells(6, 3, [1, 4]);
    expect(emptyCount(startPlacing(["a"]), grid)).toBe(4);
    const state = run(startPlacing(["a", "b"]), tap(grid[0] as RunCompartment));
    expect(emptyCount(state, grid)).toBe(3);
    // a shared compartment was never empty
    const shared = run(startPlacing(["a"]), tap(grid[1] as RunCompartment), {
      type: "confirm",
    });
    expect(emptyCount(shared, grid)).toBe(4);
    expect(emptyCount(startPlacing([]), [])).toBe(0);
  });
});

// --- The request -------------------------------------------------------------------------

describe("toRunInput", () => {
  const lines: RunLine[] = ["a", "b", "c"].map((key) => ({
    key,
    kind: "part",
    name: `Name ${key}`,
    spec: "M3",
    material: key === "a" ? "Brass" : null,
    label: key,
    short: key,
  }));

  it("quantities only with a place, share for a plain place and for confirmed shares", () => {
    const map = cells(4, 2, [1]);
    const placing = run(
      startPlacing(["a", "b", "c"]),
      tap(map[0] as RunCompartment),
      tap(map[1] as RunCompartment),
      { type: "confirm" },
      { type: "skip" },
    );
    const input = toRunInput(
      lines,
      placing,
      { a: 5, b: 0, c: 99 },
      { id: "box", isBox: true },
    );
    expect(input.lines).toEqual([
      {
        kind: "part",
        name: "Name a",
        spec: "M3",
        material: "Brass",
        category: null,
        placement: { locationId: "c0", quantity: 5, share: false },
      },
      {
        kind: "part",
        name: "Name b",
        spec: "M3",
        material: null,
        category: null,
        placement: { locationId: "c1", quantity: 0, share: true },
      },
      // skipped: no place, so no quantity, whatever was typed
      {
        kind: "part",
        name: "Name c",
        spec: "M3",
        material: null,
        category: null,
        placement: null,
      },
    ]);
    // a line still waiting has no place either
    const waiting = toRunInput(
      lines,
      startPlacing(["a", "b", "c"]),
      { a: 4 },
      { id: "box", isBox: true },
    );
    expect(waiting.lines.every((l) => l.placement === null)).toBe(true);
    // a plain place takes every line, shared, with a quantity (empty means 0)
    const plain = toRunInput(
      lines,
      startPlacing(["a", "b", "c"]),
      { a: 7, c: Number.NaN },
      { id: "shelf", isBox: false },
    );
    expect(plain.lines.map((l) => l.placement)).toEqual([
      { locationId: "shelf", quantity: 7, share: true },
      { locationId: "shelf", quantity: 0, share: true },
      { locationId: "shelf", quantity: 0, share: true },
    ]);
    // no place at all: no placement
    const none = toRunInput(lines, placing, { a: 5 }, null);
    expect(none.lines.every((l) => l.placement === null)).toBe(true);
    // quantities are whole numbers within the limits
    const odd = toRunInput(
      lines,
      startPlacing([]),
      { a: 2.9, b: -3, c: 5e9 },
      { id: "shelf", isBox: false },
    );
    expect(odd.lines.map((l) => l.placement?.quantity)).toEqual([
      2, 0, 1_000_000_000,
    ]);
  });
});
