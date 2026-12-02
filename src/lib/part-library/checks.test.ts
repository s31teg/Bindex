import { describe, expect, it } from "vitest";
import { FASTENER_THREADS } from "@/lib/part-kind/sizes";
import { PICTURE_TYPES, THREAD_SIZES } from "@/lib/part-picture";
import {
  addressRefusal,
  type CheckContext,
  checkPart,
  checkSummary,
  type Finding,
  isBlocking,
  type LivePart,
  normaliseSummary,
} from "./checks";
import { DENIED_NAMES } from "./denied";
import { normaliseDescription, type PartDescription } from "./family";

/** A part that has no finding at all (the format's example). */
const GOOD = {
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

const part = (change: Record<string, unknown> = {}) => ({ ...GOOD, ...change });

/** A part with no picture: its sizes are labels, and it has no material. */
const PLAIN = {
  format: 1,
  title: "Ball bearing",
  names: ["Ball bearing"],
  picture: null,
  sizes: [{ label: "608" }],
  materials: [],
};

const NUT = {
  format: 1,
  title: "Hex nut",
  names: ["Hex nut"],
  picture: { type: "nut" },
  sizes: [{ thread: "M3" }],
  materials: ["Stainless A2"],
};

const findings = (input: unknown, context?: CheckContext) =>
  checkPart(input, context).findings;
const only = (list: Finding[], code: string) =>
  list.filter((finding) => finding.code === code);
const summary = (list: Finding[]) =>
  list.map((f) => `${f.code}|${f.level}|${f.field}`);

/** Made-up barcodes only (test/made-up-barcodes.test.ts names the families): an EAN-8, a UPC-A, an EAN-13 and two 14-digit forms. */
const MADE_UP_BARCODE = "5012345678900";

describe("a good part", () => {
  it("has no finding, and comes back normalised", () => {
    const result = checkPart(GOOD);
    expect(result.findings).toEqual([]);
    expect(result.description).toEqual(GOOD);
    expect(isBlocking(result.findings)).toBe(false);
  });

  it("says nothing about a part with no picture but that it has none", () => {
    const list = findings(PLAIN);
    expect(summary(list)).toEqual(["no_picture_yet|eye|picture"]);
  });
});

describe("1. shape", () => {
  it("stops the rest: no description, only shape findings, all blocking", () => {
    const result = checkPart(part({ title: "x", sources: "<b>", sizes: [] }));
    expect(result.description).toBeNull();
    expect(result.findings.map((f) => f.code)).toEqual(["shape", "shape"]);
    expect(isBlocking(result.findings)).toBe(true);
  });

  it("says the caps in the words the format fixes", () => {
    const text = (change: Record<string, unknown>) =>
      findings(part(change)).map((f) => f.text);
    expect(
      text({
        sizes: Array.from({ length: 41 }, (_, i) => ({
          thread: "M3",
          length: i + 1,
        })),
      }),
    ).toEqual(["Sizes: at most 40."]);
    expect(
      text({ names: Array.from({ length: 9 }, (_, i) => `Name ${i}`) }),
    ).toEqual(["Names: at most 8."]);
    expect(text({ materials: Array(7).fill("Steel") })).toEqual([
      "Materials: at most 6.",
    ]);
    expect(text({ packs: [1, 2, 3, 4, 5, 6, 7] })).toEqual([
      "Packet sizes: at most 6.",
    ]);
  });

  it("names an unknown field wherever it is: 'This field is not part of a description: \"<key>\".'", () => {
    const text = 'This field is not part of a description: "colour".';
    expect(findings(part({ colour: "red" }))).toEqual([
      { code: "shape", level: "blocking", field: "colour", text },
    ]);
    expect(
      findings(part({ picture: { type: "shcs", colour: "red" } }))[0],
    ).toEqual({
      code: "shape",
      level: "blocking",
      field: "picture.colour",
      text,
    });
    expect(
      findings(part({ sizes: [{ thread: "M3", length: 8, colour: 1 }] }))[0],
    ).toEqual({
      code: "shape",
      level: "blocking",
      field: "sizes.0.colour",
      text,
    });
    expect(
      findings({ ...PLAIN, sizes: [{ label: "608", colour: 1 }] })[0],
    ).toMatchObject({ field: "sizes.0.colour", text });
  });

  it("says what is missing, too short or of the wrong kind, each with its field", () => {
    const { materials: _m, ...noMaterials } = GOOD;
    expect(findings(noMaterials)).toEqual([
      {
        code: "shape",
        level: "blocking",
        field: "materials",
        text: "Materials: is required.",
      },
    ]);
    expect(
      findings(part({ title: "x", names: ["x"] })).map((f) => [
        f.field,
        f.text,
      ]),
    ).toEqual([
      ["title", "Title: at least 2 characters."],
      ["names.0", "Name 1: at least 2 characters."],
    ]);
    expect(findings(part({ sources: "" }))[0]?.text).toBe(
      "Sources: at least 1 character.",
    );
    expect(findings(part({ standard: "ISO" }))[0]?.text).toBe(
      "Standard: at least 5 characters.",
    );
    expect(
      findings(part({ title: "a".repeat(81), names: ["a".repeat(80)] }))[0]
        ?.text,
    ).toBe("Title: at most 80 characters.");
    expect(findings(part({ packs: [1.5, 0] })).map((f) => f.text)).toEqual([
      "Packet size 1: must be a whole number.",
      "Packet size 2: at least 1.",
    ]);
    expect(
      findings(part({ sizes: [{ thread: "M3", length: "8" }] }))[0],
    ).toMatchObject({
      field: "sizes.0.length",
      text: "Size 1, length: must be a number.",
    });
    expect(findings(part({ format: 2 }))[0]?.text).toBe("Format: must be 1.");
    expect(findings(part({ picture: undefined }))[0]?.text).toBe(
      "Picture: is required.",
    );
  });

  it("lists the categories and the pictures when one is not among them (never Lever connectors)", () => {
    const category = findings(part({ category: "Lever connectors" }))[0];
    expect(category?.field).toBe("category");
    expect(category?.text).toMatch(
      /^Category: must be one of Machine screws, Nuts,/,
    );
    expect(category?.text).not.toContain("Lever");
    const picture = findings(part({ picture: { type: "gear" } }))[0];
    expect(picture?.text).toBe(
      `Picture: must be one of ${PICTURE_TYPES.join(", ")}.`,
    );
  });

  it("follows the kind of size the person began: a label, or a thread", () => {
    // zod takes the reading with the fewest problems; whichever it takes, the odd one out is refused by name.
    const mixed = checkPart({
      ...PLAIN,
      sizes: [{ label: "608" }, { thread: "M3" }, { label: "625" }],
    });
    expect(mixed.description).toBeNull();
    expect(mixed.findings.length).toBeGreaterThan(0);
    for (const finding of mixed.findings) {
      expect(finding.code).toBe("shape");
      expect(finding.text).toMatch(
        /^This field is not part of a description: "(label|thread)"\.$/,
      );
    }
    const drawn = checkPart(
      part({
        sizes: [
          { thread: "M3", length: 8 },
          { thread: "M3", length: 12 },
          { label: "608" },
        ],
      }),
    );
    expect(drawn.findings.map((f) => f.text)).toEqual([
      'This field is not part of a description: "label".',
    ]);
    expect(findings(part({ sizes: [] }))[0]?.text).toBe("Sizes: at least 1.");
  });

  it("refuses what is not an object", () => {
    for (const input of [null, undefined, 3, "part", [], [GOOD]]) {
      const result = checkPart(input);
      expect(result.description).toBeNull();
      expect(result.findings).toHaveLength(1);
      expect(result.findings[0]?.text).toMatch(/^Description: .*\.$/);
    }
  });

  it("measures the caps on the text as it will be saved (NFKC, collapsed, trimmed)", () => {
    expect(
      findings(part({ title: "  x  ", names: ["x"] })).map((f) => f.text),
    ).toContain("Title: at least 2 characters.");
    const spaced = checkPart({
      ...NUT,
      title: " Hex   nut ",
      names: ["\u00a0Hex nut\t"],
    });
    expect(spaced.description?.names).toEqual(["Hex nut"]);
    expect(only(spaced.findings, "sentence")).toEqual([]);
    expect(only(spaced.findings, "shape")).toEqual([]);
  });

  it("does not echo a hidden character of an unknown key", () => {
    const text = findings(part({ "bad\u200Bkey": 1 }))[0]?.text ?? "";
    expect(text).toBe('This field is not part of a description: "bad?key".');
  });
});

describe("2. characters", () => {
  it("names the first character outside the class as U+XXXX", () => {
    const list = findings(
      part({ title: "Cap <b>screw", names: ["Cap <b>screw"] }),
    );
    expect(only(list, "characters")).toEqual([
      {
        code: "characters",
        level: "blocking",
        field: "title",
        text: 'Title: "<" (U+003C) cannot be used. Use letters, digits, spaces and - . , ( ) / ×.',
      },
    ]);
  });

  it("refuses an invisible or right-to-left mark with its code point (H12)", () => {
    for (const [mark, code] of [
      ["\u200B", "U+200B"],
      ["\u202E", "U+202E"],
      ["\u2066", "U+2066"],
      ["\uFEFF", "U+FEFF"],
      ["\u00AD", "U+00AD"],
    ] as const) {
      const list = findings(
        part({ title: `Hex${mark}nut`, names: [`Hex${mark}nut`] }),
      );
      expect(
        only(list, "characters").map((f) => f.text),
        code,
      ).toEqual([
        `Title: ${code} cannot be used. Use letters, digits, spaces and - . , ( ) / ×.`,
      ]);
    }
  });

  it("applies NFKC first: a full-width letter or a superscript becomes a plain one and passes", () => {
    expect(
      only(
        findings(
          part({
            title: "Ｓocket head cap screw",
            names: ["Ｓocket head cap screw"],
          }),
        ),
        "characters",
      ),
    ).toEqual([]);
    expect(
      only(findings({ ...PLAIN, sizes: [{ label: "0.5 mm²" }] }), "characters"),
    ).toEqual([]);
  });

  it("checks the title, each name, the standard, a plain size label and the sources", () => {
    const list = only(
      findings(
        part({
          names: ["Socket head cap screw", "Cap@screw"],
          standard: "ISO 4762#",
          sources: "Read from <packets>",
        }),
      ),
      "characters",
    );
    expect(list.map((f) => [f.field, f.text.split(":")[0]])).toEqual([
      ["names.1", "Name 2"],
      ["standard", "Standard"],
      ["sources", "Sources"],
    ]);
    const plain = only(
      findings({ ...PLAIN, sizes: [{ label: "60|8" }] }),
      "characters",
    );
    expect(plain.map((f) => [f.field, f.text])).toEqual([
      [
        "sizes.0.label",
        'Size 1: "|" (U+007C) cannot be used. Use letters, digits, spaces and - . , ( ) / ×.',
      ],
    ]);
  });

  it("lets the sources use : ; ' \" ! ? % + = * & and new lines, but not the name class's refusals", () => {
    const ok =
      "Read: 8; 12 ('M3') \"ok\"! Why? 5% + 1 = 6 * 2 & more\nsecond line";
    expect(only(findings(part({ sources: ok })), "characters")).toEqual([]);
    const refused = only(findings(part({ sources: "a | b" })), "characters");
    expect(refused[0]?.text).toBe(
      'Sources: "|" (U+007C) cannot be used. Use letters, digits, spaces and - . , ( ) / × and : ; \' " ! ? % + = * & and new lines.',
    );
    // The same marks are refused in a title.
    expect(
      only(
        findings(part({ title: "Hex: nut", names: ["Hex: nut"] })),
        "characters",
      ),
    ).toHaveLength(1);
  });

  it("refuses an emoji, as one character", () => {
    const list = only(
      findings(part({ sources: "ok \u{1f600}" })),
      "characters",
    );
    expect(list[0]?.text).toContain('"\u{1f600}" (U+1F600) cannot be used.');
  });

  it("shows a character a person can see as itself with its code, and any other by its code alone", () => {
    const shown = (mark: string) =>
      only(
        findings(part({ title: `Hex${mark}nut`, names: [`Hex${mark}nut`] })),
        "characters",
      )[0]?.text.split(" cannot be used.")[0];
    // A printable ASCII character, a symbol, a letter outside the class, a number, punctuation: itself and its code.
    expect(shown("@")).toBe('Title: "@" (U+0040)');
    expect(shown("<")).toBe('Title: "<" (U+003C)');
    expect(shown("\u20ac")).toBe('Title: "\u20ac" (U+20AC)');
    expect(shown("\u0141")).toBe('Title: "\u0141" (U+0141)');
    expect(shown("\u0663")).toBe('Title: "\u0663" (U+0663)');
    expect(shown("\u2014")).toBe('Title: "\u2014" (U+2014)');
    expect(shown("\u{1f600}")).toBe('Title: "\u{1f600}" (U+1F600)');
    // A format character, a direction mark, a control character, a separator, a combining mark alone, a private-use code: the code alone.
    expect(shown("\u200b")).toBe("Title: U+200B");
    expect(shown("\u202e")).toBe("Title: U+202E");
    expect(shown("\u0007")).toBe("Title: U+0007");
    expect(shown("\u0301")).toBe("Title: U+0301");
    expect(shown("\ue000")).toBe("Title: U+E000");
    expect(shown("\ufeff")).toBe("Title: U+FEFF");
    expect(shown("\u00ad")).toBe("Title: U+00AD");
  });
});

describe("3. sentence", () => {
  it("refuses a first name that is not the title", () => {
    const list = only(
      findings(part({ names: ["Cap screw", "Hex key screw"] })),
      "sentence",
    );
    expect(list).toEqual([
      {
        code: "sentence",
        level: "blocking",
        field: "names.0",
        text: "The first name must be the title.",
      },
    ]);
  });

  it("does not mind the case of the first name, which the saved description fixes", () => {
    expect(
      only(
        findings(
          part({
            title: "socket head cap screw",
            names: ["Socket Head Cap Screw", "Cap screw"],
          }),
        ),
        "sentence",
      ),
    ).toEqual([]);
    const saved = checkPart(part({ names: ["xx", "Cap screw"] }));
    expect(saved.description?.names[0]).toBe("Socket head cap screw");
  });

  it("refuses two names that fold to the same, naming the second", () => {
    const list = only(
      findings(
        part({ names: ["Socket head cap screw", "Cap screw", "cap  SCREW"] }),
      ),
      "sentence",
    );
    expect(list).toEqual([
      {
        code: "sentence",
        level: "blocking",
        field: "names.2",
        text: '"Cap SCREW" is listed twice.',
      },
    ]);
  });

  it("refuses an other name equal to the title", () => {
    const list = only(
      findings(
        part({ names: ["Socket head cap screw", "socket head cap screw"] }),
      ),
      "sentence",
    );
    expect(list.map((f) => [f.field, f.text])).toEqual([
      ["names.1", '"Socket head cap screw" is listed twice.'],
    ]);
  });
});

describe("4. standard", () => {
  it("accepts ISO, DIN, EN, ASME, BS and JIS and a number", () => {
    for (const standard of [
      "ISO 4762",
      "DIN 912",
      "EN 1665",
      "ASME 18.3",
      "BS 4168",
      "JIS 1176",
      "ISO 7380-1",
    ]) {
      expect(only(findings(part({ standard })), "standard"), standard).toEqual(
        [],
      );
    }
  });

  it("refuses any other form", () => {
    const words =
      "Write the standard as ISO, DIN, EN, ASME, BS or JIS, a space and its number, like ISO 4762.";
    for (const standard of [
      "iso 4762",
      "ISO4762",
      "Standard 4762",
      "ISO abcd",
      "DIN-912",
      "ANSI 18.3",
    ]) {
      const list = only(findings(part({ standard })), "standard");
      expect(list, standard).toEqual([
        { code: "standard", level: "blocking", field: "standard", text: words },
      ]);
    }
  });
});

describe("5. banned", () => {
  const banned = (change: Record<string, unknown>) =>
    only(findings({ ...PLAIN, ...change }), "banned");

  it("refuses a web address: ://, www. and a word ending in a domain", () => {
    for (const address of [
      "http://example.com",
      "see www.example",
      "example.com",
      "shop.example.shop",
      "parts.example.store",
      "x.example.io",
      "x.example.co",
      "x.example.uk",
      "x.example.de",
      "x.example.fr",
      "x.example.eu",
      "x.example.net",
      "x.example.org",
      "Example.COM",
    ]) {
      const list = banned({ sources: address });
      expect(
        list.map((f) => f.text),
        address,
      ).toEqual(["No web addresses in a part."]);
      expect(list[0]).toMatchObject({ level: "blocking", field: "sources" });
    }
  });

  it("does not take an ordinary word for a web address", () => {
    for (const fine of [
      "a company called co-op",
      "the .com age",
      "ISO 4762.",
      "from 3.5 mm to 4.5 mm",
      "ten.shops",
    ]) {
      expect(banned({ sources: fine }), fine).toEqual([]);
    }
  });

  it("refuses ® and ™, even though NFKC would turn ™ into TM", () => {
    expect(
      banned({ title: "Hex nut®", names: ["Hex nut®"] }).map((f) => [
        f.field,
        f.text,
      ]),
    ).toEqual([["title", "No ® or ™ in a part."]]);
    expect(banned({ sources: "Fast™ nuts" }).map((f) => f.text)).toEqual([
      "No ® or ™ in a part.",
    ]);
    expect(banned({ sources: "Fast TM nuts" })).toEqual([]);
  });

  it("refuses a run of 8, 12, 13 or 14 digits that passes the barcode check, and only that", () => {
    const barcodes = [
      "12345670", // EAN-8
      "012345678905", // UPC-A
      MADE_UP_BARCODE, // EAN-13
      "05012345678900", // 14 digits, a zero in front
      "15012345678907", // 14 digits, a packaging digit in front
    ];
    for (const digits of barcodes) {
      expect([8, 12, 13, 14]).toContain(digits.length);
      expect(
        banned({ sources: `packet ${digits}` }).map((f) => f.text),
        digits,
      ).toEqual([
        `"${digits}" looks like a barcode. Barcodes are added on their own, later.`,
      ]);
    }
    const wrong = "5012345678901"; // the right body with a wrong check digit
    expect(banned({ sources: wrong })).toEqual([]);
    expect(banned({ sources: `${MADE_UP_BARCODE}${MADE_UP_BARCODE}` })).toEqual(
      [],
    ); // a run of 26
    expect(banned({ sources: "order 1234567" })).toEqual([]);
  });

  it("refuses the made-up barcodes too: they are barcodes", () => {
    expect(banned({ sources: "5012345678900" }).map((f) => f.text)).toEqual([
      '"5012345678900" looks like a barcode. Barcodes are added on their own, later.',
    ]);
  });

  it("refuses a shop's product code", () => {
    const list = banned({ title: "AB012", names: ["AB012"] });
    expect(list).toEqual([
      {
        code: "banned",
        level: "blocking",
        field: "title",
        text: '"AB012" looks like a shop\'s product code. Parts name no shop.',
      },
    ]);
  });

  it("refuses every denied name as a whole word, in any text field", () => {
    for (const name of DENIED_NAMES) {
      const shown = name.toUpperCase();
      const list = banned({ sources: `bought from ${shown} last year` });
      expect(
        list.map((f) => f.text),
        name,
      ).toEqual([
        `"${name}" is a shop or maker name. Parts name no shop or maker.`,
      ]);
    }
  });

  it("refuses a denied name in the title, another name, the standard, a size label and a material", () => {
    expect(
      banned({ title: "Amazon bearing", names: ["Amazon bearing"] }).map(
        (f) => f.field,
      ),
    ).toEqual(["title"]);
    expect(
      banned({ names: ["Ball bearing", "Prusa bearing"] }).map((f) => f.field),
    ).toEqual(["names.1"]);
    expect(
      banned({ sizes: [{ label: "608 Temu" }] }).map((f) => f.field),
    ).toEqual(["sizes.0.label"]);
    expect(banned({ materials: ["ebay steel"] }).map((f) => f.field)).toEqual([
      "materials.0",
    ]);
    expect(
      only(findings(part({ standard: "ISO 4762 wago" })), "banned").map(
        (f) => f.field,
      ),
    ).toEqual(["standard"]);
  });

  it("finds a denied name only as a whole word, and the longest one of two", () => {
    expect(banned({ sources: "an accumulator and a wagon, bambulab" })).toEqual(
      [],
    );
    expect(
      banned({ sources: "a Bambu Lab packet" }).map((f) => f.text),
    ).toEqual([
      '"bambu lab" is a shop or maker name. Parts name no shop or maker.',
    ]);
    expect(banned({ sources: "Bambu and Prusa" }).map((f) => f.text)).toEqual([
      '"bambu" is a shop or maker name. Parts name no shop or maker.',
      '"prusa" is a shop or maker name. Parts name no shop or maker.',
    ]);
    expect(
      banned({ sources: "from Würth, or Wurth" })
        .map((f) => f.text)
        .sort(),
    ).toEqual([
      '"wurth" is a shop or maker name. Parts name no shop or maker.',
      '"würth" is a shop or maker name. Parts name no shop or maker.',
    ]);
  });

  it("lets 'I wish' pass in Sources (wish is not a denied name)", () => {
    expect(
      banned({ sources: "I wish the standard gave the head height." }),
    ).toEqual([]);
    expect(
      findings(part({ sources: "I wish the standard gave more." })),
    ).toEqual([]);
  });

  it("says each problem of a text once, in a fixed order", () => {
    const digits = MADE_UP_BARCODE;
    const list = banned({
      sources: `www.example.com ® ${digits}, item code: AB012, amazon`,
    });
    expect(list.map((f) => f.text)).toEqual([
      "No web addresses in a part.",
      "No ® or ™ in a part.",
      `"${digits}" looks like a barcode. Barcodes are added on their own, later.`,
      '"AB012" looks like a shop\'s product code. Parts name no shop.',
      '"amazon" is a shop or maker name. Parts name no shop or maker.',
    ]);
  });
});

describe("6. material_unknown", () => {
  it("refuses a name that is not on the list, naming it", () => {
    const list = only(
      findings(
        part({ materials: ["Stainless A2", "Aluminium", "stainless a4"] }),
      ),
      "material_unknown",
    );
    expect(list).toEqual([
      {
        code: "material_unknown",
        level: "blocking",
        field: "materials.1",
        text: '"Aluminium" is not on the material list. Choose one from the list, or ask for it to be added.',
      },
      {
        code: "material_unknown",
        level: "blocking",
        field: "materials.2",
        text: '"stainless a4" is not on the material list. Choose one from the list, or ask for it to be added.',
      },
    ]);
  });

  it("applies to a part with no picture, too", () => {
    expect(
      summary(
        only(
          findings({ ...PLAIN, materials: ["Neodymium"] }),
          "material_unknown",
        ),
      ),
    ).toEqual(["material_unknown|blocking|materials.0"]);
  });
});

describe("7. material_finish", () => {
  const magnet = {
    format: 1,
    title: "Round magnet",
    names: ["Round magnet"],
    picture: { type: "magnet" },
    sizes: [{ outerDiameter: 10, length: 3 }],
  };

  it("refuses a finish a magnet is not drawn in", () => {
    const list = only(
      findings({
        ...magnet,
        materials: ["Nickel plated", "Brass", "Black oxide"],
      }),
      "material_finish",
    );
    expect(list).toEqual([
      {
        code: "material_finish",
        level: "blocking",
        field: "materials.1",
        text: 'Bindex draws a round magnet in steel only, so "Brass" cannot be shown. Remove it, or choose a material drawn in steel.',
      },
      {
        code: "material_finish",
        level: "blocking",
        field: "materials.2",
        text: 'Bindex draws a round magnet in steel only, so "Black oxide" cannot be shown. Remove it, or choose a material drawn in steel.',
      },
    ]);
  });

  it("knows the plunger (steel only) and the self-tapping screws (steel or black)", () => {
    const plunger = findings({
      format: 1,
      title: "Smooth ball spring plunger",
      names: ["Smooth ball spring plunger"],
      picture: { type: "plunger" },
      sizes: [{ outerDiameter: 3, length: 4 }],
      materials: ["Black oxide"],
    });
    expect(only(plunger, "material_finish")[0]?.text).toBe(
      'Bindex draws a smooth ball spring plunger in steel only, so "Black oxide" cannot be shown. Remove it, or choose a material drawn in steel.',
    );
    const bt = findings({
      format: 1,
      title: "Self-tapping screw, button head",
      names: ["Self-tapping screw, button head"],
      picture: { type: "btbhcs" },
      sizes: [{ outerDiameter: 3, length: 8 }],
      materials: ["Black oxide", "Brass", "Steel"],
    });
    expect(only(bt, "material_finish").map((f) => [f.field, f.text])).toEqual([
      [
        "materials.1",
        'Bindex draws a self-tapping screw in steel or black only, so "Brass" cannot be shown. Remove it, or choose a material drawn in steel or black.',
      ],
    ]);
  });

  it("never refuses a material that has no finish: Nylon is not refused by check 7", () => {
    expect(
      only(findings({ ...magnet, materials: ["Nylon"] }), "material_finish"),
    ).toEqual([]);
    expect(
      only(findings(part({ materials: ["Nylon"] })), "material_finish"),
    ).toEqual([]);
  });

  it("refuses nothing for a part with no picture", () => {
    expect(
      only(
        findings({ ...PLAIN, materials: ["Brass", "Black oxide"] }),
        "material_finish",
      ),
    ).toEqual([]);
  });

  it("leaves a screw, a nut and an insert every finish", () => {
    for (const type of ["shcs", "bhcs", "fhcs", "nut", "washer", "insert"]) {
      expect(
        only(
          findings({
            ...NUT,
            picture: { type },
            materials: ["Steel", "Black oxide", "Brass"],
          }),
          "material_finish",
        ),
        type,
      ).toEqual([]);
    }
  });
});

describe("8. lever", () => {
  it("refuses a size label that holds a lever connector's number", () => {
    const words =
      "Lever connector sizes are a maker's catalogue numbers, which the library does not list.";
    for (const label of ["221-412", "221-615", "222-413", "x 221-413 y"]) {
      const list = only(findings({ ...PLAIN, sizes: [{ label }] }), "lever");
      expect(list, label).toEqual([
        { code: "lever", level: "blocking", field: "sizes.0", text: words },
      ]);
    }
  });

  it("is not fooled by a number that only contains one", () => {
    expect(
      only(
        findings({
          ...PLAIN,
          sizes: [{ label: "1221-4121" }, { label: "221-41" }],
        }),
        "lever",
      ),
    ).toEqual([]);
  });

  it("cannot be a category: Lever connectors is not among the ten", () => {
    expect(findings({ ...PLAIN, category: "Lever connectors" })[0]?.code).toBe(
      "shape",
    );
  });
});

describe("9. size_fields", () => {
  it("names the fields a size lacks, calling the size by its number", () => {
    const list = only(
      findings(part({ sizes: [{ thread: "M3" }, { length: 8 }] })),
      "size_fields",
    );
    expect(list).toEqual([
      {
        code: "size_fields",
        level: "blocking",
        field: "sizes.0",
        text: "Size 1: a socket head cap screw needs thread and length.",
      },
      {
        code: "size_fields",
        level: "blocking",
        field: "sizes.1",
        text: "Size 2: a socket head cap screw needs thread and length.",
      },
    ]);
  });

  it("calls a size by its label when it has every field the picture takes but also one it does not", () => {
    const list = only(
      findings({ ...NUT, sizes: [{ thread: "M3", length: 8 }] }),
      "size_fields",
    );
    expect(list).toEqual([
      {
        code: "size_fields",
        level: "blocking",
        field: "sizes.0",
        text: "M3: a hex nut needs thread.",
      },
    ]);
  });

  it("says the fields of each picture in the order of its label", () => {
    expect(
      only(
        findings({
          ...NUT,
          picture: { type: "insert" },
          sizes: [{ thread: "M3" }],
        }),
        "size_fields",
      )[0]?.text,
    ).toBe(
      "Size 1: a heat-set insert needs thread, outside diameter and length.",
    );
    expect(
      only(
        findings({
          ...NUT,
          picture: { type: "btshcs" },
          sizes: [{ length: 8 }],
        }),
        "size_fields",
      )[0]?.text,
    ).toBe("Size 1: a self-tapping screw needs size and length.");
  });

  it("refuses a plain label on a drawn part", () => {
    const list = findings({ ...NUT, sizes: [{ label: "M3" }] });
    expect(only(list, "size_fields").map((f) => f.text)).toEqual([
      "Size 1: a hex nut needs thread.",
    ]);
  });

  it("refuses a drawn size on a part with no picture (a case the format leaves open)", () => {
    const list = findings({ ...PLAIN, sizes: [{ thread: "M3", length: 8 }] });
    expect(only(list, "size_fields")).toEqual([
      {
        code: "size_fields",
        level: "blocking",
        field: "sizes.0",
        text: "Size 1: a part with no picture needs a label.",
      },
    ]);
  });
});

describe("10. size_draws", () => {
  it("refuses a number that is not a whole step, with the rounded value", () => {
    const insert = {
      ...NUT,
      title: "Heat-set insert",
      names: ["Heat-set insert"],
      picture: { type: "insert" },
      materials: ["Brass"],
    };
    const list = only(
      findings({
        ...insert,
        sizes: [{ thread: "M3", outerDiameter: 4.6, length: 5.7 }],
      }),
      "size_draws",
    );
    expect(list).toEqual([
      {
        code: "size_draws",
        level: "blocking",
        field: "sizes.0.length",
        text: "M3×4.6×5.7, length: Bindex draws this in steps of 0.5 mm. Use 5.5.",
      },
    ]);
    const diameter = only(
      findings({
        ...insert,
        sizes: [{ thread: "M3", outerDiameter: 4.64, length: 5 }],
      }),
      "size_draws",
    );
    expect(diameter[0]?.text).toBe(
      "M3×4.64×5, outside diameter: Bindex draws this in steps of 0.1 mm. Use 4.6.",
    );
    const screw = only(
      findings(part({ sizes: [{ thread: "M3", length: 8.3 }] })),
      "size_draws",
    );
    expect(screw[0]?.text).toBe(
      "M3×8.3, length: Bindex draws this in steps of 0.5 mm. Use 8.5.",
    );
  });

  it("gives readSheet's words unchanged for a size that does not draw", () => {
    const list = only(
      findings(part({ sizes: [{ thread: "M5", length: 200 }] })),
      "size_draws",
    );
    expect(list).toEqual([
      {
        code: "size_draws",
        level: "blocking",
        field: "sizes.0.length",
        text: "M5×200, length: Enter a number from 2 to 100.",
      },
    ]);
    expect(
      only(
        findings(part({ sizes: [{ thread: "M5", length: 1 }] })),
        "size_draws",
      )[0]?.text,
    ).toBe("M5×1, length: Enter a number from 2 to 100.");
  });

  it("uses the sheet's own field words: thread, length, outside diameter, thickness, size", () => {
    const text = (type: string, size: object, materials = ["Steel"]) =>
      only(
        findings({ ...NUT, picture: { type }, sizes: [size], materials }),
        "size_draws",
      ).map((f) => f.text);
    expect(text("shcs", { thread: "M12", length: 8 })).toEqual([
      "M12×8, thread: Choose one from the list.",
    ]);
    expect(
      text("insert", { thread: "M3", outerDiameter: 50, length: 5 })[0],
    ).toMatch(/^M3×50×5, outside diameter: Enter a number from /);
    expect(text("plunger", { outerDiameter: 3, length: 5 })).toEqual([
      "3×5, size: Choose one from the list.",
    ]);
    expect(text("dowel", { outerDiameter: 7, length: 16 })).toEqual([
      "7×16, diameter: Choose one from the list.",
    ]);
    expect(text("btbhcs", { outerDiameter: 4, length: 8 })).toEqual([
      "BT4×8, size: Choose one from the list.",
    ]);
    expect(
      text("washerdim", { thread: "M3", outerDiameter: 7, length: 5 })[0],
    ).toMatch(/^M3×7×5, thickness: Enter a number from /);
    expect(text("magnet", { outerDiameter: 100, length: 3 })[0]).toMatch(
      /^100×3, diameter: Enter a number from /,
    );
  });

  it("puts a plunger's refusal on the size, and the others on the field", () => {
    expect(
      only(
        findings({
          ...NUT,
          picture: { type: "plunger" },
          sizes: [{ outerDiameter: 3, length: 5 }],
          materials: ["Steel"],
        }),
        "size_draws",
      )[0]?.field,
    ).toBe("sizes.0");
  });

  it("tries each size with each finish of the part's materials, and says a problem once", () => {
    const list = only(
      findings(
        part({
          sizes: [{ thread: "M5", length: 200 }],
          materials: ["Steel", "Stainless A2", "Black oxide", "Brass"],
        }),
      ),
      "size_draws",
    );
    expect(list).toHaveLength(1);
  });

  it("checks the sizes when no material has a finish, with the picture's first finish (a size is wrong whatever the material)", () => {
    for (const materials of [[], ["Nylon"]]) {
      const list = only(
        findings(part({ sizes: [{ thread: "M5", length: 200 }], materials })),
        "size_draws",
      );
      expect(
        list.map((f) => f.text),
        JSON.stringify(materials),
      ).toEqual(["M5×200, length: Enter a number from 2 to 100."]);
    }
  });

  it("refuses nothing for a part with no picture", () => {
    expect(
      only(findings({ ...PLAIN, sizes: [{ label: "M5×200" }] }), "size_draws"),
    ).toEqual([]);
  });

  it("reports a refused address with the field and the route's own words", () => {
    // checkPictureChoice and readSheet stop such a drawing first; the address check is the last guard.
    const refused = addressRefusal({
      type: "magnet",
      thread: null,
      length: 3,
      outerDiameter: 10,
      material: "brass",
    });
    expect(refused).toEqual({
      field: "material",
      message: "The material of a magnet must be steel.",
    });
    expect(
      addressRefusal({
        type: "magnet",
        thread: null,
        length: 3,
        outerDiameter: 10,
        material: "steel",
      }),
    ).toBeNull();
  });
});

describe("11. size_twice", () => {
  it("refuses two sizes with the same label, naming the second", () => {
    const list = only(
      findings(
        part({
          sizes: [
            { thread: "M3", length: 8 },
            { thread: "M3", length: 12 },
            { thread: "M3", length: 8 },
          ],
        }),
      ),
      "size_twice",
    );
    expect(list).toEqual([
      {
        code: "size_twice",
        level: "blocking",
        field: "sizes.2",
        text: "M3×8 is listed twice.",
      },
    ]);
  });

  it("compares plain labels without regard to case", () => {
    const list = only(
      findings({
        ...PLAIN,
        sizes: [{ label: "Ring M3" }, { label: "ring  m3" }],
      }),
      "size_twice",
    );
    expect(list.map((f) => [f.field, f.text])).toEqual([
      ["sizes.1", "ring m3 is listed twice."],
    ]);
  });

  it("is about labels: 3×16 and 3x16 are different texts, and a nut's two threads differ", () => {
    expect(
      only(
        findings({ ...NUT, sizes: [{ thread: "M3" }, { thread: "M4" }] }),
        "size_twice",
      ),
    ).toEqual([]);
  });
});

describe("12. no_finish", () => {
  const code = "no_finish";
  it("is an eye finding when a drawn part has no material with a finish, or none", () => {
    for (const materials of [[], ["Nylon"]]) {
      const list = only(findings(part({ materials })), code);
      expect(list).toEqual([
        {
          code,
          level: "eye",
          field: "materials",
          text: "No material of this part has a finish Bindex draws, so it will show no picture.",
        },
      ]);
    }
  });

  it("is quiet when one material has a finish, and for a part with no picture", () => {
    expect(
      only(findings(part({ materials: ["Nylon", "Brass"] })), code),
    ).toEqual([]);
    expect(only(findings(PLAIN), code)).toEqual([]);
  });
});

describe("13. name_draws_nothing, and 14. name_other_picture", () => {
  it("says when Bindex reads a kind but draws nothing from a name", () => {
    const list = only(
      findings({ ...NUT, names: ["Hex nut", "Wing nut"] }),
      "name_draws_nothing",
    );
    expect(list).toEqual([
      {
        code: "name_draws_nothing",
        level: "eye",
        field: "names.1",
        text: 'Bindex reads "Wing nut" as a nut but draws no picture from that name. People who call their item this in Bindex get no picture.',
      },
    ]);
  });

  it("says when Bindex does not recognise a name", () => {
    const list = only(
      findings({ ...NUT, title: "Thingummy", names: ["Thingummy"] }),
      "name_draws_nothing",
    );
    expect(list).toEqual([
      {
        code: "name_draws_nothing",
        level: "eye",
        field: "title",
        text: 'Bindex does not recognise "Thingummy", so it draws no picture from that name.',
      },
    ]);
  });

  it("says when a name draws another picture", () => {
    const list = only(
      findings({ ...NUT, names: ["Hex nut", "Button head cap screw"] }),
      "name_other_picture",
    );
    expect(list).toEqual([
      {
        code: "name_other_picture",
        level: "eye",
        field: "names.1",
        text: 'In Bindex, "Button head cap screw" draws a button head cap screw, not a hex nut.',
      },
    ]);
    expect(
      only(
        findings({ ...NUT, names: ["Hex nut", "Button head cap screw"] }),
        "name_draws_nothing",
      ),
    ).toEqual([]);
  });

  it("tries the part's first material, Steel and Neodymium, so a round magnet draws only with the last", () => {
    const magnet = {
      format: 1,
      title: "Round magnet",
      names: ["Round magnet"],
      picture: { type: "magnet" },
      sizes: [{ outerDiameter: 10, length: 3 }],
      materials: ["Nickel plated"],
    };
    expect(only(findings(magnet), "name_draws_nothing")).toEqual([]);
    expect(
      only(
        findings({ ...magnet, title: "Magnet", names: ["Magnet"] }),
        "name_draws_nothing",
      ).map((f) => f.field),
    ).toEqual(["title"]);
  });

  it("uses the first size, and asks nothing of a part with no picture", () => {
    expect(only(findings(PLAIN), "name_draws_nothing")).toEqual([]);
    expect(only(findings(PLAIN), "name_other_picture")).toEqual([]);
    expect(
      only(
        findings({ ...PLAIN, title: "Hex nut", names: ["Hex nut"] }),
        "name_other_picture",
      ),
    ).toEqual([]);
  });

  it("is quiet when every name draws the part's own picture", () => {
    expect(only(findings(GOOD), "name_draws_nothing")).toEqual([]);
    expect(only(findings(GOOD), "name_other_picture")).toEqual([]);
  });
});

describe("15. size_unusual", () => {
  it("is an eye finding for a screw length that is not in the everyday list", () => {
    const list = only(
      findings(
        part({
          sizes: [
            { thread: "M3", length: 8 },
            { thread: "M3", length: 7 },
          ],
        }),
      ),
      "size_unusual",
    );
    expect(list).toEqual([
      {
        code: "size_unusual",
        level: "eye",
        field: "sizes.1",
        text: "M3×7 is not an everyday size. Check it against the standard's table.",
      },
    ]);
  });

  it("applies to screws only, and says nothing for a size that already blocks", () => {
    expect(
      only(
        findings({
          ...NUT,
          picture: { type: "dowel" },
          sizes: [{ outerDiameter: 3, length: 17 }],
          materials: ["Steel"],
        }),
        "size_unusual",
      ),
    ).toEqual([]);
    expect(
      only(
        findings(part({ sizes: [{ thread: "M5", length: 200 }] })),
        "size_unusual",
      ),
    ).toEqual([]);
  });

  it("can only fire for a thread outside FASTENER_THREADS if the engine's threads and the list differ (they do not)", () => {
    expect([...THREAD_SIZES]).toEqual([...FASTENER_THREADS]);
  });
});

describe("16. duplicate_live", () => {
  const live = (change: Partial<LivePart> = {}): LivePart => ({
    slug: "socket-head-cap-screw",
    title: "Socket head cap screw",
    names: ["Socket head cap screw"],
    pictureType: "shcs",
    sizeLabels: ["M3×8", "M4×8"],
    ...change,
  });
  const dup = (context: CheckContext, input: unknown = GOOD) =>
    only(findings(input, context), "duplicate_live");

  it("is an eye finding that names the live part by its slug, never by an address", () => {
    expect(dup({ liveParts: [live()] })).toEqual([
      {
        code: "duplicate_live",
        level: "eye",
        field: "title",
        text: 'Looks like "Socket head cap screw" (already in the library). Propose a change there instead?',
        slug: "socket-head-cap-screw",
      },
    ]);
  });

  it("finds a live part whose folded title equals this title or one of its names", () => {
    const other = live({
      slug: "cap-screw",
      title: "CAP  screw",
      pictureType: null,
      sizeLabels: [],
    });
    expect(dup({ liveParts: [other] }).map((f) => f.slug)).toEqual([
      "cap-screw",
    ]);
  });

  it("finds a live part of the same picture with an overlapping size label, though its name differs", () => {
    const other = live({
      slug: "allen-bolt",
      title: "Allen bolt",
      names: ["Allen bolt"],
      sizeLabels: ["M3×12", "M5×5"],
    });
    const list = dup({ liveParts: [other] });
    expect(list.map((f) => [f.field, f.slug])).toEqual([
      ["sizes", "allen-bolt"],
    ]);
  });

  it("does not find a part of another picture, or with no label in common, or the part itself", () => {
    expect(
      dup({ liveParts: [live({ title: "Other", pictureType: "bhcs" })] }),
    ).toEqual([]);
    expect(
      dup({ liveParts: [live({ title: "Other", sizeLabels: ["M6×30"] })] }),
    ).toEqual([]);
    expect(
      dup({ liveParts: [live()], ownSlug: "socket-head-cap-screw" }),
    ).toEqual([]);
    expect(dup({ liveParts: [] })).toEqual([]);
    expect(only(findings(GOOD), "duplicate_live")).toEqual([]);
  });

  it("asks nothing of the picture of a part with no picture, only its names", () => {
    const same = live({
      slug: "ball-bearing",
      title: "Ball bearing",
      pictureType: null,
      sizeLabels: ["608"],
    });
    const other = live({
      slug: "hinge",
      title: "Hinge",
      pictureType: null,
      sizeLabels: ["608"],
    });
    expect(dup({ liveParts: [other] }, PLAIN)).toEqual([]);
    expect(dup({ liveParts: [same] }, PLAIN)).toHaveLength(1);
  });

  it("names at most three, and compares with the live parts it is given, nothing else", () => {
    const many = Array.from({ length: 6 }, (_, i) =>
      live({ slug: `part-${i}`, title: `Part ${i}`, sizeLabels: ["M3×8"] }),
    );
    expect(dup({ liveParts: many })).toHaveLength(3);
  });

  it("is the only check that sets a slug, and no finding holds an address of the site", () => {
    const list = findings(GOOD, { liveParts: [live()] });
    expect(list.filter((f) => f.slug !== undefined).map((f) => f.code)).toEqual(
      ["duplicate_live"],
    );
    expect(JSON.stringify(list)).not.toContain("/parts/");
    expect(list.every((f) => !("href" in f))).toBe(true);
  });

  it("runs without a context, finding nothing", () => {
    expect(only(checkPart(GOOD).findings, "duplicate_live")).toEqual([]);
  });
});

describe("17. no_picture_yet", () => {
  it("is the one finding of 'Ball bearing' with no picture", () => {
    expect(findings(PLAIN)).toEqual([
      {
        code: "no_picture_yet",
        level: "eye",
        field: "picture",
        text: 'No picture yet: Bindex draws no picture for this kind of part. It is listed with "No picture yet".',
      },
    ]);
  });

  it("is not blocking", () => {
    expect(isBlocking(findings(PLAIN))).toBe(false);
  });
});

describe("the order, and where a finding points", () => {
  it("runs every step after the shape in a fixed order", () => {
    const digits = MADE_UP_BARCODE;
    const input = {
      format: 1,
      title: "Thing <screw>",
      names: ["Thing <screw>", "thing <screw>"],
      picture: { type: "shcs" },
      standard: "iso 4762",
      sizes: [
        { thread: "M3" },
        { thread: "M3", length: 7 },
        { thread: "M3", length: 7 },
      ],
      materials: ["Unobtainium"],
      sources: `www.example.com ${digits}`,
    };
    const codes = [...new Set(findings(input).map((f) => f.code))];
    expect(codes).toEqual([
      "characters",
      "sentence",
      "standard",
      "banned",
      "material_unknown",
      "size_fields",
      "size_twice",
      "no_finish",
      "name_draws_nothing",
      "size_unusual",
    ]);
  });

  it("writes all of check 13's findings before any of check 14's, whatever the order of the names", () => {
    const input = {
      format: 1,
      title: "Button head cap screw",
      names: ["Button head cap screw", "Wibble", "Socket head cap screw"],
      picture: { type: "shcs" },
      sizes: [{ thread: "M3", length: 8 }],
      materials: ["Stainless A2"],
    };
    expect(findings(input).map((f) => [f.code, f.field])).toEqual([
      ["name_draws_nothing", "names.1"],
      ["name_other_picture", "title"],
    ]);
    const second = findings({
      ...input,
      names: ["Button head cap screw", "Socket head cap screw", "Wibble"],
    }).map((f) => [f.code, f.field]);
    expect(second).toEqual([
      ["name_draws_nothing", "names.2"],
      ["name_other_picture", "title"],
    ]);
  });

  it("points into the part as it was sent: the order of its sizes, names and materials", () => {
    const list = findings(
      part({
        sizes: [
          { thread: "M10", length: 200 },
          { thread: "M2", length: 8 },
          { thread: "M3", length: 7.7 },
        ],
      }),
    );
    expect(only(list, "size_draws").map((f) => f.field)).toEqual([
      "sizes.0.length",
      "sizes.2.length",
    ]);
    const saved = checkPart(
      part({
        sizes: [
          { thread: "M10", length: 16 },
          { thread: "M2", length: 8 },
        ],
      }),
    ).description;
    expect(saved?.sizes).toEqual([
      { thread: "M2", length: 8 },
      { thread: "M10", length: 16 },
    ]);
  });

  it("returns the normalised description whatever the findings, and null only when the shape fails", () => {
    const result = checkPart(
      part({ title: "socket head cap screw", materials: ["Nope", "Steel"] }),
    );
    expect(isBlocking(result.findings)).toBe(true);
    expect(result.description?.title).toBe("Socket head cap screw");
    expect(result.description?.materials).toEqual(["Steel", "Nope"]);
  });

  it("does not change its input", () => {
    const input = JSON.parse(JSON.stringify(GOOD));
    const copy = JSON.parse(JSON.stringify(GOOD));
    checkPart(input);
    expect(input).toEqual(copy);
  });

  it("answers the same twice (it draws nothing, reads no clock)", () => {
    expect(checkPart(part({ sizes: [{ thread: "M3", length: 7 }] }))).toEqual(
      checkPart(part({ sizes: [{ thread: "M3", length: 7 }] })),
    );
  });
});

describe("isBlocking", () => {
  it("is true when any finding is blocking", () => {
    const eye: Finding = { code: "a", level: "eye", field: "x", text: "t" };
    const blocking: Finding = {
      code: "b",
      level: "blocking",
      field: "x",
      text: "t",
    };
    expect(isBlocking([])).toBe(false);
    expect(isBlocking([eye])).toBe(false);
    expect(isBlocking([eye, blocking])).toBe(true);
  });
});

describe("checkSummary (steps 2 and 5 on a change summary)", () => {
  it("accepts a plain summary, with sources-class punctuation and a denied-looking English word", () => {
    expect(
      checkSummary(
        "Added M5 lengths: 20; 25. I wish the table said more!\nChecked against my packets (100%).",
      ),
    ).toEqual([]);
    expect(checkSummary("")).toEqual([]);
  });

  it("blocks a web address", () => {
    expect(checkSummary("see www.example.com")).toEqual([
      {
        code: "banned",
        level: "blocking",
        field: "summary",
        text: "No web addresses in a part.",
      },
    ]);
    expect(checkSummary("see https://example.com")).toHaveLength(1);
  });

  it("blocks an invisible character such as U+200B, naming it, in the sources class's words", () => {
    expect(checkSummary("fixed\u200B length")).toEqual([
      {
        code: "characters",
        level: "blocking",
        field: "summary",
        text: "What changed and why: U+200B cannot be used. Use letters, digits, spaces and - . , ( ) / × and : ; ' \" ! ? % + = * & and new lines.",
      },
    ]);
    for (const mark of ["\u202E", "\u2066", "\uFEFF", "\u0007", "\t"]) {
      expect(
        checkSummary(`a${mark}b`).map((f) => f.code),
        JSON.stringify(mark),
      ).toEqual(["characters"]);
    }
  });

  it("blocks a character the database would refuse, whatever NFKC would make of it (the stored text is the text given)", () => {
    expect(checkSummary("Foo™").map((f) => f.code)).toEqual([
      "characters",
      "banned",
    ]);
    expect(checkSummary("5 mm²").map((f) => f.code)).toEqual(["characters"]);
    expect(checkSummary("a <b> c").map((f) => f.code)).toEqual(["characters"]);
  });

  it("blocks ®, a barcode, a product code and a denied name", () => {
    const digits = MADE_UP_BARCODE;
    const list = checkSummary(
      `bought ® ${digits}, item code: AB012, from Amazon`,
    );
    expect(list.map((f) => f.text)).toEqual([
      'What changed and why: "®" (U+00AE) cannot be used. Use letters, digits, spaces and - . , ( ) / × and : ; \' " ! ? % + = * & and new lines.',
      "No ® or ™ in a part.",
      `"${digits}" looks like a barcode. Barcodes are added on their own, later.`,
      '"AB012" looks like a shop\'s product code. Parts name no shop.',
      '"amazon" is a shop or maker name. Parts name no shop or maker.',
    ]);
    expect(
      list.every((f) => f.field === "summary" && f.level === "blocking"),
    ).toBe(true);
  });

  it("is blocking when it finds anything", () => {
    expect(isBlocking(checkSummary("www.example.com"))).toBe(true);
    expect(isBlocking(checkSummary("fine"))).toBe(false);
  });
});

describe("normaliseSummary", () => {
  const typed = "  Fixed   the length\r\n\r\n\r\nof  M3 \r and the ™ sign\r\n";

  it("turns a browser's new lines into \\n so the summary passes checkSummary, which refuses it as typed", () => {
    expect(checkSummary("one\r\ntwo").map((f) => f.text)).toEqual([
      "What changed and why: U+000D cannot be used. Use letters, digits, spaces and - . , ( ) / × and : ; ' \" ! ? % + = * & and new lines.",
    ]);
    const plain = normaliseSummary("one\r\ntwo");
    expect(plain).toBe("one\ntwo");
    expect(checkSummary(plain)).toEqual([]);
  });

  it("applies NFKC, makes every \\r\\n and lone \\r a \\n, trims each line, collapses spaces, makes runs of blank lines one and has none at the ends", () => {
    expect(normaliseSummary(typed)).toBe(
      "Fixed the length\n\nof M3\nand the TM sign",
    ); // NFKC makes the sign letters: checkSummary(text, typed) still refuses it
    expect(normaliseSummary("\n\n a \n\n\n\n b \n\n")).toBe("a\n\nb");
    expect(normaliseSummary("Ｍ３\r×")).toBe("M3\n×");
    expect(normaliseSummary("  \r\n ")).toBe("");
  });

  it("is idempotent", () => {
    for (const text of [typed, "a\r\n\r\n\r\nb", "  x  ", "", "one\ntwo"]) {
      const once = normaliseSummary(text);
      expect(normaliseSummary(once), text).toBe(once);
    }
  });

  it("is the treatment a description's sources get (one function, not two)", () => {
    const sources = normaliseDescription({
      ...GOOD,
      sources: typed,
    } as PartDescription).sources;
    expect(sources).toBe(normaliseSummary(typed));
  });

  it("with the text as typed as the second argument, refuses a \u2122 or a \u00ae that NFKC would hide or leave, as a description does", () => {
    for (const sign of ["\u2122", "\u00ae"]) {
      const text = normaliseSummary(`Bought the one${sign}\r\nagain`);
      if (sign === "\u2122") expect(text).toBe("Bought the oneTM\nagain");
      const findings = checkSummary(text, `Bought the one${sign}\r\nagain`);
      expect(
        findings.map((f) => f.text),
        sign,
      ).toContain("No \u00ae or \u2122 in a part.");
      expect(
        findings.every((f) => f.field === "summary" && f.level === "blocking"),
        sign,
      ).toBe(true);
      // the text alone, as the old order had it, lets the letters through
      if (sign === "\u2122") expect(checkSummary(text)).toEqual([]);
    }
  });

  it("with the text as typed, a summary typed with \\r\\n new lines passes, and a web address typed in it is still refused", () => {
    const typed = "Fixed the length\r\n\r\nof M3\r\nagain";
    expect(checkSummary(normaliseSummary(typed), typed)).toEqual([]);
    const withAddress = "see www.example.com\r\nthanks";
    expect(
      checkSummary(normaliseSummary(withAddress), withAddress).map(
        (f) => f.text,
      ),
    ).toEqual(["No web addresses in a part."]);
  });

  it("with one argument behaves as before: the text is its own raw form", () => {
    expect(checkSummary("a \u2122 b").map((f) => f.code)).toEqual([
      "characters",
      "banned",
    ]);
    expect(checkSummary("fine")).toEqual(checkSummary("fine", "fine"));
    expect(checkSummary("www.example.com")).toEqual(
      checkSummary("www.example.com", "www.example.com"),
    );
  });

  it("does not change checkSummary: a hidden character stays refused after it", () => {
    expect(
      checkSummary(normaliseSummary("a\u200Bb")).map((f) => f.code),
    ).toEqual(["characters"]);
  });
});
