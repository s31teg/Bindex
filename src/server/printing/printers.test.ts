import { eq, getTableColumns } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import {
  DEFAULT_GLYPH_WIDTH_RATIO,
  DEFAULT_PRINTER_GLYPH_WIDTH_RATIO,
  PART_TEMPLATE,
} from "@/lib/labels";
import { printerFormats, printers } from "@/server/db/schema";
import {
  NotFoundError,
  UnavailableError,
  ValidationError,
} from "@/server/errors";
import { setSetting } from "@/server/services/settings";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import { makePrinter } from "../../../test/helpers/factories";
import {
  type FakeZebra,
  startFakeZebra,
} from "../../../test/helpers/fake-zebra";
import {
  applyMedia,
  assertOwnFormatName,
  calibrate,
  cancelAll,
  createPrinter,
  deletePrinter,
  expectedFormats,
  getDefaultPrinter,
  getPrinter,
  getStatus,
  installFormats,
  isLargeFormatName,
  isOwnFormatName,
  isValidHost,
  listInstalledFormats,
  listPrinters,
  MAX_RAW_LENGTH,
  printGlyphTest,
  printTestLabel,
  profileFor,
  removeFormats,
  sendRaw,
  testConnection,
  testLabelRoll,
  updatePrinter,
  verifyFormats,
} from "./printers";
import { setLargeLabels, setRoll } from "./rolls";
import { describeStatus, offlineStatus } from "./status";
import { setZebraTimeouts } from "./zebra-client";
import {
  buildLargeGlyphTestLabel,
  buildLargeTestLabel,
  formatName,
  listFormats,
} from "./zpl";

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
async function fake(options?: Parameters<typeof startFakeZebra>[0]) {
  const printer = await startFakeZebra(options);
  fakes.push(printer);
  return printer;
}
async function printerFor(
  zebra: FakeZebra,
  overrides: Partial<typeof printers.$inferInsert> = {},
) {
  return makePrinter(t.db, { port: zebra.port, ...overrides });
}
beforeEach(() => resetData(t.db));
afterEach(async () => {
  await Promise.all(fakes.splice(0).map((zebra) => zebra.close()));
});

/** createdAt can tie within a millisecond; the promotion order needs it to differ. */
const tick = () => new Promise((done) => setTimeout(done, 10));

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected a rejection");
}

describe("the glyph width ratio", () => {
  it("starts at the column default, which the code uses for a new printer and a preview without one", async () => {
    // The column default (schema.ts) and the constant behind the preview are
    // one number. The budgets' reference (0.60) is deliberately another.
    expect(getTableColumns(printers).glyphWidthRatio.default).toBe(
      DEFAULT_PRINTER_GLYPH_WIDTH_RATIO.toFixed(3),
    );
    expect(DEFAULT_PRINTER_GLYPH_WIDTH_RATIO).toBeLessThan(
      DEFAULT_GLYPH_WIDTH_RATIO,
    );
    const [row] = await t.db
      .insert(printers)
      .values({ name: "Fresh", host: "192.0.2.10" })
      .returning();
    expect(Number(row?.glyphWidthRatio)).toBe(
      DEFAULT_PRINTER_GLYPH_WIDTH_RATIO,
    );
  });
});

describe("isValidHost", () => {
  it.each([
    "192.0.2.10",
    "printer.example.com",
    "zebra",
    "printer.example",
    "2001:db8::1",
    "Printer.Example.COM",
  ])("accepts %s", (host) => {
    expect(isValidHost(host)).toBe(true);
  });

  it.each([
    "",
    "http://192.0.2.10",
    "192.0.2.10:9100",
    "192.0.2.256",
    "999.1.1.1",
    "has space.example.com",
    "-bad.example.com",
    "bad-.example.com",
    "under_score.example.com",
    "printer.example.com/path",
    "a..b",
  ])("rejects %j", (host) => {
    expect(isValidHost(host)).toBe(false);
  });
});

describe("create and validate", () => {
  it("makes the first printer the default and applies the column defaults", async () => {
    const printer = await createPrinter(t.db, {
      name: "  Workshop ZD420 ",
      host: "192.0.2.10",
    });
    expect(printer).toMatchObject({
      name: "Workshop ZD420",
      host: "192.0.2.10",
      port: 9100,
      dpmm: 8,
      labelWidthMm: "35",
      labelHeightMm: "15",
      mediaTracking: "gap",
      isDefault: true,
      useStoredFormats: true,
      offsetX: 0,
    });
  });

  it("stores label sizes and the glyph ratio in the numeric columns", async () => {
    const printer = await createPrinter(t.db, {
      name: "A",
      host: "zebra.example",
      labelWidthMm: 35.5,
      labelHeightMm: "15",
      glyphWidthRatio: 0.58,
      dpmm: 12,
      darkness: 20,
      speed: 3,
      offsetX: 4,
      offsetY: 2,
      qrYNudge: -3,
      qrMagnification: 4,
    });
    expect(printer).toMatchObject({
      labelWidthMm: "35.5",
      labelHeightMm: "15",
      glyphWidthRatio: "0.580",
      dpmm: 12,
      darkness: 20,
      speed: 3,
      offsetX: 4,
      offsetY: 2,
      qrYNudge: -3,
      qrMagnification: 4,
    });
  });

  it.each([
    ["a bad host", { host: "http://192.0.2.10" }],
    ["an empty name", { name: "  " }],
    ["port 0", { port: 0 }],
    ["port 65536", { port: 65_536 }],
    ["a fractional port", { port: 9100.5 }],
    ["7 dots/mm", { dpmm: 7 }],
    ["darkness 31", { darkness: 31 }],
    ["darkness -1", { darkness: -1 }],
    ["offset x 81", { offsetX: 81 }],
    ["offset y 81", { offsetY: 81 }],
    ["a negative home offset (^LH cannot express it)", { offsetX: -1 }],
    ["qr nudge -81", { qrYNudge: -81 }],
    ["qr nudge 81", { qrYNudge: 81 }],
    ["an unknown media mode", { mediaTracking: "web" }],
    ["a zero label width", { labelWidthMm: 0 }],
    ["a text label height", { labelHeightMm: "tall" }],
    ["glyph ratio 0", { glyphWidthRatio: 0 }],
  ] as const)("rejects %s", async (_name, bad) => {
    const error = await rejection(
      createPrinter(t.db, { name: "P", host: "192.0.2.10", ...bad } as never),
    );
    expect(error).toBeInstanceOf(ValidationError);
    expect(await t.db.select().from(printers)).toHaveLength(0);
  });

  it("accepts the edge values", async () => {
    const printer = await createPrinter(t.db, {
      name: "Edges",
      host: "192.0.2.10",
      port: 65_535,
      darkness: 30,
      offsetX: 80,
      offsetY: 80,
      // The QR starts 22 dots down at 8 dots/mm: -22 puts it at the top edge.
      qrYNudge: -22,
    });
    expect(printer).toMatchObject({
      port: 65_535,
      darkness: 30,
      offsetX: 80,
      qrYNudge: -22,
    });
  });

  it.each([
    ["a nudge that moves the QR above the label", { qrYNudge: -23 }],
    ["a nudge that moves the QR off the bottom", { qrYNudge: 24 }],
    ["a module size that crowds the text", { qrMagnification: 4 }],
    [
      "a module size that runs off the label",
      { qrMagnification: 4, qrYNudge: 10 },
    ],
    [
      "a 12 dots/mm module size above the quiet-zone limit",
      { dpmm: 12 as const, qrMagnification: 5 },
    ],
  ] as const)("refuses %s, at 8 dots/mm unless stated", async (_name, bad) => {
    const error = await rejection(
      createPrinter(t.db, { name: "P", host: "192.0.2.10", ...bad } as never),
    );
    expect(error).toBeInstanceOf(ValidationError);
    expect(await t.db.select().from(printers)).toHaveLength(0);
  });

  it("refuses the same on update, and leaves the row alone", async () => {
    const printer = await createPrinter(t.db, {
      name: "P",
      host: "192.0.2.10",
    });
    for (const bad of [{ qrYNudge: -58 }, { qrMagnification: 4 }]) {
      expect(
        await rejection(updatePrinter(t.db, printer.id, bad)),
      ).toBeInstanceOf(ValidationError);
    }
    expect(await getPrinter(t.db, printer.id)).toMatchObject({
      qrYNudge: 0,
      qrMagnification: 3,
    });
    const ok = await updatePrinter(t.db, printer.id, {
      dpmm: 12,
      qrMagnification: 4,
    });
    expect(ok.qrMagnification).toBe(4);
  });
});

describe("the default printer", () => {
  const defaults = async () =>
    (await t.db.select().from(printers)).filter((row) => row.isDefault);

  it("a second printer is not the default; asking for it moves the default", async () => {
    const first = await createPrinter(t.db, {
      name: "One",
      host: "192.0.2.10",
    });
    const second = await createPrinter(t.db, {
      name: "Two",
      host: "192.0.2.11",
    });
    expect(second.isDefault).toBe(false);
    const third = await createPrinter(t.db, {
      name: "Three",
      host: "192.0.2.12",
      isDefault: true,
    });
    expect(third.isDefault).toBe(true);
    expect((await defaults()).map((row) => row.id)).toEqual([third.id]);
    expect((await getPrinter(t.db, first.id)).isDefault).toBe(false);
    expect((await getDefaultPrinter(t.db))?.id).toBe(third.id);
  });

  it("updating isDefault moves it, leaving exactly one", async () => {
    const first = await createPrinter(t.db, {
      name: "One",
      host: "192.0.2.10",
    });
    const second = await createPrinter(t.db, {
      name: "Two",
      host: "192.0.2.11",
    });
    await updatePrinter(t.db, second.id, { isDefault: true });
    expect((await defaults()).map((row) => row.id)).toEqual([second.id]);
    // Setting it again is harmless.
    await updatePrinter(t.db, second.id, { isDefault: true });
    expect(await defaults()).toHaveLength(1);
    // The old default cannot simply be switched off.
    const error = await rejection(
      updatePrinter(t.db, second.id, { isDefault: false }),
    );
    expect(error).toBeInstanceOf(ValidationError);
    expect((await getPrinter(t.db, first.id)).isDefault).toBe(false);
    expect(await defaults()).toHaveLength(1);
  });

  it("deleting the default promotes the oldest remaining printer", async () => {
    const first = await createPrinter(t.db, {
      name: "One",
      host: "192.0.2.10",
    });
    await tick();
    const second = await createPrinter(t.db, {
      name: "Two",
      host: "192.0.2.11",
    });
    await tick();
    await createPrinter(t.db, { name: "Three", host: "192.0.2.12" });
    await deletePrinter(t.db, first.id);
    expect((await defaults()).map((row) => row.id)).toEqual([second.id]);
  });

  it("deleting the last printer leaves none, and the next one is the default again", async () => {
    const only = await createPrinter(t.db, { name: "One", host: "192.0.2.10" });
    await deletePrinter(t.db, only.id);
    expect(await listPrinters(t.db)).toEqual([]);
    expect(await getDefaultPrinter(t.db)).toBeNull();
    const again = await createPrinter(t.db, {
      name: "Two",
      host: "192.0.2.11",
    });
    expect(again.isDefault).toBe(true);
  });

  it("lists the default first", async () => {
    await createPrinter(t.db, { name: "Alpha", host: "192.0.2.10" });
    await createPrinter(t.db, {
      name: "Bravo",
      host: "192.0.2.11",
      isDefault: true,
    });
    expect((await listPrinters(t.db)).map((row) => row.name)).toEqual([
      "Bravo",
      "Alpha",
    ]);
  });
});

describe("update and delete", () => {
  it("changes only the fields given", async () => {
    const created = await createPrinter(t.db, {
      name: "One",
      host: "192.0.2.10",
      offsetX: 5,
      darkness: 12,
    });
    const updated = await updatePrinter(t.db, created.id, { name: "Renamed" });
    expect(updated).toMatchObject({
      name: "Renamed",
      host: "192.0.2.10",
      offsetX: 5,
      darkness: 12,
      port: 9100,
      dpmm: 8,
    });
    const cleared = await updatePrinter(t.db, created.id, { darkness: null });
    expect(cleared.darkness).toBeNull();
    const same = await updatePrinter(t.db, created.id, {});
    expect(same.id).toBe(created.id);
  });

  it("validates updates and reports unknown printers", async () => {
    const created = await createPrinter(t.db, {
      name: "One",
      host: "192.0.2.10",
    });
    expect(
      await rejection(updatePrinter(t.db, created.id, { port: 0 })),
    ).toBeInstanceOf(ValidationError);
    expect(
      await rejection(
        updatePrinter(t.db, "6f1c1d1e-0000-4000-8000-000000000000", {
          name: "x",
        }),
      ),
    ).toBeInstanceOf(NotFoundError);
    expect(await rejection(getPrinter(t.db, "not-a-uuid"))).toBeInstanceOf(
      NotFoundError,
    );
    expect(await rejection(deletePrinter(t.db, "not-a-uuid"))).toBeInstanceOf(
      NotFoundError,
    );
  });

  it("deleting a printer removes its format records", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    await installFormats(t.db, printer.id);
    expect(await listInstalledFormats(t.db, printer.id)).toHaveLength(7);
    await deletePrinter(t.db, printer.id);
    expect(await t.db.select().from(printerFormats)).toHaveLength(0);
  });
});

describe("profileFor", () => {
  it("passes the row's values and treats the default module size as the template's own", async () => {
    const stored = await makePrinter(t.db, {
      dpmm: 12,
      qrMagnification: 3,
      offsetX: 2,
      qrYNudge: -1,
      darkness: 18,
    });
    const profile = profileFor(stored);
    expect(profile).toMatchObject({
      name: stored.name,
      dpmm: 12,
      labelWidthMm: "35",
      labelHeightMm: "15",
      mediaTracking: "gap",
      darkness: 18,
      offsetX: 2,
      qrYNudge: -1,
      qrMagnification: null,
    });
    const override = await makePrinter(t.db, { qrMagnification: 4 });
    expect(profileFor(override).qrMagnification).toBe(4);
  });
});

describe("testConnection", () => {
  it("reads the printer's identity, stores it and updates the resolution", async () => {
    const zebra = await fake({ state: { dpmm: 12, model: "ZD420-300dpi" } });
    const printer = await printerFor(zebra, { dpmm: 8 });
    const result = await testConnection(t.db, printer.id);
    expect(result).toMatchObject({
      ok: true,
      model: "ZD420-300dpi",
      firmware: "V84.20.18Z",
      dpmm: 12,
      memoryKb: 65_536,
      dpmmChanged: true,
      warnings: [],
      error: null,
    });
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    const row = await getPrinter(t.db, printer.id);
    expect(row.dpmm).toBe(12);
    expect(row.lastSeenAt).toBeInstanceOf(Date);
    expect(row.lastInfo).toMatchObject({
      model: "ZD420-300dpi",
      firmware: "V84.20.18Z",
      dpmm: 12,
    });
  });

  it("leaves the resolution alone when it already matches", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra, { dpmm: 8 });
    const result = await testConnection(t.db, printer.id);
    expect(result).toMatchObject({ ok: true, dpmm: 8, dpmmChanged: false });
  });

  it("does not adopt a resolution Bindex cannot print at, and says so", async () => {
    const zebra = await fake({ state: { dpmm: 24 } });
    const printer = await printerFor(zebra, { dpmm: 8 });
    const result = await testConnection(t.db, printer.id);
    expect(result.ok).toBe(true);
    expect(result.dpmmChanged).toBe(false);
    expect(result.warnings[0]).toContain("24 dots/mm");
    expect((await getPrinter(t.db, printer.id)).dpmm).toBe(8);
  });

  it("reports a refused connection as a result naming the address", async () => {
    const zebra = await fake({ mode: "refuse" });
    const printer = await printerFor(zebra);
    const result = await testConnection(t.db, printer.id);
    expect(result.ok).toBe(false);
    expect(result.error).toContain(`Printer at 127.0.0.1:${zebra.port}`);
    expect((await getPrinter(t.db, printer.id)).lastSeenAt).toBeNull();
  });

  it("reports a printer that connects but says nothing", async () => {
    const zebra = await fake({ state: { silent: ["~HI"] } });
    const printer = await printerFor(zebra);
    const result = await testConnection(t.db, printer.id);
    expect(result.ok).toBe(false);
    expect(result.error).toContain("did not say what it is");
  });

  it("throws NotFoundError for an unknown printer", async () => {
    expect(
      await rejection(
        testConnection(t.db, "6f1c1d1e-0000-4000-8000-000000000000"),
      ),
    ).toBeInstanceOf(NotFoundError);
  });
});

describe("getStatus", () => {
  it("is ready for a healthy printer, and stores the status", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const status = await getStatus(t.db, printer.id);
    expect(status).toMatchObject({
      reachable: true,
      state: "ready",
      summary: "Ready",
      labelLengthMm: 15,
    });
    const row = await getPrinter(t.db, printer.id);
    expect(row.lastStatus).toMatchObject({ state: "ready" });
    expect(row.lastSeenAt).toBeInstanceOf(Date);
  });

  it("treats silence on ~HS as a fault and asks ~HQES why", async () => {
    const zebra = await fake({ mode: "silent-on-status" });
    const printer = await printerFor(zebra);
    const status = await getStatus(t.db, printer.id);
    expect(status.state).toBe("attention");
    expect(status.silentOnStatus).toBe(true);
    expect(status.problems.map((problem) => problem.code)).toEqual([
      "media-out",
    ]);
    // It really did ask ~HQES.
    expect(zebra.jobs.flatMap((job) => job.commands)).toContain("~HQES");
  });

  it("still flags a fault when both ~HS and ~HQES are silent", async () => {
    const zebra = await fake({
      mode: "silent-on-status",
      state: { silent: ["~HQES"] },
    });
    const printer = await printerFor(zebra);
    const status = await getStatus(t.db, printer.id);
    expect(status.problems.map((problem) => problem.code)).toEqual([
      "no-status-reply",
    ]);
  });

  const faults: Array<[string, (z: FakeZebra) => void, string]> = [
    [
      "paper out",
      (z) => {
        z.state.status.paperOut = true;
      },
      "media-out",
    ],
    [
      "paused",
      (z) => {
        z.state.status.paused = true;
      },
      "paused",
    ],
    [
      "head open",
      (z) => {
        z.state.status.headOpen = true;
      },
      "head-open",
    ],
    [
      "buffer full",
      (z) => {
        z.state.status.bufferFull = true;
      },
      "buffer-full",
    ],
    [
      "over temperature",
      (z) => {
        z.state.status.overTemperature = true;
      },
      "head-hot",
    ],
    [
      "cutter fault",
      (z) => {
        z.state.errors.cutterFault = true;
      },
      "cutter-fault",
    ],
    [
      "ribbon out when printing with a ribbon",
      (z) => {
        z.state.status.thermalTransfer = true;
        z.state.status.ribbonOut = true;
      },
      "ribbon-out",
    ],
  ];
  it.each(faults)("decodes %s", async (_name, setUp, code) => {
    const zebra = await fake();
    setUp(zebra);
    const printer = await printerFor(zebra);
    const status = await getStatus(t.db, printer.id);
    expect(status.state).toBe("attention");
    expect(status.problems.map((problem) => problem.code)).toContain(code);
  });

  it("reports warnings without calling it a fault", async () => {
    const zebra = await fake();
    zebra.state.warnings.needsCalibration = true;
    zebra.state.warnings.paperNearEnd = true;
    const printer = await printerFor(zebra);
    const status = await getStatus(t.db, printer.id);
    expect(status.state).toBe("ready");
    expect(status.warnings.map((warning) => warning.code)).toEqual([
      "needs-calibration",
      "paper-near-end",
    ]);
  });

  it("reports an unreachable printer as offline rather than throwing", async () => {
    const zebra = await fake({ mode: "refuse" });
    const printer = await printerFor(zebra);
    const status = await getStatus(t.db, printer.id);
    expect(status).toMatchObject({ reachable: false, state: "offline" });
    expect(status.summary).toContain(`127.0.0.1:${zebra.port}`);
    const row = await getPrinter(t.db, printer.id);
    expect(row.lastStatus).toMatchObject({ state: "offline" });
    expect(row.lastSeenAt).toBeNull();
  });
});

describe("installFormats and verifyFormats", () => {
  it("installs all seven formats, records their hashes, and verifies clean", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const result = await installFormats(t.db, printer.id);
    expect(result.verified).toBe(true);
    expect(result.bytesFree).toBe(52_428_800);
    expect(result.formats.map((format) => format.name).sort()).toEqual([
      "BXL1A",
      "BXL1B",
      "BXL1C",
      "BXP1A",
      "BXP1B",
      "BXP1C",
      "BXT1A",
    ]);
    expect([...zebra.state.files.keys()].sort()).toEqual(
      result.formats.map((format) => `E:${format.name}.ZPL`).sort(),
    );
    // The stored text is the generator's format text.
    const expected = listFormats(profileFor(printer));
    for (const format of expected) {
      expect(zebra.state.files.get(`E:${format.name}.ZPL`)).toBe(
        format.zpl.slice(0, format.zpl.indexOf("^XZ") + 3),
      );
    }
    const rows = await listInstalledFormats(t.db, printer.id);
    expect(rows.map((row) => [row.formatName, row.layoutHash])).toEqual(
      expected
        .map((format) => [format.name, format.hash] as const)
        .sort((a, b) => a[0].localeCompare(b[0])),
    );
    expect(rows.every((row) => row.verifiedAt !== null)).toBe(true);

    const verify = await verifyFormats(t.db, printer.id);
    expect(verify.missing).toEqual([]);
    expect(verify.stale).toEqual([]);
    expect(verify.extra).toEqual([]);
    expect(verify.ok).toHaveLength(7);
  });

  it("sends the formats in one write, to E: only", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    await installFormats(t.db, printer.id);
    const writes = zebra.jobs.filter((job) => job.data.includes("^DF"));
    expect(writes).toHaveLength(1);
    expect(writes[0]?.data.match(/\^DFE:/g)).toHaveLength(7);
    expect(writes[0]?.data).not.toMatch(/\^DF[RBA]:/);
  });

  it("can install just some formats", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const result = await installFormats(t.db, printer.id, { only: ["BXP1A"] });
    expect(result.formats.map((format) => format.name)).toEqual(["BXP1A"]);
    expect([...zebra.state.files.keys()]).toEqual(["E:BXP1A.ZPL"]);
  });

  it("verify finds missing formats and forgets their records", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    await installFormats(t.db, printer.id);
    zebra.state.files.delete("E:BXP1B.ZPL");
    zebra.state.files.delete("E:BXT1A.ZPL");
    const verify = await verifyFormats(t.db, printer.id);
    expect(verify.missing.sort()).toEqual(["BXP1B", "BXT1A"]);
    expect(verify.ok).toHaveLength(5);
    const rows = await listInstalledFormats(t.db, printer.id);
    expect(rows.map((row) => row.formatName)).not.toContain("BXP1B");
  });

  it("verify finds every format stale after the layout changes", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    await installFormats(t.db, printer.id);
    await updatePrinter(t.db, printer.id, { offsetX: 4 });
    const verify = await verifyFormats(t.db, printer.id);
    expect(verify.stale).toHaveLength(7);
    expect(verify.ok).toEqual([]);
    // Reinstalling clears it.
    await installFormats(t.db, printer.id);
    expect((await verifyFormats(t.db, printer.id)).ok).toHaveLength(7);
  });

  it("a name or darkness change does not make formats stale", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    await installFormats(t.db, printer.id);
    await updatePrinter(t.db, printer.id, { name: "Renamed", darkness: 25 });
    expect((await verifyFormats(t.db, printer.id)).ok).toHaveLength(7);
  });

  it("verify treats a file on the printer with no record as stale, and lists old layouts as extra", async () => {
    const zebra = await fake({
      state: {
        files: {
          "E:BXP1A.ZPL": "^XA^DFE:BXP1A.ZPL^FS^XZ",
          "E:BXP0A.ZPL": "^XA^XZ",
        },
      },
    });
    const printer = await printerFor(zebra);
    const verify = await verifyFormats(t.db, printer.id);
    expect(verify.stale).toEqual(["BXP1A"]);
    expect(verify.extra).toEqual(["BXP0A"]);
    expect(verify.missing).toHaveLength(6);
  });

  it("verify throws when the directory query is not answered", async () => {
    const zebra = await fake({ state: { silent: ["^HW"] } });
    const printer = await printerFor(zebra);
    const error = await rejection(verifyFormats(t.db, printer.id));
    expect(error).toBeInstanceOf(UnavailableError);
    expect((error as Error).message).toContain(`127.0.0.1:${zebra.port}`);
  });

  it("install records formats as unverified when the directory cannot be read back", async () => {
    const zebra = await fake({ state: { silent: ["^HW"] } });
    const printer = await printerFor(zebra);
    const result = await installFormats(t.db, printer.id);
    expect(result.verified).toBe(false);
    const rows = await listInstalledFormats(t.db, printer.id);
    expect(rows).toHaveLength(7);
    expect(rows.every((row) => row.verifiedAt === null)).toBe(true);
  });

  it("install fails loudly when the printer does not keep the formats", async () => {
    const zebra = await fake({ state: { flashFull: true } });
    const printer = await printerFor(zebra);
    const error = await rejection(installFormats(t.db, printer.id));
    expect(error).toBeInstanceOf(UnavailableError);
    expect((error as Error).message).toContain("did not keep");
    expect(await listInstalledFormats(t.db, printer.id)).toEqual([]);
  });

  it("install and verify throw UnavailableError when the printer is off", async () => {
    const zebra = await fake({ mode: "refuse" });
    const printer = await printerFor(zebra);
    expect(await rejection(installFormats(t.db, printer.id))).toBeInstanceOf(
      UnavailableError,
    );
    expect(await rejection(verifyFormats(t.db, printer.id))).toBeInstanceOf(
      UnavailableError,
    );
  });

  it("formats for a 12 dots/mm printer differ from the 8 dots/mm ones", async () => {
    const eight = await printerFor(await fake(), { dpmm: 8 });
    const twelve = await printerFor(await fake(), { dpmm: 12 });
    const a = listFormats(profileFor(eight)).find((f) => f.name === "BXP1A");
    const b = listFormats(profileFor(twelve)).find((f) => f.name === "BXP1A");
    expect(a?.hash).not.toBe(b?.hash);
    expect(formatName(PART_TEMPLATE, "A")).toBe("BXP1A");
  });
});

describe("removeFormats", () => {
  const foreign = {
    "E:MYLABEL.ZPL": "^XA^DFE:MYLABEL.ZPL^FS^XZ",
    "E:SHIPPING.ZPL": "^XA^DFE:SHIPPING.ZPL^FS^XZ",
    "E:BOX.ZPL": "^XA^XZ",
    "E:AXP1A.ZPL": "^XA^XZ",
    "R:BXP1A.ZPL": "^XA^XZ",
  };

  it("removes Bindex's formats and leaves other people's files alone", async () => {
    const zebra = await fake({ state: { files: foreign } });
    const printer = await printerFor(zebra);
    await installFormats(t.db, printer.id);
    expect(zebra.state.files.size).toBe(12);
    const result = await removeFormats(t.db, printer.id);
    expect(result.directoryAnswered).toBe(true);
    expect(result.removed).toHaveLength(7);
    expect([...zebra.state.files.keys()].sort()).toEqual(
      Object.keys(foreign).sort(),
    );
    expect(await listInstalledFormats(t.db, printer.id)).toEqual([]);
  });

  it("never sends a wildcard delete and never names a file that does not start with BX", async () => {
    const zebra = await fake({ state: { files: foreign } });
    const printer = await printerFor(zebra);
    await installFormats(t.db, printer.id);
    zebra.clearJobs();
    await removeFormats(t.db, printer.id);
    const deletes = zebra.jobs
      .flatMap((job) => job.commands)
      .flatMap((command) => [...command.matchAll(/\^ID([^^]*)/g)])
      .map((match) => match[1] ?? "");
    expect(deletes).toHaveLength(7);
    for (const target of deletes) {
      expect(target).not.toMatch(/[*?]/);
      expect(target).toMatch(/^E:BX[A-Z0-9]{1,6}\.ZPL$/);
    }
  });

  it("also removes an old-layout BX file it finds listed", async () => {
    const zebra = await fake({
      state: { files: { ...foreign, "E:BXP0A.ZPL": "^XA^XZ" } },
    });
    const printer = await printerFor(zebra);
    const result = await removeFormats(t.db, printer.id);
    expect(result.removed).toEqual(["BXP0A"]);
    expect(zebra.state.files.has("E:BXP0A.ZPL")).toBe(false);
    expect(zebra.state.files.has("E:MYLABEL.ZPL")).toBe(true);
  });

  it("leaves a foreign BX-prefixed file alone, whatever its length, and reports it", async () => {
    const zebra = await fake({
      state: {
        files: {
          ...foreign,
          "E:BXLABELS1.ZPL": "^XA^XZ",
          "E:BXLABELS.ZPL": "^XA^XZ",
          "E:BXP0A.ZPL": "^XA^XZ",
        },
      },
    });
    const printer = await printerFor(zebra);
    await installFormats(t.db, printer.id);
    const result = await removeFormats(t.db, printer.id);
    expect(result.extra).toEqual(["BXLABELS", "BXLABELS1"]);
    expect(result.removed).toContain("BXP0A");
    expect(result.removed).not.toContain("BXLABELS");
    expect(zebra.state.files.has("E:BXLABELS1.ZPL")).toBe(true);
    expect(zebra.state.files.has("E:BXLABELS.ZPL")).toBe(true);
    expect(zebra.state.files.has("E:BXP0A.ZPL")).toBe(false);
    expect(zebra.state.files.has("E:BXP1A.ZPL")).toBe(false);
  });

  it("still deletes by exact name when the directory cannot be read", async () => {
    const zebra = await fake({ state: { files: foreign, silent: ["^HW"] } });
    const printer = await printerFor(zebra);
    await installFormats(t.db, printer.id);
    const result = await removeFormats(t.db, printer.id);
    expect(result.directoryAnswered).toBe(false);
    expect(result.removed).toHaveLength(7);
    expect([...zebra.state.files.keys()].sort()).toEqual(
      Object.keys(foreign).sort(),
    );
  });

  it("assertOwnFormatName refuses anything but BX names", () => {
    for (const ok of ["BXP1A", "BXT1A", "BXP0A"]) {
      expect(() => assertOwnFormatName(ok)).not.toThrow();
    }
    for (const bad of [
      "",
      "*",
      "BX",
      "MYLABEL",
      "bxp1a",
      "BXP1A.ZPL",
      "BX*",
      "AXP1A",
      "E:BXP1A",
      "BXTOOLONGNAME",
      "BXLABELS",
      "BXLABELS1",
      "BXP1D",
      "BXX1A",
      "BXP1",
    ]) {
      expect(() => assertOwnFormatName(bad)).toThrow(ValidationError);
    }
  });
});

describe("media, calibration and cancel", () => {
  it("applyMedia sends the set-up, with ^JUS only when persisting", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra, {
      darkness: 18,
      mediaTracking: "mark",
    });
    const temporary = await applyMedia(t.db, printer.id, { persist: false });
    const saved = await applyMedia(t.db, printer.id, { persist: true });
    expect(temporary.zpl).not.toContain("^JUS");
    expect(saved.zpl).toContain("^JUS");
    expect(zebra.jobs).toHaveLength(2);
    expect(zebra.jobs[0]?.data).toBe(temporary.zpl);
    expect(zebra.jobs[1]?.data).toBe(saved.zpl);
    expect(saved.zpl).toContain("~SD18");
    expect(saved.zpl).toContain("^PW280");
    expect(saved.zpl).toContain("^MNM");
  });

  it("calibrate sends ~JC and cancelAll sends ~JA", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    await calibrate(t.db, printer.id);
    await cancelAll(t.db, printer.id);
    expect(zebra.jobs.map((job) => job.data.trim())).toEqual(["~JC", "~JA"]);
  });

  it("these throw UnavailableError when the printer is off", async () => {
    const zebra = await fake({ mode: "refuse" });
    const printer = await printerFor(zebra);
    expect(await rejection(calibrate(t.db, printer.id))).toBeInstanceOf(
      UnavailableError,
    );
    expect(
      await rejection(applyMedia(t.db, printer.id, { persist: false })),
    ).toBeInstanceOf(UnavailableError);
  });
});

describe("test labels", () => {
  it("the test label needs a public base URL", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const error = await rejection(printTestLabel(t.db, printer.id));
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as Error).message).toContain("Settings");
    expect(zebra.jobs).toHaveLength(0);
  });

  it("prints the calibration label with the real QR, with copies", async () => {
    await setSetting(t.db, "publicBaseUrl", "https://bindex.example.com");
    const zebra = await fake();
    const printer = await printerFor(zebra, { offsetX: 3 });
    const { zpl } = await printTestLabel(t.db, printer.id, { copies: 2 });
    expect(zebra.jobs).toHaveLength(1);
    expect(zebra.jobs[0]?.data).toBe(zpl);
    expect(zpl).toContain("HTTPS://BINDEX.EXAMPLE.COM/I/TEST00");
    expect(zpl).toContain("^LH3,0");
    expect(zpl).toContain("^PQ2");
  });

  it("the glyph test needs no base URL", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const { zpl } = await printGlyphTest(t.db, printer.id);
    expect(zebra.jobs[0]?.data).toBe(zpl);
    expect(zpl).toContain("^CI28");
  });
});

describe("test labels follow the roll", () => {
  const BASE = "https://bindex.example.com";

  it("testLabelRoll: off, on and never said, on with 50 x 40 mm, and a stale record while off", async () => {
    const printer = await makePrinter(t.db);
    expect(await testLabelRoll(t.db, printer)).toEqual({
      size: "35x15",
      largeLabels: false,
    });
    await setLargeLabels(t.db, true);
    expect(await testLabelRoll(t.db, printer)).toEqual({
      size: "35x15",
      largeLabels: true,
    });
    await setRoll(t.db, printer.id, "50x40");
    expect(await testLabelRoll(t.db, printer)).toEqual({
      size: "50x40",
      largeLabels: true,
    });
    // A record left in the setting while the second size is off says nothing.
    await setSetting(t.db, "largeLabels", false);
    expect(await testLabelRoll(t.db, printer)).toEqual({
      size: "35x15",
      largeLabels: false,
    });
  });

  it("the test label of the 50 x 40 mm roll is the large label, with none of the offsets", async () => {
    await setSetting(t.db, "publicBaseUrl", BASE);
    await setLargeLabels(t.db, true);
    const zebra = await fake();
    const printer = await printerFor(zebra, {
      name: "Workshop Zebra",
      offsetX: 3,
      glyphWidthRatio: "0.600",
    });
    await setRoll(t.db, printer.id, "50x40");
    const sent = await printTestLabel(t.db, printer.id);
    expect(sent.size).toBe("50x40");
    expect(sent.largeLabels).toBe(true);
    expect(zebra.jobs).toHaveLength(1);
    const zpl = zebra.jobs[0]?.data ?? "";
    expect(zpl).toBe(sent.zpl);
    expect(zpl).toBe(
      buildLargeTestLabel({
        printer: profileFor(printer),
        glyphWidthRatio: 0.6,
        baseUrl: BASE,
      }),
    );
    for (const part of [
      "^PW400",
      "^LL320",
      "^LH0,0",
      "^FO24,146^BQN,2,6",
      "^FD50 X 40^FS",
    ]) {
      expect(zpl).toContain(part);
    }
    expect(zpl).not.toContain("^LH3,0");
  });

  it("the character test of the 50 x 40 mm roll says the size", async () => {
    await setLargeLabels(t.db, true);
    const zebra = await fake();
    const printer = await printerFor(zebra, { offsetX: 3 });
    await setRoll(t.db, printer.id, "50x40");
    const sent = await printGlyphTest(t.db, printer.id, { copies: 2 });
    expect(sent.size).toBe("50x40");
    expect(zebra.jobs[0]?.data).toBe(sent.zpl);
    expect(sent.zpl).toBe(
      buildLargeGlyphTestLabel({ printer: profileFor(printer), copies: 2 }),
    );
    expect(sent.zpl).toContain("^PW400");
    expect(sent.zpl).toContain("50 X 40 MM");
    expect(sent.zpl).toContain("^PQ2");
  });

  it("the 35 x 15 mm roll and the second size off say their size and send today's label", async () => {
    await setSetting(t.db, "publicBaseUrl", BASE);
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const off = await printTestLabel(t.db, printer.id);
    expect(off).toMatchObject({ size: "35x15", largeLabels: false });
    expect(off.zpl).toContain("^PW280");
    await setLargeLabels(t.db, true);
    const on = await printGlyphTest(t.db, printer.id);
    expect(on).toMatchObject({ size: "35x15", largeLabels: true });
    expect(on.zpl).toContain("^PW280");
  });

  it("reads the roll at the call: a roll said after the page loaded is the one used", async () => {
    await setSetting(t.db, "publicBaseUrl", BASE);
    await setLargeLabels(t.db, true);
    const zebra = await fake();
    const printer = await printerFor(zebra);
    // What a page loaded now would show: the 35 x 15 mm roll.
    expect(await testLabelRoll(t.db, printer)).toMatchObject({
      size: "35x15",
    });
    // Another device says the 50 x 40 mm roll is in; the press reads it.
    await setRoll(t.db, printer.id, "50x40");
    const sent = await printTestLabel(t.db, printer.id);
    expect(sent.size).toBe("50x40");
    expect(zebra.jobs[0]?.data).toContain("^PW400");
    // And back: the next press sends the small label.
    await setRoll(t.db, printer.id, "35x15");
    zebra.clearJobs();
    const back = await printTestLabel(t.db, printer.id);
    expect(back.size).toBe("35x15");
    expect(zebra.jobs[0]?.data).toContain("^PW280");
  });

  it.each([
    8, 12,
  ])("at %i dots/mm: the 50 x 40 mm roll gets the large labels and every other case the small ones, as the fake printer received them", async (dpmm) => {
    await setSetting(t.db, "publicBaseUrl", BASE);
    const zebra = await fake();
    const printer = await printerFor(zebra, {
      name: "Workshop Zebra",
      dpmm,
    });
    const width = (zpl: string | undefined) => /\^PW(\d+)/.exec(zpl ?? "")?.[1];
    const press = async () => {
      zebra.clearJobs();
      await printTestLabel(t.db, printer.id);
      await printGlyphTest(t.db, printer.id);
      return zebra.jobs.map((job) => job.data);
    };
    const small = String(35 * dpmm);
    const large = String(50 * dpmm);
    const sizes = async () => (await press()).map(width);
    // Setting off.
    expect(await sizes()).toEqual([small, small]);
    // On, nothing said.
    await setLargeLabels(t.db, true);
    expect(await sizes()).toEqual([small, small]);
    // On, the large roll: both are large, with none of the offsets, and are what the builders make.
    await setRoll(t.db, printer.id, "50x40");
    const sent = await press();
    expect(sent.map(width)).toEqual([large, large]);
    expect(sent[0]).toBe(
      buildLargeTestLabel({
        printer: profileFor(printer),
        glyphWidthRatio: 0.56,
        baseUrl: BASE,
      }),
    );
    expect(sent[1]).toBe(
      buildLargeGlyphTestLabel({ printer: profileFor(printer) }),
    );
    // The roll changed after a page loaded: the next press reads it.
    await setRoll(t.db, printer.id, "35x15");
    expect(await sizes()).toEqual([small, small]);
  });

  it("two printers with different rolls each get the label of their own roll", async () => {
    await setSetting(t.db, "publicBaseUrl", BASE);
    await setLargeLabels(t.db, true);
    const small = await fake();
    const big = await fake();
    const a = await printerFor(small, { name: "Small roll" });
    const b = await printerFor(big, { name: "Big roll" });
    await setRoll(t.db, b.id, "50x40");
    await printTestLabel(t.db, a.id);
    await printTestLabel(t.db, b.id);
    await printGlyphTest(t.db, a.id);
    await printGlyphTest(t.db, b.id);
    expect(small.jobs.map((job) => /\^PW(\d+)/.exec(job.data)?.[1])).toEqual([
      "280",
      "280",
    ]);
    expect(big.jobs.map((job) => /\^PW(\d+)/.exec(job.data)?.[1])).toEqual([
      "400",
      "400",
    ]);
  });

  it("the second size turned off after the roll was said sends the small label", async () => {
    await setSetting(t.db, "publicBaseUrl", BASE);
    await setLargeLabels(t.db, true);
    const zebra = await fake();
    const printer = await printerFor(zebra);
    await setRoll(t.db, printer.id, "50x40");
    await setLargeLabels(t.db, false);
    const sent = await printTestLabel(t.db, printer.id);
    expect(sent).toMatchObject({ size: "35x15", largeLabels: false });
    expect(sent.zpl).toContain("^PW280");
  });

  it("still needs the base URL first, and sends nothing without it", async () => {
    await setLargeLabels(t.db, true);
    const zebra = await fake();
    const printer = await printerFor(zebra);
    await setRoll(t.db, printer.id, "50x40");
    const error = await rejection(printTestLabel(t.db, printer.id));
    expect(error).toBeInstanceOf(ValidationError);
    expect(zebra.jobs).toHaveLength(0);
  });
});

describe("the stored status after a one-off send", () => {
  const sends: Array<[string, (id: string) => Promise<unknown>]> = [
    ["applyMedia", (id) => applyMedia(t.db, id, { persist: false })],
    ["calibrate", (id) => calibrate(t.db, id)],
    ["cancelAll", (id) => cancelAll(t.db, id)],
    ["printTestLabel", (id) => printTestLabel(t.db, id)],
    ["printGlyphTest", (id) => printGlyphTest(t.db, id)],
    ["sendRaw without a reply", (id) => sendRaw(t.db, id, "~JC")],
  ];
  const stored = async (id: string) => {
    const [row] = await t.db
      .select({ lastStatus: printers.lastStatus })
      .from(printers)
      .where(eq(printers.id, id));
    return row?.lastStatus as { state: string; checkedAt: string } | null;
  };
  const ready = () =>
    describeStatus({
      hs: null,
      hqes: null,
      silentOnStatus: false,
      dpmm: 8,
      now: new Date(Date.now() - 4 * 60_000),
    });

  beforeEach(() =>
    setSetting(t.db, "publicBaseUrl", "https://bindex.example.com"),
  );

  it.each(
    sends,
  )("%s that goes through clears a stored 'not answering'", async (_name, run) => {
    const zebra = await fake();
    const printer = await printerFor(zebra, {
      lastStatus: offlineStatus(
        `Printer at 127.0.0.1:${zebra.port} did not answer`,
        new Date(Date.now() - 4 * 60_000),
      ),
    });
    await run(printer.id);
    // Not stored as Ready: a clean write does not show the state.
    expect(await stored(printer.id)).toBeNull();
    // And no status query was made to find out.
    expect(zebra.jobs).toHaveLength(1);
    expect(zebra.jobs.flatMap((job) => job.commands)).not.toContain("~HS");
  });

  it.each(
    sends,
  )("%s that goes through leaves any other stored status alone", async (_name, run) => {
    const zebra = await fake();
    const before = ready();
    const printer = await printerFor(zebra, { lastStatus: before });
    await run(printer.id);
    expect(await stored(printer.id)).toMatchObject({
      state: "ready",
      checkedAt: before.checkedAt,
    });
  });

  it.each(
    sends,
  )("%s that cannot connect stores 'not answering' with the message", async (_name, run) => {
    const zebra = await fake({ mode: "refuse" });
    const printer = await printerFor(zebra, { lastStatus: ready() });
    const error = await rejection(run(printer.id));
    expect(error).toBeInstanceOf(UnavailableError);
    expect(await stored(printer.id)).toMatchObject({
      state: "offline",
      reachable: false,
      summary: (error as Error).message,
    });
  });

  it("a send that fails after the connection opened does not say the printer is offline", async () => {
    const zebra = await fake({ mode: "drop-mid-write" });
    const before = ready();
    const printer = await printerFor(zebra, { lastStatus: before });
    await rejection(calibrate(t.db, printer.id));
    expect(await stored(printer.id)).toMatchObject({
      state: "ready",
      checkedAt: before.checkedAt,
    });
  });
});

describe("sendRaw", () => {
  it("sends text as written and returns no reply for a plain command", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const result = await sendRaw(t.db, printer.id, "~JC");
    expect(result.reply).toBeNull();
    expect(zebra.jobs[0]?.data).toBe("~JC\n");
  });

  it("reads and returns the reply to a command that answers", async () => {
    const zebra = await fake();
    zebra.state.files.set("E:BXP1A.ZPL", "^XA^XZ");
    const printer = await printerFor(zebra);
    const hi = await sendRaw(t.db, printer.id, "~HI");
    expect(hi.reply).toContain("ZD420-203dpi");
    const hs = await sendRaw(t.db, printer.id, "~HS");
    expect(hs.reply?.split("\x03")).toHaveLength(4);
    const dir = await sendRaw(t.db, printer.id, "^XA^HWE:*.ZPL^XZ");
    expect(dir.reply).toContain("E:BXP1A.ZPL");
  });

  it("reports an empty reply when the printer says nothing", async () => {
    const zebra = await fake({ mode: "silent-on-status" });
    const printer = await printerFor(zebra);
    expect((await sendRaw(t.db, printer.id, "~HS")).reply).toBe("");
  });

  it("refuses empty and over-long text", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    expect(await rejection(sendRaw(t.db, printer.id, "  \n"))).toBeInstanceOf(
      ValidationError,
    );
    expect(
      await rejection(
        sendRaw(t.db, printer.id, "A".repeat(MAX_RAW_LENGTH + 1)),
      ),
    ).toBeInstanceOf(ValidationError);
    expect(zebra.jobs).toHaveLength(0);
    await sendRaw(t.db, printer.id, "A".repeat(MAX_RAW_LENGTH));
    expect(zebra.jobs).toHaveLength(1);
  });
});

describe("rows are looked up per call", () => {
  it("a change in Settings is used by the next call", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    await updatePrinter(t.db, printer.id, { mediaTracking: "continuous" });
    const { zpl } = await applyMedia(t.db, printer.id, { persist: false });
    expect(zpl).toContain("^MNN");
    expect(
      (await t.db.select().from(printers).where(eq(printers.id, printer.id)))[0]
        ?.mediaTracking,
    ).toBe("continuous");
  });
});

describe("the stored formats of the 50 × 40 mm label", () => {
  const LARGE = ["BXW1A", "BXW1B", "BXW1C"];
  const SMALL = ["BXP1A", "BXP1B", "BXP1C", "BXL1A", "BXL1B", "BXL1C", "BXT1A"];
  const names = (rows: readonly { name: string }[]) => rows.map((r) => r.name);

  it("OWN_FORMAT accepts BXW1A to BXW1C and still refuses what is not ours", () => {
    for (const name of LARGE) {
      expect(isOwnFormatName(name)).toBe(true);
      expect(isLargeFormatName(name)).toBe(true);
      expect(() => assertOwnFormatName(name)).not.toThrow();
    }
    expect(isOwnFormatName("BXP1A")).toBe(true);
    expect(isLargeFormatName("BXP1A")).toBe(false);
    for (const name of ["BXW1D", "BXW", "BXX1A", "BXW1AA", "BXW12A", "BXWA"]) {
      expect(isOwnFormatName(name)).toBe(false);
    }
  });

  it("with the setting off the list is exactly the seven, even for a printer that holds a BXW file", async () => {
    const printer = await makePrinter(t.db);
    expect(names(await expectedFormats(t.db, printer))).toEqual(SMALL);
    expect(
      names(await expectedFormats(t.db, printer, { present: LARGE })),
    ).toEqual(SMALL);
    expect(
      names(await expectedFormats(t.db, printer, { names: LARGE })),
    ).toEqual([]);
  });

  it("Install or verify on a 35 × 15 printer sends no BXW file, setting on or off", async () => {
    for (const on of [false, true]) {
      await resetData(t.db);
      if (on) await setLargeLabels(t.db, true);
      const zebra = await fake();
      const printer = await printerFor(zebra);
      const installed = await installFormats(t.db, printer.id);
      expect(names(installed.formats)).toEqual(SMALL);
      expect(zebra.jobs.map((job) => job.data).join("")).not.toContain("BXW");
      const verified = await verifyFormats(t.db, printer.id);
      expect(verified.ok).toEqual(SMALL);
      expect(verified.missing).toEqual([]);
      expect(verified.extra).toEqual([]);
      expect([...zebra.state.files.keys()].join()).not.toContain("BXW");
      await zebra.close();
    }
  });

  it("with the setting on and the 50 × 40 roll, it lists and installs the three as well", async () => {
    await setLargeLabels(t.db, true);
    const zebra = await fake();
    const printer = await printerFor(zebra);
    await setRoll(t.db, printer.id, "50x40");
    expect(names(await expectedFormats(t.db, printer))).toEqual([
      ...SMALL,
      ...LARGE,
    ]);
    const before = await verifyFormats(t.db, printer.id);
    expect(before.missing).toEqual([...SMALL, ...LARGE]);
    const installed = await installFormats(t.db, printer.id);
    expect(names(installed.formats)).toEqual([...SMALL, ...LARGE]);
    expect(installed.verified).toBe(true);
    const after = await verifyFormats(t.db, printer.id);
    expect(after.ok).toEqual([...SMALL, ...LARGE]);
    const recorded = await listInstalledFormats(t.db, printer.id);
    expect(recorded.map((row) => row.formatName)).toEqual(
      [...SMALL, ...LARGE].sort(),
    );
  });

  it("a printer that already holds a BXW file lists them, with the roll back at 35 × 15", async () => {
    await setLargeLabels(t.db, true);
    const zebra = await fake();
    const printer = await printerFor(zebra);
    await setRoll(t.db, printer.id, "50x40");
    await installFormats(t.db, printer.id, { only: ["BXW1A"] });
    await setRoll(t.db, printer.id, "35x15");
    // Known from what is recorded, and from what the directory shows.
    expect(
      names(await expectedFormats(t.db, printer, { present: ["BXW1A"] })),
    ).toEqual([...SMALL, ...LARGE]);
    const verified = await verifyFormats(t.db, printer.id);
    expect(verified.ok).toEqual(["BXW1A"]);
    expect(verified.missing).toEqual([...SMALL, "BXW1B", "BXW1C"]);
  });

  it("installing named BXW formats sends only those, and none while the setting is off", async () => {
    await setLargeLabels(t.db, true);
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const result = await installFormats(t.db, printer.id, {
      only: ["BXW1B"],
    });
    expect(names(result.formats)).toEqual(["BXW1B"]);
    expect([...zebra.state.files.keys()]).toEqual(["E:BXW1B.ZPL"]);

    await setLargeLabels(t.db, false);
    zebra.clearJobs();
    const none = await installFormats(t.db, printer.id, { only: ["BXW1A"] });
    expect(none.formats).toEqual([]);
    expect(zebra.jobs).toHaveLength(0);
  });

  it("the large formats are the same for a tuned printer as for a plain one", async () => {
    await setLargeLabels(t.db, true);
    const plain = await makePrinter(t.db, { name: "Plain" });
    const tuned = await makePrinter(t.db, {
      name: "Tuned",
      offsetX: 14,
      offsetY: 6,
      qrYNudge: 3,
      qrMagnification: 2,
    });
    await setRoll(t.db, plain.id, "50x40");
    await setRoll(t.db, tuned.id, "50x40");
    const hashes = async (printer: typeof plain) =>
      (await expectedFormats(t.db, printer))
        .filter((format) => LARGE.includes(format.name))
        .map((format) => [format.name, format.hash]);
    expect(await hashes(tuned)).toEqual(await hashes(plain));
    expect(await hashes(plain)).toEqual([
      ["BXW1A", "d64a61ce"],
      ["BXW1B", "512a69e8"],
      ["BXW1C", "6d0fcb1e"],
    ]);
  });

  it("Remove Bindex formats removes BXW files too, and they are not 'other' files", async () => {
    await setLargeLabels(t.db, true);
    const zebra = await fake({
      state: {
        files: {
          "E:BXP1A.ZPL": "x",
          "E:BXW1A.ZPL": "x",
          "E:BXW1C.ZPL": "x",
          "E:BXWORLD.ZPL": "x",
        },
      },
    });
    const printer = await printerFor(zebra);
    const result = await removeFormats(t.db, printer.id);
    expect(result.removed).toEqual(["BXP1A", "BXW1A", "BXW1C"]);
    expect(result.extra).toEqual(["BXWORLD"]);
    expect([...zebra.state.files.keys()]).toEqual(["E:BXWORLD.ZPL"]);
    expect(zebra.jobs.map((job) => job.data).join("")).toContain(
      "^IDE:BXW1A.ZPL",
    );
  });
});
