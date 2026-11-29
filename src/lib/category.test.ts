import { describe, expect, it } from "vitest";
import {
  categoryKey,
  NO_CATEGORY,
  parseCategoryParam,
  shownCategory,
} from "./category";
import { KIND_IDS, KIND_LABELS } from "./part-kind/kinds";

const item = (
  name: string,
  extra: Partial<{
    kind: string;
    spec: string | null;
    material: string | null;
    category: string | null;
  }> = {},
) => ({
  kind: "part",
  name,
  spec: null,
  material: null,
  category: null,
  ...extra,
});

describe("categoryKey", () => {
  it("folds case, spacing, hyphens and a plural", () => {
    expect(categoryKey("Machine screws")).toBe("machine-screw");
    expect(categoryKey("machine-screw")).toBe("machine-screw");
    expect(categoryKey("  MACHINE   Screws  ")).toBe("machine-screw");
    expect(categoryKey("Nuts")).toBe("nut");
    expect(categoryKey("Inserts")).toBe("insert");
    expect(categoryKey("Brass")).toBe("brass");
    expect(categoryKey("Heat-set inserts")).toBe("heat-set-insert");
    expect(categoryKey("Gas")).toBe("gas");
    expect(categoryKey("Ferrules")).toBe("ferrule");
    expect(categoryKey("Crimp terminals")).toBe("crimp-terminal");
    expect(categoryKey("Lever connectors")).toBe("lever-connector");
    // NFKC: full-width letters fold to ASCII.
    expect(categoryKey("Ｎｕｔｓ")).toBe("nut");
    expect(categoryKey("_none")).toBe("none");
    expect(categoryKey("   ")).toBeNull();
    expect(categoryKey("---")).toBeNull();
    expect(categoryKey(null)).toBeNull();
    expect(categoryKey(undefined)).toBeNull();
    expect(categoryKey("a".repeat(300))?.length).toBe(200);
    expect(categoryKey("Wörter")).toBe("wörter");
  });

  it("every built-in label folds to its kind id", () => {
    for (const kind of KIND_IDS) {
      expect(categoryKey(KIND_LABELS[kind]), kind).toBe(kind);
    }
  });
});

describe("shownCategory", () => {
  it("reads a category from the name and size when none is typed", () => {
    expect(
      shownCategory(item("BHCS Machine Screw", { spec: "M3×12" })),
    ).toEqual({
      key: "machine-screw",
      label: "Machine screws",
      source: "read",
    });
    expect(shownCategory(item("Wago 221-413"))).toMatchObject({
      key: "lever-connector",
      source: "read",
    });
    expect(shownCategory(item("Soldering iron"))).toBeNull();
  });

  it("a typed category wins over the reading", () => {
    expect(
      shownCategory(
        item("BHCS Machine Screw", { spec: "M3×12", category: "Voron" }),
      ),
    ).toEqual({ key: "voron", label: "Voron", source: "typed" });
    expect(
      shownCategory(item("Soldering iron", { category: " Tools I like " })),
    ).toEqual({ key: "tools-i-like", label: "Tools I like", source: "typed" });
  });

  it("an empty one gives the reading", () => {
    for (const category of [null, "", "   ", "---"]) {
      expect(
        shownCategory(item("Hex Nut", { spec: "M3", category })),
      ).toMatchObject({ key: "nut", source: "read" });
    }
  });

  it("a tool is never read", () => {
    expect(
      shownCategory(item("Socket cap screw", { kind: "tool", spec: "M3×10" })),
    ).toBeNull();
    expect(
      shownCategory(
        item("Socket cap screw", { kind: "tool", category: "Drivers" }),
      ),
    ).toEqual({ key: "driver", label: "Drivers", source: "typed" });
  });

  it("renaming re-reads, typing replaces, clearing brings it back", () => {
    const base = item("BHCS Machine Screw", { spec: "M3×12" });
    expect(shownCategory(base)?.key).toBe("machine-screw");
    // Renamed to something Bindex does not know: no category.
    expect(shownCategory({ ...base, name: "Widget" })).toBeNull();
    // Renamed to a nut: the reading follows.
    expect(shownCategory({ ...base, name: "Hex Nut", spec: "M3" })?.key).toBe(
      "nut",
    );
    // Typed: replaces.
    expect(shownCategory({ ...base, category: "Printer" })?.key).toBe(
      "printer",
    );
    // Cleared: back.
    expect(shownCategory({ ...base, category: "" })?.key).toBe("machine-screw");
  });

  it("the four newer kinds are built-in categories, read from the name", () => {
    for (const [name, spec, material, key, label] of [
      ["D3 Dowel Pin", "3×10 mm", "Steel", "dowel-pin", "Dowel pins"],
      ["Round Magnet", "10×3 mm", "N52", "magnet", "Magnets"],
      [
        "Smooth Ball Spring Plunger",
        "3×4 mm",
        null,
        "spring-plunger",
        "Spring plungers",
      ],
      [
        "Self Tapping Screw",
        "BT3×8",
        null,
        "self-tapping-screw",
        "Self-tapping screws",
      ],
    ] as const) {
      expect(shownCategory(item(name, { spec, material }))).toEqual({
        key,
        label,
        source: "read",
      });
    }
  });

  it("typed Dowel pins, Magnets and Spring plungers join the built-ins", () => {
    for (const [typed, key, label] of [
      ["dowel pins", "dowel-pin", "Dowel pins"],
      ["Magnets", "magnet", "Magnets"],
      ["spring plunger", "spring-plunger", "Spring plungers"],
      ["Self-tapping screws", "self-tapping-screw", "Self-tapping screws"],
    ] as const) {
      expect(shownCategory(item("Widget", { category: typed }))).toEqual({
        key,
        label,
        source: "typed",
      });
    }
  });

  it("a typed Screws stays a category of its own", () => {
    expect(
      shownCategory(
        item("Self Tapping Screw", { spec: "BT3×8", category: "Screws" }),
      ),
    ).toEqual({ key: "screw", label: "Screws", source: "typed" });
  });

  it("a typed Inserts joins the read inserts; a typed Heat-set inserts is its own key", () => {
    const read = shownCategory(item("Heat-set insert", { spec: "M3×5×4" }));
    const typed = shownCategory(item("Widget", { category: "Inserts" }));
    expect(read?.key).toBe("insert");
    expect(typed).toEqual({ key: "insert", label: "Inserts", source: "typed" });
    // The built-in label shows, not the spelling that was typed.
    expect(shownCategory(item("Widget", { category: "inserts" }))?.label).toBe(
      "Inserts",
    );
    expect(
      shownCategory(item("Widget", { category: "Heat-set inserts" })),
    ).toEqual({
      key: "heat-set-insert",
      label: "Heat-set inserts",
      source: "typed",
    });
  });
});

describe("parseCategoryParam", () => {
  it("keeps _none and folds the rest", () => {
    expect(parseCategoryParam("_none")).toBe(NO_CATEGORY);
    expect(parseCategoryParam("Machine screws")).toBe("machine-screw");
    expect(parseCategoryParam("machine-screw")).toBe("machine-screw");
    expect(parseCategoryParam("")).toBeNull();
    expect(parseCategoryParam("   ")).toBeNull();
    expect(parseCategoryParam(null)).toBeNull();
    expect(parseCategoryParam(undefined)).toBeNull();
    expect(parseCategoryParam("x".repeat(500))?.length).toBe(200);
  });
});
