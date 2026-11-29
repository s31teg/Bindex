import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { partDrawing } from "@/lib/part-picture";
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
 * change a picture (and a new `PICTURE_VERSION`).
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

  it("is the file that was recorded before the move: its SHA-256 is pinned", () => {
    // Re-recording the file after a change to a word list would pass the test
    // above on its own. A picture changes only on purpose: change this hash in
    // the same commit, say why, and raise PICTURE_VERSION.
    const hash = createHash("sha256")
      .update(readFileSync(GOLDEN_FILE))
      .digest("hex");
    expect(hash).toBe(
      "8fc908f4f2f3010a9885e2c9881d577e7014be8452ac2a747c940e6036812999",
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
