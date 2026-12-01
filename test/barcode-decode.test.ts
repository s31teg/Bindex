import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { barcodeKey } from "@/lib/barcode";
import { decodeBarcodes } from "@/server/services/media";

/**
 * What the two decoders return for the codes a packet carries, and that
 * `barcodeKey` makes one key of each reading and of what is printed under the
 * bars. The camera reads with the `barcode-detector` ponyfill
 * (src/components/scan/decode.ts), a photo is read on the server with
 * zxing-wasm (src/server/services/media.ts); both are zxing underneath but
 * return different text for a GS1 code, which is why `barcodeKey` reads both
 * shapes (a raw string that starts 01, and the bracketed form). Every number is
 * made up.
 */

type Drawn = {
  name: string;
  /** What is written into the symbol. */
  input: string;
  format: "EAN13" | "UPCA" | "EAN8" | "Code128" | "DataMatrix";
  options?: string;
  /** What is printed under the bars, or the made-up code a person would type. */
  printed: string;
  /** What the browser's ponyfill returns, pinned: it is the camera's reading. */
  camera: { format: string; text: string };
  /** What the server's decoder returns, pinned: it reads a stored photo. */
  server: { format: string; text: string };
  /** The key every one of them must give. */
  key: string;
};

const SYMBOLS: Drawn[] = [
  {
    name: "EAN-13",
    input: "5012345678900",
    format: "EAN13",
    printed: "5012345678900",
    camera: { format: "ean_13", text: "5012345678900" },
    server: { format: "EAN13", text: "5012345678900" },
    key: "05012345678900",
  },
  {
    name: "UPC-A (both decoders read it as 13 digits with a leading 0)",
    input: "012345678905",
    format: "UPCA",
    printed: "012345678905",
    camera: { format: "ean_13", text: "0012345678905" },
    server: { format: "EAN13", text: "0012345678905" },
    key: "00012345678905",
  },
  {
    name: "EAN-8",
    input: "12345670",
    format: "EAN8",
    printed: "12345670",
    camera: { format: "ean_8", text: "12345670" },
    server: { format: "EAN8", text: "12345670" },
    key: "00000012345670",
  },
  {
    name: "Code 128",
    input: "BX-4417-M3",
    format: "Code128",
    printed: "BX-4417-M3",
    camera: { format: "code_128", text: "BX-4417-M3" },
    server: { format: "Code128", text: "BX-4417-M3" },
    key: "BX-4417-M3",
  },
  {
    name: "GS1-128 with (01) and (10)",
    input: "(01)05012345678900(10)AB12",
    format: "Code128",
    options: "gs1",
    printed: "(01)05012345678900(10)AB12",
    // The ponyfill gives the element string without brackets; the server's
    // decoder gives it with the brackets. barcodeKey reads both.
    camera: { format: "code_128", text: "010501234567890010AB12" },
    server: { format: "Code128", text: "(01)05012345678900(10)AB12" },
    key: "05012345678900",
  },
  {
    name: "GS1 DataMatrix with a group separator",
    input: "(01)05012345678900(10)AB12(21)Z9",
    format: "DataMatrix",
    options: "gs1",
    printed: "(01)05012345678900(10)AB12(21)Z9",
    camera: { format: "data_matrix", text: "010501234567890010AB12\u001d21Z9" },
    server: {
      format: "DataMatrix",
      text: "(01)05012345678900(10)AB12(21)Z9",
    },
    key: "05012345678900",
  },
];

const root = process.cwd();
const png = new Map<string, Buffer>();
type Detector = {
  detect(image: unknown): Promise<{ format: string; rawValue: string }[]>;
};
let detector: Detector;
let imageData: new (
  data: Uint8ClampedArray,
  width: number,
  height: number,
) => object;

async function wasmOf(file: string): Promise<ArrayBuffer> {
  const bytes = await readFile(path.join(root, file));
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

beforeAll(async () => {
  // The ponyfill is written for a browser: give it the two classes it checks for.
  class FakeImageData {
    constructor(
      public data: Uint8ClampedArray,
      public width: number,
      public height: number,
    ) {}
  }
  class FakeRect {
    constructor(
      public x: number,
      public y: number,
      public width: number,
      public height: number,
    ) {}
  }
  vi.stubGlobal("ImageData", FakeImageData);
  vi.stubGlobal("DOMRectReadOnly", FakeRect);
  imageData = FakeImageData;

  const writer = await import("zxing-wasm/writer");
  writer.prepareZXingModule({
    overrides: {
      wasmBinary: await wasmOf(
        "node_modules/zxing-wasm/dist/writer/zxing_writer.wasm",
      ),
      locateFile: (name: string, prefix: string) => prefix + name,
    },
  });
  for (const symbol of SYMBOLS) {
    const written = await writer.writeBarcode(symbol.input, {
      format: symbol.format,
      scale: 4,
      addQuietZones: true,
      ...(symbol.options ? { options: symbol.options } : {}),
    });
    if (!written.image) {
      throw new Error(`could not draw ${symbol.name}: ${written.error}`);
    }
    png.set(symbol.name, Buffer.from(await written.image.arrayBuffer()));
  }

  const ponyfill = await import("barcode-detector/ponyfill");
  await ponyfill.prepareZXingModule({
    overrides: {
      wasmBinary: await wasmOf(
        "node_modules/zxing-wasm/dist/reader/zxing_reader.wasm",
      ),
      locateFile: (name: string, prefix: string) => prefix + name,
    },
    fireImmediately: true,
  });
  detector = new ponyfill.BarcodeDetector({
    formats: [
      "qr_code",
      "data_matrix",
      "ean_13",
      "ean_8",
      "upc_a",
      "upc_e",
      "code_128",
      "code_39",
      "itf",
    ],
  }) as unknown as Detector;
});

afterAll(() => {
  vi.unstubAllGlobals();
});

describe("what the decoders return for a packet's codes", () => {
  for (const symbol of SYMBOLS) {
    describe(symbol.name, () => {
      it("is read by the camera's decoder as pinned, and has the key of what is printed", async () => {
        const drawn = png.get(symbol.name);
        if (!drawn) throw new Error("not drawn");
        const { data, info } = await sharp(drawn)
          .flatten({ background: "#fff" })
          .ensureAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true });
        const image = new imageData(
          new Uint8ClampedArray(data),
          info.width,
          info.height,
        );
        const found = await detector.detect(image);
        expect(
          found.map((code) => ({ format: code.format, text: code.rawValue })),
        ).toEqual([symbol.camera]);
        expectKey(found[0]?.rawValue ?? "", symbol);
      });

      it("is read by the server's decoder as pinned, and has the key of what is printed", async () => {
        const drawn = png.get(symbol.name);
        if (!drawn) throw new Error("not drawn");
        const jpeg = await sharp(drawn)
          .flatten({ background: "#fff" })
          .jpeg()
          .toBuffer();
        const found = await decodeBarcodes(jpeg);
        expect(found).toEqual([symbol.server]);
        expectKey(found[0]?.text ?? "", symbol);
      });
    });
  }
});

function expectKey(reading: string, symbol: Drawn) {
  const read = barcodeKey(reading);
  const printed = barcodeKey(symbol.printed);
  expect(read.ok, `${symbol.name} as read: ${reading}`).toBe(true);
  expect(printed.ok, `${symbol.name} as printed`).toBe(true);
  if (read.ok && printed.ok) {
    expect(read.key).toBe(symbol.key);
    expect(printed.key).toBe(symbol.key);
  }
}

describe("the two decoders agree on every key", () => {
  it("has one key for each symbol, whichever decoder read it", () => {
    for (const symbol of SYMBOLS) {
      const camera = barcodeKey(symbol.camera.text);
      const server = barcodeKey(symbol.server.text);
      expect(camera.ok && server.ok && camera.key === server.key).toBe(true);
    }
  });
});
