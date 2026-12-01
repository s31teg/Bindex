import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import type { printers } from "@/server/db/schema";
import { setSetting } from "@/server/services/settings";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import { makePrinter } from "../../../test/helpers/factories";
import {
  type FakeZebra,
  startFakeZebra,
} from "../../../test/helpers/fake-zebra";
import { printGlyphTest, printTestLabel } from "./printers";
import { setLargeLabels, setRoll } from "./rolls";
import { setZebraTimeouts } from "./zebra-client";

/**
 * Today's two test labels, through the service, byte for byte. The test label
 * and the character test of the 35 x 15 mm roll are recorded here in full (not
 * as hashes) for a plain and a tuned printer, at 8 and 12 dots/mm, with a long
 * and a short base URL, a long printer name and a stored 50 x 40 mm size. The
 * rest of the cases say that the setting and the roll the owner states change
 * none of them while the roll in is the 35 x 15 mm one.
 *
 * Write the fixture again only on purpose and only from code that is meant to
 * leave these labels as they are: BINDEX_WRITE_TEST_LABEL_PIN=1 (never under
 * CI). FIXTURE_SHA256 is the hash of the fixture file, so a rewritten fixture
 * fails here until this file says so, which a change that is not meant to
 * touch these labels must not do.
 */

const FIXTURE = fileURLToPath(
  new URL("../../../test/fixtures/test-labels-35x15.json", import.meta.url),
);
const FIXTURE_SHA256 =
  "cc6274ed710bdf784e1cbeb7f1dba8b2353c3e063073441b55e12ea44a6a051c";

const t = setupTestDb();

let restoreTimeouts: () => void;
beforeAll(() => {
  restoreTimeouts = setZebraTimeouts({
    connectMs: 500,
    idleMs: 200,
    hardMs: 600,
    sendMs: 1000,
    lingerMs: 30,
  });
});
afterAll(() => restoreTimeouts());

const fakes: FakeZebra[] = [];
afterEach(async () => {
  await Promise.all(fakes.splice(0).map((zebra) => zebra.close()));
});
beforeEach(() => resetData(t.db));

const BASE = "https://bindex.example.com";
const LONG_BASE = "https://bindex-workshop-inventory.example.com";

type Row = typeof printers.$inferInsert;
type Sent = { zpl: string; sent: string };

const TUNED: Partial<Row> = {
  offsetX: 6,
  offsetY: 3,
  qrYNudge: -4,
  qrMagnification: 2,
  glyphWidthRatio: "0.600",
  asciiFold: false,
};

interface Case {
  overrides?: Partial<Row>;
  base?: string;
  copies?: number;
  /** Runs after the printer exists: says the roll, turns the setting on or off. */
  setup?: (id: string) => Promise<void>;
}

/** Makes a printer on a fake and returns what each test sent, and what the service returned. */
async function press(
  which: "test" | "glyph",
  { overrides, base = BASE, copies, setup }: Case,
): Promise<Sent> {
  await resetData(t.db);
  await setSetting(t.db, "publicBaseUrl", base);
  const zebra = await startFakeZebra();
  fakes.push(zebra);
  const printer = await makePrinter(t.db, {
    name: "Workshop Zebra",
    port: zebra.port,
    ...overrides,
  });
  await setup?.(printer.id);
  const options = copies === undefined ? {} : { copies };
  const { zpl } =
    which === "test"
      ? await printTestLabel(t.db, printer.id, options)
      : await printGlyphTest(t.db, printer.id, options);
  expect(zebra.jobs).toHaveLength(1);
  return { zpl, sent: zebra.jobs[0]?.data ?? "" };
}

const CASES: Record<string, Case & { glyph?: false }> = {
  "8/plain": {},
  "8/tuned copies 2": { overrides: TUNED, copies: 2 },
  "12/plain": { overrides: { dpmm: 12 } },
  "8/v3": { base: LONG_BASE, glyph: false },
  "8/long name": {
    overrides: { name: "Établi Zebra ZD420 à l'atelier du fond" },
  },
  "8/stored 50x40": {
    overrides: { labelWidthMm: "50", labelHeightMm: "40" },
  },
};

/** Cases that must equal 8/plain: the roll the owner states changes nothing while it is the small one. */
const SAME_AS_PLAIN: Record<string, Case> = {
  "setting on, no roll said": {
    setup: () => setLargeLabels(t.db, true),
  },
  "on, roll said 50 x 40 then 35 x 15": {
    setup: async (id) => {
      await setLargeLabels(t.db, true);
      await setRoll(t.db, id, "50x40");
      await setRoll(t.db, id, "35x15");
    },
  },
  "on, roll 50 x 40, then the setting off": {
    setup: async (id) => {
      await setLargeLabels(t.db, true);
      await setRoll(t.db, id, "50x40");
      await setLargeLabels(t.db, false);
    },
  },
  "setting off, labelRolls written directly to 50 x 40": {
    setup: async (id) => {
      await setSetting(t.db, "labelRolls", { [id]: "50x40" });
    },
  },
};

type Fixture = Record<string, string>;

describe("today's test labels, through the service", () => {
  it("send the recorded bytes for each case", async () => {
    const got: Fixture = {};
    for (const [key, spec] of Object.entries(CASES)) {
      const test = await press("test", spec);
      expect(test.sent, `${key} test: what the printer got`).toBe(test.zpl);
      got[`test ${key}`] = test.sent;
      if (spec.glyph === false) continue;
      const glyph = await press("glyph", spec);
      expect(glyph.sent, `${key} glyph: what the printer got`).toBe(glyph.zpl);
      got[`glyph ${key}`] = glyph.sent;
    }
    if (
      process.env.BINDEX_WRITE_TEST_LABEL_PIN === "1" &&
      process.env.CI === undefined
    ) {
      writeFileSync(FIXTURE, `${JSON.stringify(got, null, 2)}\n`);
    }
    const fixture = JSON.parse(readFileSync(FIXTURE, "utf8")) as Fixture;
    expect(Object.keys(got)).toEqual(Object.keys(fixture));
    for (const key of Object.keys(fixture)) {
      expect(got[key], key).toBe(fixture[key]);
    }
  });

  it("holds a fixture that was not rewritten", () => {
    const bytes = readFileSync(FIXTURE);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(
      FIXTURE_SHA256,
    );
  });

  it.each(
    Object.entries(SAME_AS_PLAIN),
  )("%s: the same bytes as a plain printer", async (_name, spec) => {
    const fixture = JSON.parse(readFileSync(FIXTURE, "utf8")) as Fixture;
    expect((await press("test", spec)).sent).toBe(fixture["test 8/plain"]);
    expect((await press("glyph", spec)).sent).toBe(fixture["glyph 8/plain"]);
  });
});
