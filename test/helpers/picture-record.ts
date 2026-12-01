/**
 * The record of the pixel guard and the comparison of two records. Pure: it
 * draws nothing and reads no file, so it is tested without a picture
 * (test/helpers/picture-record.test.ts).
 *
 * A record is text. Its first line states the picture version of the code that
 * wrote it (`picture-version 2`); every other line is a key and two SHA-256
 * hashes, the two after the last spaces: the raw pixels the engine draws, and
 * the WebP file it encodes from them and stores (what is served for a year):
 *
 *     picture-version 2
 *     bhcs M3 8 null steel 40x40 r1 light <pixels hash> <encoded hash>
 *
 * The key is everything that makes a picture (type, thread, length, outside
 * diameter, finish, size, ratio, scheme) and no version.
 *
 * The version rule: a picture whose pixels or encoded file differ between the
 * base and the head is allowed only when the head's picture version is higher
 * than the base's. With the same version, any difference fails. A key in one
 * record only is listed, never a failure by itself.
 */

/** The first line of a record. */
export const VERSION_LINE = /^picture-version ([1-9]\d*)$/;

/** The two hashes of one picture. */
export type PictureHashes = {
  /** SHA-256 of the raw RGBA pixels. */
  pixels: string;
  /** SHA-256 of the WebP file as the engine encodes and stores it. */
  encoded: string;
};

export type PictureRecord = {
  /** PICTURE_VERSION of the code that wrote the record. */
  version: number;
  /** Key to hashes, in the order written. */
  hashes: ReadonlyMap<string, PictureHashes>;
};

/** What makes one picture, as the part of a record line before the hash. */
export function sampleKey(sample: {
  drawing: {
    type: string;
    thread: string | null;
    length: number | null;
    outerDiameter: number | null;
    material: string;
  };
  size: { width: number; height: number };
  ratio: number;
  scheme: string;
}): string {
  const { drawing, size, ratio, scheme } = sample;
  return `${drawing.type} ${drawing.thread} ${drawing.length} ${drawing.outerDiameter} ${drawing.material} ${size.width}x${size.height} r${ratio} ${scheme}`;
}

/** The type of a key: its first word. */
export function typeOfKey(key: string): string {
  const space = key.indexOf(" ");
  return space < 0 ? key : key.slice(0, space);
}

/** The text of a record. */
export function formatRecord(record: PictureRecord): string {
  const lines = [`picture-version ${record.version}`];
  for (const [key, hashes] of record.hashes) {
    lines.push(`${key} ${hashes.pixels} ${hashes.encoded}`);
  }
  return `${lines.join("\n")}\n`;
}

/** How to write a record, for the sentences below. */
const HOW_TO_WRITE =
  "Write a new one from the base code with the present test (PICTURE_BASELINE=write:<file> npx vitest run test/picture-baseline.test.ts), or run scripts/check-pictures.sh, which writes the base record itself.";

/** Reads a record; a sentence (an Error) says what is wrong with a record that cannot be read. */
export function parseRecord(text: string): PictureRecord {
  const lines = text.split(/\r?\n/);
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  const first = lines[0] ?? "";
  const version = VERSION_LINE.exec(first);
  if (!version) {
    throw new Error(
      `The record has no picture-version line, so it was written by the old test, whose lines carry no key and no version. ${HOW_TO_WRITE}`,
    );
  }
  const hashes = new Map<string, PictureHashes>();
  for (let index = 1; index < lines.length; index++) {
    const match = /^(.+) ([0-9a-f]{64}) ([0-9a-f]{64})$/.exec(lines[index]);
    if (!match) {
      throw new Error(
        `Line ${index + 1} of the record is not a key and two hashes (the pixels and the encoded file): "${lines[index].slice(0, 80)}". A record with one hash a line was written by an older test. ${HOW_TO_WRITE}`,
      );
    }
    if (hashes.has(match[1])) {
      throw new Error(
        `The record lists "${match[1]}" twice (line ${index + 1}).`,
      );
    }
    hashes.set(match[1], { pixels: match[2], encoded: match[3] });
  }
  return { version: Number(version[1]), hashes };
}

/** A picture that differs: `what` says which hash moved (the pixels, or the encoded file alone). */
export type Moved = {
  key: string;
  what: "pixels" | "encoding";
  base: PictureHashes;
  head: PictureHashes;
};

export type Comparison = {
  baseVersion: number;
  headVersion: number;
  /** Keys in both records whose pixels or encoded file differ. */
  moved: Moved[];
  /** Keys only in the head. */
  added: string[];
  /** Keys only in the base. */
  removed: string[];
  /** Keys in both records with the same pixels and the same encoded file. */
  same: number;
  /** The version rule's verdict. */
  ok: boolean;
  /** What to tell the person, in lines. */
  report: string;
};

/** Samples named per type before "and N more". */
export const NAMED_PER_TYPE = 8;
/** Types named in full before "and N more types". */
const MAX_TYPES = 20;

/** A sample to name, with what is to be said after its key (what moved). */
type Named = { key: string; note?: string };

/** Samples per type, in the order the types first appear. */
function byType(samples: readonly Named[]): Map<string, Named[]> {
  const groups = new Map<string, Named[]>();
  for (const sample of samples) {
    const type = typeOfKey(sample.key);
    const group = groups.get(type);
    if (group) group.push(sample);
    else groups.set(type, [sample]);
  }
  return groups;
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** The samples of a list, grouped by type, each group cut after NAMED_PER_TYPE. */
function grouped(samples: readonly Named[]): string[] {
  const lines: string[] = [];
  const groups = [...byType(samples)];
  for (const [type, members] of groups.slice(0, MAX_TYPES)) {
    lines.push(`  ${type}: ${plural(members.length, "sample", "samples")}`);
    for (const { key, note } of members.slice(0, NAMED_PER_TYPE))
      lines.push(note ? `    ${key} (${note})` : `    ${key}`);
    if (members.length > NAMED_PER_TYPE) {
      lines.push(`    ... and ${members.length - NAMED_PER_TYPE} more`);
    }
  }
  if (groups.length > MAX_TYPES) {
    lines.push(`  ... and ${groups.length - MAX_TYPES} more types`);
  }
  return lines;
}

/** The two records compared by the version rule. */
export function compareRecords(
  base: PictureRecord,
  head: PictureRecord,
): Comparison {
  const moved: Moved[] = [];
  const added: string[] = [];
  const removed: string[] = [];
  let same = 0;
  for (const [key, hashes] of head.hashes) {
    const before = base.hashes.get(key);
    if (before === undefined) added.push(key);
    else if (before.pixels !== hashes.pixels) {
      moved.push({ key, what: "pixels", base: before, head: hashes });
    } else if (before.encoded !== hashes.encoded) {
      moved.push({ key, what: "encoding", base: before, head: hashes });
    } else same++;
  }
  for (const key of base.hashes.keys()) {
    if (!head.hashes.has(key)) removed.push(key);
  }

  const raised = head.version > base.version;
  const ok = moved.length === 0 || raised;
  const lines: string[] = [];
  lines.push(
    `Picture version: base ${base.version}, head ${head.version}. ${plural(base.hashes.size, "picture", "pictures")} in the base, ${plural(head.hashes.size, "picture", "pictures")} in the head.`,
  );
  // Pixels first, then the encoding alone, each in list order, so that the cut
  // at NAMED_PER_TYPE never hides a picture that really changed under "and N more".
  const movedNamed: Named[] = [
    ...moved.filter((entry) => entry.what === "pixels"),
    ...moved.filter((entry) => entry.what === "encoding"),
  ].map((entry) => ({
    key: entry.key,
    note: entry.what === "pixels" ? "pixels" : "only the encoding",
  }));
  const addedNamed = added.map((key) => ({ key }));
  const removedNamed = removed.map((key) => ({ key }));
  const inPixels = moved.filter((entry) => entry.what === "pixels").length;
  const breakdown = `Of these, ${inPixels} moved in their pixels and ${moved.length - inPixels} only in their encoding (the WebP file the engine stores; its pixels are the same).`;
  if (moved.length === 0) {
    lines.push(
      `Nothing moved: ${plural(same, "picture", "pictures")} in both have the same pixels and the same encoded file.`,
    );
    if (raised) {
      lines.push(
        "The picture version was raised and no picture moved: every stored picture will be drawn again for nothing. Raise it only when a picture changes.",
      );
    }
  } else if (ok) {
    lines.push(
      `${plural(moved.length, "picture moved", "pictures moved")} and the picture version was raised (${base.version} to ${head.version}), so it is allowed. ${breakdown}`,
      ...grouped(movedNamed),
    );
  } else if (head.version < base.version) {
    lines.push(
      `FAILED: ${plural(moved.length, "picture moved", "pictures moved")} and the picture version went down (${base.version} to ${head.version}). A change to a picture needs a higher version, in PICTURE_VERSION (src/lib/part-picture/url.ts). ${breakdown} These moved:`,
      ...grouped(movedNamed),
    );
  } else {
    lines.push(
      `FAILED: ${plural(moved.length, "picture moved", "pictures moved")} and the picture version was not raised (it is ${head.version} in both). A stored picture is served for a year under its address, so a change to how a picture looks needs a higher PICTURE_VERSION (src/lib/part-picture/url.ts); if no picture should have moved, the change is wrong. ${breakdown} These moved:`,
      ...grouped(movedNamed),
    );
  }
  if (added.length > 0) {
    lines.push(
      `${plural(added.length, "new sample", "new samples")} (only in the head, not a failure):`,
      ...grouped(addedNamed),
    );
  }
  if (removed.length > 0) {
    lines.push(
      `${plural(removed.length, "sample", "samples")} removed (only in the base, not a failure):`,
      ...grouped(removedNamed),
    );
  }
  return {
    baseVersion: base.version,
    headVersion: head.version,
    moved,
    added,
    removed,
    same,
    ok,
    report: lines.join("\n"),
  };
}
