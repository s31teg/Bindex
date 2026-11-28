import { stat } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BARCODE_TIMEOUT_MS, decodeBarcodes } from "./media";
import { makeJpeg } from "./media.fixtures";

// The decoder itself is replaced here so scheduling, the time limit and the
// way the wasm file is supplied can be observed. Real decoding is covered in
// media.test.ts.
const zxing = vi.hoisted(() => ({
  prepare: vi.fn(),
  read: vi.fn(),
}));

vi.mock("zxing-wasm/reader", () => ({
  prepareZXingModule: zxing.prepare,
  readBarcodes: zxing.read,
}));

const hit = (text: string) => ({ isValid: true, text, format: "QRCode" });

beforeEach(() => {
  zxing.read.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("decoder set-up", () => {
  it("hands zxing-wasm the .wasm read from node_modules, with no CDN lookup", async () => {
    zxing.read.mockResolvedValue([]);
    const jpeg = await makeJpeg();
    await decodeBarcodes(jpeg);
    await decodeBarcodes(jpeg);

    // Prepared once, however many images are decoded.
    expect(zxing.prepare).toHaveBeenCalledTimes(1);
    const { overrides } = zxing.prepare.mock.calls[0]?.[0] as {
      overrides: {
        wasmBinary: ArrayBuffer;
        locateFile: (name: string, prefix: string) => string;
      };
    };
    const wasmPath = path.join(
      process.cwd(),
      "node_modules/zxing-wasm/dist/reader/zxing_reader.wasm",
    );
    expect(overrides.wasmBinary.byteLength).toBe((await stat(wasmPath)).size);
    // WebAssembly magic number: this really is a wasm binary.
    expect([...new Uint8Array(overrides.wasmBinary, 0, 4)]).toEqual([
      0, 0x61, 0x73, 0x6d,
    ]);
    expect(overrides.locateFile("zxing_reader.wasm", "")).not.toMatch(
      /^https?:/,
    );
  });

  it("asks for exactly the supported formats", async () => {
    zxing.read.mockResolvedValue([]);
    await decodeBarcodes(await makeJpeg());
    const options = zxing.read.mock.calls.at(-1)?.[1] as { formats: string[] };
    expect([...options.formats].sort()).toEqual(
      ["Code128", "DataMatrix", "EAN13", "EAN8", "QRCode", "UPCA"].sort(),
    );
  });
});

describe("decoding", () => {
  it("runs one decode at a time", async () => {
    let active = 0;
    let peak = 0;
    zxing.read.mockImplementation(async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((done) => setTimeout(done, 20));
      active -= 1;
      return [hit("x")];
    });
    const jpeg = await makeJpeg();
    const results = await Promise.all([
      decodeBarcodes(jpeg),
      decodeBarcodes(jpeg),
      decodeBarcodes(jpeg),
    ]);
    expect(zxing.read).toHaveBeenCalledTimes(3);
    expect(peak).toBe(1);
    expect(results.every((r) => r.length === 1)).toBe(true);
  });

  it("gives up after 5 seconds with an empty list, and the next decode still runs", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const jpeg = await makeJpeg();
    // Let sharp and the module load finish on real timers first.
    zxing.read.mockResolvedValueOnce([]);
    await decodeBarcodes(jpeg);

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    zxing.read.mockImplementationOnce(() => new Promise(() => {}));
    const stuck = decodeBarcodes(jpeg);
    // Wait for the job to start, which needs real I/O to finish (sharp).
    await vi.waitFor(() => expect(zxing.read).toHaveBeenCalledTimes(2));
    await vi.advanceTimersByTimeAsync(BARCODE_TIMEOUT_MS);
    expect(await stuck).toEqual([]);
    expect(BARCODE_TIMEOUT_MS).toBe(5000);

    vi.useRealTimers();
    zxing.read.mockResolvedValueOnce([hit("after")]);
    expect(await decodeBarcodes(jpeg)).toEqual([
      { format: "QRCode", text: "after" },
    ]);
  });

  it("treats a decoder failure as no result", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    zxing.read.mockRejectedValueOnce(new Error("boom"));
    expect(await decodeBarcodes(await makeJpeg())).toEqual([]);
  });

  it("drops invalid, empty, oversized and repeated symbols", async () => {
    zxing.read.mockResolvedValueOnce([
      hit("keep"),
      hit("keep"),
      { isValid: false, text: "bad", format: "QRCode" },
      hit(""),
      hit("x".repeat(5000)),
      { isValid: true, text: "keep", format: "Code128" },
    ]);
    expect(await decodeBarcodes(await makeJpeg())).toEqual([
      { format: "QRCode", text: "keep" },
      { format: "Code128", text: "keep" },
    ]);
  });
});
