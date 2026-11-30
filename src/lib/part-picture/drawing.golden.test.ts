import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { NEW_PART_TYPES, partDrawing } from "@/lib/part-picture";
import {
  GOLDEN_KINDS,
  GOLDEN_MATERIALS,
  GOLDEN_NAMES,
  GOLDEN_SPECS,
} from "./golden-corpus";

/**
 * The pictures of parts must not change when the word lists move or grow. The
 * golden file holds what `partDrawing` answered for every combination of the
 * corpus, recorded before the vocabulary moved to `@/lib/part-kind/words`.
 * `GOLDEN_WRITE=1` records it again; do that only on purpose, with a reason to
 * change a picture. When a line that drew a picture draws a different one,
 * raise `PICTURE_VERSION`. A re-record that only turns lines that were null
 * into one of the newer types (`NEW_PART_TYPES`) changes no existing picture
 * and does not.
 */

const GOLDEN_FILE = fileURLToPath(
  new URL("./drawing.golden.txt", import.meta.url),
);

function goldenLines(): string[] {
  const lines: string[] = [];
  for (const kind of GOLDEN_KINDS) {
    for (const name of GOLDEN_NAMES) {
      for (const spec of GOLDEN_SPECS) {
        for (const material of GOLDEN_MATERIALS) {
          const d = partDrawing({ name, spec, material, kind });
          lines.push(
            `${name}|${spec}|${material}|${kind} => ${d ? `${d.type} ${d.thread} ${d.length} ${d.outerDiameter} ${d.material}` : "null"}`,
          );
        }
      }
    }
  }
  return lines;
}

describe("partDrawing, against the golden file", () => {
  it("draws exactly what it drew before the vocabulary moved", () => {
    const text = goldenLines().join("\n");
    if (process.env.GOLDEN_WRITE === "1") {
      writeFileSync(GOLDEN_FILE, text);
      return;
    }
    // A missing file fails here: it is never written by a plain run.
    const recorded = readFileSync(GOLDEN_FILE, "utf8");
    expect(text.length).toBe(recorded.length);
    expect(text === recorded).toBe(true);
  });

  it("is the file that was recorded: its SHA-256 is pinned", () => {
    // Re-recording the file after a change to a word list would pass the test
    // above on its own. A picture changes only on purpose: change this hash in
    // the same commit and say why. Raise PICTURE_VERSION when an address that
    // drew before would draw differently; turning null lines into the newer
    // types does not.
    const hash = createHash("sha256")
      .update(readFileSync(GOLDEN_FILE))
      .digest("hex");
    expect(hash).toBe(
      "170d22faa71a8ab9c2a4cf8738eba0de286517acf9ce584915df189a9facd13f",
    );
  });

  it("the lines that draw a type added in round r14 are exactly these 14", () => {
    // The corpus has one name that a type of round r14 draws, "Square Nut"
    // with M3, for the seven materials that draw.
    const newTypes: readonly string[] = NEW_PART_TYPES.filter(
      (type) => type !== "nylocnut",
    );
    const lines = goldenLines().filter((line) =>
      newTypes.includes((line.split(" => ")[1] ?? "").split(" ")[0] ?? ""),
    );
    expect(lines).toEqual(
      ["part", "undefined"].flatMap((kind) =>
        [
          ["null", "steel"],
          ["Steel", "steel"],
          ["Black", "black"],
          ["Brass", "brass"],
          ["Stainless A2", "steel"],
          ["Black oxide", "black"],
          ["12.9", "steel"],
        ].map(
          ([material, drawn]) =>
            `Square Nut|M3|${material}|${kind} => squarenut M3 null null ${drawn}`,
        ),
      ),
    );
  });

  it("the lines that draw the nylon-insert nut are exactly these 56", () => {
    // Three names of the corpus are nylon-insert nuts: "Nyloc Nut" and "Self
    // Locking Hex Nut" with M3, and the hexagon nylon locking nut with M3 or
    // no size (its name holds M3). Each draws for the seven materials that
    // draw, with the kinds "part" and undefined. They were null before.
    const lines = goldenLines().filter((line) =>
      (line.split(" => ")[1] ?? "").startsWith("nylocnut "),
    );
    const hexagon =
      "M3 Hexagon Nylon Locking Nuts (DIN 985) - Stainless Steel (A2)";
    const materials = [
      ["null", "steel"],
      ["Steel", "steel"],
      ["Black", "black"],
      ["Brass", "brass"],
      ["Stainless A2", "steel"],
      ["Black oxide", "black"],
      ["12.9", "steel"],
    ];
    expect(lines).toEqual(
      ["part", "undefined"].flatMap((kind) =>
        [
          ["Nyloc Nut", "M3"],
          [hexagon, ""],
          [hexagon, "M3"],
          ["Self Locking Hex Nut", "M3"],
        ].flatMap(([name, spec]) =>
          materials.map(
            ([material, drawn]) =>
              `${name}|${spec}|${material}|${kind} => nylocnut M3 null null ${drawn}`,
          ),
        ),
      ),
    );
  });

  it("covers every combination of the corpus", () => {
    expect(goldenLines()).toHaveLength(
      GOLDEN_KINDS.length *
        GOLDEN_NAMES.length *
        GOLDEN_SPECS.length *
        GOLDEN_MATERIALS.length,
    );
    expect(GOLDEN_NAMES).toHaveLength(45);
    expect(GOLDEN_SPECS).toHaveLength(15);
    expect(GOLDEN_MATERIALS).toHaveLength(10);
    expect(GOLDEN_KINDS).toHaveLength(3);
  });
});
