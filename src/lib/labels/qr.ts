import { create } from "qrcode";
import type { LabelTemplate } from "./templates";

/**
 * The QR payload on a label and what it costs. The payload is the public base
 * URL in upper case plus /I/<code>. Upper case lets the code use QR's
 * alphanumeric mode (5.5 bits a character), which keeps a typical URL at
 * version 2 (25 x 25 modules).
 */

/** QR's alphanumeric set: 0-9 A-Z space $ % * + - . / : */
const ALPHANUMERIC = /^[0-9A-Z $%*+\-./:]*$/;

/** Alphanumeric capacity at error-correction level M, by version. */
export const QR_ALPHANUMERIC_CAPACITY_M = { 1: 20, 2: 38, 3: 61 } as const;
export type QrVersion = keyof typeof QR_ALPHANUMERIC_CAPACITY_M;

/** The most a version 2 symbol holds: the budget the layout is designed for. */
export const VERSION_2_MAX_CHARS = QR_ALPHANUMERIC_CAPACITY_M[2];
export const VERSION_3_MAX_CHARS = QR_ALPHANUMERIC_CAPACITY_M[3];

/** The path of a label's target: /I/<code>. */
export const LABEL_PATH = "/I/";

/** The text of a label's QR code: the base URL upper-cased, then /I/ and the code. */
export function buildLabelUrl(baseUrl: string, code: string): string {
  return `${baseUrl.trim().replace(/\/+$/, "").toUpperCase()}${LABEL_PATH}${code}`;
}

/** The characters of a payload that QR's alphanumeric mode cannot carry, each once. */
export function invalidQrCharacters(payload: string): string[] {
  const bad = new Set<string>();
  for (const char of payload) {
    if (!ALPHANUMERIC.test(char)) bad.add(char);
  }
  return [...bad];
}

/** What a payload does to the label. */
export type QrFit =
  | {
      /** Fits the version 2 symbol the layout is designed for (25 x 25, or smaller). */
      fit: "v2";
      ok: true;
      length: number;
      version: 1 | 2;
      magnification: number;
    }
  | {
      /**
       * Needs a version 3 symbol (29 x 29). It fits the label only at the
       * smaller module size given.
       */
      fit: "v3";
      ok: true;
      length: number;
      version: 3;
      magnification: number;
    }
  | { fit: "too-long"; ok: false; length: number; max: number }
  | { fit: "invalid-characters"; ok: false; length: number; invalid: string[] };

/**
 * The largest module size at which a symbol of this many modules, plus a
 * quiet zone of four modules, fits between the QR's left edge and the text
 * column.
 */
export function maxMagnification(
  template: LabelTemplate,
  modules: number,
): number {
  const room = template.textColumn.x - template.qr.x;
  return Math.max(
    1,
    Math.floor(room / (modules + template.qr.quietZoneModules)),
  );
}

/** The smallest QR version that holds this many alphanumeric characters at level M, if any. */
export function qrVersionFor(length: number): QrVersion | null {
  if (length <= QR_ALPHANUMERIC_CAPACITY_M[1]) return 1;
  if (length <= QR_ALPHANUMERIC_CAPACITY_M[2]) return 2;
  if (length <= QR_ALPHANUMERIC_CAPACITY_M[3]) return 3;
  return null;
}

/** Number of modules along one side of a version. */
export const qrModules = (version: QrVersion): number => 17 + 4 * version;

/**
 * Checks a payload against the label: every character in QR's alphanumeric
 * set, and a size that fits version 2 at level M (38 characters), needs
 * version 3 (39 to 61, at a smaller module size), or is too long.
 */
export function checkQrPayload(
  payload: string,
  template: LabelTemplate,
): QrFit {
  const length = Array.from(payload).length;
  const invalid = invalidQrCharacters(payload);
  if (invalid.length > 0) {
    return { fit: "invalid-characters", ok: false, length, invalid };
  }
  const version = qrVersionFor(length);
  if (version === null) {
    return { fit: "too-long", ok: false, length, max: VERSION_3_MAX_CHARS };
  }
  if (version === 3) {
    return {
      fit: "v3",
      ok: true,
      length,
      version,
      magnification: Math.min(
        template.qr.magnification,
        maxMagnification(template, qrModules(3)),
      ),
    };
  }
  return {
    fit: "v2",
    ok: true,
    length,
    version,
    magnification: template.qr.magnification,
  };
}

/** Convenience: the payload for a base URL and code, checked. */
export function checkLabelUrl(
  baseUrl: string,
  code: string,
  template: LabelTemplate,
): QrFit & { payload: string } {
  const payload = buildLabelUrl(baseUrl, code);
  return { ...checkQrPayload(payload, template), payload };
}

export interface QrMatrix {
  version: number;
  /** Modules per side. */
  size: number;
  /** Row-major; true is a dark module. No quiet zone. */
  modules: boolean[][];
}

/**
 * The module matrix of a payload: one alphanumeric segment, error correction
 * level M, a fixed version (default 2). Throws when the characters are not
 * alphanumeric or do not fit that version.
 */
export function qrMatrix(payload: string, version: QrVersion = 2): QrMatrix {
  const invalid = invalidQrCharacters(payload);
  if (invalid.length > 0) {
    throw new RangeError(
      `Not QR alphanumeric: ${invalid.map((c) => JSON.stringify(c)).join(" ")}`,
    );
  }
  const symbol = create([{ data: payload, mode: "alphanumeric" }], {
    version,
    errorCorrectionLevel: "M",
  });
  const size = symbol.modules.size;
  const modules: boolean[][] = [];
  for (let row = 0; row < size; row += 1) {
    const line: boolean[] = [];
    for (let col = 0; col < size; col += 1) {
      line.push(symbol.modules.get(row, col) === 1);
    }
    modules.push(line);
  }
  return { version: symbol.version, size, modules };
}
