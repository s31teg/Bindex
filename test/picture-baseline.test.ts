/**
 * The pixel baseline of the six types that part names decide today. A change
 * to the drawing engine must not change a pixel of a picture that already
 * exists, because a stored picture is served for a year under its address.
 *
 * It hashes (SHA-256 of the raw pixels) bhcs and shcs at 8 and 30 mm, fhcs at
 * 12 and 30 mm, nut, washer and insert: (a) at M3 steel over every size,
 * ratio and scheme (378 pictures), and (b) over every thread and material at
 * 64 css pixels at 2x light and at 40 css pixels at 3x dark (432 pictures).
 * 810 lines, one hash each.
 *
 * It runs only when PICTURE_BASELINE is "write:<file>" or "check:<file>", and
 * the file must be outside the repository. Write the file from the code as it
 * is before a change to the engine; check it after.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { PartDrawing } from "@/lib/part-picture";
import { THREAD_SIZES } from "@/lib/part-picture/dimensions";
import {
  COLOUR_SCHEMES,
  PICTURE_RATIOS,
  PICTURE_SIZES,
} from "@/lib/part-picture/url";
import { drawRaw } from "@/server/part-pictures/draw";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const MODE = process.env.PICTURE_BASELINE ?? "";
const run = /^(write|check):/.test(MODE) ? describe : describe.skip;

function drawings(
  thread: (typeof THREAD_SIZES)[number],
  material: PartDrawing["material"],
): PartDrawing[] {
  return [
    { type: "bhcs", thread, length: 8, outerDiameter: null, material },
    { type: "bhcs", thread, length: 30, outerDiameter: null, material },
    { type: "shcs", thread, length: 8, outerDiameter: null, material },
    { type: "shcs", thread, length: 30, outerDiameter: null, material },
    { type: "fhcs", thread, length: 12, outerDiameter: null, material },
    { type: "fhcs", thread, length: 30, outerDiameter: null, material },
    { type: "nut", thread, length: null, outerDiameter: null, material },
    { type: "washer", thread, length: null, outerDiameter: null, material },
    { type: "insert", thread, length: null, outerDiameter: null, material },
  ];
}

run("picture baseline", () => {
  it(
    "hashes every existing type, size, ratio and scheme",
    { timeout: 1_800_000 },
    () => {
      const lines: string[] = [];
      const add = (
        d: PartDrawing,
        size: (typeof PICTURE_SIZES)[number],
        ratio: 1 | 2 | 3,
        scheme: "light" | "dark",
      ) => {
        const r = drawRaw({ drawing: d, size, ratio, scheme });
        const hash = createHash("sha256").update(r.data).digest("hex");
        lines.push(
          `${d.type} ${d.thread} ${d.length} ${d.outerDiameter} ${d.material} ${size.width}x${size.height} r${ratio} ${scheme} ${hash}`,
        );
      };
      // (a) M3 steel: every size, ratio and scheme.
      for (const d of drawings("M3", "steel"))
        for (const size of PICTURE_SIZES)
          for (const ratio of PICTURE_RATIOS)
            for (const scheme of COLOUR_SCHEMES) add(d, size, ratio, scheme);
      // (b) every thread and material, at 64 css pixels 2x light and at 40 css pixels 3x dark.
      const s64 = PICTURE_SIZES.find((s) => s.width === 64 && s.height === 64);
      const s40 = PICTURE_SIZES.find((s) => s.width === 40 && s.height === 40);
      for (const thread of THREAD_SIZES)
        for (const material of ["steel", "black", "brass"] as const)
          for (const d of drawings(thread, material)) {
            if (s64) add(d, s64, 2, "light");
            if (s40) add(d, s40, 3, "dark");
          }
      const [mode, file] = [
        MODE.slice(0, MODE.indexOf(":")),
        MODE.slice(MODE.indexOf(":") + 1),
      ];
      const inside = !relative(ROOT, resolve(file)).startsWith("..");
      expect(inside, "the baseline file must be outside the repository").toBe(
        false,
      );
      if (mode === "write") writeFileSync(file, lines.join("\n"));
      else expect(lines).toEqual(readFileSync(file, "utf8").split("\n"));
    },
  );
});
