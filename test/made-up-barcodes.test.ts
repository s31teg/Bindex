import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * A barcode printed on a real packet identifies a real product, and this
 * repository is public. Every barcode in a test, a fixture or a document is
 * therefore a made-up one, from a family that stands for no product:
 *
 *  - EAN-13 that begins 501234567 (5012345678900 and so on);
 *  - UPC-A that begins 01234567 (012345678905 and so on);
 *  - EAN-8 12345670;
 *  - the 13- and 14-digit forms of those, with leading zeros or a packaging
 *    digit in front (0012345678905, 05012345678900, 15012345678907).
 *
 * This test reads the repository's own text files and finds every run of
 * exactly 8, 12, 13 or 14 digits (not part of a longer run of digits, letters
 * or a decimal number) whose last digit is a correct GS1 check digit, that is,
 * every number a barcode reader would accept as a retail number. It fails,
 * naming the file, the line and the number, for any that is not in a made-up
 * family or in the short list below.
 *
 * This file's own source must not trip the scan, so it holds no number that
 * passes the check digit except those of the made-up families: the numbers of
 * the short list are written as parts, and the examples the self-tests need
 * are computed from a body when the test runs.
 */

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** The check digit a GTIN body (every digit but the last) needs: weights 3 and 1 from the right. */
function checkDigitOf(body: string): number {
  let sum = 0;
  for (let i = 0; i < body.length; i += 1) {
    const fromRight = body.length - i;
    sum += Number(body[i]) * (fromRight % 2 === 1 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

/** `body` with its correct check digit appended. */
const withCheck = (body: string): string => body + checkDigitOf(body);

function passesCheck(digits: string): boolean {
  return (
    digits.length > 1 &&
    checkDigitOf(digits.slice(0, -1)) === Number(digits.slice(-1))
  );
}

/**
 * The made-up families, as the whole run of digits (8, 12, 13 or 14 of them).
 * A run that passes the check digit and matches none of these is a barcode
 * that may be a real product's.
 */
const MADE_UP_FAMILIES: readonly RegExp[] = [
  // EAN-13, and its 14-digit form (a leading zero or a packaging digit).
  /^[0-9]?501234567[0-9]{4}$/,
  // UPC-A, its 13-digit form (one zero in front) and its 14-digit form.
  /^(?:|0|[0-9]0)01234567[0-9]{4}$/,
  // EAN-8, alone or padded with zeros to 12, 13 or 14 digits.
  /^0{0,6}12345670$/,
];

/**
 * A run of one repeated digit (00000000, 000000000000, 55555555) is the
 * filler of a made-up UUID such as 00000000-0000-4000-8000-000000000001, which
 * passes the check digit by arithmetic. No product has such a number.
 */
const isRepeatedDigit = (digits: string): boolean =>
  /^([0-9])\1+$/.test(digits);

type Allowed = {
  /** The number, written in parts so that this file's own scan does not see it. */
  parts: readonly string[];
  /** The only files where it is allowed. */
  files: readonly string[];
  /** What it is. */
  what: string;
};

/**
 * Numbers that pass the check digit by chance and are not barcodes. Each is
 * allowed in the files named and nowhere else.
 */
const NOT_BARCODES: readonly Allowed[] = [
  {
    parts: ["42000", "00000000"],
    files: [
      "src/server/services/store/product-page.test.ts",
      "src/server/services/store/products.test.ts",
    ],
    what: "the front of a made-up store variant id: the test builds each id by adding the digit of the variant to it (the number followed by the variant index), so the id has 14 digits",
  },
  {
    parts: ["70000", "00000003"],
    files: ["test/fixtures/store/bhcs-variants.html"],
    what: "a made-up productGroupID in a store page fixture (a shop's group number, not a barcode)",
  },
  {
    parts: ["70000", "00000010"],
    files: ["test/fixtures/store/dotted-capital-i.html"],
    what: "a made-up productGroupID in a store page fixture (a shop's group number, not a barcode)",
  },
  {
    parts: ["410000", "00000014"],
    files: ["test/fixtures/store/bhcs-variants.html"],
    what: "a made-up variant id and sku in a store page fixture (a shop's variant number, not a barcode)",
  },
  {
    parts: ["12345", "6789012"],
    files: ["src/server/services/size-order.test.ts"],
    what: "a spec text made only of digits that the size sort must cope with (an odd size, not a barcode)",
  },
  {
    parts: ["50123", "4567890"],
    files: ["test/barcode-maker.test.ts"],
    what: "the 12 digits in front of the check digit of the made-up EAN-13 of the families above, given to the check-digit function as its example",
  },
];

/** A path with forward slashes, whatever the platform. */
const relativePath = (path: string): string =>
  relative(ROOT, path).split(sep).join("/");

const SKIPPED_DIRECTORIES = new Set([
  "node_modules",
  ".next",
  ".git",
  "dist",
  "test-results",
  "playwright-report",
  "blob-report",
  "coverage",
  "backups",
  ".data",
  ".vercel",
  "out",
]);
/** Left out by path: the schema's generated snapshots and the generated design boards. */
const SKIPPED_PATHS = new Set(["drizzle/meta", "design/boards"]);
const BINARY_EXTENSION =
  /\.(?:png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|wasm|mjpeg|mp4|webm|pdf|zip|gz)$/i;

function isSkippedFile(name: string): boolean {
  return (
    name === "package-lock.json" ||
    name === "next-env.d.ts" ||
    name === "CLAUDE.local.md" ||
    // Local, git-ignored: the environment file (only .env.example is the repository's) and logs.
    (name.startsWith(".env") && name !== ".env.example") ||
    name.endsWith(".tsbuildinfo") ||
    name.endsWith(".log") ||
    BINARY_EXTENSION.test(name)
  );
}

function repositoryFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return SKIPPED_DIRECTORIES.has(entry.name) ||
        SKIPPED_PATHS.has(relativePath(path))
        ? []
        : repositoryFiles(path);
    }
    return entry.isFile() && !isSkippedFile(entry.name) ? [path] : [];
  });
}

/**
 * A run of exactly 8, 12, 13 or 14 digits: not touching a longer run of
 * digits, a letter, or a decimal number (a digit before a point and a digit,
 * or a point and a digit after).
 */
const RUN =
  /(?<![A-Za-z0-9])(?<![0-9]\.)([0-9]{8}|[0-9]{12,14})(?![A-Za-z0-9])(?!\.[0-9])/g;

type Finding = { file: string; line: number; number: string };

/** Every number of `text` that passes the check digit, in a made-up family or not. */
function retailNumbers(text: string): { line: number; number: string }[] {
  const found: { line: number; number: string }[] = [];
  text.split("\n").forEach((line, index) => {
    for (const match of line.matchAll(RUN)) {
      const digits = match[1] as string;
      if (passesCheck(digits)) found.push({ line: index + 1, number: digits });
    }
  });
  return found;
}

function isMadeUp(digits: string, file: string): boolean {
  if (isRepeatedDigit(digits)) return true;
  if (MADE_UP_FAMILIES.some((family) => family.test(digits))) return true;
  return NOT_BARCODES.some(
    (entry) => entry.parts.join("") === digits && entry.files.includes(file),
  );
}

/** What the scan reports for one file's text. */
function unaccounted(text: string, file: string): Finding[] {
  return retailNumbers(text)
    .filter(({ number }) => !isMadeUp(number, file))
    .map(({ line, number }) => ({ file, line, number }));
}

function isBinary(bytes: Buffer): boolean {
  return bytes.includes(0);
}

describe("the scan for barcodes", () => {
  // Numbers the tests make here, never written out: a body and its computed check digit.
  const real13 = withCheck("400000000123");
  const real12 = withCheck("40123456789");
  const real14 = withCheck("1400000000123");
  const real8 = withCheck("4000123");

  it("accepts every form of the made-up families", () => {
    const family = [
      withCheck("501234567892"),
      withCheck("501234567891"),
      withCheck("01234567890"),
      withCheck("01234567891"),
      "12345670",
      `0${withCheck("501234567893")}`,
      `00${withCheck("01234567890")}`,
      `0${withCheck("01234567890")}`,
      withCheck("1501234567890"),
      `0000${"12345670"}`,
      `00000${"12345670"}`,
      `000000${"12345670"}`,
    ];
    for (const number of family) {
      expect(passesCheck(number), number).toBe(true);
      expect(isMadeUp(number, "any/file.ts"), number).toBe(true);
    }
  });

  it("refuses a retail number that belongs to no family, in every length", () => {
    for (const number of [real8, real12, real13, real14]) {
      expect(passesCheck(number), number).toBe(true);
      expect(isMadeUp(number, "any/file.ts"), number).toBe(false);
    }
  });

  it("finds a number by its run, not by its digits", () => {
    const text = [
      `barcode ${real13} here`, // 1: found
      `${real13}${real13}`, // 2: one run of 26 digits
      `x${real13}`, // 3: part of a word
      `${real13}x`, // 4: part of a word
      `1.${real13}`, // 5: after a decimal point
      `${real13}.5`, // 6: before a decimal fraction
      `${real13}.`, // 7: the end of a sentence: found
      `"${real12}",${real8}`, // 8: found, found
      "1234567", // 9: too short
    ].join("\n");
    const lines = retailNumbers(text).map((hit) => `${hit.line}:${hit.number}`);
    expect(lines).toContain(`1:${real13}`);
    expect(lines).toContain(`7:${real13}`);
    expect(lines).toContain(`8:${real12}`);
    expect(lines).toContain(`8:${real8}`);
    for (const skipped of [2, 3, 4, 5, 6, 9]) {
      expect(
        lines.filter((l) => l.startsWith(`${skipped}:`)),
        `line ${skipped}`,
      ).toEqual([]);
    }
  });

  it("ignores a number with a wrong check digit", () => {
    const wrong = `${real13.slice(0, 12)}${(Number(real13.slice(-1)) + 1) % 10}`;
    expect(passesCheck(wrong)).toBe(false);
    expect(retailNumbers(`barcode ${wrong}`)).toEqual([]);
  });

  it("allows a number of the short list only in the files named for it", () => {
    for (const entry of NOT_BARCODES) {
      const number = entry.parts.join("");
      expect(passesCheck(number), number).toBe(true);
      for (const file of entry.files) {
        expect(isMadeUp(number, file), `${number} in ${file}`).toBe(true);
      }
      expect(isMadeUp(number, "some/other/file.ts"), number).toBe(false);
    }
  });

  it("allows a run of one repeated digit, as in a made-up UUID, and nothing near it", () => {
    for (const filler of ["0".repeat(8), "0".repeat(12), "5".repeat(8)]) {
      expect(isMadeUp(filler, "any/file.ts"), filler).toBe(true);
    }
    const nearby = withCheck("00000000001");
    expect(passesCheck(nearby)).toBe(true);
    expect(isMadeUp(nearby, "x")).toBe(false);
  });

  it("reports the file, the line and the number", () => {
    const text = `ok\nthe packet says ${real13}\n`;
    expect(unaccounted(text, "docs/example.md")).toEqual([
      { file: "docs/example.md", line: 2, number: real13 },
    ]);
  });
});

describe("the repository's barcodes", () => {
  const files = repositoryFiles(ROOT);

  it("has the files to scan", () => {
    const names = files.map(relativePath);
    expect(names.length).toBeGreaterThan(100);
    expect(names).toContain("test/made-up-barcodes.test.ts");
    expect(names).toContain("docs/api.md");
    expect(names).toContain("src/server/services/intake.test.ts");
    expect(names.some((name) => name.startsWith("node_modules/"))).toBe(false);
    expect(names.some((name) => name.startsWith("design/boards/"))).toBe(false);
  });

  it("holds no number that a retail barcode could carry except the made-up ones", () => {
    const findings: Finding[] = [];
    for (const path of files) {
      const bytes = readFileSync(path);
      if (isBinary(bytes)) continue;
      findings.push(...unaccounted(bytes.toString("utf8"), relativePath(path)));
    }
    if (findings.length > 0) {
      const where = findings
        .map((f) => `  ${f.file}:${f.line}  ${f.number}`)
        .join("\n");
      throw new Error(
        `Replace each of these numbers, which pass the barcode check digit and are not made up, with a number from the made-up family (EAN-13 5012345678xxx, UPC-A 012345678xxx or EAN-8 12345670, with a correct check digit), because a number from a real packet names a real product:\n${where}`,
      );
    }
  });
});
