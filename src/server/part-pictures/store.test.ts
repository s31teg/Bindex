import {
  mkdir,
  mkdtemp,
  readdir,
  rm,
  stat,
  utimes,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  PICTURE_SIZES,
  PICTURE_VERSION,
  type PictureRequest,
  pictureKey,
} from "@/lib/part-picture/url";
import { MAX_STORED_PICTURES, PICTURE_DIR_NAME, PictureStore } from "./store";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "bindex-pictures-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const request = (length: number, version = PICTURE_VERSION): string =>
  pictureKey({
    drawing: {
      type: "bhcs",
      thread: "M3",
      length,
      outerDiameter: null,
      material: "steel",
    },
    size: PICTURE_SIZES[2],
    ratio: 1,
    scheme: "light",
  } as PictureRequest).replace(`v${PICTURE_VERSION}_`, `v${version}_`);

describe("PictureStore paths", () => {
  it("keeps pictures in a folder of their own under the media folder", () => {
    const store = new PictureStore(root);
    expect(store.dir).toBe(path.join(root, PICTURE_DIR_NAME));
    const file = store.pathFor(request(8));
    expect(path.dirname(file)).toBe(store.dir);
    expect(file.endsWith(".webp")).toBe(true);
  });

  it.each([
    "../secret",
    "..",
    "../../etc/passwd",
    "/etc/passwd",
    "v1_bhcs_M3_8_-_steel_64x64_r1_light/../../x",
    "v1_bhcs_M3_8_-_steel_64x64_r1_light.webp",
    "v1_bhcs_M3_8_-_steel_64x64_r1_light\u0000",
    "v1_bhcs_M3_8_-_steel_64x64_r1_light\n",
    "v1_bhcs_M3_8_-_steel_64x64_r1_light%2f..%2fx",
    "v1_bhcs_M3_..._-_steel_64x64_r1_light",
    "v1_bhcs_M3_8_-_steel_64x64_r1_light\\..\\x",
    "V1_bhcs_M3_8_-_steel_64x64_r1_light",
    "",
    `v1_${"a".repeat(300)}`,
  ])("refuses the key %j", (key) => {
    const store = new PictureStore(root);
    expect(() => store.pathFor(key)).toThrow("invalid picture key");
  });

  it("accepts every key the address builder makes", () => {
    const store = new PictureStore(root);
    for (const type of [
      "bhcs",
      "shcs",
      "fhcs",
      "nut",
      "washer",
      "insert",
    ] as const) {
      for (const thread of ["M2", "M2.5", "M10"] as const) {
        for (const length of [null, 2, 8.5, 100]) {
          const key = pictureKey({
            drawing: {
              type,
              thread,
              length,
              outerDiameter: type === "insert" ? 5.7 : null,
              material: "brass",
            },
            size: PICTURE_SIZES[1],
            ratio: 3,
            scheme: "dark",
          });
          expect(() => store.pathFor(key), key).not.toThrow();
        }
      }
    }
  });
});

describe("PictureStore keys of the new types", () => {
  const dowelKey = pictureKey({
    drawing: {
      type: "dowel",
      thread: null,
      length: 16,
      outerDiameter: 3,
      material: "steel",
    },
    size: PICTURE_SIZES[0],
    ratio: 3,
    scheme: "light",
  });

  it("a plain part's key has '-' for its thread and passes the pattern", () => {
    expect(dowelKey).toBe(
      `v${PICTURE_VERSION}_dowel_-_16_3_steel_40x40_r3_light`,
    );
    const store = new PictureStore(root);
    expect(() => store.pathFor(dowelKey)).not.toThrow();
    for (const drawing of [
      { type: "magnet", length: 3, outerDiameter: 10 },
      { type: "plunger", length: 4, outerDiameter: 3 },
      { type: "btbhcs", length: 8, outerDiameter: 2.5 },
      { type: "btshcs", length: 25, outerDiameter: 3 },
    ] as const) {
      const key = pictureKey({
        drawing: { ...drawing, thread: null, material: "steel" },
        size: PICTURE_SIZES[1],
        ratio: 2,
        scheme: "dark",
      });
      expect(() => store.pathFor(key), key).not.toThrow();
    }
    const nylocKey = pictureKey({
      drawing: {
        type: "nylocnut",
        thread: "M3",
        length: null,
        outerDiameter: null,
        material: "steel",
      },
      size: PICTURE_SIZES[0],
      ratio: 2,
      scheme: "light",
    });
    expect(nylocKey).toMatch(/^v2_nylocnut_M3_-_-_steel_40x40_r2_light$/);
    expect(() => store.pathFor(nylocKey), nylocKey).not.toThrow();
    for (const type of ["squarenut", "washerdim"] as const) {
      const key = pictureKey({
        drawing:
          type === "squarenut"
            ? {
                type,
                thread: "M2.5",
                length: null,
                outerDiameter: null,
                material: "brass",
              }
            : {
                type,
                thread: "M10",
                length: 3.5,
                outerDiameter: 32,
                material: "black",
              },
        size: PICTURE_SIZES[6],
        ratio: 1,
        scheme: "light",
      });
      expect(() => store.pathFor(key), key).not.toThrow();
    }
  });

  it("old keys still pass", () => {
    const store = new PictureStore(root);
    for (const key of [
      "v2_bhcs_M3_8_-_steel_64x64_r2_dark",
      "v2_insert_M2.5_4_3.5_brass_40x40_r1_light",
      "v2_nut_M10_-_-_black_256x256_r3_dark",
      "v1_washer_M4_-_-_steel_44x24_r2_light",
    ]) {
      expect(() => store.pathFor(key), key).not.toThrow();
    }
  });

  it("refuses a dash where a thread is not allowed to be, and a thread with nothing in it", () => {
    const store = new PictureStore(root);
    for (const key of [
      "v2_dowel_--_16_3_steel_40x40_r3_light",
      "v2_dowel_M_16_3_steel_40x40_r3_light",
      "v2_dowel__16_3_steel_40x40_r3_light",
      "v2_dowel_x_16_3_steel_40x40_r3_light",
    ]) {
      expect(() => store.pathFor(key), key).toThrow("invalid picture key");
    }
  });

  it("stores and prunes a plain part's picture like any other", async () => {
    const store = new PictureStore(root);
    await store.put(dowelKey, Buffer.from("pin"));
    expect((await store.get(dowelKey))?.toString()).toBe("pin");
    expect(await store.prune(PICTURE_VERSION)).toBe(0);
    expect(await store.get(dowelKey)).not.toBeNull();
    // a picture of another drawing version goes, whatever its type
    expect(await store.prune(PICTURE_VERSION + 1)).toBe(1);
  });
});

describe("PictureStore files", () => {
  it("stores and returns bytes, and answers null for a picture it does not hold", async () => {
    const store = new PictureStore(root);
    expect(await store.get(request(8))).toBeNull();
    await store.put(request(8), Buffer.from("picture"));
    expect((await store.get(request(8)))?.toString()).toBe("picture");
    expect(await store.get(request(9))).toBeNull();
  });

  it("leaves no temp file behind and writes only inside its folder", async () => {
    const store = new PictureStore(root);
    await store.put(request(8), Buffer.from("x"));
    expect(await readdir(root)).toEqual([PICTURE_DIR_NAME]);
    expect(await readdir(store.dir)).toEqual([`${request(8)}.webp`]);
  });

  it("counts what it holds", async () => {
    const store = new PictureStore(root);
    expect(await store.size()).toBe(0);
    await store.put(request(8), Buffer.from("x"));
    await store.put(request(9), Buffer.from("x"));
    expect(await store.size()).toBe(2);
    expect(await new PictureStore(root).size()).toBe(2);
  });

  it("does not count a picture twice when the same key is written again", async () => {
    const store = new PictureStore(root);
    expect(await store.size()).toBe(0);
    await store.put(request(8), Buffer.from("x"));
    await store.put(request(8), Buffer.from("y"));
    await store.put(request(8), Buffer.from("z"));
    expect(await store.size()).toBe(1);
    expect((await store.get(request(8)))?.toString()).toBe("z");
  });

  it("caps the stored pictures at a few thousand", () => {
    expect(MAX_STORED_PICTURES).toBeGreaterThanOrEqual(1000);
    expect(MAX_STORED_PICTURES).toBeLessThanOrEqual(10_000);
  });
});

describe("PictureStore.prune", () => {
  async function age(store: PictureStore, key: string, secondsAgo: number) {
    const when = new Date(Date.now() - secondsAgo * 1000);
    await utimes(store.pathFor(key), when, when);
  }

  it("removes the oldest pictures beyond the cap and keeps the newest", async () => {
    const store = new PictureStore(root, { maxFiles: 5 });
    for (let i = 0; i < 12; i++) {
      await store.put(request(2 + i), Buffer.from("x"));
      await age(store, request(2 + i), (12 - i) * 100); // length 2 is the oldest
    }
    const removed = await store.prune(PICTURE_VERSION);
    expect(removed).toBe(7);
    const left = (await readdir(store.dir)).sort();
    expect(left).toHaveLength(5);
    expect(left).toEqual(
      [9, 10, 11, 12, 13].map((n) => `${request(n)}.webp`).sort(),
    );
    expect(await store.size()).toBe(5);
  });

  it("clears down to the margin it is asked for", async () => {
    const store = new PictureStore(root, { maxFiles: 10 });
    for (let i = 0; i < 11; i++) {
      await store.put(request(2 + i), Buffer.from("x"));
      await age(store, request(2 + i), (11 - i) * 100);
    }
    expect(await store.prune(PICTURE_VERSION, new Date(), 9)).toBe(2);
    expect(await readdir(store.dir)).toHaveLength(9);
    expect(await store.size()).toBe(9);
    // a caller cannot ask for more than the cap
    for (let i = 0; i < 4; i++) {
      await store.put(request(20 + i), Buffer.from("x"));
    }
    expect(await store.prune(PICTURE_VERSION, new Date(), 500)).toBe(3);
    expect(await readdir(store.dir)).toHaveLength(10);
  });

  it("does not lose the pictures written while it runs from its count", async () => {
    const store = new PictureStore(root, { maxFiles: 50 });
    for (let i = 0; i < 5; i++) {
      await store.put(request(2 + i), Buffer.from("x"));
    }
    const pruning = store.prune(PICTURE_VERSION);
    await store.put(request(30), Buffer.from("x"));
    await pruning;
    expect(await store.size()).toBe(
      (await readdir(store.dir)).filter((n) => n.endsWith(".webp")).length,
    );
  });

  it("does nothing when under the cap", async () => {
    const store = new PictureStore(root, { maxFiles: 5 });
    await store.put(request(8), Buffer.from("x"));
    expect(await store.prune(PICTURE_VERSION)).toBe(0);
    expect(await readdir(store.dir)).toHaveLength(1);
  });

  it("removes pictures of another drawing version", async () => {
    const store = new PictureStore(root);
    await store.put(request(8), Buffer.from("x"));
    await store.put(request(9, PICTURE_VERSION + 1), Buffer.from("x"));
    await store.put(request(10, PICTURE_VERSION - 1 || 99), Buffer.from("x"));
    expect(await store.prune(PICTURE_VERSION)).toBe(2);
    expect(await readdir(store.dir)).toEqual([`${request(8)}.webp`]);
  });

  it("removes temp files older than an hour and keeps younger ones, and files that are not pictures", async () => {
    const store = new PictureStore(root);
    await mkdir(store.dir, { recursive: true });
    const oldTemp = path.join(store.dir, ".tmp-old");
    const newTemp = path.join(store.dir, ".tmp-new");
    const stray = path.join(store.dir, "notes.txt");
    for (const file of [oldTemp, newTemp, stray]) await writeFile(file, "x");
    const past = new Date(Date.now() - 2 * 60 * 60 * 1000);
    await utimes(oldTemp, past, past);
    expect(await store.prune(PICTURE_VERSION)).toBe(2);
    expect((await readdir(store.dir)).sort()).toEqual([".tmp-new"]);
    await expect(stat(oldTemp)).rejects.toThrow();
  });

  it("is safe when the folder does not exist yet", async () => {
    const store = new PictureStore(path.join(root, "missing"));
    expect(await store.prune(PICTURE_VERSION)).toBe(0);
  });

  it("never touches anything outside its own folder", async () => {
    await writeFile(path.join(root, "keep.jpg"), "x");
    await mkdir(path.join(root, "ab", "cd"), { recursive: true });
    await writeFile(path.join(root, "ab", "cd", "photo.jpg"), "x");
    const store = new PictureStore(root, { maxFiles: 1 });
    await store.put(request(8), Buffer.from("x"));
    await store.put(request(9), Buffer.from("x"));
    await store.prune(PICTURE_VERSION);
    expect((await readdir(root)).sort()).toEqual([
      "ab",
      "keep.jpg",
      PICTURE_DIR_NAME,
    ]);
    expect(await readdir(path.join(root, "ab", "cd"))).toEqual(["photo.jpg"]);
  });
});
