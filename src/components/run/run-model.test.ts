import { describe, expect, it } from "vitest";
import {
  type RunCompartment,
  runLines,
  type TickGrid,
  tickGrid,
} from "@/lib/item-run";
import { partDrawing } from "@/lib/part-picture/drawing";
import {
  blockingIssue,
  capTicks,
  changeQuestion,
  changeSplit,
  checkIntro,
  checkLines,
  columnSample,
  doneWords,
  groupLabel,
  groupsOf,
  initialRunState,
  issueCanShare,
  issueSentence,
  nameProblem,
  offeredPlaces,
  placingFor,
  quantityText,
  quantityValue,
  resolvePlace,
  runReducer,
  sourceLine,
  splitControls,
  splitFieldErrors,
} from "./run-model";

const screws = (): TickGrid =>
  tickGrid("machine-screw", { thread: "M4", finish: "plain" }, [], []);
const keyOf = (grid: TickGrid, rowKey: string, colKey: string) => {
  const cell = grid.cells
    .flat()
    .find((c) => c.rowKey === rowKey && c.colKey === colKey);
  if (!cell) throw new Error(`no cell ${rowKey} ${colKey}`);
  return cell.key;
};

describe("the chips that choose a split", () => {
  it("machine screws have a Thread row with the owner's own threads in order, and a Finish row", () => {
    const controls = splitControls(
      "machine-screw",
      { thread: "M4", finish: "plain" },
      ["M3", "M12", "M7"],
    );
    expect(controls.map((c) => c.label)).toEqual(["Thread", "Finish"]);
    expect(controls[0]?.options.map((o) => o.value)).toEqual([
      "M2",
      "M2.5",
      "M3",
      "M4",
      "M5",
      "M6",
      "M7",
      "M8",
      "M10",
      "M12",
    ]);
    expect(controls[0]?.value).toBe("M4");
    expect(controls[1]?.options.map((o) => o.label)).toEqual([
      "Plain",
      "Black",
      "Brass",
    ]);
  });

  it("the other kinds offer what 4.10 lists and no more", () => {
    expect(
      splitControls("nut", { finish: "nylon" })[0]?.options.map((o) => o.label),
    ).toEqual(["Plain", "Black", "Brass", "Nylon"]);
    expect(splitControls("washer", {})[0]?.value).toBe("plain");
    expect(
      splitControls("ferrule", { form: "bare" })[0]?.options.map(
        (o) => o.label,
      ),
    ).toEqual(["Insulated", "Uninsulated"]);
    expect(
      splitControls("crimp-terminal", { type: "butt" })[0]?.options.map(
        (o) => o.label,
      ),
    ).toEqual(["Ring", "Fork", "Butt splice", "Female blade", "Male blade"]);
    expect(splitControls("insert", {})).toEqual([]);
    expect(splitControls("lever-connector", {})).toEqual([]);
  });

  it("changes one part of the split and asks with the words of 4.10", () => {
    expect(
      changeSplit({ thread: "M4", finish: "plain" }, "thread", "M5"),
    ).toEqual({ thread: "M5", finish: "plain" });
    expect(changeSplit({ form: "insulated" }, "form", "bare")).toEqual({
      form: "bare",
    });
    expect(changeQuestion("M5", 8)).toEqual({
      title: "Change to M5?",
      description: "The 8 ticked sizes are cleared.",
    });
    expect(changeQuestion("Black", 1)).toEqual({
      title: "Change to Black?",
      description: "The 1 ticked size is cleared.",
    });
  });
});

describe("ticking", () => {
  it("a run holds at most 48 lines: new ticks are taken in grid order until it is full", () => {
    const order = Array.from({ length: 60 }, (_, i) => `k${i}`);
    const before = new Set(order.slice(0, 40));
    const after = new Set(order.slice(0, 60));
    const capped = capTicks(before, after, order);
    expect(capped.size).toBe(48);
    expect(capped.has("k0")).toBe(true);
    expect(capped.has("k47")).toBe(true);
    expect(capped.has("k48")).toBe(false);
    // Under the cap nothing changes.
    expect([...capTicks(new Set(), new Set(["k3"]), order)]).toEqual(["k3"]);
  });

  it("the reducer ticks, ticks a column and never goes past 48", () => {
    const grid = tickGrid("nut", { finish: "plain" }, [], []);
    let state = initialRunState("nut");
    state = runReducer(state, {
      type: "tick",
      key: keyOf(grid, "M3", "hex"),
      grid,
    });
    expect(state.ticked.size).toBe(1);
    state = runReducer(state, { type: "tick-column", col: 0, grid });
    expect(state.ticked.size).toBe(grid.rows.length);
    state = runReducer(state, { type: "tick-column", col: 0, grid });
    expect(state.ticked.size).toBe(0);
    // Seven columns of eight rows is 56 cells: the 49th tick is refused.
    for (let col = 0; col < grid.cols.length; col++) {
      state = runReducer(state, { type: "tick-column", col, grid });
    }
    expect(state.ticked.size).toBe(48);
  });

  it("changing the split clears ticks, added rows and the names typed, and keeps the material", () => {
    const grid = screws();
    let state = initialRunState("machine-screw");
    state = runReducer(state, {
      type: "tick",
      key: keyOf(grid, "8", "shcs"),
      grid,
    });
    state = runReducer(state, { type: "add-row", rowKey: "14" });
    state = runReducer(state, { type: "add-row", rowKey: "14" });
    expect(state.added).toEqual(["14"]);
    state = runReducer(state, { type: "name", group: "shcs", text: "Socket" });
    state = runReducer(state, { type: "material", text: "Zinc" });
    state = runReducer(state, {
      type: "split",
      split: { thread: "M5", finish: "plain" },
    });
    expect(state.split).toEqual({ thread: "M5", finish: "plain" });
    expect(state.ticked.size).toBe(0);
    expect(state.added).toEqual([]);
    expect(state.nameEdits).toEqual({});
    expect(state.material).toBe("Zinc");
  });

  it("after a lost answer the sizes, names and material cannot change, so a second press cannot make a size twice", () => {
    const grid = screws();
    let state = initialRunState("machine-screw");
    state = runReducer(state, {
      type: "tick",
      key: keyOf(grid, "8", "shcs"),
      grid,
    });
    state = runReducer(state, { type: "retried" });
    for (const action of [
      { type: "tick", key: keyOf(grid, "6", "shcs"), grid },
      { type: "tick-column", col: 0, grid },
      { type: "add-row", rowKey: "99" },
      { type: "name", group: "shcs", text: "Socket" },
      { type: "material", text: "Zinc" },
      { type: "split", split: { thread: "M5", finish: "plain" } },
    ] as const) {
      expect(runReducer(state, action), action.type).toBe(state);
    }
    // the quantity and the place can still be set
    expect(
      runReducer(state, { type: "quantity", key: "k", text: "3" }).quantities,
    ).toEqual({ k: "3" });
  });

  it("choosing a kind starts a run with nothing left of an old one", () => {
    const grid = screws();
    let state = initialRunState("machine-screw");
    state = runReducer(state, {
      type: "tick",
      key: keyOf(grid, "8", "shcs"),
      grid,
    });
    state = runReducer(state, { type: "retried" });
    state = runReducer(state, { type: "quantity", key: "k", text: "12" });
    expect(runReducer(state, { type: "kind", kind: "nut" })).toEqual(
      initialRunState("nut"),
    );
  });
});

describe("names", () => {
  it("labels the name groups as the table's columns, and the lever and insert groups by words", () => {
    const grid = screws();
    expect(groupLabel(grid, "shcs")).toBe("SHCS");
    expect(groupLabel(tickGrid("insert", {}, [], []), "insert")).toBe("Insert");
    const levers = tickGrid("lever-connector", {}, [], []);
    expect(groupLabel(levers, "numbered")).toBe("Numbered");
    expect(groupLabel(levers, "none")).toBe("No number");
    expect(groupLabel(tickGrid("ferrule", {}, [], []), "twin")).toBe("Twin");
  });

  it("lists the groups of the ticked cells, column by column", () => {
    const grid = screws();
    const ticked = new Set([
      keyOf(grid, "10", "shcs"),
      keyOf(grid, "8", "bhcs"),
      keyOf(grid, "6", "shcs"),
    ]);
    expect(groupsOf(grid, ticked)).toEqual(["bhcs", "shcs"]);
  });

  it("says where a name came from, and nothing once it is the owner's own", () => {
    expect(
      sourceLine({ name: "SHCS Machine Screw", source: "sibling" }, false),
    ).toBe("They follow your SHCS Machine Screw items.");
    expect(
      sourceLine(
        {
          name: "SHCS Machine Screw",
          source: "swapped",
          from: "BHCS Machine Screw",
        },
        false,
      ),
    ).toBe("Made from your BHCS Machine Screw items.");
    expect(sourceLine({ name: "x", source: "default" }, false)).toBe(
      "Bindex's usual name for these.",
    );
    expect(sourceLine({ name: "x", source: "default" }, true)).toBeNull();
  });

  it("blames a name that would not be read, with the label of the first line that fails", () => {
    const grid = screws();
    const ticked = new Set([
      keyOf(grid, "6", "shcs"),
      keyOf(grid, "8", "shcs"),
    ]);
    const bad = checkLines(grid, ticked, { shcs: "Socket M4" }, "");
    expect(bad.material).toBeNull();
    expect(bad.names.shcs).toEqual({ name: "Socket M4", label: "SHCS M4×6" });
    expect(nameProblem(bad.names.shcs as { name: string; label: string })).toBe(
      "“Socket M4” would not be read as SHCS M4×6. Change the name or untick those sizes.",
    );
    const good = checkLines(grid, ticked, { shcs: "SHCS Machine Screw" }, "");
    expect(good.names).toEqual({});
    expect(good.material).toBeNull();
    expect(good.lines.map((l) => l.label)).toEqual(["SHCS M4×6", "SHCS M4×8"]);
  });

  it("blames a typed material that makes the lines read as another finish, in the words of 4.10", () => {
    const grid = screws();
    const ticked = new Set([keyOf(grid, "6", "shcs")]);
    const problems = checkLines(
      grid,
      ticked,
      { shcs: "SHCS Machine Screw" },
      "Black oxide",
    );
    expect(problems.names).toEqual({});
    expect(problems.material).toEqual({
      typed: "Black oxide",
      sentence:
        "With “Black oxide” these would not be read as plain. Clear the material, or choose the finish it names above.",
    });
    // The material of the finish chosen reads back.
    const black = tickGrid(
      "machine-screw",
      { thread: "M4", finish: "black" },
      [],
      [],
    );
    const again = checkLines(
      black,
      new Set([keyOf(black, "6", "shcs")]),
      {},
      "Black oxide",
    );
    expect(again.material).toBeNull();
    expect(again.names).toEqual({});
  });

  it("holds a name over 200 characters, and a material over 200, with plain sentences", () => {
    const grid = screws();
    const ticked = new Set([keyOf(grid, "6", "shcs")]);
    // a long name that still reads back as SHCS M4×6
    const long = `SHCS ${"Machine Screw ".repeat(15)}`.trim();
    expect(long.length).toBeGreaterThan(200);
    const bad = checkLines(grid, ticked, { shcs: long }, "");
    expect(bad.names.shcs?.tooLong).toBe(true);
    expect(nameProblem(bad.names.shcs as { name: string; label: string })).toBe(
      "This name is longer than 200 characters. Shorten it.",
    );
    const fine = checkLines(grid, ticked, { shcs: long.slice(0, 200) }, "");
    expect(fine.names).toEqual({});

    const black = tickGrid(
      "machine-screw",
      { thread: "M4", finish: "black" },
      [],
      [],
    );
    const material = checkLines(
      black,
      new Set([keyOf(black, "6", "shcs")]),
      {},
      `Black oxide ${"x".repeat(200)}`,
    );
    expect(material.material?.sentence).toBe(
      "The material is longer than 200 characters. Shorten it.",
    );
  });

  it("a name left empty falls back to the usual one", () => {
    const grid = screws();
    const ticked = new Set([keyOf(grid, "6", "fhcs")]);
    const lines = runLines(grid, ticked, { fhcs: "  " }, null);
    expect(lines[0]?.name).toBe("FHCS Machine Screw");
  });
});

describe("the placing the run keeps", () => {
  const compartment = (id: string): RunCompartment => ({
    id,
    name: id.toUpperCase(),
    rowIdx: 0,
    colIdx: Number(id.slice(1)),
    used: false,
    holds: null,
  });

  it("keeps the placing while the lines are the same, and starts again when they are not", () => {
    let state = initialRunState("machine-screw");
    state = runReducer(state, {
      type: "placing",
      action: { type: "tap", compartment: compartment("c0") },
      queue: ["a", "b"],
    });
    expect(Object.keys(state.placing.placed)).toEqual(["a"]);
    expect(placingFor(state.placing, ["a", "b"])).toBe(state.placing);
    expect(placingFor(state.placing, ["a", "b", "c"]).placed).toEqual({});
    // A new queue (the ticks changed on step 2) loses what was placed before it.
    state = runReducer(state, {
      type: "placing",
      action: { type: "tap", compartment: compartment("c1") },
      queue: ["a", "c"],
    });
    expect(Object.keys(state.placing.placed)).toEqual(["a"]);
    expect(state.placing.placed.a?.locationId).toBe("c1");
  });

  it("choosing another place clears what was placed and what was refused", () => {
    let state = initialRunState("machine-screw");
    state = runReducer(state, {
      type: "placing",
      action: { type: "tap", compartment: compartment("c0") },
      queue: ["a"],
    });
    state = runReducer(state, {
      type: "refused",
      issues: [{ key: "a", issue: { index: 0, code: "twice", place: "A1" } }],
      fieldErrors: { a: "x" },
      note: "n",
    });
    state = runReducer(state, { type: "place", placeId: "p", queue: ["a"] });
    expect(state.placeId).toBe("p");
    expect(state.placing.placed).toEqual({});
    expect(state.issues).toEqual([]);
    expect(state.fieldErrors).toEqual({});
    expect(state.note).toBeNull();
  });
});

describe("quantities", () => {
  it("keeps the digits typed, and empty means 0", () => {
    expect(quantityText("12a3")).toBe("123");
    expect(quantityText("007")).toBe("7");
    expect(quantityText("0")).toBe("0");
    expect(quantityValue("")).toBe(0);
    expect(quantityValue(undefined)).toBe(0);
    expect(quantityValue("45")).toBe(45);
    expect(quantityValue("99999999999")).toBe(1_000_000_000);
  });

  it("Set puts one number in every named line", () => {
    let state = initialRunState("nut");
    state = runReducer(state, { type: "quantity", key: "a", text: "3" });
    state = runReducer(state, {
      type: "quantity-all",
      keys: ["a", "b"],
      text: "25",
    });
    expect(state.quantities).toEqual({ a: "25", b: "25" });
  });
});

describe("what the server refused", () => {
  it("has the sentences of 4.12", () => {
    expect(
      issueSentence(
        { index: 1, code: "now_used", place: "F1", holds: "Hex Nut M5" },
        "F1",
      ),
    ).toBe("F1 now holds Hex Nut M5.");
    expect(
      issueSentence({ index: 1, code: "place_gone", place: "id" }, "F1"),
    ).toBe("Compartment F1 is no longer in this box.");
    expect(
      issueSentence({ index: 1, code: "archived", place: "Box 06" }, "Box 06"),
    ).toBe("Box 06 is archived; unarchive it before putting stock in it.");
    expect(issueSentence({ index: 1, code: "twice", place: "F1" }, "F1")).toBe(
      "Two lines are set for F1. Share it or choose another.",
    );
    expect(issueCanShare({ index: 0, code: "now_used", place: "x" })).toBe(
      true,
    );
    expect(issueCanShare({ index: 0, code: "twice", place: "x" })).toBe(true);
    expect(issueCanShare({ index: 0, code: "archived", place: "x" })).toBe(
      false,
    );
    expect(issueCanShare({ index: 0, code: "place_gone", place: "x" })).toBe(
      false,
    );
  });

  it("sorts field errors by line, and keeps the rest apart", () => {
    expect(
      splitFieldErrors({
        "lines.2.name": "Too big: expected string to have <=200 characters",
        "lines.2.spec": "Second",
        "lines.0.material": "Bad",
        "lines.1.name": "This line is in the run twice.",
        "lines.3.kind": "Invalid option",
        _: "Invalid input",
      }),
    ).toEqual({
      byIndex: {
        2: "The name is not accepted: it needs 1 to 200 characters. Change it on step 2.",
        0: "The material is not accepted: it can have at most 200 characters. Change it on step 2.",
        1: "This line is in the run twice.",
        3: "Bindex did not accept this line. Change it on step 2.",
      },
      other: ["Invalid input"],
    });
    expect(splitFieldErrors(undefined)).toEqual({ byIndex: {}, other: [] });
  });

  it("fixing a line clears its issue and its field error", () => {
    let state = initialRunState("nut");
    state = runReducer(state, {
      type: "refused",
      issues: [
        { key: "a", issue: { index: 0, code: "twice", place: "A1" } },
        { key: "b", issue: { index: 1, code: "twice", place: "A1" } },
      ],
      fieldErrors: { a: "x", b: "y" },
      note: null,
    });
    state = runReducer(state, { type: "fixed", key: "a" });
    expect(state.issues.map((i) => i.key)).toEqual(["b"]);
    expect(state.fieldErrors).toEqual({ b: "y" });
  });
});

describe("the check step's line", () => {
  it("says how many new items and where, and asks for the numbers only when something has a place", () => {
    expect(checkIntro(8, "Box 06", true)).toBe(
      "8 new items in Box 06. Type how many you have; 0 means it lives there, empty, and shows as Out.",
    );
    expect(checkIntro(1, "Shelf A", true)).toBe(
      "1 new item in Shelf A. Type how many you have; 0 means it lives there, empty, and shows as Out.",
    );
    expect(checkIntro(3, null, false)).toBe("3 new items, with no place yet.");
    expect(checkIntro(3, "Box 06", false)).toBe("3 new items in Box 06.");
  });
});

describe("the done page's words", () => {
  const base = {
    added: 0,
    had: 0,
    retry: false,
    placeName: "Box 06",
    placed: 0,
    zero: true,
  };

  it("some added: the title, where they live, and that they start empty", () => {
    const words = doneWords({ ...base, added: 8, placed: 8 });
    expect(words.title).toBe("Added 8 items");
    expect(words.sentence).toBe(
      "8 items now live in Box 06. They start empty (0).",
    );
    expect(words.listLabel).toBe("Added");
    expect(words.hadSection).toBeNull();
    expect(doneWords({ ...base, added: 1, placed: 1 }).title).toBe(
      "Added 1 item",
    );
    expect(doneWords({ ...base, added: 1, placed: 1 }).sentence).toBe(
      "1 item now lives in Box 06. It starts empty (0).",
    );
    expect(
      doneWords({ ...base, added: 3, placed: 3, zero: false }).sentence,
    ).toBe("3 items now live in Box 06.");
  });

  it("some added, none with a place: no place yet, and no second sentence", () => {
    expect(
      doneWords({ ...base, added: 3, placed: 0, placeName: null }).sentence,
    ).toBe("3 items added, with no place yet.");
  });

  it("some with a place and some without says so and does not claim all live there", () => {
    const words = doneWords({ ...base, added: 8, placed: 6 });
    expect(words.sentence).toBe(
      "6 of 8 items now live in Box 06. The other 2 have no place yet. They start empty (0).",
    );
  });

  it("some were already there as well: a section of their own", () => {
    const words = doneWords({ ...base, added: 2, had: 2, placed: 2 });
    expect(words.hadSection).toEqual({
      heading: "Already in your inventory",
      sentence: "These were already there, so they were not added again.",
    });
  });

  it("none added with retry: your first press got through", () => {
    const words = doneWords({ ...base, had: 4, retry: true });
    expect(words.title).toBe("Added 4 items");
    expect(words.sentence).toBe(
      "Your first press got through. Nothing was added twice.",
    );
    expect(words.listLabel).toBe("Added");
    expect(words.firstList).toBe("had");
  });

  it("none added without retry: you already had them all", () => {
    const words = doneWords({ ...base, had: 4 });
    expect(words.title).toBe("Already in your inventory");
    expect(words.sentence).toBe("You already had all 4, so nothing was added.");
    expect(words.listLabel).toBe("Already in your inventory");
    expect(words.firstList).toBe("had");
  });
});

describe("a refused place the owner cannot share into", () => {
  const compartment = (id: string): RunCompartment => ({
    id,
    name: id.toUpperCase(),
    rowIdx: 0,
    colIdx: Number(id.slice(1)),
    used: false,
    holds: null,
  });
  const archived = {
    key: "a",
    issue: { index: 0, code: "archived", place: "Box 06" } as const,
  };
  const gone = {
    key: "b",
    issue: { index: 1, code: "place_gone", place: "id" } as const,
  };
  const twice = {
    key: "c",
    issue: { index: 2, code: "twice", place: "A1" } as const,
  };
  const used = {
    key: "d",
    issue: {
      index: 3,
      code: "now_used",
      place: "A2",
      holds: "Hex Nut",
    } as const,
  };

  it("blocks Add for an archived place and a place that is gone, not for the ones that can be shared", () => {
    expect(blockingIssue([])).toBeNull();
    expect(blockingIssue([twice, used])).toBeNull();
    expect(blockingIssue([archived])).toBe(archived);
    expect(blockingIssue([twice, gone, archived])).toBe(gone);
  });

  it("keeps the place and the refused lines as they were until the owner chooses again", () => {
    let state = initialRunState("machine-screw");
    state = runReducer(state, {
      type: "place",
      placeId: "box",
      queue: ["a", "b"],
    });
    state = runReducer(state, {
      type: "placing",
      action: { type: "tap", compartment: compartment("c0") },
      queue: ["a", "b"],
    });
    state = runReducer(state, {
      type: "refused",
      issues: [archived, { ...archived, key: "b" }],
      fieldErrors: {},
      note: null,
    });
    // nothing about the place or the lines changes by itself
    expect(state.placeId).toBe("box");
    expect(Object.keys(state.placing.placed)).toEqual(["a"]);
    expect(blockingIssue(state.issues)).not.toBeNull();
    // fixing one line leaves the other blocking
    state = runReducer(state, { type: "fixed", key: "a" });
    expect(blockingIssue(state.issues)?.key).toBe("b");
    // choosing again (a place, or none on purpose) clears the refusal and what was placed
    state = runReducer(state, {
      type: "place",
      placeId: null,
      queue: ["a", "b"],
    });
    expect(state.placeId).toBeNull();
    expect(state.placing.placed).toEqual({});
    expect(blockingIssue(state.issues)).toBeNull();
  });
});

describe("resolvePlace", () => {
  const box = { id: "box", name: "Box 06" };
  const shelf = { id: "shelf", name: "Shelf A" };
  const known = new Map([
    ["box", box],
    ["shelf", shelf],
  ]);

  it("finds a place among the choices", () => {
    expect(resolvePlace("box", [box, shelf], known)).toEqual({
      place: box,
      stale: false,
    });
    expect(resolvePlace(null, [box], known)).toEqual({
      place: null,
      stale: false,
    });
  });

  it("keeps a chosen place that left the choices (archived meanwhile), and says so", () => {
    expect(resolvePlace("box", [shelf], known)).toEqual({
      place: box,
      stale: true,
    });
  });

  it("a place never seen is none", () => {
    expect(resolvePlace("unknown", [shelf], known)).toEqual({
      place: null,
      stale: false,
    });
  });
});

describe("a place the server refused as archived", () => {
  const box = { id: "box", name: "Box 06" };
  const shelf = { id: "shelf", name: "Shelf A" };
  const known = new Map([
    ["box", box],
    ["shelf", shelf],
  ]);
  const refused = ["box"];

  it("is not offered", () => {
    expect(offeredPlaces([box, shelf], refused)).toEqual([shelf]);
    // a list without it stays as it is
    expect(offeredPlaces([shelf], refused)).toEqual([shelf]);
    // nothing refused: the list as it is, and a copy of it
    const all = [box, shelf];
    expect(offeredPlaces(all, [])).toEqual(all);
    expect(offeredPlaces(all, [])).not.toBe(all);
  });

  it("is kept as it was (stale) by the choices without it, and never found among them", () => {
    const choices = offeredPlaces([box, shelf], refused);
    expect(resolvePlace("box", choices, known)).toEqual({
      place: box,
      stale: true,
    });
    // another place is not touched by it
    expect(resolvePlace("shelf", choices, known)).toEqual({
      place: shelf,
      stale: false,
    });
    // nothing refused: the place is found, as before
    expect(resolvePlace("box", offeredPlaces([box, shelf], []), known)).toEqual(
      { place: box, stale: false },
    );
  });

  it("is none when it was never seen, and the run with no place stays with none", () => {
    expect(
      resolvePlace("box", offeredPlaces([box], refused), new Map()),
    ).toEqual({ place: null, stale: false });
    expect(
      resolvePlace(null, offeredPlaces([box, shelf], refused), known),
    ).toEqual({ place: null, stale: false });
  });

  it("is remembered by the run from the refusal on, once, and until the run ends", () => {
    let state = initialRunState("machine-screw");
    expect(state.refusedPlaces).toEqual([]);
    // a refusal for another reason remembers nothing
    state = runReducer(state, {
      type: "refused",
      issues: [],
      fieldErrors: {},
      note: "x",
    });
    expect(state.refusedPlaces).toEqual([]);
    state = runReducer(state, {
      type: "refused",
      issues: [],
      fieldErrors: {},
      note: null,
      archivedPlaceId: "box",
    });
    expect(state.refusedPlaces).toEqual(["box"]);
    // the same refusal again does not repeat it
    state = runReducer(state, {
      type: "refused",
      issues: [],
      fieldErrors: {},
      note: null,
      archivedPlaceId: "box",
    });
    expect(state.refusedPlaces).toEqual(["box"]);
    // fixing a line, and choosing again, do not forget it: the choices stay without it
    state = runReducer(state, { type: "fixed", key: "a" });
    state = runReducer(state, {
      type: "place",
      placeId: null,
      queue: ["a", "b"],
    });
    expect(state.refusedPlaces).toEqual(["box"]);
    // a new run (the kind chosen again on step 1) starts clean, but the box is
    // still archived: it stays refused
    const again = runReducer(state, { type: "kind", kind: "nut" });
    expect(again).toEqual({
      ...initialRunState("nut"),
      refusedPlaces: ["box"],
      placeId: null,
    });
  });
});

describe("the sample of a column head", () => {
  const nuts = () => tickGrid("nut", { finish: "plain" }, [], []);
  const col = (grid: TickGrid, key: string) =>
    grid.cols.findIndex((c) => c.key === key);

  it("is the first row that draws: the Nyloc head is the M3 nut, not the M2 that has no picture", () => {
    const grid = nuts();
    const nyloc = columnSample(grid, col(grid, "nyloc"));
    expect(nyloc.spec).toBe("M3");
    expect(nyloc.name).toBe("Nyloc Nut");
    expect(partDrawing({ ...nyloc, kind: "part" })).not.toBeNull();
  });

  it("is the first row when it already draws: the Hex head stays the M2 nut", () => {
    const grid = nuts();
    const hex = columnSample(grid, col(grid, "hex"));
    expect(hex.spec).toBe("M2");
    expect(hex.name).toBe("Hex Nut");
    expect(partDrawing({ ...hex, kind: "part" })).not.toBeNull();
  });

  it("is the first row's sample, with no picture, when no row of the column draws", () => {
    const grid = nuts();
    const wing = columnSample(grid, col(grid, "wing"));
    expect(partDrawing({ ...wing, kind: "part" })).toBeNull();
    expect(wing.spec).toBe("M2");
    expect(wing.name).toBe("Wing Nut");
  });
});
