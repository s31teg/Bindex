import { describe, expect, it } from "vitest";
import {
  compareRecords,
  formatRecord,
  NAMED_PER_TYPE,
  type PictureHashes,
  type PictureRecord,
  parseRecord,
  sampleKey,
  typeOfKey,
} from "./picture-record";

/** A 64-character hash made of one digit, so records in these tests are short to write. */
const hash = (digit: string) => digit.repeat(64);

/** A picture's hashes: one digit for both, or the two named. */
const both = (digit: string): PictureHashes => ({
  pixels: hash(digit),
  encoded: hash(digit),
});

/** A record; a bare string stands for the same hash twice (pixels and encoded file). */
function record(
  version: number,
  entries: Record<string, string | PictureHashes>,
): PictureRecord {
  return {
    version,
    hashes: new Map(
      Object.entries(entries).map(([key, value]) => [
        key,
        typeof value === "string" ? { pixels: value, encoded: value } : value,
      ]),
    ),
  };
}

describe("sampleKey", () => {
  it("is the words of the old test's lines before the hash", () => {
    expect(
      sampleKey({
        drawing: {
          type: "bhcs",
          thread: "M3",
          length: 8,
          outerDiameter: null,
          material: "steel",
        },
        size: { width: 40, height: 40 },
        ratio: 1,
        scheme: "light",
      }),
    ).toBe("bhcs M3 8 null steel 40x40 r1 light");
  });

  it("writes null for a thread a type does not have", () => {
    expect(
      sampleKey({
        drawing: {
          type: "dowel",
          thread: null,
          length: 16,
          outerDiameter: 6,
          material: "brass",
        },
        size: { width: 44, height: 24 },
        ratio: 3,
        scheme: "dark",
      }),
    ).toBe("dowel null 16 6 brass 44x24 r3 dark");
  });

  it("has the type as its first word", () => {
    expect(typeOfKey("nylocnut M3 null null steel 40x40 r1 light")).toBe(
      "nylocnut",
    );
  });
});

describe("parseRecord and formatRecord", () => {
  it("read back what was written", () => {
    const written = record(2, {
      "bhcs M3 8 null steel 40x40 r1 light": hash("a"),
      "nut M3 null null brass 64x64 r2 dark": hash("b"),
    });
    const text = formatRecord(written);
    expect(text.split("\n")[0]).toBe("picture-version 2");
    expect(text.split("\n")[1]).toBe(
      `bhcs M3 8 null steel 40x40 r1 light ${hash("a")} ${hash("a")}`,
    );
    const read = parseRecord(text);
    expect(read.version).toBe(2);
    expect([...read.hashes]).toEqual([...written.hashes]);
  });

  it("takes the hash after the last space, so a key may hold spaces", () => {
    const read = parseRecord(
      `picture-version 3\na b c ${hash("c")} ${hash("d")}\n`,
    );
    expect(read.hashes.get("a b c")).toEqual({
      pixels: hash("c"),
      encoded: hash("d"),
    });
  });

  it("accepts a final newline and Windows line ends", () => {
    const read = parseRecord(
      `picture-version 1\r\nk ${hash("d")} ${hash("d")}\r\n`,
    );
    expect(read.hashes.size).toBe(1);
  });

  it("refuses a record from the old test, which has no version line, and says how to write a new one", () => {
    const old = `bhcs M3 8 null steel 40x40 r1 light ${hash("e")}`;
    expect(() => parseRecord(old)).toThrow(/no picture-version line/);
    expect(() => parseRecord(old)).toThrow(/old test/);
    expect(() => parseRecord(old)).toThrow(/PICTURE_BASELINE=write:<file>/);
    expect(() => parseRecord(old)).toThrow(/scripts\/check-pictures\.sh/);
  });

  it("refuses an empty record, a version that is not a positive number and a line that is no key and hash", () => {
    expect(() => parseRecord("")).toThrow(/no picture-version line/);
    expect(() => parseRecord("picture-version 0")).toThrow(
      /no picture-version line/,
    );
    expect(() => parseRecord("picture-version two")).toThrow(
      /no picture-version line/,
    );
    expect(() => parseRecord("picture-version 2\nnut M3 abc")).toThrow(
      /Line 2/,
    );
    expect(() =>
      parseRecord(
        `picture-version 2\nnut M3 ${hash("f").toUpperCase()} ${hash("f")}`,
      ),
    ).toThrow(/Line 2/);
  });

  it("refuses a line with one hash (an older test's record with a version line) and says it holds two hashes now", () => {
    const oneHash = `picture-version 2\nnut M3 null null steel 40x40 r1 light ${hash("a")}`;
    expect(() => parseRecord(oneHash)).toThrow(/Line 2/);
    expect(() => parseRecord(oneHash)).toThrow(/two hashes/);
    expect(() => parseRecord(oneHash)).toThrow(/scripts\/check-pictures\.sh/);
  });

  it("refuses a key listed twice", () => {
    expect(() =>
      parseRecord(
        `picture-version 2\nk ${hash("1")} ${hash("1")}\nk ${hash("2")} ${hash("2")}`,
      ),
    ).toThrow(/"k" twice/);
  });
});

describe("compareRecords", () => {
  const key = (type: string, n = 1) =>
    `${type} M3 8 null steel 40x40 r${n} light`;
  const base = record(2, {
    [key("bhcs")]: hash("1"),
    [key("nut")]: hash("2"),
    [key("dowel")]: hash("3"),
  });

  it("passes and says nothing moved when every hash is the same", () => {
    const result = compareRecords(
      base,
      record(2, Object.fromEntries(base.hashes)),
    );
    expect(result).toMatchObject({
      ok: true,
      same: 3,
      moved: [],
      added: [],
      removed: [],
    });
    expect(result.report).toContain(
      "Nothing moved: 3 pictures in both have the same pixels and the same encoded file.",
    );
  });

  it("fails when a hash differs and the version is the same, and names the sample", () => {
    const head = record(2, {
      ...Object.fromEntries(base.hashes),
      [key("nut")]: hash("9"),
    });
    const result = compareRecords(base, head);
    expect(result.ok).toBe(false);
    expect(result.moved).toEqual([
      { key: key("nut"), what: "pixels", base: both("2"), head: both("9") },
    ]);
    expect(result.report).toContain("FAILED: 1 picture moved");
    expect(result.report).toContain("not raised");
    expect(result.report).toContain(
      `nut: 1 sample\n    ${key("nut")} (pixels)`,
    );
    expect(result.report).not.toContain(key("bhcs"));
  });

  it("passes when a hash differs and the head's version is higher, and lists what moved", () => {
    const head = record(3, {
      ...Object.fromEntries(base.hashes),
      [key("nut")]: hash("9"),
    });
    const result = compareRecords(base, head);
    expect(result.ok).toBe(true);
    expect(result.moved).toHaveLength(1);
    expect(result.report).toContain(
      "1 picture moved and the picture version was raised (2 to 3)",
    );
    expect(result.report).toContain(key("nut"));
  });

  it("fails when a hash differs and the head's version is lower", () => {
    const head = record(1, {
      ...Object.fromEntries(base.hashes),
      [key("nut")]: hash("9"),
    });
    const result = compareRecords(base, head);
    expect(result.ok).toBe(false);
    expect(result.report).toContain("went down (2 to 1)");
  });

  describe("the encoded file", () => {
    const encodingOnly = (version: number) =>
      record(version, {
        ...Object.fromEntries(base.hashes),
        [key("nut")]: { pixels: hash("2"), encoded: hash("7") },
      });

    it("fails when only the encoded file differs and the version is the same, and says only the encoding moved", () => {
      const result = compareRecords(base, encodingOnly(2));
      expect(result.ok).toBe(false);
      expect(result.moved).toEqual([
        {
          key: key("nut"),
          what: "encoding",
          base: both("2"),
          head: { pixels: hash("2"), encoded: hash("7") },
        },
      ]);
      expect(result.report).toContain("FAILED: 1 picture moved");
      expect(result.report).toContain("0 moved in their pixels and 1 only in");
      expect(result.report).toContain(`${key("nut")} (only the encoding)`);
      expect(result.report).not.toContain(`${key("nut")} (pixels)`);
    });

    it("passes when only the encoded file differs and the version is raised", () => {
      const result = compareRecords(base, encodingOnly(3));
      expect(result.ok).toBe(true);
      expect(result.report).toContain(`${key("nut")} (only the encoding)`);
    });

    it("says pixels when the pixels differ, whether or not the encoded file does", () => {
      const head = record(2, {
        ...Object.fromEntries(base.hashes),
        [key("nut")]: { pixels: hash("9"), encoded: hash("2") },
        [key("dowel")]: { pixels: hash("8"), encoded: hash("8") },
      });
      const result = compareRecords(base, head);
      expect(result.moved.map((m) => m.what)).toEqual(["pixels", "pixels"]);
      expect(result.report).toContain("2 moved in their pixels and 0 only in");
    });

    it("names the samples that moved in their pixels before those that moved only in their encoding, before the cut", () => {
      const nut = (n: number) => key("nut", n);
      const entries: Record<string, string | PictureHashes> = {};
      const headEntries: Record<string, string | PictureHashes> = {};
      for (let n = 1; n <= 11; n++) {
        entries[nut(n)] = hash("2");
        // Ten move in their encoding only, listed first; the eleventh in its pixels.
        headEntries[nut(n)] =
          n <= 10
            ? { pixels: hash("2"), encoded: hash("7") }
            : { pixels: hash("9"), encoded: hash("9") };
      }
      const result = compareRecords(record(2, entries), record(2, headEntries));
      expect(result.report).toContain("1 moved in their pixels and 10 only in");
      expect(result.report).toContain(`${nut(11)} (pixels)`);
      // The pixel one comes first, then the first seven encoding ones, then the cut.
      expect(result.report).toContain(
        `nut: 11 samples\n    ${nut(11)} (pixels)\n    ${nut(1)} (only the encoding)\n`,
      );
      expect(result.report).toContain(`    ${nut(7)} (only the encoding)\n`);
      expect(result.report).not.toContain(nut(8));
      expect(result.report).toContain("    ... and 3 more");
      // The list of moves itself keeps the order of the records.
      expect(result.moved.map((m) => m.key)).toEqual(
        Array.from({ length: 11 }, (_, i) => nut(i + 1)),
      );
    });

    it("counts both kinds of move in one report", () => {
      const head = record(2, {
        ...Object.fromEntries(base.hashes),
        [key("nut")]: { pixels: hash("2"), encoded: hash("7") },
        [key("dowel")]: hash("8"),
      });
      const result = compareRecords(base, head);
      expect(result.report).toContain("1 moved in their pixels and 1 only in");
      expect(result.report).toContain(`${key("nut")} (only the encoding)`);
      expect(result.report).toContain(`${key("dowel")} (pixels)`);
    });
  });

  it("passes with a raised version when nothing moved, and says that was for nothing", () => {
    const result = compareRecords(
      base,
      record(3, Object.fromEntries(base.hashes)),
    );
    expect(result.ok).toBe(true);
    expect(result.report).toContain("raised and no picture moved");
  });

  it("lists keys only in the head as new and keys only in the base as removed, and fails on neither", () => {
    const head = record(2, {
      [key("bhcs")]: hash("1"),
      [key("nut")]: hash("2"),
      [key("magnet")]: hash("4"),
    });
    const result = compareRecords(base, head);
    expect(result.ok).toBe(true);
    expect(result.added).toEqual([key("magnet")]);
    expect(result.removed).toEqual([key("dowel")]);
    expect(result.report).toContain(
      "1 new sample (only in the head, not a failure)",
    );
    expect(result.report).toContain(
      "1 sample removed (only in the base, not a failure)",
    );
  });

  it("does not take a new or removed key for a moved one, and still fails a moved one beside them", () => {
    const head = record(2, {
      [key("bhcs")]: hash("8"),
      [key("magnet")]: hash("4"),
    });
    const result = compareRecords(base, head);
    expect(result.ok).toBe(false);
    expect(result.moved.map((m) => m.key)).toEqual([key("bhcs")]);
    expect(result.added).toEqual([key("magnet")]);
    expect(result.removed.sort()).toEqual([key("dowel"), key("nut")].sort());
  });

  it("does not count a key's hash against another key's", () => {
    // The same hash under a different key is not "the same picture".
    const head = record(2, { [key("bhcs", 2)]: hash("1") });
    const result = compareRecords(base, head);
    expect(result.moved).toEqual([]);
    expect(result.added).toEqual([key("bhcs", 2)]);
  });

  describe("naming the samples that moved", () => {
    const many = (type: string, count: number) =>
      Object.fromEntries(
        Array.from({ length: count }, (_, i) => [
          `${type} M3 ${i + 1} null steel 40x40 r1 light`,
          hash("1"),
        ]),
      );
    const moved = (entries: Record<string, string>) =>
      Object.fromEntries(Object.keys(entries).map((k) => [k, hash("2")]));

    it("groups them by type, with a count for each", () => {
      const entries = { ...many("bhcs", 3), ...many("nylocnut", 2) };
      const result = compareRecords(
        record(2, entries),
        record(2, moved(entries)),
      );
      expect(result.report).toContain("5 pictures moved");
      expect(result.report).toMatch(
        / {2}bhcs: 3 samples\n( {4}bhcs .*\n){3} {2}nylocnut: 2 samples\n( {4}nylocnut .*\n?){2}/,
      );
    });

    it("names every sample up to a limit per type, then counts the rest", () => {
      const entries = many("shcs", NAMED_PER_TYPE + 5);
      const result = compareRecords(
        record(2, entries),
        record(2, moved(entries)),
      );
      const named = result.report
        .split("\n")
        .filter((l) => l.startsWith("    shcs "));
      expect(named).toHaveLength(NAMED_PER_TYPE);
      expect(result.report).toContain("shcs: 13 samples");
      expect(result.report).toContain("... and 5 more");
    });

    it("names every sample when there are no more than the limit", () => {
      const entries = many("shcs", NAMED_PER_TYPE);
      const result = compareRecords(
        record(2, entries),
        record(2, moved(entries)),
      );
      expect(result.report).not.toContain("more");
      expect(
        result.report.split("\n").filter((l) => l.startsWith("    shcs ")),
      ).toHaveLength(NAMED_PER_TYPE);
    });

    it("names only the types that moved", () => {
      const result = compareRecords(
        record(2, { ...many("bhcs", 2), ...many("dowel", 2) }),
        record(2, { ...moved(many("bhcs", 2)), ...many("dowel", 2) }),
      );
      expect(result.report).toContain("bhcs: 2 samples");
      expect(result.report).not.toContain("dowel:");
    });

    it("cuts a very long list of types after a number of them", () => {
      const entries = Object.fromEntries(
        Array.from({ length: 30 }, (_, i) => [
          `type${i} M3 1 null steel 40x40 r1 light`,
          hash("1"),
        ]),
      );
      const result = compareRecords(
        record(2, entries),
        record(2, moved(entries)),
      );
      expect(result.report).toContain("30 pictures moved");
      expect(result.report).toContain("... and 10 more types");
    });
  });
});
