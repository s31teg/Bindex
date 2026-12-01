import { createHash } from "node:crypto";
import {
  mkdir,
  readdir,
  readFile,
  rm,
  stat,
  utimes,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import { makeItem, makeLocation } from "../../../test/helpers/factories";
import { intakes, items, locations, photos } from "../db/schema";
import { resetEnvCache } from "../env";
import {
  ConflictError,
  httpStatus,
  NotFoundError,
  ValidationError,
} from "../errors";
import {
  attachPhoto,
  cleanupOrphanMedia,
  decodeBarcodes,
  deletePhoto,
  detachPhoto,
  detectImageType,
  HEIC_HELP,
  listPhotos,
  MAX_PHOTO_BYTES,
  openPhoto,
  PhotoTooLargeError,
  removeFilesIfUnshared,
  resolveMediaPath,
  setPrimaryPhoto,
  storageKeysFor,
  storePhoto,
  UNSUPPORTED_TYPE_MESSAGE,
} from "./media";
import {
  heicBytes,
  makeJpeg,
  makeMediaDir,
  makePlainPhoto,
  makePng,
  makeQrPng,
  makeWebp,
  textBytes,
} from "./media.fixtures";

const t = setupTestDb();
let mediaDir: string;

beforeAll(async () => {
  mediaDir = await makeMediaDir();
  process.env.MEDIA_DIR = mediaDir;
  process.env.DATABASE_URL = "postgres://bindex@127.0.0.1:5432/bindex_unused";
  resetEnvCache();
});

afterAll(async () => {
  await rm(mediaDir, { recursive: true, force: true });
});

beforeEach(async () => {
  await resetData(t.db);
  for (const entry of await readdir(mediaDir)) {
    await rm(path.join(mediaDir, entry), { recursive: true, force: true });
  }
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Every file under the media directory, relative to it. */
async function filesOnDisk(dir = mediaDir, prefix = ""): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory())
      found.push(...(await filesOnDisk(path.join(dir, entry.name), rel)));
    else found.push(rel);
  }
  return found.sort();
}

async function storedFile(key: string): Promise<Buffer> {
  return readFile(resolveMediaPath(mediaDir, key));
}

async function pixel(
  image: Buffer,
  x: number,
  y: number,
): Promise<[number, number, number]> {
  const { data, info } = await sharp(image)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const at = (y * info.width + x) * info.channels;
  return [data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0];
}

async function rowFor(id: string) {
  const [row] = await t.db.select().from(photos).where(eq(photos.id, id));
  if (!row) throw new Error("no such photo row");
  return row;
}

describe("type detection", () => {
  it("identifies images from their first bytes, whatever the name", async () => {
    expect(detectImageType(await makeJpeg())).toBe("jpeg");
    expect(detectImageType(await makePng())).toBe("png");
    expect(detectImageType(await makeWebp())).toBe("webp");
    expect(detectImageType(heicBytes())).toBe("heic");
    expect(detectImageType(textBytes())).toBe("unknown");
    expect(detectImageType(new Uint8Array())).toBe("unknown");
  });
});

describe("normalisation", () => {
  it("applies EXIF orientation so the stored image is upright", async () => {
    // Stored as 200x100 landscape (red left, blue right) with orientation 6
    // (rotate 90 degrees clockwise to view): upright it is 100x200, red on top.
    const upload = await makeJpeg({ width: 200, height: 100, orientation: 6 });
    expect((await sharp(upload).metadata()).orientation).toBe(6);

    const photo = await storePhoto(t.db, { bytes: upload });
    expect([photo.width, photo.height]).toEqual([100, 200]);

    const stored = await storedFile((await rowFor(photo.id)).storageKey);
    const meta = await sharp(stored).metadata();
    expect([meta.width, meta.height]).toEqual([100, 200]);
    expect(meta.orientation).toBeUndefined();
    const [topR, , topB] = await pixel(stored, 50, 20);
    const [botR, , botB] = await pixel(stored, 50, 180);
    expect(topR).toBeGreaterThan(150);
    expect(topB).toBeLessThan(100);
    expect(botB).toBeGreaterThan(150);
    expect(botR).toBeLessThan(100);
  });

  it("drops all metadata, GPS included, from the stored file and the thumbnail", async () => {
    const upload = await makeJpeg({ gps: true, orientation: 1 });
    const inMeta = await sharp(upload).metadata();
    expect(inMeta.exif).toBeDefined();
    expect(upload.includes(Buffer.from("Example Camera"))).toBe(true);
    const withoutGps = await sharp(
      await makeJpeg({ orientation: 1 }),
    ).metadata();
    // The GPS block makes the uploaded EXIF larger.
    expect(inMeta.exif?.byteLength).toBeGreaterThan(
      withoutGps.exif?.byteLength ?? 0,
    );

    const photo = await storePhoto(t.db, { bytes: upload });
    const row = await rowFor(photo.id);
    for (const key of [row.storageKey, row.thumbKey]) {
      const file = await storedFile(key);
      const meta = await sharp(file).metadata();
      expect(meta.exif).toBeUndefined();
      expect(meta.xmp).toBeUndefined();
      expect(meta.iptc).toBeUndefined();
      expect(meta.icc).toBeUndefined();
      expect(file.includes(Buffer.from("Exif"))).toBe(false);
      expect(file.includes(Buffer.from("Example Camera"))).toBe(false);
    }
  });

  it("stores its own re-encode as JPEG, never the uploaded bytes", async () => {
    const upload = await makeJpeg();
    const photo = await storePhoto(t.db, { bytes: upload });
    const row = await rowFor(photo.id);
    const stored = await storedFile(row.storageKey);
    expect(stored.equals(upload)).toBe(false);
    expect(detectImageType(stored)).toBe("jpeg");
    expect(row.mime).toBe("image/jpeg");
    expect(row.bytes).toBe(stored.byteLength);
    expect(row.sha256).toBe(createHash("sha256").update(upload).digest("hex"));
  });

  it("reduces an oversized image to 2048 px on the long edge", async () => {
    const big = await makeJpeg({ width: 3000, height: 2000 });
    const photo = await storePhoto(t.db, { bytes: big });
    expect([photo.width, photo.height]).toEqual([2048, 1365]);
    const stored = await sharp(
      await storedFile((await rowFor(photo.id)).storageKey),
    ).metadata();
    expect([stored.width, stored.height]).toEqual([2048, 1365]);

    const tall = await storePhoto(t.db, {
      bytes: await makeJpeg({ width: 1000, height: 4000 }),
    });
    expect([tall.width, tall.height]).toEqual([512, 2048]);
  });

  it("does not enlarge a small image", async () => {
    const photo = await storePhoto(t.db, {
      bytes: await makeJpeg({ width: 200, height: 100 }),
    });
    expect([photo.width, photo.height]).toEqual([200, 100]);
  });

  it("makes a 480 px WebP thumbnail", async () => {
    const photo = await storePhoto(t.db, {
      bytes: await makeJpeg({ width: 1600, height: 1200 }),
    });
    const thumb = await storedFile((await rowFor(photo.id)).thumbKey);
    expect(detectImageType(thumb)).toBe("webp");
    const meta = await sharp(thumb).metadata();
    expect(meta.format).toBe("webp");
    expect([meta.width, meta.height]).toEqual([480, 360]);
  });

  it("accepts PNG (flattening transparency onto white) and WebP", async () => {
    const png = await storePhoto(t.db, { bytes: await makePng() });
    const webp = await storePhoto(t.db, { bytes: await makeWebp() });
    for (const photo of [png, webp]) {
      expect(photo.mime).toBe("image/jpeg");
      expect(
        detectImageType(await storedFile((await rowFor(photo.id)).storageKey)),
      ).toBe("jpeg");
    }
    const transparent = await sharp({
      create: {
        width: 40,
        height: 40,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .png()
      .toBuffer();
    const flat = await storePhoto(t.db, { bytes: transparent });
    const [r, g, b] = await pixel(
      await storedFile((await rowFor(flat.id)).storageKey),
      20,
      20,
    );
    expect([r, g, b].every((v) => v > 245)).toBe(true);
  });

  it("rejects a text file renamed .jpg, going by content not name", async () => {
    const error = await storePhoto(t.db, { bytes: textBytes() }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as Error).message).toBe(UNSUPPORTED_TYPE_MESSAGE);
    expect(await t.db.select().from(photos)).toHaveLength(0);
    expect(await filesOnDisk()).toEqual([]);
  });

  it("rejects HEIC and says how to fix it on the iPhone", async () => {
    const error = await storePhoto(t.db, { bytes: heicBytes() }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as Error).message).toBe(HEIC_HELP);
    expect((error as Error).message).toContain(
      "iPhone: Settings > Camera > Formats > Most Compatible",
    );
  });

  it("refuses anything over 15 MB, before reading it as an image", async () => {
    const huge = Buffer.alloc(MAX_PHOTO_BYTES + 1);
    huge[0] = 0xff;
    huge[1] = 0xd8;
    huge[2] = 0xff;
    const error = await storePhoto(t.db, { bytes: huge }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(PhotoTooLargeError);
    expect(httpStatus(error)).toBe(413);
    expect(await filesOnDisk()).toEqual([]);
  });

  it("rejects an empty file and an image that cannot be decoded", async () => {
    await expect(
      storePhoto(t.db, { bytes: new Uint8Array() }),
    ).rejects.toBeInstanceOf(ValidationError);
    const truncated = (await makeJpeg()).subarray(0, 40);
    await expect(storePhoto(t.db, { bytes: truncated })).rejects.toThrow(
      /could not be read/,
    );
    expect(await t.db.select().from(photos)).toHaveLength(0);
  });

  it("rejects a decompression bomb by pixel count", async () => {
    // Tiny on disk, 11000 x 11000 pixels (121 MP, over the 100 MP limit) when decoded.
    const bomb = await sharp({
      create: {
        width: 11000,
        height: 11000,
        channels: 3,
        background: { r: 0, g: 0, b: 0 },
      },
      limitInputPixels: false,
    })
      .png({ compressionLevel: 9 })
      .toBuffer();
    expect(bomb.byteLength).toBeLessThan(MAX_PHOTO_BYTES);
    await expect(storePhoto(t.db, { bytes: bomb })).rejects.toBeInstanceOf(
      ValidationError,
    );
  });
});

describe("de-duplication", () => {
  it("returns the existing row for the same bytes", async () => {
    const upload = await makeJpeg({ width: 300, height: 200 });
    const first = await storePhoto(t.db, { bytes: upload });
    const filesAfterFirst = await filesOnDisk();
    const second = await storePhoto(t.db, { bytes: upload });
    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(true);
    expect(second.id).toBe(first.id);
    expect(await t.db.select().from(photos)).toHaveLength(1);
    expect(await filesOnDisk()).toEqual(filesAfterFirst);
  });

  it("links the existing photo to a new target when one is given", async () => {
    const upload = await makeJpeg();
    const item = await makeItem(t.db);
    const location = await makeLocation(t.db);
    const first = await storePhoto(t.db, { bytes: upload, itemId: item.id });
    const second = await storePhoto(t.db, {
      bytes: upload,
      locationId: location.id,
    });
    expect(second.id).toBe(first.id);
    expect(second.itemId).toBe(item.id);
    expect(second.locationId).toBe(location.id);
  });

  it("handles two simultaneous uploads of the same bytes", async () => {
    const upload = await makeJpeg({ width: 250, height: 250 });
    const results = await Promise.all([
      storePhoto(t.db, { bytes: upload }),
      storePhoto(t.db, { bytes: upload }),
    ]);
    expect(results[0].id).toBe(results[1].id);
    expect(await t.db.select().from(photos)).toHaveLength(1);
  });

  it("de-duplicates on the uploaded bytes, so a different file is a different photo", async () => {
    const a = await storePhoto(t.db, {
      bytes: await makeJpeg({ width: 200, height: 100 }),
    });
    const b = await storePhoto(t.db, {
      bytes: await makeJpeg({ width: 202, height: 100 }),
    });
    expect(a.id).not.toBe(b.id);
  });
});

describe("storage paths", () => {
  it("derives a two-level fan-out from the hex hash only", async () => {
    const upload = await makeJpeg();
    const hash = createHash("sha256").update(upload).digest("hex");
    const photo = await storePhoto(t.db, { bytes: upload });
    const row = await rowFor(photo.id);
    const dir = `${hash.slice(0, 2)}/${hash.slice(2, 4)}`;
    expect(row.storageKey).toBe(`${dir}/${hash}.jpg`);
    expect(row.thumbKey).toBe(`${dir}/${hash}.thumb.webp`);
    expect(await filesOnDisk()).toEqual([
      `${dir}/${hash}.jpg`,
      `${dir}/${hash}.thumb.webp`,
    ]);
  });

  it("leaves no temp files behind", async () => {
    await storePhoto(t.db, { bytes: await makeJpeg() });
    expect((await filesOnDisk()).some((f) => f.includes(".tmp-"))).toBe(false);
  });

  it("builds keys only from a SHA-256 hex digest", () => {
    expect(() => storageKeysFor("../../etc/passwd")).toThrow();
    expect(() => storageKeysFor("A".repeat(64))).toThrow();
    expect(() => storageKeysFor("a".repeat(63))).toThrow();
    expect(storageKeysFor("ab".repeat(32)).storageKey).toBe(
      `ab/ab/${"ab".repeat(32)}.jpg`,
    );
  });

  it("refuses any key that is not exactly the fan-out shape", () => {
    const hash = "0123456789abcdef".repeat(4);
    const good = `01/23/${hash}.jpg`;
    expect(resolveMediaPath("/data/media", good)).toBe(`/data/media/${good}`);
    for (const bad of [
      `../../etc/passwd`,
      `01/23/../../../${hash}.jpg`,
      `/etc/passwd`,
      `01/23/${hash}.jpg/../x`,
      `01/23/${hash}.png`,
      `01/24/${hash}.jpg`, // directory does not agree with the hash
      `01/23/${hash}.jpg\u0000.png`,
      `01\\23\\${hash}.jpg`,
      `${hash}.jpg`,
      "",
    ]) {
      expect(() => resolveMediaPath("/data/media", bad), bad).toThrow();
    }
  });

  it("never serves or deletes a path a tampered row points outside the media dir", async () => {
    const photo = await storePhoto(t.db, { bytes: await makeJpeg() });
    await t.db
      .update(photos)
      .set({ storageKey: "../../../etc/passwd", thumbKey: "../escape.webp" })
      .where(eq(photos.id, photo.id));
    await expect(openPhoto(t.db, photo.id, "full")).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(openPhoto(t.db, photo.id, "thumb")).rejects.toBeInstanceOf(
      NotFoundError,
    );

    const outside = path.join(path.dirname(mediaDir), "escape.webp");
    await writeFile(outside, "keep me");
    await deletePhoto(t.db, photo.id);
    expect((await stat(outside)).isFile()).toBe(true);
    await rm(outside);
  });
});

describe("barcodes", () => {
  it("round-trips the text of a QR code made with the qrcode package", async () => {
    const text = "https://bindex.example.com/I/K7M2QX";
    // Loading the decoder must never touch the network.
    const fetchSpy = vi.fn(() => {
      throw new Error("network access is not allowed");
    });
    vi.stubGlobal("fetch", fetchSpy);
    const photo = await storePhoto(t.db, { bytes: await makeQrPng(text) });
    expect(photo.decoded).toEqual([{ format: "QRCode", text }]);
    expect((await rowFor(photo.id)).decoded).toEqual([
      { format: "QRCode", text },
    ]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("finds a QR code in a rotated photo that was normalised", async () => {
    const qr = await makeQrPng("BINDEX-TEST-1");
    const rotated = await sharp(qr)
      .rotate(90)
      .jpeg()
      .withExif({ IFD0: { Orientation: "6" } })
      .toBuffer();
    const photo = await storePhoto(t.db, { bytes: rotated });
    expect(photo.decoded.map((d) => d.text)).toEqual(["BINDEX-TEST-1"]);
  });

  it("reads EAN-13, UPC-A and Code 128 symbols", async () => {
    const { writeBarcode } = await import("zxing-wasm/writer");
    const wasm = await readFile(
      path.join(
        process.cwd(),
        "node_modules/zxing-wasm/dist/writer/zxing_writer.wasm",
      ),
    );
    const { prepareZXingModule } = await import("zxing-wasm/writer");
    prepareZXingModule({
      overrides: {
        wasmBinary: wasm.buffer.slice(
          wasm.byteOffset,
          wasm.byteOffset + wasm.byteLength,
        ) as ArrayBuffer,
        locateFile: (name: string, prefix: string) => prefix + name,
      },
    });
    const cases: [string, "EAN13" | "UPCA" | "Code128", string][] = [
      ["5012345678955", "EAN13", "5012345678955"],
      ["012345678912", "UPCA", "0012345678912"],
      ["BX-4417-M3", "Code128", "BX-4417-M3"],
    ];
    for (const [input, format, expected] of cases) {
      const written = await writeBarcode(input, {
        format,
        scale: 4,
        addQuietZones: true,
      });
      if (!written.image)
        throw new Error(`could not draw ${format}: ${written.error}`);
      const png = Buffer.from(await written.image.arrayBuffer());
      const jpeg = await sharp(png)
        .flatten({ background: "#fff" })
        .jpeg()
        .toBuffer();
      const found = await decodeBarcodes(jpeg);
      expect(
        found.map((d) => d.text),
        format,
      ).toContain(expected);
    }
  });

  it("returns an empty list, not an error, for a photo with no code", async () => {
    const photo = await storePhoto(t.db, { bytes: await makePlainPhoto() });
    expect(photo.decoded).toEqual([]);
    expect((await rowFor(photo.id)).decoded).toEqual([]);
  });

  it("returns an empty list for bytes it cannot decode", async () => {
    expect(await decodeBarcodes(textBytes())).toEqual([]);
  });

  it("decodes concurrent requests one after another with correct results", async () => {
    const [a, b] = await Promise.all([
      makeQrPng("FIRST-CODE"),
      makeQrPng("SECOND-CODE"),
    ]);
    const jpeg = (png: Buffer) =>
      sharp(png).flatten({ background: "#fff" }).jpeg().toBuffer();
    const results = await Promise.all([
      decodeBarcodes(await jpeg(a)),
      decodeBarcodes(await jpeg(b)),
    ]);
    expect(results.map((r) => r[0]?.text)).toEqual([
      "FIRST-CODE",
      "SECOND-CODE",
    ]);
  });
});

describe("attaching, detaching and primary photos", () => {
  it("attaches to a new target and sets an item's first photo as primary", async () => {
    const item = await makeItem(t.db);
    const photo = await storePhoto(t.db, {
      bytes: await makeJpeg(),
      itemId: item.id,
    });
    expect(photo.kind).toBe("item");
    expect(photo.isPrimary).toBe(true);
    const [row] = await t.db.select().from(items).where(eq(items.id, item.id));
    expect(row?.primaryPhotoId).toBe(photo.id);

    // A second photo does not displace the primary.
    const second = await storePhoto(t.db, {
      bytes: await makeJpeg({ width: 210, height: 100 }),
      itemId: item.id,
    });
    expect(second.isPrimary).toBe(false);
    const [again] = await t.db
      .select()
      .from(items)
      .where(eq(items.id, item.id));
    expect(again?.primaryPhotoId).toBe(photo.id);
  });

  it("uses the given kind, defaulting by target", async () => {
    const intake = (
      await storePhoto(t.db, { bytes: await makeJpeg(), kind: "packaging" })
    ).kind;
    expect(intake).toBe("packaging");
    const loose = await storePhoto(t.db, {
      bytes: await makeJpeg({ width: 201, height: 100 }),
    });
    expect(loose.kind).toBe("other");
  });

  it("attaches to and detaches from a location, keeping locations.photo_id in step", async () => {
    const location = await makeLocation(t.db);
    const photo = await storePhoto(t.db, { bytes: await makeJpeg() });
    const attached = await attachPhoto(t.db, photo.id, {
      locationId: location.id,
    });
    expect(attached.locationId).toBe(location.id);
    const [withPhoto] = await t.db
      .select()
      .from(locations)
      .where(eq(locations.id, location.id));
    expect(withPhoto?.photoId).toBe(photo.id);

    expect(await detachPhoto(t.db, photo.id, { locationId: location.id })).toBe(
      true,
    );
    const [without] = await t.db
      .select()
      .from(locations)
      .where(eq(locations.id, location.id));
    expect(without?.photoId).toBeNull();
    expect((await rowFor(photo.id)).locationId).toBeNull();
    expect(await detachPhoto(t.db, photo.id, { locationId: location.id })).toBe(
      false,
    );
  });

  it("attaches to and detaches from an intake", async () => {
    const { intakes } = await import("../db/schema");
    const [intake] = await t.db.insert(intakes).values({}).returning();
    if (!intake) throw new Error("no intake");
    const photo = await storePhoto(t.db, {
      bytes: await makeJpeg(),
      intakeId: intake.id,
    });
    expect(
      (await listPhotos(t.db, { intakeId: intake.id })).map((p) => p.id),
    ).toEqual([photo.id]);
    expect(photo.kind).toBe("packaging");
    expect(await detachPhoto(t.db, photo.id, { intakeId: intake.id })).toBe(
      true,
    );
    expect(await listPhotos(t.db, { intakeId: intake.id })).toEqual([]);
  });

  it("detaching an item clears its primary photo only when that photo was the primary", async () => {
    const item = await makeItem(t.db);
    const first = await storePhoto(t.db, {
      bytes: await makeJpeg(),
      itemId: item.id,
    });
    const second = await storePhoto(t.db, {
      bytes: await makeJpeg({ width: 210, height: 100 }),
      itemId: item.id,
    });
    await detachPhoto(t.db, second.id, { itemId: item.id });
    let [row] = await t.db.select().from(items).where(eq(items.id, item.id));
    expect(row?.primaryPhotoId).toBe(first.id);
    await detachPhoto(t.db, first.id, { itemId: item.id });
    [row] = await t.db.select().from(items).where(eq(items.id, item.id));
    expect(row?.primaryPhotoId).toBeNull();
  });

  it("setPrimaryPhoto picks, attaches an unattached photo, and refuses another item's photo", async () => {
    const a = await makeItem(t.db);
    const b = await makeItem(t.db);
    const first = await storePhoto(t.db, {
      bytes: await makeJpeg(),
      itemId: a.id,
    });
    const second = await storePhoto(t.db, {
      bytes: await makeJpeg({ width: 210, height: 100 }),
    });

    await setPrimaryPhoto(t.db, a.id, second.id);
    expect((await rowFor(second.id)).itemId).toBe(a.id);
    const listed = await listPhotos(t.db, { itemId: a.id });
    expect(listed.find((p) => p.isPrimary)?.id).toBe(second.id);

    await expect(setPrimaryPhoto(t.db, b.id, first.id)).rejects.toThrow(
      /different item/,
    );
    await setPrimaryPhoto(t.db, a.id, null);
    const [row] = await t.db.select().from(items).where(eq(items.id, a.id));
    expect(row?.primaryPhotoId).toBeNull();
  });

  it("rejects unknown targets and photos with NotFoundError, writing nothing", async () => {
    const missing = "00000000-0000-4000-8000-000000000000";
    await expect(
      storePhoto(t.db, { bytes: await makeJpeg(), itemId: missing }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(await filesOnDisk()).toEqual([]);
    await expect(
      attachPhoto(t.db, missing, { itemId: missing }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      attachPhoto(t.db, "not-a-uuid", { itemId: missing }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(setPrimaryPhoto(t.db, missing, null)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(
      detachPhoto(t.db, missing, { itemId: missing }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("lists a target's photos oldest first with URLs", async () => {
    const location = await makeLocation(t.db);
    const one = await storePhoto(t.db, {
      bytes: await makeJpeg(),
      locationId: location.id,
    });
    const two = await storePhoto(t.db, {
      bytes: await makeJpeg({ width: 210, height: 100 }),
      locationId: location.id,
    });
    const listed = await listPhotos(t.db, { locationId: location.id });
    expect(listed.map((p) => p.id)).toEqual([one.id, two.id]);
    expect(listed[0]?.url).toBe(`/media/${one.id}/full.jpg`);
    expect(listed[0]?.thumbUrl).toBe(`/media/${one.id}/thumb.webp`);
  });
});

describe("deletePhoto", () => {
  it("removes the row and its files, and clears references", async () => {
    const item = await makeItem(t.db);
    const photo = await storePhoto(t.db, {
      bytes: await makeJpeg(),
      itemId: item.id,
    });
    expect(await filesOnDisk()).toHaveLength(2);
    expect(await deletePhoto(t.db, photo.id)).toEqual({ filesRemoved: true });
    expect(await t.db.select().from(photos)).toHaveLength(0);
    expect(await filesOnDisk()).toEqual([]);
    const [row] = await t.db.select().from(items).where(eq(items.id, item.id));
    expect(row?.primaryPhotoId).toBeNull();
    await expect(deletePhoto(t.db, photo.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("keeps the files while another row still uses them", async () => {
    const photo = await storePhoto(t.db, { bytes: await makeJpeg() });
    const row = await rowFor(photo.id);
    await t.db.insert(photos).values({
      sha256: "f".repeat(64),
      storageKey: row.storageKey,
      thumbKey: row.thumbKey,
      mime: row.mime,
      width: row.width,
      height: row.height,
      bytes: row.bytes,
    });
    expect(await deletePhoto(t.db, photo.id)).toEqual({ filesRemoved: false });
    expect(await filesOnDisk()).toHaveLength(2);
  });
});

describe("removeFilesIfUnshared", () => {
  it("removes the files of a row that is gone, and keeps them while another row names them", async () => {
    const photo = await storePhoto(t.db, { bytes: await makeJpeg() });
    const row = await rowFor(photo.id);
    const other = await t.db
      .insert(photos)
      .values({
        sha256: "e".repeat(64),
        storageKey: row.storageKey,
        thumbKey: row.thumbKey,
        mime: row.mime,
        width: row.width,
        height: row.height,
        bytes: row.bytes,
      })
      .returning();
    // The row the caller deleted in its own transaction: another row still
    // names the files, so they stay.
    await t.db.delete(photos).where(eq(photos.id, row.id));
    expect(await removeFilesIfUnshared(t.db, row)).toBe(false);
    expect(await filesOnDisk()).toHaveLength(2);
    // Once no row names them they go.
    await t.db.delete(photos).where(eq(photos.id, other[0]?.id ?? ""));
    expect(await removeFilesIfUnshared(t.db, row)).toBe(true);
    expect(await filesOnDisk()).toEqual([]);
    // Nothing left to remove is not an error.
    expect(await removeFilesIfUnshared(t.db, row)).toBe(true);
  });
});

describe("openPhoto", () => {
  it("describes the full image and the thumbnail", async () => {
    const photo = await storePhoto(t.db, { bytes: await makeJpeg() });
    const row = await rowFor(photo.id);
    const full = await openPhoto(t.db, photo.id, "full");
    const thumb = await openPhoto(t.db, photo.id, "thumb");
    expect(full.mime).toBe("image/jpeg");
    expect(thumb.mime).toBe("image/webp");
    expect(full.path).toBe(path.join(mediaDir, row.storageKey));
    expect(full.bytes).toBe((await stat(full.path)).size);
    expect(thumb.bytes).toBe((await stat(thumb.path)).size);
    expect(full.etag).toBe(`"${photo.id}-full"`);
    expect(thumb.etag).toBe(`"${photo.id}-thumb"`);
    expect(full.etag).not.toContain(row.sha256);
    expect(full.etag).not.toBe(thumb.etag);
  });

  it("throws NotFoundError for an unknown id, a malformed id and a missing file", async () => {
    await expect(
      openPhoto(t.db, "00000000-0000-4000-8000-000000000000", "full"),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      openPhoto(t.db, "../etc/passwd", "full"),
    ).rejects.toBeInstanceOf(NotFoundError);
    const photo = await storePhoto(t.db, { bytes: await makeJpeg() });
    await rm(path.join(mediaDir, (await rowFor(photo.id)).storageKey));
    await expect(openPhoto(t.db, photo.id, "full")).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
});

describe("cleanupOrphanMedia", () => {
  const hash = "ab".repeat(32);
  const old = (ms: number) => new Date(Date.now() - ms);
  const DAY = 24 * 60 * 60 * 1000;

  async function plant(relative: string, ageMs: number) {
    const file = path.join(mediaDir, relative);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, "x");
    await utimes(file, old(ageMs), old(ageMs));
    return file;
  }

  it("removes files with no row, but not recent ones or ones that are not ours", async () => {
    const kept = await storePhoto(t.db, { bytes: await makeJpeg() });
    await plant(`ab/ab/${hash}.jpg`, 2 * 60 * 60 * 1000);
    const young = await plant(`ab/ab/${"cd".repeat(32)}.jpg`, 60 * 1000);
    const stranger = await plant("ab/ab/notes.txt", 5 * DAY);
    const temp = await plant("ab/ab/.tmp-0123456789abcdef", 3 * 60 * 60 * 1000);
    const youngTemp = await plant("ab/ab/.tmp-fedcba9876543210", 60 * 1000);

    const counts = await cleanupOrphanMedia(t.db);
    expect(counts).toEqual({ orphanFiles: 1, tempFiles: 1, orphanRows: 0 });
    const left = await filesOnDisk();
    expect(left).toContain(`ab/ab/${"cd".repeat(32)}.jpg`);
    expect(left).toContain("ab/ab/notes.txt");
    expect(left).not.toContain(`ab/ab/${hash}.jpg`);
    expect(left).toContain(`ab/ab/.tmp-fedcba9876543210`);
    for (const file of [young, stranger, youngTemp])
      expect((await stat(file)).isFile()).toBe(true);
    await expect(stat(temp)).rejects.toThrow();
    await openPhoto(t.db, kept.id, "full"); // a photo with a row is untouched
  });

  it("removes unattached rows older than 30 days with their files, and keeps the rest", async () => {
    const item = await makeItem(t.db);
    const attached = await storePhoto(t.db, {
      bytes: await makeJpeg(),
      itemId: item.id,
    });
    const stale = await storePhoto(t.db, {
      bytes: await makeJpeg({ width: 210, height: 100 }),
    });
    const fresh = await storePhoto(t.db, {
      bytes: await makeJpeg({ width: 220, height: 100 }),
    });
    const ancient = new Date(Date.now() - 40 * DAY);
    await t.db
      .update(photos)
      .set({ createdAt: ancient })
      .where(eq(photos.id, stale.id));
    await t.db
      .update(photos)
      .set({ createdAt: ancient })
      .where(eq(photos.id, attached.id));
    await t.db
      .update(photos)
      .set({ createdAt: new Date(Date.now() - 10 * DAY) })
      .where(eq(photos.id, fresh.id));

    const counts = await cleanupOrphanMedia(t.db);
    expect(counts.orphanRows).toBe(1);
    const remaining = (await t.db.select({ id: photos.id }).from(photos))
      .map((r) => r.id)
      .sort();
    expect(remaining).toEqual([attached.id, fresh.id].sort());
    expect(await filesOnDisk()).toHaveLength(4);
  });

  it("is safe when the media directory does not exist yet", async () => {
    await rm(mediaDir, { recursive: true, force: true });
    expect(await cleanupOrphanMedia(t.db)).toEqual({
      orphanFiles: 0,
      tempFiles: 0,
      orphanRows: 0,
    });
    await mkdir(mediaDir, { recursive: true });
  });
});

describe("de-duplication never moves a photo away from its owner", () => {
  it("answers 409 when the same bytes are uploaded for a second item, and leaves the first intact", async () => {
    const upload = await makeJpeg();
    const a = await makeItem(t.db);
    const b = await makeItem(t.db);
    const first = await storePhoto(t.db, { bytes: upload, itemId: a.id });

    const error = await storePhoto(t.db, { bytes: upload, itemId: b.id }).catch(
      (caught) => caught,
    );
    expect(error).toBeInstanceOf(ConflictError);
    expect(httpStatus(error)).toBe(409);
    expect(error.details).toMatchObject({ photoId: first.id, itemId: a.id });

    expect((await listPhotos(t.db, { itemId: a.id })).map((p) => p.id)).toEqual(
      [first.id],
    );
    expect(await listPhotos(t.db, { itemId: b.id })).toEqual([]);
    const [row] = await t.db.select().from(items).where(eq(items.id, a.id));
    expect(row?.primaryPhotoId).toBe(first.id);
    // A's primary photo is still consistent with its list.
    await setPrimaryPhoto(t.db, a.id, first.id);
  });

  it("is idempotent for the same item", async () => {
    const upload = await makeJpeg();
    const a = await makeItem(t.db);
    const first = await storePhoto(t.db, { bytes: upload, itemId: a.id });
    const again = await storePhoto(t.db, { bytes: upload, itemId: a.id });
    expect(again.id).toBe(first.id);
    expect(again.duplicate).toBe(true);
    expect(again.itemId).toBe(a.id);
  });

  it("refuses attachPhoto of a photo that belongs to a different item", async () => {
    const a = await makeItem(t.db);
    const b = await makeItem(t.db);
    const photo = await storePhoto(t.db, {
      bytes: await makeJpeg(),
      itemId: a.id,
    });
    await expect(
      attachPhoto(t.db, photo.id, { itemId: b.id }),
    ).rejects.toBeInstanceOf(ConflictError);
    expect((await listPhotos(t.db, { itemId: a.id })).length).toBe(1);
  });

  it("refuses a second location, and keeps the first location's photo", async () => {
    const upload = await makeJpeg();
    const l1 = await makeLocation(t.db);
    const l2 = await makeLocation(t.db);
    const first = await storePhoto(t.db, { bytes: upload, locationId: l1.id });
    await expect(
      storePhoto(t.db, { bytes: upload, locationId: l2.id }),
    ).rejects.toBeInstanceOf(ConflictError);
    const [row] = await t.db
      .select()
      .from(locations)
      .where(eq(locations.id, l1.id));
    expect(row?.photoId).toBe(first.id);
    expect(
      (await listPhotos(t.db, { locationId: l1.id })).map((p) => p.id),
    ).toEqual([first.id]);
    expect(await listPhotos(t.db, { locationId: l2.id })).toEqual([]);
  });

  it("refuses an intake for a photo that is already on an item, so a new item is never silently left without it", async () => {
    const upload = await makeJpeg();
    const item = await makeItem(t.db);
    const [intake] = await t.db.insert(intakes).values({}).returning();
    await storePhoto(t.db, { bytes: upload, itemId: item.id });
    const error = await storePhoto(t.db, {
      bytes: upload,
      intakeId: intake?.id,
    }).catch((caught) => caught);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.details).toMatchObject({ itemId: item.id });
    expect(await listPhotos(t.db, { intakeId: intake?.id ?? "" })).toEqual([]);
  });

  it("refuses a second live draft, allows the same draft again, and lets a finished draft's photo be used again", async () => {
    const upload = await makeJpeg();
    const [one] = await t.db.insert(intakes).values({}).returning();
    const [two] = await t.db.insert(intakes).values({}).returning();
    const first = await storePhoto(t.db, {
      bytes: upload,
      intakeId: one?.id,
    });
    const again = await storePhoto(t.db, {
      bytes: upload,
      intakeId: one?.id,
    });
    expect(again.id).toBe(first.id);
    await expect(
      storePhoto(t.db, { bytes: upload, intakeId: two?.id }),
    ).rejects.toBeInstanceOf(ConflictError);

    await t.db
      .update(intakes)
      .set({ status: "discarded" })
      .where(eq(intakes.id, one?.id ?? ""));
    const moved = await storePhoto(t.db, { bytes: upload, intakeId: two?.id });
    expect(moved.id).toBe(first.id);
    expect(moved.intakeId).toBe(two?.id);
  });

  it("still attaches an intake's photo to the item it became, keeping the intake link", async () => {
    const item = await makeItem(t.db);
    const [intake] = await t.db.insert(intakes).values({}).returning();
    const photo = await storePhoto(t.db, {
      bytes: await makeJpeg(),
      intakeId: intake?.id,
    });
    const attached = await attachPhoto(t.db, photo.id, { itemId: item.id });
    expect(attached.itemId).toBe(item.id);
    expect(attached.intakeId).toBe(intake?.id);
  });

  it("answers not found, not a foreign-key error, for a photo that is gone", async () => {
    const item = await makeItem(t.db);
    const photo = await storePhoto(t.db, { bytes: await makeJpeg() });
    await t.db.delete(photos).where(eq(photos.id, photo.id));
    await expect(
      attachPhoto(t.db, photo.id, { itemId: item.id }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("cleanupOrphanMedia: concurrency and transactions", () => {
  const DAY = 24 * 60 * 60 * 1000;

  async function stalePhoto(width: number) {
    const photo = await storePhoto(t.db, {
      bytes: await makeJpeg({ width, height: 100 }),
    });
    await t.db
      .update(photos)
      .set({ createdAt: new Date(Date.now() - 40 * DAY) })
      .where(eq(photos.id, photo.id));
    return photo;
  }

  it("keeps an old photo that a location still names as its photo", async () => {
    const photo = await stalePhoto(300);
    const location = await makeLocation(t.db);
    await t.db
      .update(locations)
      .set({ photoId: photo.id })
      .where(eq(locations.id, location.id));
    expect((await cleanupOrphanMedia(t.db)).orphanRows).toBe(0);
    expect(await t.db.select().from(photos)).toHaveLength(1);
  });

  it("keeps an old photo that an item names as its primary photo", async () => {
    const photo = await stalePhoto(310);
    const item = await makeItem(t.db);
    await t.db
      .update(items)
      .set({ primaryPhotoId: photo.id })
      .where(eq(items.id, item.id));
    expect((await cleanupOrphanMedia(t.db)).orphanRows).toBe(0);
    expect(await t.db.select().from(photos)).toHaveLength(1);
  });

  it("does not delete a stale photo that was re-attached after it was selected", async () => {
    // The sweep's DELETE repeats the orphan conditions, so a photo attached
    // between the SELECT and the DELETE survives. Simulated by attaching it
    // from inside the transaction before the sweep runs on it.
    const photo = await stalePhoto(320);
    const item = await makeItem(t.db);
    await t.db.transaction(async (tx) => {
      await attachPhoto(tx, photo.id, { itemId: item.id });
      expect((await cleanupOrphanMedia(tx)).orphanRows).toBe(0);
    });
    const [row] = await t.db.select().from(items).where(eq(items.id, item.id));
    expect(row?.primaryPhotoId).toBe(photo.id);
    expect(await filesOnDisk()).toHaveLength(2);
  });

  it("inside a transaction leaves the files alone, so a rollback loses nothing", async () => {
    const photo = await stalePhoto(330);
    await expect(
      t.db.transaction(async (tx) => {
        expect((await cleanupOrphanMedia(tx)).orphanRows).toBe(1);
        expect(await tx.select().from(photos)).toHaveLength(0);
        throw new Error("a later task failed");
      }),
    ).rejects.toThrow("a later task failed");
    expect(await t.db.select().from(photos)).toHaveLength(1);
    expect(await filesOnDisk()).toHaveLength(2);
    await openPhoto(t.db, photo.id, "full"); // still served
  });

  it("removes the files of rows deleted in an earlier transaction on the next run", async () => {
    await stalePhoto(340);
    // Files of this photo are old enough to count as orphans once the row is gone.
    const later = new Date(Date.now() + 2 * 60 * 60 * 1000);
    await t.db.transaction(async (tx) => {
      expect((await cleanupOrphanMedia(tx, later)).orphanRows).toBe(1);
    });
    expect(await t.db.select().from(photos)).toHaveLength(0);
    expect(await filesOnDisk()).toHaveLength(2);
    const next = await cleanupOrphanMedia(t.db, later);
    expect(next).toEqual({ orphanFiles: 2, tempFiles: 0, orphanRows: 0 });
    expect(await filesOnDisk()).toEqual([]);
  });

  it("outside a transaction removes the files with the row, unless another row shares them", async () => {
    const photo = await stalePhoto(350);
    const [row] = await t.db
      .select()
      .from(photos)
      .where(eq(photos.id, photo.id));
    await t.db.insert(photos).values({
      sha256: "e".repeat(64),
      storageKey: row?.storageKey ?? "",
      thumbKey: row?.thumbKey ?? "",
      mime: "image/jpeg",
      width: 1,
      height: 1,
      bytes: 1,
      itemId: (await makeItem(t.db)).id,
    });
    expect((await cleanupOrphanMedia(t.db)).orphanRows).toBe(1);
    expect(await filesOnDisk()).toHaveLength(2); // shared, so kept
  });
});
