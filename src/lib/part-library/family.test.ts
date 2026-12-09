import { describe, expect, it } from "vitest";
import { KIND_IDS, KIND_LABELS } from "@/lib/part-kind/kinds";
import { PICTURE_TYPES } from "@/lib/part-picture";
import { TYPE_GROUPS } from "@/lib/picture-choice/words";
import {
  CATEGORY_LABELS,
  categoryLabelsFromKinds,
  categoryOfType,
  normaliseDescription,
  PART_FORMAT,
  type PartDescription,
  partDescriptionJsonSchema,
  partDescriptionSchema,
} from "./family";

/** The format's example. */
const EXAMPLE: PartDescription = {
  format: 1,
  title: "Socket head cap screw",
  names: ["Socket head cap screw", "Cap screw"],
  category: "Machine screws",
  picture: { type: "shcs" },
  standard: "ISO 4762",
  sizes: [
    { thread: "M3", length: 8 },
    { thread: "M3", length: 12 },
  ],
  materials: ["Stainless A2", "Black oxide"],
  packs: [100],
  sources:
    "Lengths read from my own packets; head sizes are the standard's, which Bindex already draws.",
};

const accepts = (value: unknown) =>
  partDescriptionSchema.safeParse(value).success;
const withChange = (change: Record<string, unknown>) => ({
  ...EXAMPLE,
  ...change,
});

describe("the categories", () => {
  it("are the ten of KIND_LABELS in KIND_IDS order, without Lever connectors", () => {
    expect([...CATEGORY_LABELS]).toEqual(categoryLabelsFromKinds());
    expect(CATEGORY_LABELS).toHaveLength(10);
    expect(CATEGORY_LABELS).not.toContain("Lever connectors");
    expect(KIND_IDS.filter((id) => id !== "lever-connector")).toHaveLength(10);
    expect(CATEGORY_LABELS).toContain(KIND_LABELS["machine-screw"]);
  });

  it("give every picture its kind's category", () => {
    for (const type of PICTURE_TYPES) {
      const group = TYPE_GROUPS.find((g) =>
        (g.types as readonly string[]).includes(type),
      );
      expect(group, type).toBeDefined();
      expect(categoryOfType(type), type).toBe(
        KIND_LABELS[group?.kind ?? "nut"],
      );
      expect(CATEGORY_LABELS).toContain(categoryOfType(type));
    }
    expect(categoryOfType("shcs")).toBe("Machine screws");
    expect(categoryOfType("squarenut")).toBe("Nuts");
    expect(categoryOfType("washerdim")).toBe("Washers");
    expect(categoryOfType("btshcs")).toBe("Self-tapping screws");
    expect(categoryOfType("plunger")).toBe("Spring plungers");
  });
});

describe("partDescriptionSchema", () => {
  it("is format 1 and accepts the format's example, with and without its optional fields", () => {
    expect(PART_FORMAT).toBe(1);
    expect(accepts(EXAMPLE)).toBe(true);
    expect(
      accepts({
        format: 1,
        title: "Hex nut",
        names: ["Hex nut"],
        picture: { type: "nut" },
        sizes: [{ thread: "M3" }],
        materials: [],
      }),
    ).toBe(true);
  });

  it("accepts a part with no picture and its plain sizes", () => {
    expect(
      accepts({
        format: 1,
        title: "Ball bearing",
        names: ["Ball bearing"],
        category: "Washers",
        picture: null,
        sizes: [{ label: "608" }, { label: "625" }],
        materials: ["Steel"],
      }),
    ).toBe(true);
  });

  it("is strict at every depth: an unknown field anywhere is refused", () => {
    expect(accepts(withChange({ extra: 1 }))).toBe(false);
    expect(accepts(withChange({ picture: { type: "shcs", extra: 1 } }))).toBe(
      false,
    );
    expect(
      accepts(withChange({ sizes: [{ thread: "M3", length: 8, extra: 1 }] })),
    ).toBe(false);
    expect(
      accepts(
        withChange({ picture: null, sizes: [{ label: "608", extra: 1 }] }),
      ),
    ).toBe(false);
  });

  it("holds the caps of the field table", () => {
    const text = (n: number) => "a".repeat(n);
    expect(accepts(withChange({ title: text(1) }))).toBe(false);
    expect(accepts(withChange({ title: text(2) }))).toBe(true);
    expect(accepts(withChange({ title: text(80), names: [text(80)] }))).toBe(
      true,
    );
    expect(accepts(withChange({ title: text(81), names: [text(81)] }))).toBe(
      false,
    );
    expect(accepts(withChange({ names: [] }))).toBe(false);
    expect(
      accepts(
        withChange({ names: Array.from({ length: 8 }, (_, i) => `Name ${i}`) }),
      ),
    ).toBe(true);
    expect(
      accepts(
        withChange({ names: Array.from({ length: 9 }, (_, i) => `Name ${i}`) }),
      ),
    ).toBe(false);
    expect(accepts(withChange({ standard: text(4) }))).toBe(false);
    expect(accepts(withChange({ standard: text(5) }))).toBe(true);
    expect(accepts(withChange({ standard: text(40) }))).toBe(true);
    expect(accepts(withChange({ standard: text(41) }))).toBe(false);
    const drawn = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ thread: "M3", length: i + 1 }));
    expect(accepts(withChange({ sizes: drawn(0) }))).toBe(false);
    expect(accepts(withChange({ sizes: drawn(40) }))).toBe(true);
    expect(accepts(withChange({ sizes: drawn(41) }))).toBe(false);
    const plain = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ label: `S${i}` }));
    expect(accepts(withChange({ picture: null, sizes: plain(40) }))).toBe(true);
    expect(accepts(withChange({ picture: null, sizes: plain(41) }))).toBe(
      false,
    );
    expect(accepts(withChange({ picture: null, sizes: [{ label: "" }] }))).toBe(
      false,
    );
    expect(
      accepts(withChange({ picture: null, sizes: [{ label: text(24) }] })),
    ).toBe(true);
    expect(
      accepts(withChange({ picture: null, sizes: [{ label: text(25) }] })),
    ).toBe(false);
    expect(accepts(withChange({ materials: Array(6).fill("Steel") }))).toBe(
      true,
    );
    expect(accepts(withChange({ materials: Array(7).fill("Steel") }))).toBe(
      false,
    );
    expect(accepts(withChange({ packs: [] }))).toBe(false);
    expect(accepts(withChange({ packs: [1, 2, 3, 4, 5, 6] }))).toBe(true);
    expect(accepts(withChange({ packs: [1, 2, 3, 4, 5, 6, 7] }))).toBe(false);
    expect(accepts(withChange({ packs: [0] }))).toBe(false);
    expect(accepts(withChange({ packs: [100_000] }))).toBe(true);
    expect(accepts(withChange({ packs: [100_001] }))).toBe(false);
    expect(accepts(withChange({ packs: [1.5] }))).toBe(false);
    expect(accepts(withChange({ sources: "" }))).toBe(false);
    expect(accepts(withChange({ sources: text(500) }))).toBe(true);
    expect(accepts(withChange({ sources: text(501) }))).toBe(false);
  });

  it("holds the shape of each field", () => {
    expect(accepts(withChange({ format: 2 }))).toBe(false);
    expect(accepts(withChange({ category: "Lever connectors" }))).toBe(false);
    expect(accepts(withChange({ category: null }))).toBe(false);
    expect(accepts(withChange({ picture: { type: "washer-ish" } }))).toBe(
      false,
    );
    expect(accepts(withChange({ picture: {} }))).toBe(false);
    expect(accepts(withChange({ picture: undefined }))).toBe(false);
    expect(
      accepts(withChange({ sizes: [{ thread: "M3", length: "8" }] })),
    ).toBe(false);
    expect(accepts(withChange({ sizes: [{ thread: 3, length: 8 }] }))).toBe(
      false,
    );
    expect(accepts(withChange({ materials: "Steel" }))).toBe(false);
    expect(accepts(withChange({ materials: undefined }))).toBe(false);
    expect(accepts(null)).toBe(false);
    expect(accepts([])).toBe(false);
    expect(accepts("part")).toBe(false);
    for (const type of PICTURE_TYPES) {
      expect(accepts(withChange({ picture: { type } })), type).toBe(true);
    }
  });

  it("lets every check with words of its own be a check (it does not refuse a character or an unlisted material)", () => {
    expect(accepts(withChange({ title: "Cap <b>screw" }))).toBe(true);
    expect(accepts(withChange({ materials: ["Unobtainium"] }))).toBe(true);
    expect(accepts(withChange({ standard: "iso 4762" }))).toBe(true);
  });
});

/** Every object node of a JSON Schema. */
function objectNodes(
  node: unknown,
  found: Record<string, unknown>[] = [],
): Record<string, unknown>[] {
  if (Array.isArray(node)) {
    for (const item of node) objectNodes(item, found);
  } else if (typeof node === "object" && node !== null) {
    const record = node as Record<string, unknown>;
    if (record.type === "object" && "properties" in record) found.push(record);
    for (const value of Object.values(record)) objectNodes(value, found);
  }
  return found;
}

describe("partDescriptionJsonSchema", () => {
  it("is the schema as JSON Schema, so that other programs can read the format", () => {
    const schema = partDescriptionJsonSchema() as Record<string, unknown>;
    expect(schema.type).toBe("object");
    expect(Object.keys(schema.properties as object)).toEqual([
      "format",
      "title",
      "names",
      "category",
      "picture",
      "standard",
      "sizes",
      "materials",
      "packs",
      "sources",
    ]);
    expect(schema.required).toEqual([
      "format",
      "title",
      "names",
      "picture",
      "sizes",
      "materials",
    ]);
    expect(JSON.parse(JSON.stringify(schema))).toEqual(schema);
  });

  it("closes every object: no additional property at any depth", () => {
    const nodes = objectNodes(partDescriptionJsonSchema());
    expect(nodes.length).toBeGreaterThanOrEqual(4); // the part, the picture, a drawn size, a plain size
    for (const node of nodes) expect(node.additionalProperties).toBe(false);
  });

  it("lists the categories and the fourteen pictures", () => {
    const text = JSON.stringify(partDescriptionJsonSchema());
    for (const label of CATEGORY_LABELS) expect(text).toContain(`"${label}"`);
    for (const type of PICTURE_TYPES) expect(text).toContain(`"${type}"`);
    expect(text).not.toContain("Lever connectors");
  });
});

describe("normaliseDescription", () => {
  it("leaves the format's example as it is", () => {
    expect(normaliseDescription(EXAMPLE)).toEqual(EXAMPLE);
  });

  it("makes the title and names sentence case, and the first name the title", () => {
    const saved = normaliseDescription({
      ...EXAMPLE,
      title: "  socket Head   Cap Screw ",
      names: ["something else", "CAP SCREW", "Hex key screw", "iso cap"],
    });
    expect(saved.title).toBe("Socket head cap screw");
    expect(saved.names).toEqual([
      "Socket head cap screw",
      "CAP SCREW",
      "Hex key screw",
      "Iso cap",
    ]);
  });

  it("applies NFKC and collapses whitespace in every text field", () => {
    const saved = normaliseDescription({
      ...EXAMPLE,
      picture: null,
      category: "Ferrules",
      standard: "ISO\u00A0 4762 ",
      sizes: [{ label: " 0.5  mm²" }],
      materials: [" Stainless  A2 "],
      sources: "  a   b \n\n\n c  ",
    });
    expect(saved.standard).toBe("ISO 4762");
    expect(saved.sizes).toEqual([{ label: "0.5 mm2" }]);
    expect(saved.materials).toEqual(["Stainless A2"]);
    expect(saved.sources).toBe("a b\n\nc");
  });

  it("sets the category of a drawn part from its picture, whatever was given", () => {
    expect(
      normaliseDescription({ ...EXAMPLE, category: "Nuts" }).category,
    ).toBe("Machine screws");
    const { category: _unused, ...withoutCategory } = EXAMPLE;
    expect(normaliseDescription(withoutCategory).category).toBe(
      "Machine screws",
    );
    expect(
      normaliseDescription({ ...EXAMPLE, picture: { type: "plunger" } })
        .category,
    ).toBe("Spring plungers");
  });

  it("keeps the category a person chose for a part with no picture, or none", () => {
    const base = {
      ...EXAMPLE,
      picture: null,
      sizes: [{ label: "608" }],
    } as PartDescription;
    expect(
      normaliseDescription({ ...base, category: "Crimp terminals" }).category,
    ).toBe("Crimp terminals");
    const { category: _unused, ...without } = base;
    expect("category" in normaliseDescription(without)).toBe(false);
  });

  it("sorts drawn sizes: thread in THREAD_SIZES order, then outside diameter, then length", () => {
    const saved = normaliseDescription({
      ...EXAMPLE,
      picture: { type: "insert" },
      sizes: [
        { thread: "M10", outerDiameter: 13.5, length: 15 },
        { thread: "M3", outerDiameter: 5, length: 8 },
        { thread: "M2.5", outerDiameter: 4, length: 4 },
        { thread: "M3", outerDiameter: 4.6, length: 8 },
        { thread: "M3", outerDiameter: 4.6, length: 5 },
        { thread: "M2", outerDiameter: 3.5, length: 4 },
      ],
    });
    expect(saved.sizes).toEqual([
      { thread: "M2", outerDiameter: 3.5, length: 4 },
      { thread: "M2.5", outerDiameter: 4, length: 4 },
      { thread: "M3", outerDiameter: 4.6, length: 5 },
      { thread: "M3", outerDiameter: 4.6, length: 8 },
      { thread: "M3", outerDiameter: 5, length: 8 },
      { thread: "M10", outerDiameter: 13.5, length: 15 },
    ]);
  });

  it("sorts sizes of a part with no thread by diameter, then length, and a thread out of the list after the listed ones", () => {
    const dowels = normaliseDescription({
      ...EXAMPLE,
      picture: { type: "dowel" },
      sizes: [
        { outerDiameter: 4, length: 10 },
        { outerDiameter: 3, length: 20 },
        { outerDiameter: 3, length: 16 },
      ],
    });
    expect(dowels.sizes).toEqual([
      { outerDiameter: 3, length: 16 },
      { outerDiameter: 3, length: 20 },
      { outerDiameter: 4, length: 10 },
    ]);
    const odd = normaliseDescription({
      ...EXAMPLE,
      sizes: [
        { thread: "M12", length: 8 },
        { thread: "M3", length: 8 },
        { thread: "M11", length: 8 },
      ],
    });
    expect((odd.sizes as { thread: string }[]).map((s) => s.thread)).toEqual([
      "M3",
      "M11",
      "M12",
    ]);
  });

  it("sorts plain labels with localeCompare in English", () => {
    const saved = normaliseDescription({
      ...EXAMPLE,
      picture: null,
      sizes: [{ label: "b" }, { label: "A" }, { label: "a" }, { label: "Z" }],
    });
    expect(saved.sizes).toEqual(
      ["b", "A", "a", "Z"]
        .sort((x, y) => x.localeCompare(y, "en"))
        .map((label) => ({ label })),
    );
  });

  it("sorts plain labels by their numbers, not as text", () => {
    const saved = normaliseDescription({
      ...EXAMPLE,
      picture: null,
      sizes: [
        { label: "10 mm" },
        { label: "2 mm" },
        { label: "6205" },
        { label: "608" },
        { label: "1.5 mm" },
      ],
    });
    expect(saved.sizes).toEqual(
      ["1.5 mm", "2 mm", "10 mm", "608", "6205"].map((label) => ({ label })),
    );
    expect(normaliseDescription(saved).sizes).toEqual(saved.sizes);
  });

  it("puts materials in the list's order, each once, and packs ascending, each once", () => {
    const saved = normaliseDescription({
      ...EXAMPLE,
      materials: ["Nylon", "Brass", "Steel", "Brass", "Black oxide"],
      packs: [500, 10, 100, 10],
    });
    expect(saved.materials).toEqual(["Steel", "Black oxide", "Brass", "Nylon"]);
    expect(saved.packs).toEqual([10, 100, 500]);
  });

  it("changes nothing a second time, and does not change its argument", () => {
    const messy: PartDescription = {
      ...EXAMPLE,
      title: "socket head   cap screw",
      names: ["x", "CAP SCREW", "cap screw"],
      sizes: [
        { thread: "M4", length: 8 },
        { thread: "M3", length: 12 },
      ],
      materials: ["Black oxide", "Steel"],
      packs: [5, 1],
    };
    const copy = JSON.parse(JSON.stringify(messy));
    const once = normaliseDescription(messy);
    expect(messy).toEqual(copy);
    expect(normaliseDescription(once)).toEqual(once);
  });

  it("omits an optional field that is absent", () => {
    const saved = normaliseDescription({
      format: 1,
      title: "Hex nut",
      names: ["Hex nut"],
      picture: { type: "nut" },
      sizes: [{ thread: "M3" }],
      materials: [],
    });
    expect(Object.keys(saved)).toEqual([
      "format",
      "title",
      "names",
      "category",
      "picture",
      "sizes",
      "materials",
    ]);
  });
});
