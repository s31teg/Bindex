import { describe, expect, it } from "vitest";
import { readBarcodes } from "zxing-wasm/reader";
import {
  buildLabelUrl,
  checkLabelUrl,
  checkQrPayload,
  invalidQrCharacters,
  maxMagnification,
  qrMatrix,
  qrModules,
  qrVersionFor,
} from "./qr";
import { PART_TEMPLATE, scaleTemplate } from "./templates";

const chars = (n: number) => "A".repeat(n);

describe("buildLabelUrl", () => {
  it("upper-cases the base URL and appends /I/ and the code", () => {
    expect(buildLabelUrl("https://bindex.example.com", "7K3M9Q")).toBe(
      "HTTPS://BINDEX.EXAMPLE.COM/I/7K3M9Q",
    );
  });

  it("drops a trailing slash and keeps a port", () => {
    expect(buildLabelUrl("http://192.0.2.10:3000/", "ABC123")).toBe(
      "HTTP://192.0.2.10:3000/I/ABC123",
    );
  });

  it("leaves the code as given", () => {
    expect(buildLabelUrl("https://b.example.com", "abc123")).toBe(
      "HTTPS://B.EXAMPLE.COM/I/abc123",
    );
  });
});

describe("alphanumeric validation", () => {
  it("accepts every character in QR's set", () => {
    const all = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";
    expect(invalidQrCharacters(all)).toEqual([]);
  });

  it("reports each offending character once", () => {
    expect(invalidQrCharacters("a?b?=c_~")).toEqual([
      "a",
      "?",
      "b",
      "=",
      "c",
      "_",
      "~",
    ]);
  });

  it("flags a lower-case payload and a query string", () => {
    const lower = checkQrPayload(
      "https://bindex.example.com/I/ABC123",
      PART_TEMPLATE,
    );
    expect(lower).toMatchObject({ fit: "invalid-characters", ok: false });
    const query = checkQrPayload(
      "HTTPS://BINDEX.EXAMPLE.COM/?X=1/I/ABC123",
      PART_TEMPLATE,
    );
    expect(query).toMatchObject({
      fit: "invalid-characters",
      ok: false,
      invalid: ["?", "="],
    });
  });

  it("accepts the same URL once the builder has upper-cased it", () => {
    const result = checkLabelUrl(
      "https://bindex.example.com",
      "ABC123",
      PART_TEMPLATE,
    );
    expect(result).toMatchObject({ fit: "v2", ok: true });
    expect(result.payload).toBe("HTTPS://BINDEX.EXAMPLE.COM/I/ABC123");
  });

  it("flags an underscore in the host", () => {
    expect(
      checkLabelUrl("https://my_box.example.com", "ABC123", PART_TEMPLATE).fit,
    ).toBe("invalid-characters");
  });
});

describe("version boundaries at level M", () => {
  it.each([
    [20, "v2", 1],
    [21, "v2", 2],
    [37, "v2", 2],
    [38, "v2", 2],
  ] as const)("%i characters fit version 2 (symbol version %i)", (n, fit, version) => {
    expect(checkQrPayload(chars(n), PART_TEMPLATE)).toMatchObject({
      fit,
      ok: true,
      length: n,
      version: version === 1 ? 1 : 2,
    });
    expect(qrVersionFor(n)).toBe(version === 1 ? 1 : 2);
  });

  it("needs version 3 from 39 characters, at a smaller module size", () => {
    const result = checkQrPayload(chars(39), PART_TEMPLATE);
    expect(result).toEqual({
      fit: "v3",
      ok: true,
      length: 39,
      version: 3,
      magnification: 2,
    });
    expect(checkQrPayload(chars(61), PART_TEMPLATE)).toMatchObject({
      fit: "v3",
      ok: true,
    });
  });

  it("is too long from 62 characters", () => {
    expect(checkQrPayload(chars(62), PART_TEMPLATE)).toEqual({
      fit: "too-long",
      ok: false,
      length: 62,
      max: 61,
    });
  });

  it("keeps the 12 dots/mm module size for version 2 and for version 3, which still fits", () => {
    const t = scaleTemplate(PART_TEMPLATE, 12);
    expect(checkQrPayload(chars(38), t)).toMatchObject({
      fit: "v2",
      magnification: 4,
    });
    expect(checkQrPayload(chars(39), t)).toMatchObject({
      fit: "v3",
      magnification: 4,
    });
  });

  it("works out the largest module size that leaves a quiet zone before the text", () => {
    expect(maxMagnification(PART_TEMPLATE, qrModules(2))).toBe(3);
    expect(maxMagnification(PART_TEMPLATE, qrModules(3))).toBe(2);
    expect(qrModules(2)).toBe(25);
    expect(qrModules(3)).toBe(29);
  });

  it("agrees with the qrcode library about capacity at fixed versions", () => {
    expect(qrMatrix(chars(38), 2).size).toBe(25);
    expect(() => qrMatrix(chars(39), 2)).toThrow();
    expect(qrMatrix(chars(39), 3).size).toBe(29);
    expect(qrMatrix(chars(61), 3).size).toBe(29);
    expect(() => qrMatrix(chars(62), 3)).toThrow();
    expect(qrMatrix(chars(20), 1).size).toBe(21);
    expect(() => qrMatrix(chars(21), 1)).toThrow();
  });

  it("measures length in characters, not bytes", () => {
    expect(checkQrPayload("É".repeat(5), PART_TEMPLATE)).toMatchObject({
      fit: "invalid-characters",
      length: 5,
    });
  });
});

describe("qrMatrix", () => {
  const payload = "HTTPS://BINDEX.EXAMPLE.COM/I/7K3M9Q";

  it("is 25 x 25 at version 2 with the finder patterns in three corners", () => {
    const m = qrMatrix(payload);
    expect(m.version).toBe(2);
    expect(m.size).toBe(25);
    expect(m.modules).toHaveLength(25);
    const finder = (r: number, c: number) =>
      [0, 1, 2, 3, 4, 5, 6].every(
        (i) => m.modules[r][c + i] && m.modules[r + 6][c + i],
      ) &&
      [0, 1, 2, 3, 4, 5, 6].every(
        (i) => m.modules[r + i][c] && m.modules[r + i][c + 6],
      ) &&
      m.modules[r + 3][c + 3];
    expect(finder(0, 0)).toBe(true);
    expect(finder(0, 18)).toBe(true);
    expect(finder(18, 0)).toBe(true);
  });

  it("is a QR code that decodes back to the payload", async () => {
    const m = qrMatrix(payload);
    const quiet = 4;
    const scale = 4;
    const n = (m.size + 2 * quiet) * scale;
    const data = new Uint8ClampedArray(n * n * 4).fill(255);
    for (let y = 0; y < n; y += 1) {
      for (let x = 0; x < n; x += 1) {
        const r = Math.floor(y / scale) - quiet;
        const c = Math.floor(x / scale) - quiet;
        if (m.modules[r]?.[c]) {
          const i = (y * n + x) * 4;
          data[i] = data[i + 1] = data[i + 2] = 0;
        }
      }
    }
    const [result] = await readBarcodes(
      { data, width: n, height: n, colorSpace: "srgb" } as ImageData,
      { formats: ["QRCode"] },
    );
    expect(result?.text).toBe(payload);
  });

  it("rejects characters outside the alphanumeric set", () => {
    expect(() => qrMatrix("lower")).toThrow(RangeError);
  });
});
