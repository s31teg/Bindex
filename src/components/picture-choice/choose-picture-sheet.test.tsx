import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PictureType } from "@/lib/part-picture";
import type { PictureChoice } from "@/lib/picture-choice/choice";
import {
  type MarkedRow,
  readSheet,
  type SheetValues,
} from "@/lib/picture-choice/sheet";
import {
  ChooseList,
  ChoosePictureSheet,
  ChooseSizes,
  rowName,
} from "./choose-picture-sheet";

const hexNut: PictureChoice = {
  source: "drawing",
  drawing: {
    type: "nut",
    thread: "M4",
    length: null,
    outerDiameter: null,
    material: "steel",
  },
};

const sheet = (
  typed: { name: string; spec: string; material: string },
  choice: PictureChoice | null = null,
  open = true,
) =>
  renderToStaticMarkup(
    <ChoosePictureSheet
      open={open}
      onClose={() => {}}
      typed={{ ...typed, kind: "part" }}
      choice={choice}
      onChoose={() => {}}
    />,
  );

const text = (html: string) =>
  html.replace(/<[^>]*>/g, "|").replace(/\|+/g, "|");
const rows = (html: string) => [
  ...html.matchAll(/<button\b[^>]*data-picture-row="([^"]+)"[^>]*>/g),
];

const HEADINGS = [
  "Machine screws",
  "Nuts",
  "Washers",
  "Inserts",
  "Self-tapping screws",
  "Dowel pins",
  "Magnets",
  "Spring plungers",
];

describe("Choose picture, step 1: the list", () => {
  const nearest = sheet({
    name: "Heat-Insert Nut",
    spec: "M2×4.3.2",
    material: "Brass",
  });

  it("is titled Choose picture and described by what the part is called", () => {
    expect(nearest).toContain(">Choose picture</h2>");
    expect(nearest).toContain(
      "Pick what Heat-Insert Nut looks like. Bindex draws it with the sizes you give. Nearest to the name: Heat-set insert.",
    );
  });

  it("lists the eight category headings in order and fourteen rows", () => {
    const headings = [
      ...nearest.matchAll(/<h3 class="type-caps-label[^"]*">([^<]*)<\/h3>/g),
    ].map((m) => m[1]);
    expect(headings).toEqual(HEADINGS);
    expect(rows(nearest)).toHaveLength(14);
  });

  it("names a row by what it is and what it takes", () => {
    expect(nearest).toContain('aria-label="Hex nut, Thread"');
    expect(nearest).toContain(
      'aria-label="Flat washer, sized by outside diameter and thickness, Thread, outside diameter and thickness"',
    );
    expect(rowName("insert", null)).toBe(
      "Heat-set insert, Thread, outside diameter and length",
    );
  });

  it("draws a 40 px sample in each row", () => {
    const samples = [...nearest.matchAll(/<img[^>]*data-part-picture[^>]*>/g)];
    expect(samples).toHaveLength(14);
    for (const sample of samples) {
      expect(sample[0]).toContain('width="40"');
      expect(sample[0]).toContain('height="40"');
    }
  });

  it("marks the nearest row alone, with aria-current and its place in the name", () => {
    expect(nearest.match(/aria-current="true"/g)).toHaveLength(1);
    expect(nearest).toContain(
      'aria-label="Heat-set insert, Thread, outside diameter and length, nearest to the name" aria-current="true"',
    );
    expect(nearest).toContain("bg-accent-quiet");
    expect(nearest).toContain("data-row-marker");
  });

  it("marks the row shown now, and adds no third sentence for it", () => {
    const shown = sheet({
      name: "Heat-set insert",
      spec: "M3×5×4",
      material: "Brass",
    });
    expect(shown.match(/aria-current="true"/g)).toHaveLength(1);
    expect(shown).toContain(
      'aria-label="Heat-set insert, Thread, outside diameter and length, shown now" aria-current="true"',
    );
    expect(shown).toContain(
      "Pick what Heat-set insert looks like. Bindex draws it with the sizes you give.</span></p>",
    );
    expect(shown).not.toContain("Nearest to the name:");
  });

  it("marks the chosen picture's row as shown now, for a name Bindex does not read", () => {
    const html = sheet(
      { name: "Coupling nut", spec: "M4", material: "Steel" },
      hexNut,
    );
    expect(html).toContain(
      'aria-label="Hex nut, Thread, shown now" aria-current="true"',
    );
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
  });

  it("marks no row for a name Bindex does not read, and the description has two sentences", () => {
    const html = sheet({ name: "Coupling nut", spec: "M3", material: "Steel" });
    expect(html).not.toContain("aria-current");
    expect(html).not.toContain("nearest to the name");
    expect(html).toContain(
      "Pick what Coupling nut looks like. Bindex draws it with the sizes you give.</span></p>",
    );
  });

  it("says this part when Name is empty", () => {
    expect(sheet({ name: "", spec: "", material: "" })).toContain(
      "Pick what this part looks like. Bindex draws it with the sizes you give.</span></p>",
    );
  });

  it("has no footer in step 1, and its rows are plain buttons of at least 56 px, not Buttons", () => {
    const html = sheet({
      name: "Heat-set insert",
      spec: "M3×5×4",
      material: "Brass",
    });
    expect(html).not.toContain("data-modal-footer");
    expect(html).not.toContain("Use this picture");
    const row = rows(html)[0]?.[0] ?? "";
    expect(row).toContain("min-h-14");
    expect(row).toContain('type="button"');
    expect(row).not.toContain("data-size");
  });

  it("keeps the rows out of a closed sheet", () => {
    expect(
      rows(
        sheet(
          { name: "Heat-set insert", spec: "M3×5×4", material: "Brass" },
          null,
          false,
        ),
      ),
    ).toHaveLength(0);
  });

  it("ChooseList marks a row it is given", () => {
    const mark: MarkedRow = { type: "nut", why: "shown" };
    const html = renderToStaticMarkup(<ChooseList marked={mark} />);
    expect(html).toContain("Hex nut, Thread, shown now");
  });
});

describe("Choose picture, step 2: one picture's sizes", () => {
  const values = (
    type: PictureType,
    v: SheetValues,
  ): { values: SheetValues; reading: ReturnType<typeof readSheet> } => ({
    values: v,
    reading: readSheet(type, v),
  });
  const render = (type: PictureType, v: SheetValues) =>
    renderToStaticMarkup(<ChooseSizes type={type} {...values(type, v)} />);

  const insert = {
    thread: "M2",
    outerDiameter: "4",
    length: "3",
    finish: "brass",
  };

  it("has All pictures, with the chevron, as a 44 px ghost button", () => {
    const html = render("insert", insert);
    const back =
      /<button[^>]*>(?:(?!<\/button>).)*All pictures<\/button>/.exec(
        html,
      )?.[0] ?? "";
    expect(back).toContain('data-size="md"');
    expect(back).toContain("h-11");
    expect(back).toContain("<svg");
  });

  it("draws the 120 px preview and says what is drawn, in a polite line", () => {
    const html = render("insert", insert);
    expect(html).toContain("size-30");
    expect(html).toContain('width="120"');
    expect(html).toContain("type=insert");
    expect(html).toContain("length=3");
    expect(html).toContain('aria-live="polite"');
    expect(text(html)).toContain(
      "Drawn as: heat-set insert, M2, 4\u00a0mm across, 3\u00a0mm long, brass.",
    );
  });

  it("gives an insert Thread, Outside diameter and Length with their limits as help", () => {
    const html = render("insert", insert);
    const t = text(html);
    expect(t).toContain("Thread");
    expect(t).toContain("Outside diameter (mm)");
    expect(t).toContain("Length (mm)");
    expect(t).toContain(
      "From 2.8 to 6\u00a0mm for M2, drawn to the nearest 0.1\u00a0mm.",
    );
    expect(t).toContain(
      "From 2 to 25\u00a0mm, drawn to the nearest 0.5\u00a0mm.",
    );
    // The numbers are typed with the decimal keyboard; a list is a native select.
    expect(html.match(/inputMode="decimal"/g)).toHaveLength(2);
    expect(html).toContain("<select");
  });

  it("gives Finish three segments for an insert, the chosen one pressed", () => {
    const html = render("insert", insert);
    expect(text(html)).toContain("Finish");
    expect(html).toContain('aria-pressed="true"');
    const segments = [
      ...html.matchAll(
        /<button[^>]*aria-pressed="(true|false)"[^>]*>([^<]*)<\/button>/g,
      ),
    ];
    expect(segments.map((m) => m[2])).toEqual(["Steel", "Black", "Brass"]);
    expect(segments.map((m) => m[1])).toEqual(["false", "false", "true"]);
  });

  it("gives a magnet no Finish control, and says steel is the only finish", () => {
    const html = render("magnet", {
      outerDiameter: "10",
      length: "3",
      finish: "steel",
    });
    expect(html).not.toContain("aria-pressed");
    expect(text(html)).toContain(
      "Finish: steel, the only finish this picture is drawn in.",
    );
    expect(text(html)).toContain("Diameter (mm)");
    expect(text(html)).toContain("Thickness (mm)");
  });

  it("says why a size is refused, and that the picture cannot be shown", () => {
    const html = render("insert", { ...insert, length: "30" });
    const t = text(html);
    expect(t).toContain("Enter a number from 2 to 25.");
    expect(t).toContain("Fix the size above to see the picture.");
    expect(html).not.toContain("data-part-picture");
    // The preview keeps its room.
    expect(html).toContain("size-30");
    expect(html).toContain('aria-invalid="true"');
  });

  it("has a list for a dowel pin's diameter and a plunger's size", () => {
    const dowel = render("dowel", {
      outerDiameter: "3",
      length: "16",
      finish: "steel",
    });
    expect(text(dowel)).toContain("Diameter");
    expect(text(dowel)).toContain("2 mm");
    const plunger = render("plunger", { size: "3x4", finish: "steel" });
    expect(text(plunger)).toContain("3×4 mm");
    expect(text(plunger)).toContain("Body diameter × length.");
  });
});
