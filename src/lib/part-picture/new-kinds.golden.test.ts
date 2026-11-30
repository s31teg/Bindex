import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { partDrawing } from "@/lib/part-picture";
import {
  LOCKNUT_TAPPING_NAMES,
  NEW_KINDS_KINDS,
  NEW_KINDS_MATERIALS,
  NEW_KINDS_NAMES,
  NEW_KINDS_SPECS,
} from "./new-kinds-corpus";

/**
 * What `partDrawing` answers for the names of the newer types (dowel pins,
 * magnets, plungers, self-tapping screws, washers with their own size, square
 * nuts) combined with their sizes and materials: the same format as
 * `drawing.golden.txt`. `GOLDEN_WRITE=1` records it again; do that only on
 * purpose, and say why in the same commit as the new hash.
 */

const GOLDEN_FILE = fileURLToPath(
  new URL("./new-kinds.golden.txt", import.meta.url),
);

function goldenLines(): string[] {
  const lines: string[] = [];
  for (const names of [NEW_KINDS_NAMES, LOCKNUT_TAPPING_NAMES])
    for (const kind of NEW_KINDS_KINDS) {
      for (const name of names) {
        for (const spec of NEW_KINDS_SPECS) {
          for (const material of NEW_KINDS_MATERIALS) {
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

describe("partDrawing, against the golden file of the newer types", () => {
  it("draws exactly what was recorded", () => {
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
    const hash = createHash("sha256")
      .update(readFileSync(GOLDEN_FILE))
      .digest("hex");
    expect(hash).toBe(
      "e24b7021b7589c1208bb8638b6a0cbdea38941f496ef6bbad02c8f88f080ac7c",
    );
  });

  it("covers every combination of the corpus", () => {
    expect(goldenLines()).toHaveLength(
      NEW_KINDS_KINDS.length *
        (NEW_KINDS_NAMES.length + LOCKNUT_TAPPING_NAMES.length) *
        NEW_KINDS_SPECS.length *
        NEW_KINDS_MATERIALS.length,
    );
    expect(NEW_KINDS_NAMES).toHaveLength(98);
    expect(LOCKNUT_TAPPING_NAMES).toHaveLength(42);
    expect(NEW_KINDS_SPECS).toHaveLength(13);
    expect(NEW_KINDS_MATERIALS).toHaveLength(6);
    expect(NEW_KINDS_KINDS).toHaveLength(2);
  });

  it("draws this many lines of each type", () => {
    const counts = new Map<string, number>();
    for (const line of goldenLines()) {
      const type = (line.split(" => ")[1] ?? "").split(" ")[0] ?? "";
      if (type !== "null") counts.set(type, (counts.get(type) ?? 0) + 1);
    }
    expect(Object.fromEntries([...counts].sort())).toEqual({
      btbhcs: 96,
      btshcs: 18,
      dowel: 70,
      magnet: 22,
      nylocnut: 84,
      plunger: 26,
      squarenut: 16,
      washer: 16,
      washerdim: 20,
    });
  });
});
