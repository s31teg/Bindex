/**
 * The pixel guard of the picture engine. A change to the engine must not change
 * a pixel of a picture that already exists, because a stored picture is served
 * for a year under its address. This draws every built-in type and keeps one
 * line per picture: a key (type, thread, length, outside diameter, finish, size,
 * ratio, scheme) and two SHA-256 hashes: of the raw pixels (drawRaw), and of the
 * WebP file exactly as the engine encodes and stores it (drawPicture, so its
 * encoder settings are the engine's, not copied here). A change to the encoder
 * (its quality, or a new version of sharp) moves the second and not the first.
 * The file starts with the picture version (PICTURE_VERSION) of the code that
 * wrote it.
 *
 * THE PICTURES: 2092 pictures (test/helpers/picture-samples.ts), all
 * fourteen types of PICTURE_TYPES.
 *  - The six first types (bhcs, shcs, fhcs, nut, washer, insert): bhcs and shcs
 *    at 8 and 30 mm, fhcs at 12 and 30 mm, nut, washer and insert: M3 steel at
 *    every size, ratio and scheme (378 pictures), and every thread and finish at
 *    64 css pixels at 2x light and at 40 css pixels at 3x dark (432 pictures).
 *    That is 810 samples of the old test, of which 18 are the same sample listed
 *    twice, so 792 keys: each has the pixel hash it had in the old file.
 *  - Their extremes. A screw is drawn from 2 to 100 mm (a countersunk one from
 *    its shortest, which depends on the thread), and an insert at any outside
 *    diameter and length the address allows: every screw type at every thread
 *    at its shortest length and at 100 mm in steel, M2 and M10 also at the strip
 *    and at the large size; inserts at their typical size and at the four
 *    corners (smallest and largest outside diameter by shortest and longest
 *    length) for M2, M3 and M10.
 *  - The eight newer types (squarenut, washerdim, dowel, magnet, plunger, btbhcs,
 *    btshcs, nylocnut), chosen the same way: one representative at every size,
 *    ratio and scheme; every other drawing that exercises a part of the model
 *    (the shortest and the longest, the smallest and the largest thread or
 *    diameter the type allows, every finish it has, the look only it has, such as
 *    the nylon ring) at the two sizes above; and the extremes also at the strip
 *    of a box map (44 x 24) and at 160 css pixels at 2x, the size that has a
 *    shadow and the true thread.
 *  - The small level of detail. A picture under 90 device pixels is drawn with a
 *    coarser thread, fewer facets and thicker edges, and no size above reaches it
 *    but the strip and the representatives. Every other drawing therefore also has
 *    one small picture: 40 css pixels at 1x in the light scheme. The large level
 *    (300 device pixels and more, with its shadow) is sampled for each type's
 *    representative and its extremes only.
 *
 * THE RULE: a picture whose pixels or encoded file differ from the base's is
 * allowed only when PICTURE_VERSION is higher than the base's. With the same
 * version, any difference fails and the samples that moved are named, each with
 * what moved (the pixels, or only the encoding). A sample only in the head, or
 * only in the base, is listed and fails nothing (test/helpers/picture-record.ts
 * holds the comparison). Drawing the two takes about twice as long as drawing the
 * pixels alone, because the engine draws a picture again to encode it.
 *
 * It runs only when PICTURE_BASELINE is "write:<file>" or "check:<file>", and
 * the file must be outside the repository. "write" records the code as it is;
 * "check" draws the code as it is and compares it with that record. Nobody needs
 * to call it by hand: `sh scripts/check-pictures.sh <base commit>` writes the
 * base's record from a clean copy of the base commit and checks this tree
 * against it (docs/architecture.md, "Pictures of parts").
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PICTURE_VERSION } from "@/lib/part-picture/url";
import { drawPicture, drawRaw } from "@/server/part-pictures/draw";
import {
  compareRecords,
  formatRecord,
  type PictureHashes,
  parseRecord,
  sampleKey,
} from "./helpers/picture-record";
import { pictureSamples } from "./helpers/picture-samples";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const MODE = process.env.PICTURE_BASELINE ?? "";
const run = /^(write|check):/.test(MODE) ? describe : describe.skip;

run("picture baseline", () => {
  it(
    "hashes every built-in type, size, ratio and scheme",
    { timeout: 1_800_000 },
    async () => {
      const mode = MODE.slice(0, MODE.indexOf(":"));
      const file = MODE.slice(MODE.indexOf(":") + 1);
      const inside = !relative(ROOT, resolve(file)).startsWith("..");
      expect(inside, "the baseline file must be outside the repository").toBe(
        false,
      );

      // A record that cannot be read (the old test's, with no version line) is
      // refused before a picture is drawn.
      const base =
        mode === "check" ? parseRecord(readFileSync(file, "utf8")) : null;

      const started = Date.now();
      const hashes = new Map<string, PictureHashes>();
      const sha256 = (data: Uint8Array) =>
        createHash("sha256").update(data).digest("hex");
      for (const sample of pictureSamples()) {
        hashes.set(sampleKey(sample), {
          pixels: sha256(drawRaw(sample).data),
          encoded: sha256(await drawPicture(sample)),
        });
      }
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      const drawn = `Drew ${hashes.size} pictures in ${seconds} s (picture version ${PICTURE_VERSION}).`;

      const head = { version: PICTURE_VERSION, hashes };
      if (base === null) {
        writeFileSync(file, formatRecord(head));
        console.log(`${drawn} Wrote ${file}.`);
        return;
      }
      const result = compareRecords(base, head);
      // A failure carries the report in its message; a pass prints it.
      if (!result.ok) throw new Error(`${drawn}\n${result.report}`);
      console.log(`${drawn}\n${result.report}`);
    },
  );
});
