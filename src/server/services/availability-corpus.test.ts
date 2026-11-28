import { beforeAll, describe, expect, it } from "vitest";
import { setupTestDb } from "../../../test/helpers/db";
import { makeLocation } from "../../../test/helpers/factories";
import type { Database } from "../db/types";
import { type AvailabilityLine, checkAvailability } from "./availability";
import corpus from "./availability-corpus.json";
import { createItem } from "./items";

/**
 * The parts-list corpus. Its first section has 20 items and 273 phrasings
 * with the truth for each; the later sections bring inventories of their own.
 * `only` lists the items a line may resolve to (ok or short); an empty list
 * means the line must not resolve (ambiguous or missing is right). `must` says
 * the line has to resolve to the one item in `only`. `before` is what the
 * check answered before words became strict. The items are the demo seed's
 * (scripts/cli/seed-demo.ts) plus eight more.
 */

type CorpusItem = {
  ref: string;
  name: string;
  spec?: string;
  material?: string;
  category?: string;
};
type CorpusCase = { q: string; only: string[]; must: boolean; why?: string };

type TrapItem = CorpusItem & {
  tags?: string[];
  tool?: boolean;
  brand?: string;
  /** A product code: the item gets a supplier link with it. */
  code?: string;
};

// An item is named by `ref`. The field is not called `key`: the secret scan
// in CI reads `"key": "some-long-slug"` as a possible API key.
it("names its items by ref, never by key", () => {
  expect(JSON.stringify(corpus)).not.toContain('"key":');
});

const corpusItems: CorpusItem[] = corpus.items;
const cases: CorpusCase[] = corpus.cases;
const trapItems: TrapItem[] = corpus.review.items;
const reviewCases: CorpusCase[] = corpus.review.cases;
const round2Items: TrapItem[] = corpus.round2.items;
const round2Cases: CorpusCase[] = corpus.round2.cases;
const itemSideItems: TrapItem[] = corpus.itemSide.items;
const itemSideCases: CorpusCase[] = corpus.itemSide.cases;
const everydayInventories: {
  name: string;
  items: TrapItem[];
  cases: CorpusCase[];
}[] = corpus.everyday.inventories;
const measureInventories: {
  name: string;
  items: TrapItem[];
  cases: CorpusCase[];
}[] = corpus.measure.inventories;
const measureReviewInventories: {
  name: string;
  items: TrapItem[];
  cases: CorpusCase[];
}[] = corpus.measureReview.inventories;
const reviewerInventories: {
  name: string;
  items: TrapItem[];
  cases: CorpusCase[];
}[] = corpus.reviewer.inventories;

const t = setupTestDb();
const ids = new Map<string, string>();
const keyOf = new Map<string, string>();
const TOOLS = new Set([
  "hex-driver-2.5mm",
  "hex-driver-3mm",
  "torx-driver-t10",
  "digital-calipers-150mm",
  "flush-cutters",
]);
const SUPPLIER_CODES: Record<string, string> = {
  "heat-set-insert-m3x5x4": "AB012",
  "socket-cap-screw-m3x23": "AA003",
};

beforeAll(async () => {
  const place = await makeLocation(t.db, { name: "Box 01" });
  for (const item of corpusItems) {
    const code = SUPPLIER_CODES[item.ref];
    const created = await createItem(
      t.db,
      {
        kind: TOOLS.has(item.ref) ? "tool" : "part",
        name: item.name,
        spec: item.spec,
        material: item.material,
        category: item.category,
        placement: {
          locationId: place.id,
          quantity: item.ref === "button-head-screw-m3x12" ? 0 : 100,
        },
        ...(code
          ? {
              supplier: {
                supplier: "Example store",
                productName: `Example part ${code}`,
                productCode: code,
                url: `https://store.example.com/p/${item.ref.replace(/[^a-z0-9]/g, "-")}`,
                packQty: 10,
              },
            }
          : {}),
      },
      "user:test",
    );
    ids.set(item.ref, created.id);
    keyOf.set(created.id, item.ref);
  }
});

/** The item a line resolved to, as a corpus ref; null when it did not resolve. */
const resolvedKey = (line: AvailabilityLine | undefined) =>
  line && (line.status === "ok" || line.status === "short") && line.itemId
    ? (keyOf.get(line.itemId) ?? "?")
    : null;

/** Runs the lines in requests of at most 100, as the API allows. */
async function run(
  queries: string[],
  db: Database = t.db,
): Promise<AvailabilityLine[]> {
  const out: AvailabilityLine[] = [];
  for (let i = 0; i < queries.length; i += 100) {
    const result = await checkAvailability(db, {
      lines: queries.slice(i, i + 100).map((query) => ({ query, quantity: 1 })),
    });
    out.push(...result.lines);
  }
  return out;
}

describe("the parts-list corpus", () => {
  it("has the 20 items and the 273 lines", () => {
    expect(corpusItems).toHaveLength(20);
    expect(cases).toHaveLength(273);
    expect(ids.size).toBe(20);
  });

  it("never resolves a line to an item outside its truth, and resolves every must line", async () => {
    const lines = await run(cases.map((c) => c.q));
    const wrong: string[] = [];
    const unresolvedMust: string[] = [];
    cases.forEach((c, i) => {
      const got = resolvedKey(lines[i]);
      if (got !== null && !c.only.includes(got)) {
        wrong.push(`${c.q} -> ${got}`);
      }
      if (c.must && got !== c.only[0]) {
        unresolvedMust.push(`${c.q} -> ${got ?? lines[i]?.status}`);
      }
    });
    expect(wrong).toEqual([]);
    expect(unresolvedMust).toEqual([]);
  });
});

// --- Properties over the corpus items ----------------------------------------------------

/** Words that change the kind of a part. */
const KIND_WORDS = [
  "lock",
  "nyloc",
  "flange",
  "wing",
  "countersunk",
  "pan",
  "ceramic",
  "stainless",
  "long",
  "thin",
  "jam",
  "threaded",
  "UV",
  "ZZ",
  "T",
  "U",
  "holder",
  "driver",
  "tool",
  "kit",
  "spring",
  "split",
  "fender",
  "square",
  "cap",
  "wide",
  "mini",
];

/** The words of an item's text: name, material, category and the letter-only tokens of its spec. */
function textWordsOf(item: CorpusItem): Set<string> {
  return new Set(
    [item.name, item.material, item.category, item.spec]
      .filter((x): x is string => !!x)
      .flatMap((x) => x.toLowerCase().split(/[^\p{L}\p{N}]+/u))
      .filter((w) => /^\p{L}+$/u.test(w)),
  );
}

/** A line with a product code is resolved by the code, whatever else it says. */
const hasProductCode = (q: string) => /AB012|AA003/i.test(q);

describe("properties over the corpus items", () => {
  it("a word the item does not have, put anywhere in a must line, never leaves it resolved to the item", async () => {
    const probes: { query: string; item: string; word: string }[] = [];
    for (const c of cases) {
      const item = corpusItems.find((i) => i.ref === c.only[0]);
      if (!c.must || !item || hasProductCode(c.q)) continue;
      const own = textWordsOf(item);
      const tokens = c.q.split(" ");
      for (const word of KIND_WORDS) {
        if (own.has(word.toLowerCase())) continue;
        const middle = Math.floor(tokens.length / 2);
        for (const at of new Set([0, middle, tokens.length])) {
          const inserted = [...tokens.slice(0, at), word, ...tokens.slice(at)];
          probes.push({ query: inserted.join(" "), item: item.ref, word });
        }
      }
    }
    expect(probes.length).toBeGreaterThan(5000);
    const lines = await run(probes.map((p) => p.query));
    const wrong = probes
      .filter((p, i) => resolvedKey(lines[i]) === p.item)
      .map((p) => p.query);
    expect(wrong).toEqual([]);
  }, 300_000);

  it("a line that names only a later dimension of an item never resolves to it", async () => {
    const probes: { query: string; item: string }[] = [];
    for (const item of corpusItems) {
      const spec = item.spec ?? "";
      const group = /^([A-Za-z#]*[\d/.-]*\d)((?:\s*[x×]\s*[\d/.]+)+)/u.exec(
        spec,
      );
      if (!group?.[2]) continue;
      const later = group[2]
        .split(/[x×]/u)
        .map((d) => d.trim())
        .filter(Boolean);
      const name = item.name.toLowerCase();
      for (const dim of later) {
        const inch = /^[#\d]+\/|^#/.test(group[1] ?? "");
        const unit = inch ? "inch" : "mm";
        for (const query of [
          `${dim} ${unit} ${name}`,
          `${dim}${unit === "mm" ? "mm" : " inch"} ${name}`,
          `${name} ${dim} ${unit}`,
        ]) {
          probes.push({ query, item: item.ref });
        }
      }
    }
    // Eight items have a group; the metric ones carry mm, the imperial ones inch.
    expect(probes.length).toBeGreaterThanOrEqual(30);
    const lines = await run(probes.map((p) => p.query));
    const wrong = probes
      .filter((p, i) => resolvedKey(lines[i]) === p.item)
      .map((p) => p.query);
    expect(wrong).toEqual([]);
  });

  it("a changed number in the spec never gives the item", async () => {
    const probes: { query: string; item: string }[] = [];
    for (const item of corpusItems) {
      const spec = item.spec;
      if (!spec) continue;
      for (const match of spec.matchAll(/\d+(?:\.\d+)?/g)) {
        const changed = spec.replace(/\d+(?:\.\d+)?/g, (value, offset) =>
          offset === match.index ? String(Number(value) + 1) : value,
        );
        probes.push({ query: `${item.name} ${changed}`, item: item.ref });
        probes.push({ query: `${changed} ${item.name}`, item: item.ref });
      }
    }
    expect(probes.length).toBeGreaterThanOrEqual(40);
    const lines = await run(probes.map((p) => p.query));
    const wrong = probes
      .filter((p, i) => resolvedKey(lines[i]) === p.item)
      .map((p) => p.query);
    expect(wrong).toEqual([]);
  });
});

// --- Counts and dimensions after a unit -------------------------------------------------

/** The size an item is looked up by: its first dimension, the unit it is in and the later dimensions. */
type OwnSize = {
  first: string;
  unit: "mm" | "in";
  later: string[];
  /** The name without its numbers: what the line says the part is. */
  words: string;
};

const wordsOfName = (name: string) =>
  name
    .toLowerCase()
    .replace(/\d[\w.]*/g, " ")
    .replace(/\bmm\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** The first dimension of an item that has one with a unit ("6×3 mm", "2.5 mm", "1/4-20×1", "Digital calipers 150 mm"); null for a thread such as "M3×12". */
function ownSize(item: CorpusItem): OwnSize | null {
  const spec = item.spec ?? "";
  const metric = /^(\d+(?:\.\d+)?)((?:\s*[x×]\s*\d+(?:\.\d+)?)*)\s*mm$/u.exec(
    spec,
  );
  if (metric?.[1]) {
    return {
      first: metric[1],
      unit: "mm",
      later: (metric[2] ?? "")
        .split(/[x×]/u)
        .map((d) => d.trim())
        .filter(Boolean),
      words: wordsOfName(item.name),
    };
  }
  const inch = /^(\d+\/\d+)-\d+(?:\s*[x×]\s*(\d+(?:\.\d+)?(?:\/\d+)?))?$/u.exec(
    spec,
  );
  if (inch?.[1]) {
    return {
      first: inch[1],
      unit: "in",
      later: inch[2] ? [inch[2]] : [],
      words: wordsOfName(item.name),
    };
  }
  const named = /(\d+(?:\.\d+)?)\s*mm/u.exec(item.name);
  if (named?.[1]) {
    return {
      first: named[1],
      unit: "mm",
      later: [],
      words: wordsOfName(item.name),
    };
  }
  return null;
}

/** Every number written in an item's text. */
const numbersOf = (item: CorpusItem) =>
  new Set(
    [item.name, item.spec, item.material, item.category]
      .filter((x): x is string => !!x)
      .flatMap((x) => x.match(/\d+(?:\.\d+)?/gu) ?? [])
      .map(Number),
  );

/**
 * "<first><unit> x <N>" in the ways it is typed. A unit of the other kind
 * (inches for a millimetre part) is no more the item's, so both are made.
 */
function afterUnitForms(size: OwnSize, n: string): string[] {
  const { first, words } = size;
  return [
    `${first}mm x ${n} ${words}`,
    `${first} mm x ${n} ${words}`,
    `${first}mm × ${n} ${words}`,
    `${first}MM x ${n} ${words}`,
    `${first}mm x${n} ${words}`,
    `${first}" x ${n} ${words}`,
    `${first} in x ${n} ${words}`,
    `${first} inch x ${n} ${words}`,
    `${first}in × ${n} ${words}`,
    `${first}” x ${n} ${words}`,
    // Punctuation, spacing, the other signs and a stray x change nothing.
    `${first}mm, x ${n} ${words}`,
    `(${first}mm) x ${n} ${words}`,
    `${first}mm  x  ${n} ${words}`,
    `${first}-mm x ${n} ${words}`,
    `${first}mm x ${n}x ${words}`,
    `${first}mm * ${n} ${words}`,
    `${first}mm X ${n} ${words}`,
    `${first}mm x ${n} pcs ${words}`,
    `${words} ${first}mm x ${n}`,
    `${words}, ${first} mm x ${n}`,
  ];
}

/** Does a line stay a line about a size, or does it end in a word a count can follow? */
const endsInWord = (q: string) => {
  const last = q.trim().split(/\s+/u).pop() ?? "";
  return (
    /\p{L}$/u.test(last) &&
    !/\d(?:mm|cm|m|in|inch|inches)$/iu.test(last) &&
    !/^(?:mm|cm|m|in|inch|inches)$/iu.test(last)
  );
};

/** What each must line is still, with a count written after it. */
const COUNT_SUFFIXES = [" x 4", " × 4", " (4)", " qty 4", ", 4 pcs"];

describe("counts and dimensions after a unit", () => {
  it("a x N after a number with a unit is a dimension the item must carry: no item resolves when it lacks N", async () => {
    const probes: { query: string; item: string }[] = [];
    for (const item of corpusItems) {
      const size = ownSize(item);
      if (!size) continue;
      const own = numbersOf(item);
      for (const n of ["1.5", "7", "13", "45"]) {
        if (own.has(Number(n))) continue;
        for (const query of afterUnitForms(size, n))
          probes.push({ query, item: item.ref });
      }
    }
    expect(probes.length).toBeGreaterThan(300);
    const lines = await run(probes.map((p) => p.query));
    const wrong = probes
      .filter((p, i) => resolvedKey(lines[i]) === p.item)
      .map((p) => p.query);
    expect(wrong).toEqual([]);
  });

  it("with a dimension the item carries, the line reads as the plain group", async () => {
    const probes: { query: string; plain: string; item: string }[] = [];
    for (const item of corpusItems) {
      const size = ownSize(item);
      const second = size?.later[0];
      if (!size || !second) continue;
      const { first, unit, words } = size;
      const plain = `${first} x ${second} ${unit} ${words}`;
      const typed =
        unit === "mm"
          ? [
              `${first}mm x ${second} ${words}`,
              `${first} mm x ${second} ${words}`,
              `${first}mm × ${second} ${words}`,
              `${first}MM x ${second} ${words}`,
              `${first}mm x${second} ${words}`,
            ]
          : [
              `${first}" x ${second} ${words}`,
              `${first} in x ${second} ${words}`,
              `${first} inch x ${second} ${words}`,
              `${first}in × ${second} ${words}`,
              `${first}” x ${second} ${words}`,
            ];
      for (const query of typed) probes.push({ query, plain, item: item.ref });
    }
    expect(probes.length).toBeGreaterThanOrEqual(10);
    const lines = await run(probes.flatMap((p) => [p.query, p.plain]));
    const different: string[] = [];
    let resolved = 0;
    probes.forEach((p, i) => {
      const got = resolvedKey(lines[2 * i]);
      const want = resolvedKey(lines[2 * i + 1]);
      if (got !== want || lines[2 * i]?.status !== lines[2 * i + 1]?.status)
        different.push(`${p.query} -> ${got}, but ${p.plain} -> ${want}`);
      if (got === p.item) resolved += 1;
    });
    expect(different).toEqual([]);
    // The plain lines do resolve for most of them: this is not all "missing".
    expect(resolved).toBeGreaterThanOrEqual(5);
  });

  it("a count written after a must line that ends in a word is still a count", async () => {
    const probes: { query: string; item: string }[] = [];
    for (const c of cases) {
      if (!c.must || !endsInWord(c.q)) continue;
      for (const suffix of COUNT_SUFFIXES)
        probes.push({ query: c.q + suffix, item: c.only[0] ?? "" });
    }
    expect(probes.length).toBeGreaterThan(300);
    const lines = await run(probes.map((p) => p.query));
    const lost = probes
      .filter((p, i) => resolvedKey(lines[i]) !== p.item)
      .map((p) => p.query);
    expect(lost).toEqual([]);
  });
});

// --- The reviewer's lines ------------------------------------------------------------------

describe("the reviewer's lines, with trap items in stock", () => {
  beforeAll(async () => {
    const place = await makeLocation(t.db, { name: "Box 02" });
    for (const item of trapItems) {
      const created = await createItem(
        t.db,
        {
          kind: item.tool ? "tool" : "part",
          name: item.name,
          spec: item.spec,
          material: item.material,
          category: item.category,
          tags: item.tags,
          placement: { locationId: place.id, quantity: 100 },
        },
        "user:test",
      );
      ids.set(item.ref, created.id);
      keyOf.set(created.id, item.ref);
    }
  }, 120_000);

  it("never resolves a line to an item outside its truth, and resolves every must line", async () => {
    expect(trapItems).toHaveLength(32);
    expect(reviewCases.length).toBeGreaterThan(500);
    const lines = await run(reviewCases.map((c) => c.q));
    const wrong: string[] = [];
    const unresolvedMust: string[] = [];
    reviewCases.forEach((c, i) => {
      const got = resolvedKey(lines[i]);
      if (got !== null && !c.only.includes(got)) {
        wrong.push(`${c.q} -> ${got}`);
      }
      if (c.must && got !== c.only[0]) {
        unresolvedMust.push(`${c.q} -> ${got ?? lines[i]?.status}`);
      }
    });
    expect(wrong).toEqual([]);
    expect(unresolvedMust).toEqual([]);
  });

  it("with every trap item in stock, a x N after a unit is still a dimension and a count after a word still a count", async () => {
    const everything: CorpusItem[] = [...corpusItems, ...trapItems];
    const missingN: { query: string; item: string }[] = [];
    const same: { query: string; plain: string }[] = [];
    for (const item of everything) {
      const size = ownSize(item);
      if (!size) continue;
      const own = numbersOf(item);
      for (const n of ["1.5", "7", "13", "45"]) {
        if (own.has(Number(n))) continue;
        for (const query of afterUnitForms(size, n))
          missingN.push({ query, item: item.ref });
      }
      const second = size.later[0];
      if (second) {
        const plain = `${size.first} x ${second} ${size.unit} ${size.words}`;
        const mark = size.unit === "mm" ? "mm" : '"';
        same.push(
          { query: `${size.first}${mark} x ${second} ${size.words}`, plain },
          {
            query: `${size.first} ${size.unit === "mm" ? "mm" : "in"} × ${second} ${size.words}`,
            plain,
          },
        );
      }
    }
    expect(missingN.length).toBeGreaterThan(500);
    const lines = await run([
      ...missingN.map((p) => p.query),
      ...same.flatMap((p) => [p.query, p.plain]),
    ]);
    const wrong = missingN
      .filter((p, i) => resolvedKey(lines[i]) === p.item)
      .map((p) => p.query);
    expect(wrong).toEqual([]);
    const offset = missingN.length;
    const different = same
      .filter(
        (_, i) =>
          resolvedKey(lines[offset + 2 * i]) !==
          resolvedKey(lines[offset + 2 * i + 1]),
      )
      .map((p) => p.query);
    expect(different).toEqual([]);

    const counted = reviewCases.filter((c) => c.must && endsInWord(c.q));
    const probes = counted.flatMap((c) =>
      COUNT_SUFFIXES.map((suffix) => ({
        query: c.q + suffix,
        item: c.only[0] ?? "",
      })),
    );
    const countLines = await run(probes.map((p) => p.query));
    const lost = probes
      .filter((p, i) => resolvedKey(countLines[i]) !== p.item)
      .map((p) => p.query);
    expect(lost).toEqual([]);
  }, 300_000);
});

// --- The second reviewer's lines ------------------------------------------------------------

/** Builds trap items in a database, in a place of their own. */
async function buildTrapItems(db: Database, place: string, list: TrapItem[]) {
  const where = await makeLocation(db, { name: place });
  for (const item of list) {
    const created = await createItem(
      db,
      {
        kind: item.tool ? "tool" : "part",
        name: item.name,
        spec: item.spec,
        material: item.material,
        category: item.category,
        brand: item.brand,
        tags: item.tags,
        placement: { locationId: where.id, quantity: 100 },
        ...(item.code
          ? {
              supplier: {
                supplier: "Example store",
                productName: `Example part ${item.code}`,
                productCode: item.code,
                url: `https://store.example.com/p/${item.ref.replace(/[^a-z0-9]/g, "-")}`,
                packQty: 10,
              },
            }
          : {}),
      },
      "user:test",
    );
    ids.set(item.ref, created.id);
    keyOf.set(created.id, item.ref);
  }
}

/** The lines the check got wrong, and the must lines it left unresolved. */
function judge(list: CorpusCase[], lines: AvailabilityLine[]) {
  const wrong: string[] = [];
  const unresolvedMust: string[] = [];
  list.forEach((c, i) => {
    const got = resolvedKey(lines[i]);
    if (got !== null && !c.only.includes(got)) wrong.push(`${c.q} -> ${got}`);
    if (c.must && got !== c.only[0])
      unresolvedMust.push(`${c.q} -> ${got ?? lines[i]?.status}`);
  });
  return { wrong, unresolvedMust };
}

describe("the second reviewer's lines, with more trap items in stock", () => {
  beforeAll(async () => {
    await buildTrapItems(t.db, "Box 03", round2Items);
  }, 120_000);

  it("never resolves a line to an item outside its truth, and resolves every must line", async () => {
    expect(round2Items).toHaveLength(33);
    expect(round2Cases.length).toBeGreaterThan(500);
    const lines = await run(round2Cases.map((c) => c.q));
    expect(judge(round2Cases, lines)).toEqual({
      wrong: [],
      unresolvedMust: [],
    });
  }, 300_000);

  it("an inch or foot mark after a lone number is a size in that unit, never a millimetre size", async () => {
    const lines = await run([
      '2.5" drill bit',
      "drill bit 2.5''",
      "6' disc magnet",
      '2" hinge',
      '1/4" hex bolt',
    ]);
    expect(resolvedKey(lines[0])).toBeNull();
    expect(resolvedKey(lines[1])).toBeNull();
    expect(resolvedKey(lines[2])).toBeNull();
    expect(resolvedKey(lines[3])).toBe("hinge-2in");
    expect(resolvedKey(lines[4])).toBe("hex-bolt-1/4-20x1");
  });

  it("a number in front of a unit the check does not convert is a size, not a count", async () => {
    const lines = await run([
      "10 uF capacitor",
      "5 V relay",
      "22 AWG hookup wire",
    ]);
    expect(lines.map(resolvedKey)).toEqual([null, null, null]);
  });
});

describe("specs typed in other forms", () => {
  const own = setupTestDb();

  beforeAll(async () => {
    await buildTrapItems(own.db, "Box 04", itemSideItems);
  }, 120_000);

  it("a size that is a later dimension never resolves, and the first dimension does", async () => {
    expect(itemSideItems).toHaveLength(15);
    const lines = await run(
      itemSideCases.map((c) => c.q),
      own.db,
    );
    expect(judge(itemSideCases, lines)).toEqual({
      wrong: [],
      unresolvedMust: [],
    });
  }, 120_000);
});

// --- Everyday lines ---------------------------------------------------------------------------

/**
 * What every inventory of an everyday section must hold: no line resolves
 * outside its truth, every must line resolves, a changed number never gives
 * the item, and an item typed as it is stored resolves to itself.
 */
function describeInventories(
  title: string,
  inventories: { name: string; items: TrapItem[]; cases: CorpusCase[] }[],
  counts: { items: number[]; cases: number[] },
): void {
  describe.each(inventories)(`${title}: the $name inventory`, (inventory) => {
    const own = setupTestDb();

    beforeAll(async () => {
      await buildTrapItems(own.db, "Box 05", inventory.items);
    }, 120_000);

    it("never resolves a line to an item outside its truth, and resolves every must line", async () => {
      expect(inventories.map((i) => i.items.length)).toEqual(counts.items);
      expect(inventories.map((i) => i.cases.length)).toEqual(counts.cases);
      const lines = await run(
        inventory.cases.map((c) => c.q),
        own.db,
      );
      expect(judge(inventory.cases, lines)).toEqual({
        wrong: [],
        unresolvedMust: [],
      });
    }, 120_000);

    it("a changed number never gives the item", async () => {
      const probes: { query: string; item: string }[] = [];
      for (const item of inventory.items) {
        const fields = [item.name, item.spec ?? ""];
        fields.forEach((field, which) => {
          for (const match of field.matchAll(/\d+(?:\.\d+)?/g)) {
            for (const change of [
              (n: number) => n + 1,
              (n: number) => n * 2 + 3,
            ]) {
              const index = match.index ?? 0;
              const changed = `${field.slice(0, index)}${change(Number(match[0]))}${field.slice(index + match[0].length)}`;
              const [name, spec] =
                which === 0 ? [changed, fields[1]] : [fields[0], changed];
              probes.push({ query: `${name} ${spec}`.trim(), item: item.ref });
              probes.push({ query: `${spec} ${name}`.trim(), item: item.ref });
            }
          }
        });
      }
      // More than 100 probes, or five for every item of a small inventory.
      expect(probes.length).toBeGreaterThan(
        inventory.items.length < 18 ? inventory.items.length * 5 : 100,
      );
      const lines = await run(
        probes.map((p) => p.query),
        own.db,
      );
      const wrong = probes
        .filter((p, i) => resolvedKey(lines[i]) === p.item)
        .map((p) => p.query);
      expect(wrong).toEqual([]);
    }, 120_000);

    it("an item typed as it is stored resolves to itself, with its units glued or spaced", async () => {
      const probes: { query: string; item: string }[] = [];
      for (const item of inventory.items) {
        const text = [item.name, item.spec].filter(Boolean).join(" ");
        for (const query of [
          text,
          text.replace(/(\d) (V|A|W|k|uF|mm|m|in)\b/g, "$1$2"),
          text.replace(/(\d)(V|A|W|k|uF|mm|m|in)\b/g, "$1 $2"),
        ]) {
          probes.push({ query, item: item.ref });
        }
      }
      const lines = await run(
        probes.map((p) => p.query),
        own.db,
      );
      const lost = probes
        .filter((p, i) => resolvedKey(lines[i]) !== p.item)
        .map((p) => p.query);
      expect(lost).toEqual([]);
    }, 120_000);
  });
}

describeInventories("everyday lines", everydayInventories, {
  items: [37, 18],
  cases: [156, 81],
});

// --- Measure words, names, ranges, mixed units, fractions ---------------------------------

describeInventories("measure lines", measureInventories, {
  items: [31, 12],
  cases: [132, 53],
});

// --- Lines that a review of the measure rules found wrong or too cautious ----------------------

describe.each(
  measureReviewInventories,
)("measure review lines: the $name inventory", (inventory) => {
  const own = setupTestDb();

  beforeAll(async () => {
    await buildTrapItems(own.db, "Box 07", inventory.items);
  }, 120_000);

  it("never resolves a line to an item outside its truth, and resolves every must line", async () => {
    expect(measureReviewInventories.map((i) => i.items.length)).toEqual([
      13, 10, 8, 10,
    ]);
    expect(measureReviewInventories.map((i) => i.cases.length)).toEqual([
      36, 22, 17, 16,
    ]);
    const lines = await run(
      inventory.cases.map((c) => c.q),
      own.db,
    );
    expect(judge(inventory.cases, lines)).toEqual({
      wrong: [],
      unresolvedMust: [],
    });
  }, 120_000);
});

// --- The fourth reviewer's everyday lines ---------------------------------------------------

describe.each(
  reviewerInventories,
)("reviewer lines: the $name inventory", (inventory) => {
  const own = setupTestDb();

  beforeAll(async () => {
    await buildTrapItems(own.db, "Box 06", inventory.items);
  }, 120_000);

  it("never resolves a line to an item outside its truth, and resolves every must line", async () => {
    expect(reviewerInventories.map((i) => i.cases.length)).toEqual([
      340, 253, 238, 110,
    ]);
    const lines = await run(
      inventory.cases.map((c) => c.q),
      own.db,
    );
    expect(judge(inventory.cases, lines)).toEqual({
      wrong: [],
      unresolvedMust: [],
    });
  }, 120_000);
});
