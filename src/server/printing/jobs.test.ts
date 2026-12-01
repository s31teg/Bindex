import net from "node:net";
import { eq } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  buildLabelUrl,
  fitLabel,
  fitLargeLabel,
  type LargeContent,
  PART_TEMPLATE,
  partLabel,
} from "@/lib/labels";
import {
  appSettings,
  items,
  labelPrintJobs,
  printerFormats,
  printers,
} from "@/server/db/schema";
import {
  ConflictError,
  NotFoundError,
  RollMismatchError,
  ValidationError,
} from "@/server/errors";
import { getCodeFor } from "@/server/services/codes";
import { setSetting } from "@/server/services/settings";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import {
  makeItem,
  makeLocation,
  makePrinter,
} from "../../../test/helpers/factories";
import {
  type FakeZebra,
  startFakeZebra,
} from "../../../test/helpers/fake-zebra";
import {
  cancelJob,
  FORMAT_VERIFY_INTERVAL_MS,
  labelDataFor,
  listJobs,
  pendingCount,
  previewFor,
  printLabels,
  recordBrowserPrint,
  retryAllWaiting,
  retryJob,
  retryPending,
  waitingLargeCount,
} from "./jobs";
import { installFormats, updatePrinter } from "./printers";
import { LargeLabelsOffError, setLargeLabels, setRoll } from "./rolls";
import { describeStatus, offlineStatus } from "./status";
import { setZebraTimeouts, withPrinterLock } from "./zebra-client";

const t = setupTestDb();
const BASE = "https://bindex.example.com";
const ACTOR = "user:test";

let restoreTimeouts: () => void;
beforeAll(() => {
  restoreTimeouts = setZebraTimeouts({
    connectMs: 500,
    idleMs: 200,
    hardMs: 600,
    sendMs: 1000,
    lingerMs: 60,
  });
});
afterAll(() => restoreTimeouts());

const fakes: FakeZebra[] = [];
async function fake(options?: Parameters<typeof startFakeZebra>[0]) {
  const zebra = await startFakeZebra(options);
  fakes.push(zebra);
  return zebra;
}
async function printerFor(
  zebra: FakeZebra,
  overrides: Partial<typeof printers.$inferInsert> = {},
) {
  return makePrinter(t.db, { port: zebra.port, ...overrides });
}
beforeEach(async () => {
  await resetData(t.db);
  await setSetting(t.db, "publicBaseUrl", BASE);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(fakes.splice(0).map((zebra) => zebra.close()));
});

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected a rejection");
}

const insert = (overrides: Partial<typeof items.$inferInsert> = {}) =>
  makeItem(t.db, {
    kind: "part",
    name: "Heat-set insert",
    spec: "M3×5×4",
    material: "Brass",
    ...overrides,
  });

/** The connections that carried labels (a ^PQ), as the printer saw them. */
const labelWrites = (zebra: FakeZebra) =>
  zebra.jobs.filter((job) => job.commands.some((c) => c.includes("^PQ")));

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);

describe("labelDataFor", () => {
  it("a bagged part: spec, name, material and the quantity from label_qty", async () => {
    const item = await insert({ labelQty: 20 });
    const data = await labelDataFor(t.db, { itemId: item.id });
    expect(data.kind).toBe("part");
    expect(data.template.kind).toBe("part");
    expect(data.template.dpmm).toBe(8);
    expect(data.text.lines).toEqual([
      "M3×5×4",
      "HEAT-SET INSERT",
      "BRASS  20 PCS",
    ]);
    expect(data.title).toBe("Heat-set insert");
    expect(data.itemId).toBe(item.id);
    expect(data.locationId).toBeNull();
  });

  it("an unbagged part states no quantity", async () => {
    const item = await insert({ labelQty: null });
    const data = await labelDataFor(t.db, { itemId: item.id });
    expect(data.text.lines).toEqual(["M3×5×4", "HEAT-SET INSERT", "BRASS"]);
  });

  it("a part with no spec promotes its name", async () => {
    const item = await insert({ spec: null, material: null });
    const data = await labelDataFor(t.db, { itemId: item.id });
    expect(data.text.lines).toEqual(["HEAT-SET INSERT", "", ""]);
  });

  it("a tool uses the tool template, the name wrapped on two lines", async () => {
    const tool = await makeItem(t.db, {
      kind: "tool",
      name: "Needle nose pliers",
      brand: "Knipex",
    });
    const data = await labelDataFor(t.db, { itemId: tool.id });
    expect(data.kind).toBe("tool");
    expect(data.template.kind).toBe("tool");
    expect(data.text.lines).toEqual(["NEEDLE NOSE", "PLIERS", "KNIPEX"]);
  });

  it("a tool's third line is its spec, so two sizes do not print alike", async () => {
    const small = await makeItem(t.db, {
      kind: "tool",
      name: "Digital caliper",
      spec: "150 mm",
      brand: "Mitutoyo",
    });
    const large = await makeItem(t.db, {
      kind: "tool",
      name: "Digital caliper",
      spec: "300 mm",
      category: "Measuring",
    });
    expect((await labelDataFor(t.db, { itemId: small.id })).text.lines).toEqual(
      ["DIGITAL", "CALIPER", "150 MM"],
    );
    expect((await labelDataFor(t.db, { itemId: large.id })).text.lines).toEqual(
      ["DIGITAL", "CALIPER", "300 MM"],
    );
  });

  it("a box shows its grid as columns × rows (6 columns, 4 rows: 6×4), and the tail of its path", async () => {
    const room = await makeLocation(t.db, { kind: "room", name: "Workshop" });
    const cabinet = await makeLocation(t.db, {
      kind: "cabinet",
      name: "Cabinet 1",
      parentId: room.id,
    });
    const box = await makeLocation(t.db, {
      kind: "box",
      name: "Organiser 03",
      parentId: cabinet.id,
      gridRows: 4,
      gridCols: 6,
    });
    const data = await labelDataFor(t.db, { locationId: box.id });
    expect(data.kind).toBe("place");
    expect(data.template.kind).toBe("place");
    expect(data.text.lines).toEqual([
      "ORGANISER 03",
      "WORKSHOP / CABINET 1",
      "ORGANISER 6×4",
    ]);
    expect(data.locationId).toBe(box.id);
    expect(data.itemId).toBeNull();
  });

  it("keeps the nearest parents when the path is long, and says what other places are", async () => {
    const a = await makeLocation(t.db, { kind: "room", name: "Garage annexe" });
    const b = await makeLocation(t.db, {
      kind: "cabinet",
      name: "Steel cabinet",
      parentId: a.id,
    });
    const drawer = await makeLocation(t.db, {
      kind: "drawer",
      name: "Drawer 2",
      parentId: b.id,
    });
    const data = await labelDataFor(t.db, { locationId: drawer.id });
    expect(data.text.lines).toEqual(["DRAWER 2", "STEEL CABINET", "DRAWER"]);
    const bare = await makeLocation(t.db, { kind: "room", name: "Loft" });
    expect(
      (await labelDataFor(t.db, { locationId: bare.id })).text.lines,
    ).toEqual(["LOFT", "", "ROOM"]);
  });

  it("the QR carries the base URL in upper case and the item's short code", async () => {
    const item = await insert();
    const data = await labelDataFor(t.db, { itemId: item.id });
    const code = await getCodeFor(t.db, { itemId: item.id });
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{6}$/);
    expect(data.code).toBe(code);
    expect(data.qrPayload).toBe(`HTTPS://BINDEX.EXAMPLE.COM/I/${code}`);
    // Asking again gives the same code.
    expect((await labelDataFor(t.db, { itemId: item.id })).code).toBe(code);
  });

  it("uses the place's existing code", async () => {
    const box = await makeLocation(t.db, { kind: "box" });
    const first = await labelDataFor(t.db, { locationId: box.id });
    expect(first.code).toBe(await getCodeFor(t.db, { locationId: box.id }));
  });

  it("throws NotFoundError for an unknown or malformed id", async () => {
    const missing = "6f1c1d1e-0000-4000-8000-000000000000";
    expect(
      await rejection(labelDataFor(t.db, { itemId: missing })),
    ).toBeInstanceOf(NotFoundError);
    expect(
      await rejection(labelDataFor(t.db, { locationId: missing })),
    ).toBeInstanceOf(NotFoundError);
    expect(
      await rejection(labelDataFor(t.db, { itemId: "nope" })),
    ).toBeInstanceOf(NotFoundError);
  });

  it("without a base URL, tells the owner to set the address in Settings", async () => {
    await t.db.execute(
      (await import("drizzle-orm")).sql`delete from app_settings`,
    );
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("PUBLIC_BASE_URL", "");
    const item = await insert();
    const error = await rejection(labelDataFor(t.db, { itemId: item.id }));
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as Error).message).toContain("Settings");
    const box = await makeLocation(t.db, { kind: "box" });
    expect(
      await rejection(labelDataFor(t.db, { locationId: box.id })),
    ).toBeInstanceOf(ValidationError);
  });
});

describe("previewFor", () => {
  it("returns the SVG, the template and the fitted lines", async () => {
    const item = await insert({ labelQty: 20 });
    const preview = await previewFor(t.db, { itemId: item.id });
    expect(preview.template).toBe("part");
    expect(preview.lines).toEqual([
      "M3x5x4",
      "HEAT-SET INSERT",
      "BRASS  20 PCS",
    ]);
    expect(preview.warnings).toEqual([]);
    expect(preview.svg).toContain('viewBox="0 0 280 120"');
    expect(preview.svg).toContain('data-field="qr"');
    expect(preview.svg).toContain("HEAT-SET INSERT");
    expect(preview).toMatchObject({ dpmm: 8, widthMm: 35, heightMm: 15 });
  });

  it("uses the printer's resolution", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra, { dpmm: 12 });
    const item = await insert();
    const preview = await previewFor(
      t.db,
      { itemId: item.id },
      { printerId: printer.id },
    );
    expect(preview.svg).toContain('viewBox="0 0 420 180"');
    expect(preview.dpmm).toBe(12);
    // The default printer is used when no id is given.
    const viaDefault = await previewFor(t.db, { itemId: item.id });
    expect(viaDefault.dpmm).toBe(12);
  });

  it("warns about a shortened line", async () => {
    const item = await insert({
      name: "Extremely long descriptive name that cannot fit on a tiny label",
    });
    const preview = await previewFor(t.db, { itemId: item.id });
    expect(
      preview.warnings.some((w) => w.startsWith("Line 2 is too long")),
    ).toBe(true);
  });

  it("warns about a QR that needs the smaller symbol, and about one that cannot be made", async () => {
    const item = await insert();
    await setSetting(
      t.db,
      "publicBaseUrl",
      "https://bindex-workshop.example.com",
    );
    const v3 = await previewFor(t.db, { itemId: item.id });
    expect(v3.warnings.join(" ")).toContain("printed smaller");
    expect(v3.svg).toContain("<svg");

    await setSetting(
      t.db,
      "publicBaseUrl",
      "https://a-very-long-hostname-for-bindex-in-the-workshop-network.example.com",
    );
    const long = await previewFor(t.db, { itemId: item.id });
    expect(long.svg).toBe("");
    expect(long.warnings.join(" ")).toContain("at most 61");

    await setSetting(t.db, "publicBaseUrl", "http://bindex_x.example.com");
    const bad = await previewFor(t.db, { itemId: item.id });
    expect(bad.svg).toBe("");
    expect(bad.warnings.join(" ")).toContain("cannot carry");
  });

  it("matches the shared fitting for the same text", async () => {
    const item = await insert({ labelQty: 20 });
    const preview = await previewFor(t.db, { itemId: item.id });
    const code = await getCodeFor(t.db, { itemId: item.id });
    const direct = fitLabel({
      template: PART_TEMPLATE,
      text: partLabel({
        spec: "M3×5×4",
        name: "Heat-set insert",
        material: "Brass",
        labelQty: 20,
      }),
      qrPayload: buildLabelUrl(BASE, code ?? ""),
    });
    expect(preview.lines).toEqual(direct.lines);
    expect(preview.tier).toBe(direct.tier);
  });
});

describe("a name the ASCII fold would erase", () => {
  it("is warned about in the preview and in the print result", async () => {
    const zebra = await fake();
    await printerFor(zebra, { useStoredFormats: false });
    const item = await insert({ name: "برغي سداسي", spec: "M3×8" });
    const preview = await previewFor(t.db, { itemId: item.id });
    expect(preview.lines[1]?.trim()).toBe("");
    expect(preview.warnings).toHaveLength(1);
    expect(preview.warnings[0]).toContain("Line 2");
    expect(preview.warnings[0]).toContain("no printable characters");
    expect(preview.warnings[0]).toContain("“Print character test”");
    expect(preview.warnings[0]).toContain(
      "“This printer prints × ° Ø correctly”",
    );
    expect(preview.warnings[0]).toContain("“Print character test”");
    expect(preview.warnings[0]).toContain(
      "“This printer prints × ° Ø correctly”",
    );
    const result = await printLabels(t.db, {
      targets: [{ itemId: item.id }],
      actor: ACTOR,
    });
    expect(result.jobs[0]?.status).toBe("sent");
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain("no printable characters");
    // An ordinary label has none.
    const fine = await insert({ name: "Washer", spec: "M3" });
    expect((await previewFor(t.db, { itemId: fine.id })).warnings).toEqual([]);
    expect(
      (
        await printLabels(t.db, {
          targets: [{ itemId: fine.id }],
          actor: ACTOR,
        })
      ).warnings,
    ).toEqual([]);
  });
});

describe("printLabels, inline", () => {
  it("sends the whole label, records the exact ZPL and marks the job sent", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra, { useStoredFormats: false });
    const item = await insert({ labelQty: 20 });
    const result = await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 3 }],
      actor: ACTOR,
    });
    expect(result.mode).toBe("inline");
    expect(result.printerId).toBe(printer.id);
    expect(result.jobs).toHaveLength(1);
    const [job] = result.jobs;
    expect(job).toMatchObject({
      printerId: printer.id,
      template: "part",
      itemId: item.id,
      locationId: null,
      copies: 3,
      status: "sent",
      error: null,
      attempts: 1,
      requestedBy: ACTOR,
    });
    expect(job?.sentAt).toBeInstanceOf(Date);
    expect(zebra.jobs).toHaveLength(1);
    expect(zebra.jobs[0]?.data).toBe(job?.zpl);
    expect(job?.zpl).toContain("^BQN,2,3");
    expect(job?.zpl).toContain("^PQ3");
    expect(job?.zpl).toContain("HTTPS://BINDEX.EXAMPLE.COM/I/");
    expect(job?.zpl).toContain("HEAT-SET INSERT");
    expect(job?.zpl).not.toContain("^XF");
    expect(zebra.jobs.flatMap((j) => j.commands)).not.toContain("~HI");
  });

  it("uses the default printer when none is named, and a named one otherwise", async () => {
    const one = await fake();
    const two = await fake();
    await printerFor(one, { useStoredFormats: false, isDefault: true });
    const second = await printerFor(two, { useStoredFormats: false });
    const item = await insert();
    await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    expect(labelWrites(one)).toHaveLength(1);
    expect(labelWrites(two)).toHaveLength(0);
    await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      printerId: second.id,
      actor: ACTOR,
    });
    expect(labelWrites(two)).toHaveLength(1);
  });

  it("copies default to 1", async () => {
    const zebra = await fake();
    await printerFor(zebra, { useStoredFormats: false });
    const item = await insert();
    const result = await printLabels(t.db, {
      targets: [{ itemId: item.id }],
      actor: ACTOR,
    });
    expect(result.jobs[0]?.copies).toBe(1);
    expect(result.jobs[0]?.zpl).toContain("^PQ1");
  });

  it("sends a batch as one write, one row per target, places and tools included", async () => {
    const zebra = await fake();
    await printerFor(zebra, { useStoredFormats: false });
    const part = await insert({ labelQty: 20 });
    const tool = await makeItem(t.db, { kind: "tool", name: "Calipers" });
    const box = await makeLocation(t.db, {
      kind: "box",
      name: "Organiser 03",
      gridRows: 6,
      gridCols: 4,
    });
    const result = await printLabels(t.db, {
      targets: [
        { itemId: part.id, copies: 1 },
        { itemId: tool.id, copies: 2 },
        { locationId: box.id, copies: 1 },
      ],
      actor: ACTOR,
    });
    expect(result.jobs.map((job) => [job.template, job.status])).toEqual([
      ["part", "sent"],
      ["tool", "sent"],
      ["place", "sent"],
    ]);
    expect(result.jobs[2]?.locationId).toBe(box.id);
    expect(zebra.jobs).toHaveLength(1);
    expect(zebra.jobs[0]?.data).toBe(
      result.jobs.map((job) => job.zpl).join(""),
    );
    expect(zebra.jobs[0]?.commands).toHaveLength(3);
  });

  it("two concurrent batches never interleave", async () => {
    const zebra = await fake();
    await printerFor(zebra, { useStoredFormats: false });
    const a = await insert({ name: "Alpha" });
    const b = await insert({ name: "Bravo" });
    const [first, second] = await Promise.all([
      printLabels(t.db, {
        targets: Array.from({ length: 20 }, () => ({
          itemId: a.id,
          copies: 1,
        })),
        actor: ACTOR,
      }),
      printLabels(t.db, {
        targets: Array.from({ length: 20 }, () => ({
          itemId: b.id,
          copies: 1,
        })),
        actor: ACTOR,
      }),
    ]);
    expect(zebra.jobs).toHaveLength(2);
    const wrote = zebra.jobs.map((job) => job.data).sort();
    expect(wrote).toEqual(
      [
        first.jobs.map((job) => job.zpl).join(""),
        second.jobs.map((job) => job.zpl).join(""),
      ].sort(),
    );
    const [early, late] = zebra.jobs;
    expect(early?.closedSeq ?? Number.POSITIVE_INFINITY).toBeLessThan(
      late?.openedSeq ?? 0,
    );
  });

  it("honours the printer's offsets, label size and fitting settings", async () => {
    const zebra = await fake();
    await printerFor(zebra, {
      useStoredFormats: false,
      offsetX: 6,
      offsetY: 2,
      qrYNudge: -3,
      labelWidthMm: "40",
    });
    const item = await insert();
    const result = await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    expect(result.jobs[0]?.zpl).toContain("^LH6,2");
    expect(result.jobs[0]?.zpl).toContain("^PW320");
  });

  it("a 12 dots/mm printer prints at its own resolution", async () => {
    const zebra = await fake();
    await printerFor(zebra, { useStoredFormats: false, dpmm: 12 });
    const item = await insert();
    const result = await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    expect(result.jobs[0]?.zpl).toContain("^PW420");
    expect(result.jobs[0]?.zpl).toContain("^LL180");
    // The default module size column (3) does not force a small QR here.
    expect(result.jobs[0]?.zpl).toContain("^BQN,2,4");
  });
});

describe("printLabels, failures", () => {
  it("records a failed job with the message when the printer is off, and does not throw", async () => {
    const zebra = await fake({ mode: "refuse" });
    const printer = await printerFor(zebra, { useStoredFormats: false });
    const item = await insert();
    const result = await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    expect(result.jobs[0]).toMatchObject({
      status: "failed",
      attempts: 1,
      printerId: printer.id,
      sentAt: null,
    });
    expect(result.jobs[0]?.error).toContain(
      `Printer at 127.0.0.1:${zebra.port}`,
    );
    expect(result.jobs[0]?.zpl).toContain("^XA");
  });

  it("never retries by itself: a dropped connection is one attempt, one write", async () => {
    const zebra = await fake({ mode: "drop-mid-write" });
    await printerFor(zebra, { useStoredFormats: false });
    const item = await insert();
    const result = await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    expect(result.jobs[0]?.status).toBe("failed");
    expect(result.jobs[0]?.attempts).toBe(1);
    expect(result.jobs[0]?.error).toContain("dropped the connection");
    // Give any (forbidden) retry time to show up.
    await new Promise((done) => setTimeout(done, 300));
    expect(zebra.jobs).toHaveLength(1);
    expect(await pendingCount(t.db)).toBe(1);
  });

  it("a label whose QR cannot be encoded fails alone and nothing is sent", async () => {
    await setSetting(t.db, "publicBaseUrl", "http://bindex_x.example.com");
    const zebra = await fake();
    await printerFor(zebra);
    const item = await insert();
    const result = await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    expect(result.mode).toBe("none");
    expect(result.jobs[0]).toMatchObject({
      status: "failed",
      zpl: null,
      attempts: 0,
    });
    expect(result.jobs[0]?.error).toContain("QR");
    expect(zebra.jobs).toHaveLength(0);
  });

  it("throws before recording anything for an unknown target, no printer, or no base URL", async () => {
    const item = await insert();
    // No printer yet.
    const noPrinter = await rejection(
      printLabels(t.db, {
        targets: [{ itemId: item.id, copies: 1 }],
        actor: ACTOR,
      }),
    );
    expect(noPrinter).toBeInstanceOf(ValidationError);
    expect((noPrinter as Error).message).toContain("No printer");

    const zebra = await fake();
    await printerFor(zebra, { useStoredFormats: false });
    expect(
      await rejection(
        printLabels(t.db, {
          targets: [
            { itemId: item.id, copies: 1 },
            { itemId: "6f1c1d1e-0000-4000-8000-000000000000", copies: 1 },
          ],
          actor: ACTOR,
        }),
      ),
    ).toBeInstanceOf(NotFoundError);

    await t.db.execute(
      (await import("drizzle-orm")).sql`delete from app_settings`,
    );
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("PUBLIC_BASE_URL", "");
    const noBase = await rejection(
      printLabels(t.db, {
        targets: [{ itemId: item.id, copies: 1 }],
        actor: ACTOR,
      }),
    );
    expect(noBase).toBeInstanceOf(ValidationError);
    expect((noBase as Error).message).toContain("Settings");

    expect(await t.db.select().from(labelPrintJobs)).toHaveLength(0);
    expect(zebra.jobs).toHaveLength(0);
  });

  it("validates the request", async () => {
    const zebra = await fake();
    await printerFor(zebra);
    const item = await insert();
    for (const bad of [
      { targets: [], actor: ACTOR },
      { targets: [{ itemId: item.id, copies: 0 }], actor: ACTOR },
      { targets: [{ itemId: item.id, copies: 101 }], actor: ACTOR },
      { targets: [{ itemId: item.id, copies: 1.5 }], actor: ACTOR },
      { targets: [{ itemId: "x", copies: 1 }], actor: ACTOR },
      { targets: [{ itemId: item.id, copies: 1 }], actor: "" },
      { targets: [{ copies: 1 }], actor: ACTOR },
    ]) {
      expect(await rejection(printLabels(t.db, bad as never))).toBeInstanceOf(
        ValidationError,
      );
    }
    expect(zebra.jobs).toHaveLength(0);
  });
});

describe("printLabels, stored formats", () => {
  it("installs what is missing, then recalls: one write, rows hold the exact ZPL", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const part = await insert({ labelQty: 20 });
    const tool = await makeItem(t.db, { kind: "tool", name: "Calipers" });
    const result = await printLabels(t.db, {
      targets: [
        { itemId: part.id, copies: 2 },
        { itemId: tool.id, copies: 1 },
      ],
      actor: ACTOR,
    });
    expect(result.mode).toBe("stored");
    expect(result.jobs.map((job) => job.status)).toEqual(["sent", "sent"]);
    for (const job of result.jobs) {
      expect(job.zpl).toContain("^XFE:BX");
      expect(job.zpl).toContain("^FN1");
      expect(job.zpl).not.toContain("^BQ");
    }
    // Only the formats this batch needed were installed.
    expect([...zebra.state.files.keys()].sort()).toEqual([
      "E:BXP1A.ZPL",
      "E:BXT1A.ZPL",
    ]);
    const recorded = await t.db
      .select()
      .from(printerFormats)
      .where(eq(printerFormats.printerId, printer.id));
    expect(recorded.map((row) => row.formatName).sort()).toEqual([
      "BXP1A",
      "BXT1A",
    ]);
    // The label write is a single connection holding both recalls.
    const writes = labelWrites(zebra);
    expect(writes).toHaveLength(1);
    expect(writes[0]?.data).toBe(result.jobs.map((job) => job.zpl).join(""));
    // The format is installed before the labels are sent.
    const order = zebra.jobs.map((job) => job.id);
    const installAt = zebra.jobs.findIndex((job) => job.data.includes("^DFE:"));
    expect(installAt).toBeGreaterThanOrEqual(0);
    expect(order.indexOf(writes[0]?.id ?? 0)).toBeGreaterThan(installAt);
  });

  it("trusts a recent verification: no directory query, no install", async () => {
    const zebra = await fake();
    await printerFor(zebra);
    const part = await insert();
    const target = { targets: [{ itemId: part.id, copies: 1 }], actor: ACTOR };
    await printLabels(t.db, target);
    zebra.clearJobs();
    const again = await printLabels(t.db, target);
    expect(again.mode).toBe("stored");
    expect(zebra.jobs).toHaveLength(1);
    expect(zebra.jobs[0]?.commands.some((c) => c.includes("^HW"))).toBe(false);
    expect(zebra.jobs[0]?.data).not.toContain("^DF");
  });

  it("re-verifies against the printer once the last check is over ten minutes old", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const part = await insert();
    const target = { targets: [{ itemId: part.id, copies: 1 }], actor: ACTOR };
    await printLabels(t.db, target);

    // Nine minutes old: still trusted.
    await t.db
      .update(printerFormats)
      .set({ verifiedAt: minutesAgo(9) })
      .where(eq(printerFormats.printerId, printer.id));
    zebra.clearJobs();
    await printLabels(t.db, target);
    expect(zebra.jobs.some((job) => job.data.includes("^HW"))).toBe(false);

    // Eleven minutes old: the directory is read, nothing is reinstalled, the time is refreshed.
    expect(FORMAT_VERIFY_INTERVAL_MS).toBe(600_000);
    await t.db
      .update(printerFormats)
      .set({ verifiedAt: minutesAgo(11) })
      .where(eq(printerFormats.printerId, printer.id));
    zebra.clearJobs();
    const result = await printLabels(t.db, target);
    expect(result.mode).toBe("stored");
    expect(zebra.jobs.some((job) => job.data.includes("^HW"))).toBe(true);
    expect(zebra.jobs.some((job) => job.data.includes("^DFE:"))).toBe(false);
    const [row] = await t.db
      .select()
      .from(printerFormats)
      .where(eq(printerFormats.printerId, printer.id));
    expect(Date.now() - (row?.verifiedAt?.getTime() ?? 0)).toBeLessThan(5000);
  });

  it("installs again when the format has gone missing from the printer", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const part = await insert();
    const target = { targets: [{ itemId: part.id, copies: 1 }], actor: ACTOR };
    await printLabels(t.db, target);
    zebra.state.files.clear(); // the printer was reset
    await t.db
      .update(printerFormats)
      .set({ verifiedAt: minutesAgo(11) })
      .where(eq(printerFormats.printerId, printer.id));
    zebra.clearJobs();
    const result = await printLabels(t.db, target);
    expect(result.mode).toBe("stored");
    expect(result.jobs[0]?.status).toBe("sent");
    expect(zebra.state.files.has("E:BXP1A.ZPL")).toBe(true);
    expect(zebra.jobs.some((job) => job.data.includes("^DFE:BXP1A.ZPL"))).toBe(
      true,
    );
  });

  it("installs again when the layout changed (a stale copy)", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const part = await insert();
    const target = { targets: [{ itemId: part.id, copies: 1 }], actor: ACTOR };
    await printLabels(t.db, target);
    expect(zebra.state.files.get("E:BXP1A.ZPL")).toContain("^LH0,0");
    await updatePrinter(t.db, printer.id, { offsetX: 5 });
    zebra.clearJobs();
    const result = await printLabels(t.db, target);
    expect(result.mode).toBe("stored");
    expect(zebra.state.files.get("E:BXP1A.ZPL")).toContain("^LH5,0");
  });

  it("prints inline for this batch when the directory query is not answered", async () => {
    const zebra = await fake({ state: { silent: ["^HW"] } });
    const printer = await printerFor(zebra);
    const part = await insert();
    const result = await printLabels(t.db, {
      targets: [{ itemId: part.id, copies: 1 }],
      actor: ACTOR,
    });
    expect(result.mode).toBe("inline");
    expect(result.jobs[0]).toMatchObject({ status: "sent" });
    expect(result.jobs[0]?.zpl).toContain("^BQN");
    expect(result.jobs[0]?.zpl).not.toContain("^XF");
    expect(zebra.state.files.size).toBe(0);
    expect(
      await t.db
        .select()
        .from(printerFormats)
        .where(eq(printerFormats.printerId, printer.id)),
    ).toEqual([]);
  });

  it("prints inline when the install does not take", async () => {
    const zebra = await fake({ state: { flashFull: true } });
    await printerFor(zebra);
    const part = await insert();
    const result = await printLabels(t.db, {
      targets: [{ itemId: part.id, copies: 1 }],
      actor: ACTOR,
    });
    expect(result.mode).toBe("inline");
    expect(result.jobs[0]?.status).toBe("sent");
  });

  it("a QR that needs the larger symbol is printed inline even with stored formats on", async () => {
    await setSetting(
      t.db,
      "publicBaseUrl",
      "https://bindex-workshop.example.com",
    );
    const zebra = await fake();
    await printerFor(zebra);
    const part = await insert();
    const result = await printLabels(t.db, {
      targets: [{ itemId: part.id, copies: 1 }],
      actor: ACTOR,
    });
    expect(result.mode).toBe("inline");
    expect(result.jobs[0]?.status).toBe("sent");
    expect(result.jobs[0]?.zpl).toContain("^BQN");
  });

  it("an installed format works for a printer that stored them earlier (installFormats first)", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    await installFormats(t.db, printer.id);
    zebra.clearJobs();
    const part = await insert();
    const result = await printLabels(t.db, {
      targets: [{ itemId: part.id, copies: 1 }],
      actor: ACTOR,
    });
    expect(result.mode).toBe("stored");
    expect(zebra.jobs).toHaveLength(1);
  });

  it("with stored formats off, never talks to the directory", async () => {
    const zebra = await fake();
    await printerFor(zebra, { useStoredFormats: false });
    const part = await insert();
    await printLabels(t.db, {
      targets: [{ itemId: part.id, copies: 1 }],
      actor: ACTOR,
    });
    expect(zebra.jobs.some((job) => job.data.includes("^HW"))).toBe(false);
  });
});

describe("retryJob", () => {
  it("resends a failed job once the printer is back, as a second attempt", async () => {
    const zebra = await fake({ mode: "refuse" });
    await printerFor(zebra, { useStoredFormats: false });
    const item = await insert();
    const failed = await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 2 }],
      actor: ACTOR,
    });
    const id = failed.jobs[0]?.id ?? 0;
    expect(failed.jobs[0]?.status).toBe("failed");
    await zebra.setMode("online");
    const retried = await retryJob(t.db, id);
    expect(retried.jobs).toHaveLength(1);
    expect(retried.jobs[0]).toMatchObject({
      id,
      status: "sent",
      error: null,
      attempts: 2,
      copies: 2,
    });
    expect(zebra.jobs).toHaveLength(1);
    expect(zebra.jobs[0]?.data).toBe(retried.jobs[0]?.zpl);
    expect(await t.db.select().from(labelPrintJobs)).toHaveLength(1);
  });

  it("fails again, with the new message, when the printer is still off", async () => {
    const zebra = await fake({ mode: "refuse" });
    await printerFor(zebra, { useStoredFormats: false });
    const item = await insert();
    const failed = await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    const retried = await retryJob(t.db, failed.jobs[0]?.id ?? 0);
    expect(retried.jobs[0]).toMatchObject({ status: "failed", attempts: 2 });
  });

  it("rebuilds from the item's current data", async () => {
    const zebra = await fake({ mode: "refuse" });
    await printerFor(zebra, { useStoredFormats: false });
    const item = await insert({ name: "Old name" });
    const failed = await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    await t.db
      .update(items)
      .set({ name: "New name" })
      .where(eq(items.id, item.id));
    await zebra.setMode("online");
    const retried = await retryJob(t.db, failed.jobs[0]?.id ?? 0);
    expect(retried.jobs[0]?.zpl).toContain("NEW NAME");
    expect(retried.jobs[0]?.zpl).not.toContain("OLD NAME");
  });

  it("builds a job that failed to build once the problem is fixed", async () => {
    await setSetting(t.db, "publicBaseUrl", "http://bindex_x.example.com");
    const zebra = await fake();
    await printerFor(zebra, { useStoredFormats: false });
    const item = await insert();
    const failed = await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    expect(failed.jobs[0]?.zpl).toBeNull();
    await setSetting(t.db, "publicBaseUrl", BASE);
    const retried = await retryJob(t.db, failed.jobs[0]?.id ?? 0);
    expect(retried.jobs[0]).toMatchObject({ status: "sent", error: null });
    expect(retried.jobs[0]?.zpl).toContain("^BQN");
  });

  it("resends the recorded inline label when the item has been deleted", async () => {
    const zebra = await fake({ mode: "refuse" });
    await printerFor(zebra, { useStoredFormats: false });
    const item = await insert();
    const failed = await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    const recorded = failed.jobs[0]?.zpl;
    await t.db.delete(items).where(eq(items.id, item.id));
    await zebra.setMode("online");
    const retried = await retryJob(t.db, failed.jobs[0]?.id ?? 0);
    expect(retried.jobs[0]?.status).toBe("sent");
    expect(retried.jobs[0]?.itemId).toBeNull();
    expect(zebra.jobs[0]?.data).toBe(recorded);
  });

  it("a stored-format label whose item is gone cannot be resent", async () => {
    const zebra = await fake();
    await printerFor(zebra);
    const item = await insert();
    const sent = await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    const id = sent.jobs[0]?.id ?? 0;
    await t.db
      .update(labelPrintJobs)
      .set({ status: "failed", error: "earlier failure" })
      .where(eq(labelPrintJobs.id, id));
    await t.db.delete(items).where(eq(items.id, item.id));
    zebra.clearJobs();
    const retried = await retryJob(t.db, id);
    expect(retried.jobs[0]?.status).toBe("failed");
    expect(retried.jobs[0]?.error).toContain("no longer exists");
    expect(zebra.jobs).toHaveLength(0);
  });

  it("refuses to resend a job that was sent, cancelled or printed from the browser", async () => {
    const zebra = await fake();
    await printerFor(zebra, { useStoredFormats: false });
    const item = await insert();
    const sent = await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    const browser = await recordBrowserPrint(t.db, {
      target: { itemId: item.id },
      actor: ACTOR,
    });
    const cancelled = await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    await t.db
      .update(labelPrintJobs)
      .set({ status: "cancelled" })
      .where(eq(labelPrintJobs.id, cancelled.jobs[0]?.id ?? 0));
    zebra.clearJobs();
    for (const id of [
      sent.jobs[0]?.id ?? 0,
      browser.id,
      cancelled.jobs[0]?.id ?? 0,
    ]) {
      expect(await rejection(retryJob(t.db, id))).toBeInstanceOf(ConflictError);
    }
    expect(zebra.jobs).toHaveLength(0);
  });

  it("throws NotFoundError for an unknown job", async () => {
    expect(await rejection(retryJob(t.db, 999_999))).toBeInstanceOf(
      NotFoundError,
    );
  });
});

describe("retryPending", () => {
  it("retries every failed or waiting job for the printer, oldest first, in one write", async () => {
    const zebra = await fake({ mode: "refuse" });
    const printer = await printerFor(zebra, { useStoredFormats: false });
    const other = await fake();
    const otherPrinter = await printerFor(other, { useStoredFormats: false });
    const [a, b, c] = [
      await insert({ name: "Alpha" }),
      await insert({ name: "Bravo" }),
      await insert({ name: "Charlie" }),
    ];
    for (const item of [a, b, c]) {
      await printLabels(t.db, {
        targets: [{ itemId: item.id, copies: 1 }],
        actor: ACTOR,
      });
    }
    // A waiting job that is older than all of them but has the highest id.
    const waiting = await insert({ name: "Delta" });
    const [pendingRow] = await t.db
      .insert(labelPrintJobs)
      .values({
        printerId: printer.id,
        template: "part",
        itemId: waiting.id,
        copies: 1,
        zpl: null,
        status: "pending",
        createdAt: minutesAgo(60),
      })
      .returning();
    // Jobs that must be left alone: another printer's failure, a cancelled and a sent job.
    const elsewhere = await printLabels(t.db, {
      targets: [{ itemId: a.id, copies: 1 }],
      printerId: otherPrinter.id,
      actor: ACTOR,
    });
    await other.setMode("refuse");
    const elsewhereFailed = await printLabels(t.db, {
      targets: [{ itemId: a.id, copies: 1 }],
      printerId: otherPrinter.id,
      actor: ACTOR,
    });
    expect(elsewhere.jobs[0]?.status).toBe("sent");
    expect(elsewhereFailed.jobs[0]?.status).toBe("failed");

    expect(await pendingCount(t.db, { printerId: printer.id })).toBe(4);
    await zebra.setMode("online");
    const result = await retryPending(t.db, { printerId: printer.id });
    expect(result.jobs).toHaveLength(4);
    expect(result.jobs.every((job) => job.status === "sent")).toBe(true);
    expect(zebra.jobs).toHaveLength(1);
    const names = [
      ...(zebra.jobs[0]?.data.matchAll(/\^FD([A-Z-]+)\^FS/g) ?? []),
    ]
      .map((m) => m[1])
      .filter((text) =>
        ["DELTA", "ALPHA", "BRAVO", "CHARLIE"].includes(text ?? ""),
      );
    expect(names).toEqual(["DELTA", "ALPHA", "BRAVO", "CHARLIE"]);
    expect(pendingRow?.id).toBeDefined();
    // The other printer's failure is untouched.
    const [stillFailed] = await t.db
      .select()
      .from(labelPrintJobs)
      .where(eq(labelPrintJobs.id, elsewhereFailed.jobs[0]?.id ?? 0));
    expect(stillFailed?.status).toBe("failed");
    expect(await pendingCount(t.db, { printerId: printer.id })).toBe(0);
    expect(await pendingCount(t.db)).toBe(1);
  });

  it("does nothing when nothing is waiting", async () => {
    const zebra = await fake();
    await printerFor(zebra);
    const result = await retryPending(t.db);
    expect(result).toMatchObject({ jobs: [], mode: "none" });
    expect(zebra.jobs).toHaveLength(0);
  });

  it("uses the default printer when none is named", async () => {
    const zebra = await fake({ mode: "refuse" });
    await printerFor(zebra, { useStoredFormats: false });
    const item = await insert();
    await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    await zebra.setMode("online");
    const result = await retryPending(t.db);
    expect(result.jobs.map((job) => job.status)).toEqual(["sent"]);
  });
});

describe("a batch that is still being sent", () => {
  /** Holds the printer's lock so a batch sits between "recorded" and "written". */
  function holdPrinter(zebra: FakeZebra) {
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const held = withPrinterLock(
      { host: "127.0.0.1", port: zebra.port },
      () => gate,
    );
    return { release, held };
  }
  async function waitForPending(count: number) {
    for (let attempt = 0; attempt < 200; attempt++) {
      const rows = await t.db
        .select()
        .from(labelPrintJobs)
        .where(eq(labelPrintJobs.status, "pending"));
      if (rows.length >= count) return rows;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error("the batch never reached pending");
  }

  it("is not sent a second time by retryPending or retryJob", async () => {
    const zebra = await fake();
    await printerFor(zebra, { useStoredFormats: false });
    const item = await insert();
    const { release, held } = holdPrinter(zebra);
    const first = printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    const [row] = await waitForPending(1);

    const retried = await retryPending(t.db);
    expect(retried.jobs).toEqual([]);
    expect(await rejection(retryJob(t.db, row?.id ?? 0))).toBeInstanceOf(
      ConflictError,
    );

    release();
    await held;
    const result = await first;
    expect(result.jobs.map((job) => job.status)).toEqual(["sent"]);
    expect(labelWrites(zebra)).toHaveLength(1);
    expect(zebra.jobs[0]?.data.match(/\^XA/g)).toHaveLength(1);
  });

  it("two simultaneous retries of a failed job send it once", async () => {
    const zebra = await fake({ mode: "refuse" });
    await printerFor(zebra, { useStoredFormats: false });
    const item = await insert();
    await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    await zebra.setMode("online");
    const results = await Promise.all([
      retryPending(t.db),
      retryPending(t.db),
      retryPending(t.db),
    ]);
    expect(results.map((r) => r.jobs.length).sort()).toEqual([0, 0, 1]);
    expect(labelWrites(zebra)).toHaveLength(1);
  });

  it("is retried only once its pending stamp has gone stale", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra, { useStoredFormats: false });
    const item = await insert();
    const make = (sentAt: Date) =>
      t.db
        .insert(labelPrintJobs)
        .values({
          printerId: printer.id,
          template: "part",
          itemId: item.id,
          copies: 1,
          zpl: null,
          status: "pending",
          createdAt: minutesAgo(30),
          sentAt,
        })
        .returning();
    const [fresh] = await make(new Date());
    expect(await retryPending(t.db)).toMatchObject({ jobs: [] });
    expect(zebra.jobs).toHaveLength(0);

    const [abandoned] = await make(minutesAgo(5));
    const result = await retryPending(t.db);
    expect(result.jobs.map((job) => job.id)).toEqual([abandoned?.id]);
    expect(labelWrites(zebra)).toHaveLength(1);
    const [still] = await t.db
      .select()
      .from(labelPrintJobs)
      .where(eq(labelPrintJobs.id, fresh?.id ?? 0));
    expect(still?.status).toBe("pending");
  });

  it("is put back in the tray when the retry cannot be prepared", async () => {
    const zebra = await fake({ mode: "refuse" });
    await printerFor(zebra, { useStoredFormats: false });
    const item = await insert();
    const first = await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    const id = first.jobs[0]?.id ?? 0;
    // With no public address the label cannot be rebuilt, after the claim.
    await t.db.delete(appSettings);
    expect(await rejection(retryJob(t.db, id))).toBeInstanceOf(ValidationError);
    const [row] = await t.db
      .select()
      .from(labelPrintJobs)
      .where(eq(labelPrintJobs.id, id));
    expect(row?.status).toBe("failed");
    await setSetting(t.db, "publicBaseUrl", BASE);
    await zebra.setMode("online");
    const result = await retryJob(t.db, id);
    expect(result.jobs[0]?.status).toBe("sent");
  });
});

describe("database errors after the write", () => {
  /** A database whose updates fail when `fails(table, values)` says so. */
  const failing = (
    fails: (values: Record<string, unknown>) => boolean,
    only: unknown,
  ) =>
    new Proxy(t.db, {
      get(target, property, receiver) {
        if (property !== "update")
          return Reflect.get(target, property, receiver);
        return (table: unknown) => {
          const builder = target.update(table as typeof printers);
          if (table !== only) return builder;
          return new Proxy(builder, {
            get(inner, name, innerReceiver) {
              if (name !== "set")
                return Reflect.get(inner, name, innerReceiver);
              return (values: Record<string, unknown>) => {
                if (fails(values)) throw new Error("connection blip");
                return inner.set(values as never);
              };
            },
          });
        };
      },
    });

  it("a failed lastSeenAt update does not mark printed labels as failed", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra, { useStoredFormats: false });
    const item = await insert();
    const db = failing((values) => "lastSeenAt" in values, printers);
    const result = await printLabels(db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    expect(result.jobs.map((job) => job.status)).toEqual(["sent"]);
    expect(labelWrites(zebra)).toHaveLength(1);
    expect(await pendingCount(t.db, { printerId: printer.id })).toBe(0);
  });

  it("a failed 'sent' update leaves the rows pending, never failed", async () => {
    const zebra = await fake();
    await printerFor(zebra, { useStoredFormats: false });
    const item = await insert();
    const db = failing((values) => values.status === "sent", labelPrintJobs);
    await expect(
      printLabels(db, {
        targets: [{ itemId: item.id, copies: 1 }],
        actor: ACTOR,
      }),
    ).rejects.toThrow("connection blip");
    expect(labelWrites(zebra)).toHaveLength(1);
    const rows = await t.db.select().from(labelPrintJobs);
    expect(rows.map((row) => row.status)).toEqual(["pending"]);
  });
});

describe("cancelJob, listJobs, pendingCount, recordBrowserPrint", () => {
  it("cancels a failed job, which then leaves the tray", async () => {
    const zebra = await fake({ mode: "refuse" });
    await printerFor(zebra, { useStoredFormats: false });
    const item = await insert();
    const failed = await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    const id = failed.jobs[0]?.id ?? 0;
    expect(await pendingCount(t.db)).toBe(1);
    expect((await cancelJob(t.db, id)).status).toBe("cancelled");
    expect(await pendingCount(t.db)).toBe(0);
    await zebra.setMode("online");
    expect((await retryPending(t.db)).jobs).toEqual([]);
    expect(zebra.jobs).toHaveLength(0);
    // Cancelling twice, or cancelling a sent job, is a conflict.
    expect(await rejection(cancelJob(t.db, id))).toBeInstanceOf(ConflictError);
    const sent = await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    expect(
      await rejection(cancelJob(t.db, sent.jobs[0]?.id ?? 0)),
    ).toBeInstanceOf(ConflictError);
    expect(await rejection(cancelJob(t.db, 999_999))).toBeInstanceOf(
      NotFoundError,
    );
  });

  it("records a browser print without a printer or ZPL", async () => {
    const item = await insert();
    const box = await makeLocation(t.db, { kind: "box" });
    const forItem = await recordBrowserPrint(t.db, {
      target: { itemId: item.id },
      copies: 4,
      actor: ACTOR,
    });
    const forBox = await recordBrowserPrint(t.db, {
      target: { locationId: box.id },
      actor: ACTOR,
    });
    expect(forItem).toMatchObject({
      status: "browser",
      printerId: null,
      zpl: null,
      template: "part",
      itemId: item.id,
      copies: 4,
      requestedBy: ACTOR,
    });
    expect(forItem.sentAt).toBeInstanceOf(Date);
    expect(forBox).toMatchObject({
      template: "place",
      locationId: box.id,
      copies: 1,
    });
    expect(await pendingCount(t.db)).toBe(0);
    expect(
      await rejection(
        recordBrowserPrint(t.db, {
          target: { itemId: item.id },
          copies: 0,
          actor: ACTOR,
        }),
      ),
    ).toBeInstanceOf(ValidationError);
  });

  it("lists newest first with names, filters by status and pages with a cursor", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra, { useStoredFormats: false });
    const item = await insert({ name: "Widget" });
    const box = await makeLocation(t.db, { kind: "box", name: "Organiser 1" });
    for (let index = 0; index < 3; index++) {
      await printLabels(t.db, {
        targets: [{ itemId: item.id, copies: 1 }],
        actor: ACTOR,
      });
    }
    await printLabels(t.db, {
      targets: [{ locationId: box.id, copies: 1 }],
      actor: ACTOR,
    });
    await recordBrowserPrint(t.db, {
      target: { itemId: item.id },
      actor: ACTOR,
    });
    await zebra.setMode("refuse");
    await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });

    const all = await listJobs(t.db, { limit: 100 });
    expect(all.jobs).toHaveLength(6);
    expect(all.nextCursor).toBeNull();
    const ids = all.jobs.map((job) => job.id);
    expect([...ids].sort((x, y) => y - x)).toEqual(ids);
    expect(all.jobs[0]).toMatchObject({
      status: "failed",
      itemName: "Widget",
      printerName: printer.name,
    });
    expect(all.jobs[1]).toMatchObject({ status: "browser", printerName: null });
    expect(all.jobs[2]).toMatchObject({
      locationName: "Organiser 1",
      itemName: null,
    });

    expect((await listJobs(t.db, { status: "sent" })).jobs).toHaveLength(4);
    expect(
      (await listJobs(t.db, { status: ["failed", "browser"] })).jobs.map(
        (j) => j.status,
      ),
    ).toEqual(["failed", "browser"]);

    const pageOne = await listJobs(t.db, { limit: 4 });
    expect(pageOne.jobs).toHaveLength(4);
    expect(pageOne.nextCursor).toBe(pageOne.jobs[3]?.id);
    const pageTwo = await listJobs(t.db, {
      limit: 4,
      cursor: pageOne.nextCursor,
    });
    expect(pageTwo.jobs.map((j) => j.id)).toEqual(ids.slice(4));
    expect(pageTwo.nextCursor).toBeNull();
  });

  it("counts failed and waiting jobs, optionally for one printer", async () => {
    const zebra = await fake({ mode: "refuse" });
    const printer = await printerFor(zebra, { useStoredFormats: false });
    const item = await insert();
    expect(await pendingCount(t.db)).toBe(0);
    await printLabels(t.db, {
      targets: [
        { itemId: item.id, copies: 1 },
        { itemId: item.id, copies: 1 },
      ],
      actor: ACTOR,
    });
    expect(await pendingCount(t.db)).toBe(2);
    expect(await pendingCount(t.db, { printerId: printer.id })).toBe(2);
    expect(
      await pendingCount(t.db, {
        printerId: "6f1c1d1e-0000-4000-8000-000000000000",
      }),
    ).toBe(0);
  });
});

describe("the printer record", () => {
  it("a successful print stamps last_seen_at", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra, { useStoredFormats: false });
    const item = await insert();
    await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    const [row] = await t.db
      .select()
      .from(printers)
      .where(eq(printers.id, printer.id));
    expect(row?.lastSeenAt).toBeInstanceOf(Date);
  });
});

/** Counts connection attempts to any address, and lets them through. */
const countConnections = () => vi.spyOn(net, "createConnection");

/** Makes every connection hang, as when nobody answers at the address. */
const hangConnections = () =>
  vi.spyOn(net, "createConnection").mockImplementation((() => {
    return new net.Socket();
  }) as unknown as typeof net.createConnection);

const storedStatus = async (printerId: string) => {
  const [row] = await t.db
    .select({ lastStatus: printers.lastStatus })
    .from(printers)
    .where(eq(printers.id, printerId));
  return row?.lastStatus as {
    state: string;
    reachable: boolean;
    summary: string;
    checkedAt: string;
  } | null;
};

describe("a printer that cannot be reached, with stored formats not yet verified", () => {
  it("refused: one connection attempt, the job fails once with the printer's message, and a later retry prints once", async () => {
    const zebra = await fake({ mode: "refuse" });
    const printer = await printerFor(zebra);
    const item = await insert();
    const spy = countConnections();
    try {
      const result = await printLabels(t.db, {
        targets: [{ itemId: item.id, copies: 1 }],
        actor: ACTOR,
      });
      expect(spy).toHaveBeenCalledTimes(1);
      expect(result.jobs[0]).toMatchObject({
        status: "failed",
        attempts: 1,
        sentAt: null,
      });
      expect(result.jobs[0]?.error).toContain(
        `Printer at 127.0.0.1:${zebra.port} refused the connection`,
      );
      expect(await pendingCount(t.db, { printerId: printer.id })).toBe(1);
    } finally {
      spy.mockRestore();
    }
    // The printer comes back: the retry installs the formats and prints once.
    await zebra.setMode("online");
    const retried = await retryPending(t.db, { printerId: printer.id });
    expect(retried.jobs.map((job) => job.status)).toEqual(["sent"]);
    expect(labelWrites(zebra)).toHaveLength(1);
    expect(zebra.labelBlocks().filter((b) => b.includes("^PQ"))).toHaveLength(
      1,
    );
    expect(await pendingCount(t.db)).toBe(0);
  });

  it("never answered: one attempt and one wait, not two", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const item = await insert();
    const spy = hangConnections();
    let elapsed = 0;
    try {
      const started = Date.now();
      const result = await printLabels(t.db, {
        targets: [{ itemId: item.id, copies: 1 }],
        actor: ACTOR,
      });
      elapsed = Date.now() - started;
      expect(spy).toHaveBeenCalledTimes(1);
      expect(result.jobs[0]).toMatchObject({ status: "failed", attempts: 1 });
      expect(result.jobs[0]?.error).toBe(
        `Printer at 127.0.0.1:${zebra.port} did not answer. 127.0.0.1 is this machine itself. When Bindex runs in Docker that is the Bindex container, not the printer or your computer. Enter the printer's own network address`,
      );
    } finally {
      spy.mockRestore();
    }
    // The connect limit is 500 ms in these tests; a second wait would make it 1 s.
    expect(elapsed).toBeLessThan(900);
    expect(zebra.jobs).toHaveLength(0);
    const retried = await retryPending(t.db, { printerId: printer.id });
    expect(retried.jobs.map((job) => job.status)).toEqual(["sent"]);
    expect(labelWrites(zebra)).toHaveLength(1);
  });

  it("the same with formats verified long ago: one attempt", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    await installFormats(t.db, printer.id);
    await t.db
      .update(printerFormats)
      .set({ verifiedAt: minutesAgo(30) })
      .where(eq(printerFormats.printerId, printer.id));
    await zebra.setMode("refuse");
    const item = await insert();
    const spy = countConnections();
    try {
      const result = await printLabels(t.db, {
        targets: [{ itemId: item.id, copies: 1 }],
        actor: ACTOR,
      });
      expect(spy).toHaveBeenCalledTimes(1);
      expect(result.jobs[0]?.status).toBe("failed");
    } finally {
      spy.mockRestore();
    }
  });

  it("a batch of several labels fails together on the one attempt", async () => {
    const zebra = await fake({ mode: "refuse" });
    await printerFor(zebra);
    const first = await insert();
    const second = await insert({ name: "Washer", spec: "M4" });
    const spy = countConnections();
    try {
      const result = await printLabels(t.db, {
        targets: [
          { itemId: first.id, copies: 1 },
          { itemId: second.id, copies: 2 },
        ],
        actor: ACTOR,
      });
      expect(spy).toHaveBeenCalledTimes(1);
      expect(result.jobs.map((job) => job.status)).toEqual([
        "failed",
        "failed",
      ]);
    } finally {
      spy.mockRestore();
    }
  });

  it("a printer that connects but will not list its files still gets whole labels", async () => {
    const zebra = await fake({ state: { silent: ["^HW"] } });
    await printerFor(zebra);
    const item = await insert();
    const result = await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    expect(result.mode).toBe("inline");
    expect(result.jobs[0]?.status).toBe("sent");
  });
});

/**
 * Lets every connection through except the numbered ones, which go to a closed
 * port instead and so are refused. Counts all of them.
 */
function refuseConnections(
  numbers: readonly number[],
  closedPort: number,
): { calls: () => number; restore: () => void } {
  const real = net.createConnection.bind(net) as (
    ...args: unknown[]
  ) => net.Socket;
  let calls = 0;
  const spy = vi.spyOn(net, "createConnection").mockImplementation(((
    ...args: unknown[]
  ) => {
    calls += 1;
    if (numbers.includes(calls)) {
      return real({ host: "127.0.0.1", port: closedPort });
    }
    return real(...args);
  }) as unknown as typeof net.createConnection);
  return { calls: () => calls, restore: () => spy.mockRestore() };
}

describe("a connection that fails after the printer has answered", () => {
  const ready = () =>
    describeStatus({
      hs: null,
      hqes: null,
      silentOnStatus: false,
      dpmm: 8,
      now: new Date(Date.now() - 4 * 60_000),
    });

  it.each([
    [2, "the install write"],
    [3, "the install's verifying read"],
  ])("fails connection %i (%s): the label prints whole, and no offline status is stored", async (failing) => {
    const zebra = await fake();
    const closed = await fake({ mode: "refuse" });
    const before = ready();
    const printer = await printerFor(zebra, { lastStatus: before });
    const item = await insert();
    const spy = refuseConnections([failing], closed.port);
    try {
      const result = await printLabels(t.db, {
        targets: [{ itemId: item.id, copies: 1 }],
        actor: ACTOR,
      });
      // Directory read, install, verifying read (not made when the install
      // itself failed), then the whole label.
      expect(spy.calls()).toBe(failing === 2 ? 3 : 4);
      expect(result.mode).toBe("inline");
      expect(result.jobs[0]).toMatchObject({
        status: "sent",
        error: null,
        attempts: 1,
      });
    } finally {
      spy.restore();
    }
    // The label went out whole, in one piece, and nothing recalled a format.
    expect(labelWrites(zebra)).toHaveLength(1);
    expect(zebra.labelBlocks().join("")).not.toContain("^XF");
    // "Not answering" is never stored: the stored status is untouched.
    expect(await storedStatus(printer.id)).toMatchObject({
      state: "ready",
      checkedAt: before.checkedAt,
    });
  });

  it("still reports a refused FIRST connection as unreachable, with one attempt", async () => {
    const zebra = await fake();
    const closed = await fake({ mode: "refuse" });
    const printer = await printerFor(zebra, { lastStatus: ready() });
    const item = await insert();
    const spy = refuseConnections([1], closed.port);
    try {
      const result = await printLabels(t.db, {
        targets: [{ itemId: item.id, copies: 1 }],
        actor: ACTOR,
      });
      expect(spy.calls()).toBe(1);
      expect(result.jobs[0]?.status).toBe("failed");
    } finally {
      spy.restore();
    }
    expect((await storedStatus(printer.id))?.state).toBe("offline");
  });
});

describe("the stored printer status after a send", () => {
  const readyStatus = () =>
    describeStatus({
      hs: null,
      hqes: null,
      silentOnStatus: false,
      dpmm: 8,
      now: new Date(Date.now() - 4 * 60_000),
    });

  it("a send that could not connect stores the offline status with the job's message", async () => {
    const zebra = await fake({ mode: "refuse" });
    const printer = await printerFor(zebra, {
      useStoredFormats: false,
      lastStatus: { ...readyStatus(), summary: "Ready" },
    });
    const item = await insert();
    const result = await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    const status = await storedStatus(printer.id);
    expect(status).toMatchObject({
      state: "offline",
      reachable: false,
      summary: result.jobs[0]?.error,
    });
    expect(Date.now() - Date.parse(status?.checkedAt ?? "")).toBeLessThan(
      60_000,
    );
  });

  it("the same when the formats could not be checked because the connection failed", async () => {
    const zebra = await fake({ mode: "refuse" });
    const printer = await printerFor(zebra, { lastStatus: readyStatus() });
    const item = await insert();
    await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    expect(await storedStatus(printer.id)).toMatchObject({
      state: "offline",
      reachable: false,
    });
  });

  it("a printer that accepts the connection and closes it is not a send, and clears nothing", async () => {
    // Something else that holds the port, or a print server that drops a
    // connection while it is busy.
    let connections = 0;
    const server = net.createServer((socket) => {
      connections += 1;
      socket.on("error", () => {});
      socket.end();
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", () => resolve()),
    );
    const port = (server.address() as net.AddressInfo).port;
    try {
      const offline = offlineStatus(
        `Printer at 127.0.0.1:${port} did not answer`,
        new Date(Date.now() - 4 * 60_000),
      );
      const printer = await makePrinter(t.db, {
        port,
        useStoredFormats: false,
        lastStatus: offline,
      });
      const item = await insert();
      const result = await printLabels(t.db, {
        targets: [{ itemId: item.id, copies: 1 }],
        actor: ACTOR,
      });
      expect(connections).toBe(1);
      expect(result.jobs[0]).toMatchObject({
        status: "failed",
        attempts: 1,
        sentAt: null,
      });
      expect(result.jobs[0]?.error).toBe(
        `Printer at 127.0.0.1:${port} closed the connection before taking the label`,
      );
      // The stored "not answering" status is still there: nothing went through.
      expect(await storedStatus(printer.id)).toMatchObject({
        state: "offline",
        checkedAt: offline.checkedAt,
      });
      expect(await pendingCount(t.db, { printerId: printer.id })).toBe(1);
    } finally {
      server.close();
    }
  });

  it("a connection error that is not in the usual list still counts as not reaching the printer", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra, { lastStatus: readyStatus() });
    const item = await insert();
    const spy = vi.spyOn(net, "createConnection").mockImplementation((() => {
      const socket = new net.Socket();
      setImmediate(() =>
        socket.emit(
          "error",
          Object.assign(new Error("connect ECONNRESET"), {
            code: "ECONNRESET",
          }),
        ),
      );
      return socket;
    }) as unknown as typeof net.createConnection);
    try {
      const result = await printLabels(t.db, {
        targets: [{ itemId: item.id, copies: 1 }],
        actor: ACTOR,
      });
      // One attempt: the print was not tried a second time inline.
      expect(spy).toHaveBeenCalledTimes(1);
      expect(result.jobs[0]?.status).toBe("failed");
    } finally {
      spy.mockRestore();
    }
    expect(await storedStatus(printer.id)).toMatchObject({
      state: "offline",
      reachable: false,
    });
  });

  it("a connection dropped mid-write does not say the printer is offline", async () => {
    const zebra = await fake({ mode: "drop-mid-write" });
    const ready = readyStatus();
    const printer = await printerFor(zebra, {
      useStoredFormats: false,
      lastStatus: ready,
    });
    const item = await insert();
    const result = await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    expect(result.jobs[0]?.status).toBe("failed");
    expect(await storedStatus(printer.id)).toMatchObject({
      state: "ready",
      checkedAt: ready.checkedAt,
    });
  });

  it("a send that works while the stored status says not answering clears it, without a status query", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra, {
      useStoredFormats: false,
      lastStatus: offlineStatus(
        `Printer at 127.0.0.1:${zebra.port} did not answer`,
        new Date(Date.now() - 4 * 60_000),
      ),
    });
    const item = await insert();
    const result = await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    expect(result.jobs[0]?.status).toBe("sent");
    // Stored as "not checked", never as Ready: a clean write does not prove it.
    expect(await storedStatus(printer.id)).toBeNull();
    expect(zebra.jobs).toHaveLength(1);
    expect(zebra.jobs.flatMap((job) => job.commands)).not.toContain("~HS");
  });

  it("a send that works leaves a stored problem alone, such as a head left open", async () => {
    const zebra = await fake();
    const open = {
      ...readyStatus(),
      state: "attention" as const,
      summary: "The print head is open. Close it firmly.",
      problems: [
        {
          code: "head-open",
          message: "The print head is open. Close it firmly.",
        },
      ],
    };
    const printer = await printerFor(zebra, {
      useStoredFormats: false,
      lastStatus: open,
    });
    const item = await insert();
    await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    expect(await storedStatus(printer.id)).toMatchObject({
      state: "attention",
      checkedAt: open.checkedAt,
    });
  });

  it("a retry that works clears the offline status the failed send stored", async () => {
    const zebra = await fake({ mode: "refuse" });
    const printer = await printerFor(zebra, { useStoredFormats: false });
    const item = await insert();
    const failed = await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    expect((await storedStatus(printer.id))?.state).toBe("offline");
    await zebra.setMode("online");
    const retried = await retryJob(t.db, failed.jobs[0]?.id ?? 0);
    expect(retried.jobs[0]?.status).toBe("sent");
    expect(await storedStatus(printer.id)).toBeNull();
  });

  it("an ordinary successful send makes no status query and leaves the stored status alone", async () => {
    const zebra = await fake();
    const ready = readyStatus();
    const printer = await printerFor(zebra, {
      useStoredFormats: false,
      lastStatus: ready,
    });
    const item = await insert();
    await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    expect(zebra.jobs).toHaveLength(1);
    expect(zebra.jobs.flatMap((job) => job.commands)).not.toContain("~HS");
    expect(await storedStatus(printer.id)).toMatchObject({
      checkedAt: ready.checkedAt,
    });
  });

  it("clearing the status that fails never changes how the print is reported", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra, {
      useStoredFormats: false,
      lastStatus: offlineStatus("Printer at 127.0.0.1:1 did not answer"),
    });
    const item = await insert();
    const db = new Proxy(t.db, {
      get(target, property, receiver) {
        if (property !== "update")
          return Reflect.get(target, property, receiver);
        return (table: unknown) => {
          if (table === printers) {
            return {
              set: (values: Record<string, unknown>) => {
                if ("lastStatus" in values) throw new Error("connection blip");
                return target.update(table as typeof printers).set(values);
              },
            };
          }
          return target.update(table as typeof labelPrintJobs);
        };
      },
    }) as typeof t.db;
    const result = await printLabels(db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: ACTOR,
    });
    expect(result.jobs[0]?.status).toBe("sent");
    expect((await storedStatus(printer.id))?.state).toBe("offline");
  });
});

describe("with 50 × 40 mm labels off the printer sees exactly what it saw before", () => {
  it("a part, a tool and a place printed twice, then Install or verify: the same connections and commands", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const part = await insert();
    const tool = await makeItem(t.db, { kind: "tool", name: "Calipers" });
    const place = await makeLocation(t.db, { kind: "box", name: "Box 01" });
    const targets = [
      { itemId: part.id },
      { itemId: tool.id },
      { locationId: place.id },
    ];
    const gfa = (command: string) => command.replace(/\^GFA,[^^]*/g, "^GFA…");
    const connections = () => zebra.jobs.map((job) => job.commands.map(gfa));

    const first = await printLabels(t.db, { targets, actor: ACTOR });
    expect(first.mode).toBe("stored");
    expect(first.jobs.map((job) => job.template)).toEqual([
      "part",
      "tool",
      "place",
    ]);
    const partCode = await getCodeFor(t.db, { itemId: part.id });
    const toolCode = await getCodeFor(t.db, { itemId: tool.id });
    const placeCode = await getCodeFor(t.db, { locationId: place.id });
    const recall = (name: string, code: string, fields: string[]) =>
      [
        "^XA",
        "^CI28",
        "^PW280",
        "^LL120",
        `^XFE:${name}.ZPL^FS`,
        `^FN1^FH^FDMM,AHTTPS://BINDEX.EXAMPLE.COM/I/${code}^FS`,
        ...fields.map((text, index) => `^FN${index + 2}^FH^FD${text}^FS`),
        "^PQ1",
        "^XZ",
      ].join("\n");
    const written = connections();
    expect(written).toHaveLength(4);
    expect(written[0]).toEqual(["^XA^HWE:BX*.ZPL^XZ"]);
    expect(written[1]?.map((command) => command.split("\n")[1])).toEqual([
      "^DFE:BXP1A.ZPL^FS",
      "^DFE:BXL1A.ZPL^FS",
      "^DFE:BXT1A.ZPL^FS",
    ]);
    expect(written[2]).toEqual(["^XA^HWE:BX*.ZPL^XZ"]);
    expect(written[3]).toEqual([
      recall("BXP1A", partCode ?? "", ["M3x5x4", "HEAT-SET INSERT", "BRASS"]),
      recall("BXT1A", toolCode ?? "", ["CALIPERS", " ", " "]),
      recall("BXL1A", placeCode ?? "", ["BOX 01", " ", "BOX"]),
    ]);

    // The second print: the formats are trusted, so one connection and no ^DF or ^HW.
    zebra.clearJobs();
    const second = await printLabels(t.db, { targets, actor: ACTOR });
    expect(second.mode).toBe("stored");
    const again = connections();
    expect(again).toHaveLength(1);
    expect(again[0]?.map((command) => command.slice(0, 40))).toHaveLength(3);
    expect(again[0]?.join("")).not.toMatch(/\^DF|\^HW|BXW/);
    expect(
      again[0]?.every((command) => command.includes("^PW280\n^LL120")),
    ).toBe(true);

    // Install or verify sends the seven small formats, and nothing else.
    zebra.clearJobs();
    const installed = await installFormats(t.db, printer.id);
    expect(installed.formats.map((format) => format.name)).toEqual([
      "BXP1A",
      "BXP1B",
      "BXP1C",
      "BXL1A",
      "BXL1B",
      "BXL1C",
      "BXT1A",
    ]);
    const install = connections();
    expect(install).toHaveLength(2);
    expect(install[0]?.map((command) => command.split("\n")[1])).toEqual([
      "^DFE:BXP1A.ZPL^FS",
      "^DFE:BXP1B.ZPL^FS",
      "^DFE:BXP1C.ZPL^FS",
      "^DFE:BXL1A.ZPL^FS",
      "^DFE:BXL1B.ZPL^FS",
      "^DFE:BXL1C.ZPL^FS",
      "^DFE:BXT1A.ZPL^FS",
    ]);
    expect(install[1]).toEqual(["^XA^HWE:BX*.ZPL^XZ"]);
    expect([...zebra.state.files.keys()].sort()).toEqual(
      [
        "E:BXL1A.ZPL",
        "E:BXL1B.ZPL",
        "E:BXL1C.ZPL",
        "E:BXP1A.ZPL",
        "E:BXP1B.ZPL",
        "E:BXP1C.ZPL",
        "E:BXT1A.ZPL",
      ].sort(),
    );
  });
});

// --- Two label sizes -----------------------------------------------------------------

const MIXED_WORDS =
  "Print 35 × 15 mm and 50 × 40 mm labels separately: a printer holds one roll at a time.";

/** Every row of the print history, as the database holds it. */
const allJobs = () =>
  t.db.select().from(labelPrintJobs).orderBy(labelPrintJobs.id);

/** The commands of every connection, as text. */
const sentText = (zebra: FakeZebra) =>
  zebra.jobs.map((job) => job.data).join("");

describe("printing the 50 × 40 mm label", () => {
  it("to a 50 × 40 roll installs only BXW1A and recalls it with ^PW400 ^LL320 and no offset", async () => {
    await setLargeLabels(t.db, true);
    const zebra = await fake();
    // A tuned printer: its offsets and nudge belong to the small roll.
    const printer = await printerFor(zebra, {
      offsetX: 12,
      offsetY: 9,
      qrYNudge: 4,
    });
    await setRoll(t.db, printer.id, "50x40");
    const part = await insert({
      name: "M3 nut",
      spec: "M3",
      material: "Steel",
    });
    const result = await printLabels(t.db, {
      targets: [{ itemId: part.id, copies: 2 }],
      size: "50x40",
      actor: ACTOR,
    });
    expect(result.mode).toBe("stored");
    expect(result.jobs[0]).toMatchObject({
      status: "sent",
      template: "part-50x40",
      copies: 2,
    });
    expect([...zebra.state.files.keys()]).toEqual(["E:BXW1A.ZPL"]);
    expect(zebra.state.files.get("E:BXW1A.ZPL")).toContain("^LH0,0");
    expect(zebra.state.files.get("E:BXW1A.ZPL")).toContain("^FO24,146");
    const recorded = await t.db
      .select()
      .from(printerFormats)
      .where(eq(printerFormats.printerId, printer.id));
    expect(recorded.map((row) => row.formatName)).toEqual(["BXW1A"]);
    const writes = labelWrites(zebra);
    expect(writes).toHaveLength(1);
    const recall = writes[0]?.data ?? "";
    expect(recall).toContain("^PW400\n^LL320\n^XFE:BXW1A.ZPL^FS");
    expect(recall).toContain("^PQ2");
    expect(recall).not.toMatch(/\^LH/);
    expect(recall).toContain("^FN2^FH^FDM3 NUT^FS");
    expect(recall).not.toContain("BXP1");
  });

  it("the hero is the name and the lines follow: a long name uses another stored format", async () => {
    await setLargeLabels(t.db, true);
    const zebra = await fake();
    const printer = await printerFor(zebra, { useStoredFormats: false });
    await setRoll(t.db, printer.id, "50x40");
    const part = await insert({ labelQty: 20 });
    const result = await printLabels(t.db, {
      targets: [{ itemId: part.id }],
      size: "50x40",
      actor: ACTOR,
    });
    expect(result.mode).toBe("inline");
    const zpl = result.jobs[0]?.zpl ?? "";
    expect(zpl).toContain("^PW400\n^LL320\n^LH0,0");
    expect(zpl).toContain("^FDHEAT-SET INSERT^FS");
    expect(zpl).toContain("^FDM3x5x4^FS");
    expect(zpl).toContain("^FDBRASS  20 PCS^FS");
  });

  it("every kind records its own template: part-50x40, tool-50x40, place-50x40", async () => {
    await setLargeLabels(t.db, true);
    const zebra = await fake();
    const printer = await printerFor(zebra);
    await setRoll(t.db, printer.id, "50x40");
    const part = await insert();
    const tool = await makeItem(t.db, { kind: "tool", name: "Calipers" });
    const place = await makeLocation(t.db, { kind: "box", name: "Box 01" });
    const result = await printLabels(t.db, {
      targets: [
        { itemId: part.id },
        { itemId: tool.id },
        { locationId: place.id },
      ],
      size: "50x40",
      actor: ACTOR,
    });
    expect(result.jobs.map((job) => job.template)).toEqual([
      "part-50x40",
      "tool-50x40",
      "place-50x40",
    ]);
    expect(result.jobs.every((job) => job.status === "sent")).toBe(true);
  });

  it("a press on a 35 × 15 roll sends nothing and records nothing", async () => {
    await setLargeLabels(t.db, true);
    const zebra = await fake();
    await printerFor(zebra, { name: "ZD420-203dpi" });
    const part = await insert();
    const error = await rejection(
      printLabels(t.db, {
        targets: [{ itemId: part.id }],
        size: "50x40",
        actor: ACTOR,
      }),
    );
    expect(error).toBeInstanceOf(RollMismatchError);
    expect((error as Error).message).toBe(
      "ZD420-203dpi has the 35 × 15 mm roll in, not the 50 × 40 mm roll.",
    );
    expect(zebra.jobs).toHaveLength(0);
    expect(await allJobs()).toHaveLength(0);
    expect(await t.db.select().from(printerFormats)).toHaveLength(0);
  });

  it("with the setting off a 50 × 40 request is refused in words, sending and recording nothing", async () => {
    const zebra = await fake();
    await printerFor(zebra);
    const part = await insert();
    const error = await rejection(
      printLabels(t.db, {
        targets: [{ itemId: part.id }],
        size: "50x40",
        actor: ACTOR,
      }),
    );
    expect(error).toBeInstanceOf(LargeLabelsOffError);
    expect((error as Error).message).toBe(
      "50 × 40 mm labels are turned off. Turn them on in Settings, Labels.",
    );
    expect(zebra.jobs).toHaveLength(0);
    expect(await allJobs()).toHaveLength(0);
  });

  it("a small press on a 50 × 40 roll is refused the same way", async () => {
    await setLargeLabels(t.db, true);
    const zebra = await fake();
    const printer = await printerFor(zebra, { name: "ZD420-203dpi" });
    await setRoll(t.db, printer.id, "50x40");
    const part = await insert();
    for (const size of [undefined, "35x15" as const]) {
      const error = await rejection(
        printLabels(t.db, {
          targets: [{ itemId: part.id }],
          size,
          actor: ACTOR,
        }),
      );
      expect(error).toBeInstanceOf(RollMismatchError);
      expect((error as Error).message).toBe(
        "ZD420-203dpi has the 50 × 40 mm roll in, not the 35 × 15 mm roll.",
      );
    }
    expect(zebra.jobs).toHaveLength(0);
    expect(await allJobs()).toHaveLength(0);
  });

  it("a roll that is not the printer named is refused too, and the other printer is not tried", async () => {
    await setLargeLabels(t.db, true);
    const a = await fake();
    const b = await fake();
    const small = await printerFor(a, { name: "Small" });
    const large = await printerFor(b, { name: "Large" });
    await setRoll(t.db, large.id, "50x40");
    const part = await insert();
    const error = await rejection(
      printLabels(t.db, {
        targets: [{ itemId: part.id }],
        printerId: small.id,
        size: "50x40",
        actor: ACTOR,
      }),
    );
    expect(error).toBeInstanceOf(RollMismatchError);
    expect(a.jobs).toHaveLength(0);
    expect(b.jobs).toHaveLength(0);
    expect(await allJobs()).toHaveLength(0);
  });

  it("mixed sizes in one call are refused, sending and recording nothing", async () => {
    await setLargeLabels(t.db, true);
    const zebra = await fake();
    const printer = await printerFor(zebra);
    await setRoll(t.db, printer.id, "50x40");
    const a = await insert({ name: "A" });
    const b = await insert({ name: "B" });
    for (const input of [
      {
        targets: [
          { itemId: a.id, size: "35x15" as const },
          { itemId: b.id, size: "50x40" as const },
        ],
      },
      {
        size: "50x40" as const,
        targets: [{ itemId: a.id }, { itemId: b.id, size: "35x15" as const }],
      },
    ]) {
      const error = await rejection(
        printLabels(t.db, { ...input, actor: ACTOR }),
      );
      expect(error).toBeInstanceOf(ValidationError);
      expect((error as Error).message).toBe(MIXED_WORDS);
    }
    expect(zebra.jobs).toHaveLength(0);
    expect(await allJobs()).toHaveLength(0);
  });

  it("two printers: each size goes to its roll, the default first", async () => {
    await setLargeLabels(t.db, true);
    const smallZebra = await fake();
    const largeZebra = await fake();
    await printerFor(smallZebra, { name: "Small", useStoredFormats: false });
    const large = await printerFor(largeZebra, {
      name: "Large",
      useStoredFormats: false,
    });
    await setRoll(t.db, large.id, "50x40");
    const part = await insert();

    const small = await printLabels(t.db, {
      targets: [{ itemId: part.id }],
      actor: ACTOR,
    });
    expect(small.printerId).not.toBe(large.id);
    expect(smallZebra.jobs).toHaveLength(1);
    expect(largeZebra.jobs).toHaveLength(0);
    expect(smallZebra.jobs[0]?.data).toContain("^PW280");

    const big = await printLabels(t.db, {
      targets: [{ itemId: part.id }],
      size: "50x40",
      actor: ACTOR,
    });
    expect(big.printerId).toBe(large.id);
    expect(smallZebra.jobs).toHaveLength(1);
    expect(largeZebra.jobs).toHaveLength(1);
    expect(largeZebra.jobs[0]?.data).toContain("^PW400\n^LL320");
  });
});

describe("the 50 × 40 mm label at other resolutions and addresses", () => {
  it("a 300 dpi printer prints it at 600 × 480 dots, stored, with the layout's own QR size", async () => {
    await setLargeLabels(t.db, true);
    const zebra = await fake({ state: { dpmm: 12 } });
    const printer = await printerFor(zebra, { dpmm: 12 });
    await setRoll(t.db, printer.id, "50x40");
    const part = await insert({ name: "M3 nut" });
    const result = await printLabels(t.db, {
      targets: [{ itemId: part.id }],
      size: "50x40",
      actor: ACTOR,
    });
    expect(result.mode).toBe("stored");
    expect(result.jobs[0]?.zpl).toContain("^PW600\n^LL480\n^XFE:BXW1A.ZPL");
    expect(zebra.state.files.get("E:BXW1A.ZPL")).toContain("^FO36,219^BQN,2,9");
    const preview = await previewFor(
      t.db,
      { itemId: part.id },
      { size: "50x40", printerId: printer.id },
    );
    expect(preview).toMatchObject({ widthMm: 50, heightMm: 40, dpmm: 12 });
    expect(preview.svg).toContain('viewBox="0 0 600 480"');
  });

  it("an address that needs the larger QR symbol prints inline at its own size, never recalled", async () => {
    // 41 characters in upper case: version 3.
    await setSetting(
      t.db,
      "publicBaseUrl",
      "https://workshop-inventory.example.org",
    );
    await setLargeLabels(t.db, true);
    const zebra = await fake();
    const printer = await printerFor(zebra);
    await setRoll(t.db, printer.id, "50x40");
    const part = await insert({ name: "M3 nut" });
    const result = await printLabels(t.db, {
      targets: [{ itemId: part.id }],
      size: "50x40",
      actor: ACTOR,
    });
    expect(result.mode).toBe("inline");
    expect(result.jobs[0]?.status).toBe("sent");
    expect(result.jobs[0]?.zpl).toContain("^BQN,2,5");
    expect(result.jobs[0]?.zpl).not.toContain("^XF");
    expect(zebra.state.files.size).toBe(0);
  });

  it("with stored formats off a large label is printed whole and nothing is installed", async () => {
    await setLargeLabels(t.db, true);
    const zebra = await fake();
    const printer = await printerFor(zebra, { useStoredFormats: false });
    await setRoll(t.db, printer.id, "50x40");
    const part = await insert();
    const result = await printLabels(t.db, {
      targets: [{ itemId: part.id }],
      size: "50x40",
      actor: ACTOR,
    });
    expect(result.mode).toBe("inline");
    expect(zebra.jobs).toHaveLength(1);
    expect(zebra.state.files.size).toBe(0);
  });
});

describe("retrying with two sizes", () => {
  /** A 50 × 40 mm label that failed on a printer that was off, ready to retry. */
  async function failedLarge(options: { setting?: boolean } = {}) {
    await setLargeLabels(t.db, true);
    const zebra = await fake({ mode: "refuse" });
    const printer = await printerFor(zebra, {
      name: "Large",
      useStoredFormats: false,
    });
    await setRoll(t.db, printer.id, "50x40");
    const item = await insert({ name: "Retry me" });
    const failed = await printLabels(t.db, {
      targets: [{ itemId: item.id }],
      size: "50x40",
      actor: ACTOR,
    });
    const job = failed.jobs[0];
    if (!job) throw new Error("no job");
    expect(job).toMatchObject({ status: "failed", template: "part-50x40" });
    if (options.setting === false) await setLargeLabels(t.db, false);
    return { zebra, printer, item, job };
  }

  it("keeps the size: a retry on the same roll sends the large label again", async () => {
    const { zebra, job } = await failedLarge();
    await zebra.setMode("online");
    const retried = await retryJob(t.db, job.id);
    expect(retried.jobs[0]).toMatchObject({
      status: "sent",
      template: "part-50x40",
      attempts: 2,
    });
    expect(zebra.jobs[0]?.data).toContain("^PW400\n^LL320");
  });

  it("re-routes to the printer with that roll when its own printer no longer holds it", async () => {
    const { printer, job } = await failedLarge();
    const other = await fake();
    const second = await printerFor(other, {
      name: "Second",
      useStoredFormats: false,
    });
    await setRoll(t.db, second.id, "50x40");
    await setRoll(t.db, printer.id, "35x15");
    const retried = await retryJob(t.db, job.id);
    expect(retried.printerId).toBe(second.id);
    expect(retried.jobs[0]).toMatchObject({
      status: "sent",
      printerId: second.id,
      template: "part-50x40",
    });
    expect(other.jobs[0]?.data).toContain("^PW400");
  });

  it("is refused when no printer has the roll, and the row is exactly as it was", async () => {
    const { zebra, printer, job } = await failedLarge();
    await zebra.setMode("online");
    await setRoll(t.db, printer.id, "35x15");
    const before = await allJobs();
    zebra.clearJobs();
    const error = await rejection(retryJob(t.db, job.id));
    expect(error).toBeInstanceOf(RollMismatchError);
    expect((error as Error).message).toBe(
      "Large has the 35 × 15 mm roll in, not the 50 × 40 mm roll.",
    );
    expect(zebra.jobs).toHaveLength(0);
    expect(await allJobs()).toEqual(before);
  });

  it("with the setting off is refused in words, and the row is unchanged", async () => {
    const { zebra, job } = await failedLarge({ setting: false });
    await zebra.setMode("online");
    const before = await allJobs();
    zebra.clearJobs();
    const error = await rejection(retryJob(t.db, job.id));
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as Error).message).toBe(
      "Not sent: 50 × 40 mm labels are turned off. Turn them on in Settings, Labels, or cancel this label.",
    );
    expect(zebra.jobs).toHaveLength(0);
    expect(await allJobs()).toEqual(before);
    // It can still be cancelled.
    await cancelJob(t.db, job.id);
  });

  it("a small job is refused on a printer that holds the 50 × 40 roll, row unchanged", async () => {
    await setLargeLabels(t.db, true);
    const zebra = await fake({ mode: "refuse" });
    const printer = await printerFor(zebra, {
      name: "Large",
      useStoredFormats: false,
    });
    const item = await insert();
    const failed = await printLabels(t.db, {
      targets: [{ itemId: item.id }],
      actor: ACTOR,
    });
    expect(failed.jobs[0]?.template).toBe("part");
    await setRoll(t.db, printer.id, "50x40");
    await zebra.setMode("online");
    const before = await allJobs();
    const error = await rejection(retryJob(t.db, failed.jobs[0]?.id ?? 0));
    expect(error).toBeInstanceOf(RollMismatchError);
    expect(zebra.jobs).toHaveLength(0);
    expect(await allJobs()).toEqual(before);
  });

  it("the deleted-item fallback of a large job is checked like any other", async () => {
    const { zebra, printer, item, job } = await failedLarge();
    const recorded = job.zpl;
    expect(recorded).toContain("^PW400");
    await t.db.delete(items).where(eq(items.id, item.id));
    await zebra.setMode("online");

    // The roll is the other size: nothing is sent, the row is as it was.
    await setRoll(t.db, printer.id, "35x15");
    let before = await allJobs();
    zebra.clearJobs();
    expect(await rejection(retryJob(t.db, job.id))).toBeInstanceOf(
      RollMismatchError,
    );
    expect(zebra.jobs).toHaveLength(0);
    expect(await allJobs()).toEqual(before);

    // The setting off: the same.
    await setLargeLabels(t.db, false);
    before = await allJobs();
    expect(await rejection(retryJob(t.db, job.id))).toBeInstanceOf(
      ConflictError,
    );
    expect(zebra.jobs).toHaveLength(0);
    expect(await allJobs()).toEqual(before);

    // The roll is in: the recorded label goes out as recorded.
    await setLargeLabels(t.db, true);
    await setRoll(t.db, printer.id, "50x40");
    const retried = await retryJob(t.db, job.id);
    expect(retried.jobs[0]?.status).toBe("sent");
    expect(zebra.jobs[0]?.data).toBe(recorded);
  });

  it("the deleted-item fallback of a small job is refused on a 50 × 40 roll", async () => {
    await setLargeLabels(t.db, true);
    const zebra = await fake({ mode: "refuse" });
    const printer = await printerFor(zebra, { useStoredFormats: false });
    const item = await insert();
    const failed = await printLabels(t.db, {
      targets: [{ itemId: item.id }],
      actor: ACTOR,
    });
    await t.db.delete(items).where(eq(items.id, item.id));
    await setRoll(t.db, printer.id, "50x40");
    await zebra.setMode("online");
    const before = await allJobs();
    expect(
      await rejection(retryJob(t.db, failed.jobs[0]?.id ?? 0)),
    ).toBeInstanceOf(RollMismatchError);
    expect(zebra.jobs).toHaveLength(0);
    expect(await allJobs()).toEqual(before);
  });

  it("an explicit printer is the only one considered", async () => {
    const { zebra, printer, job } = await failedLarge();
    await zebra.setMode("online");
    const other = await fake();
    const second = await printerFor(other, { name: "Second" });
    await setRoll(t.db, printer.id, "35x15");
    await setRoll(t.db, second.id, "50x40");
    const error = await rejection(
      retryJob(t.db, job.id, { printerId: printer.id }),
    );
    expect(error).toBeInstanceOf(RollMismatchError);
    expect(zebra.jobs).toHaveLength(0);
    expect(other.jobs).toHaveLength(0);
    const sent = await retryJob(t.db, job.id, { printerId: second.id });
    expect(sent.jobs[0]?.status).toBe("sent");
  });
});

describe("retryPending and retryAllWaiting with two sizes", () => {
  /** A small and a large label, both failed on the same printer. */
  async function waitingBoth() {
    await setLargeLabels(t.db, true);
    const zebra = await fake({ mode: "refuse" });
    const printer = await printerFor(zebra, {
      name: "Only",
      useStoredFormats: false,
    });
    const small = await insert({ name: "Small one" });
    const large = await insert({ name: "Large one" });
    await printLabels(t.db, { targets: [{ itemId: small.id }], actor: ACTOR });
    await setRoll(t.db, printer.id, "50x40");
    await printLabels(t.db, {
      targets: [{ itemId: large.id }],
      size: "50x40",
      actor: ACTOR,
    });
    await setRoll(t.db, printer.id, "35x15");
    await zebra.setMode("online");
    zebra.clearJobs();
    return { zebra, printer };
  }

  it("retryPending leaves the other size waiting and reports left", async () => {
    const { zebra, printer } = await waitingBoth();
    const result = await retryPending(t.db, { printerId: printer.id });
    expect(result.jobs.map((job) => job.template)).toEqual(["part"]);
    expect(result.jobs[0]?.status).toBe("sent");
    expect(result.left).toEqual([{ size: "50x40", count: 1 }]);
    expect(sentText(zebra)).not.toContain("^PW400");
    const rows = await allJobs();
    expect(rows.map((row) => [row.template, row.status])).toEqual([
      ["part", "sent"],
      ["part-50x40", "failed"],
    ]);
    expect(await waitingLargeCount(t.db)).toBe(1);
  });

  it("retryPending on a 50 × 40 roll takes the large label and leaves the small one", async () => {
    const { zebra, printer } = await waitingBoth();
    await setRoll(t.db, printer.id, "50x40");
    const result = await retryPending(t.db, { printerId: printer.id });
    expect(result.jobs.map((job) => job.template)).toEqual(["part-50x40"]);
    expect(result.left).toEqual([{ size: "35x15", count: 1 }]);
    expect(sentText(zebra)).toContain("^PW400");
    expect(sentText(zebra)).not.toContain("^PW280");
  });

  it("retryPending with the setting off takes only the 35 × 15 labels", async () => {
    const { zebra, printer } = await waitingBoth();
    await setLargeLabels(t.db, false);
    const result = await retryPending(t.db);
    expect(result.printerId).toBe(printer.id);
    expect(result.jobs.map((job) => job.template)).toEqual(["part"]);
    expect(result.left).toEqual([{ size: "50x40", count: 1 }]);
    expect(sentText(zebra)).not.toContain("^PW400");
  });

  it("retryPending with no large labels is exactly the call it was: left is empty", async () => {
    await setLargeLabels(t.db, true);
    const zebra = await fake({ mode: "refuse" });
    const printer = await printerFor(zebra, { useStoredFormats: false });
    const item = await insert();
    await printLabels(t.db, { targets: [{ itemId: item.id }], actor: ACTOR });
    await zebra.setMode("online");
    const result = await retryPending(t.db, { printerId: printer.id });
    expect(result.left).toEqual([]);
    expect(result.jobs).toHaveLength(1);
    expect(result.jobs[0]?.status).toBe("sent");
  });

  it("retryAllWaiting covers every printer's jobs, each on the printer that holds its roll", async () => {
    await setLargeLabels(t.db, true);
    const smallZebra = await fake({ mode: "refuse" });
    const largeZebra = await fake({ mode: "refuse" });
    const small = await printerFor(smallZebra, {
      name: "Small",
      useStoredFormats: false,
    });
    const large = await printerFor(largeZebra, {
      name: "Large",
      useStoredFormats: false,
    });
    await setRoll(t.db, large.id, "50x40");
    const a = await insert({ name: "A part" });
    const b = await insert({ name: "B part" });
    await printLabels(t.db, { targets: [{ itemId: a.id }], actor: ACTOR });
    await printLabels(t.db, {
      targets: [{ itemId: b.id }],
      size: "50x40",
      actor: ACTOR,
    });
    // A third, small, failed on the large printer's address before its roll was set.
    await t.db
      .update(labelPrintJobs)
      .set({ printerId: large.id })
      .where(eq(labelPrintJobs.template, "part"));
    await smallZebra.setMode("online");
    await largeZebra.setMode("online");
    smallZebra.clearJobs();
    largeZebra.clearJobs();

    const result = await retryAllWaiting(t.db);
    expect(result.jobs.map((job) => job.status)).toEqual(["sent", "sent"]);
    expect(result.left).toEqual([]);
    // The small label's own printer holds the other roll: it goes to the one that fits.
    expect(smallZebra.jobs).toHaveLength(1);
    expect(smallZebra.jobs[0]?.data).toContain("^PW280");
    expect(largeZebra.jobs).toHaveLength(1);
    expect(largeZebra.jobs[0]?.data).toContain("^PW400");
    const rows = await allJobs();
    expect(rows.map((row) => [row.template, row.printerId])).toEqual([
      ["part", small.id],
      ["part-50x40", large.id],
    ]);
  });

  it("retryAllWaiting leaves a label that fits no printer waiting and counts it", async () => {
    const { zebra } = await waitingBoth();
    const result = await retryAllWaiting(t.db);
    expect(result.jobs.map((job) => job.template)).toEqual(["part"]);
    expect(result.left).toEqual([{ size: "50x40", count: 1 }]);
    expect(sentText(zebra)).not.toContain("^PW400");
    expect((await allJobs()).map((row) => row.status)).toEqual([
      "sent",
      "failed",
    ]);
  });

  it("retryAllWaiting with nothing to do sends nothing", async () => {
    await setLargeLabels(t.db, true);
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const result = await retryAllWaiting(t.db);
    expect(result).toMatchObject({
      jobs: [],
      mode: "none",
      printerId: printer.id,
      left: [],
    });
    expect(zebra.jobs).toHaveLength(0);
  });
});

describe("previews and browser prints of the 50 × 40 mm label", () => {
  it("previewFor takes a size: the large layout, its lines and its dimensions", async () => {
    const item = await insert({ name: "Digital calipers", spec: "150 mm" });
    const small = await previewFor(t.db, { itemId: item.id });
    const large = await previewFor(
      t.db,
      { itemId: item.id },
      { size: "50x40" },
    );
    expect(small).toMatchObject({ size: "35x15", widthMm: 35, heightMm: 15 });
    expect(large).toMatchObject({ size: "50x40", widthMm: 50, heightMm: 40 });
    expect(large.svg).toContain('viewBox="0 0 400 320"');
    expect(large.lines[0]).toBe("DIGITAL CALIPERS");
    expect(large.lines[1]).toBe("150 MM");
  });

  it("recordBrowserPrint records the size", async () => {
    const item = await insert();
    const small = await recordBrowserPrint(t.db, {
      target: { itemId: item.id },
      actor: ACTOR,
    });
    const large = await recordBrowserPrint(t.db, {
      target: { itemId: item.id },
      size: "50x40",
      actor: ACTOR,
    });
    expect(small.template).toBe("part");
    expect(large.template).toBe("part-50x40");
    expect(large.status).toBe("browser");
  });
});

describe("the labels of a drawer's grid and its bins", () => {
  async function gridDrawer(rows = 12, cols = 18, name = "Drawer 2") {
    return makeLocation(t.db, {
      kind: "drawer",
      name,
      gridRows: rows,
      gridCols: cols,
    });
  }
  const binIn = (
    parentId: string,
    overrides: Partial<
      typeof import("@/server/db/schema").locations.$inferInsert
    > = {},
  ) =>
    makeLocation(t.db, {
      kind: "box",
      name: "Bin 1",
      parentId,
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 10,
      colSpan: 2,
      ...overrides,
    });
  const kindLine = async (locationId: string, size?: "35x15" | "50x40") =>
    (await labelDataFor(t.db, { locationId }, { size })).text.lines[2];

  it("a drawer with a grid reads GRID with its size in units, a half unit as .5", async () => {
    const whole = await gridDrawer(12, 18);
    expect(await kindLine(whole.id)).toBe("GRID 9×6");
    const half = await gridDrawer(12, 19, "Drawer 3");
    expect(await kindLine(half.id)).toBe("GRID 9.5×6");
    const deep = await gridDrawer(13, 18, "Drawer 4");
    expect(await kindLine(deep.id)).toBe("GRID 9×6.5");
  });

  it("a bin reads BIN, its size and its height, the three lines of the label", async () => {
    const drawer = await gridDrawer();
    const bin = await binIn(drawer.id, { heightUnits: 6 });
    const data = await labelDataFor(t.db, { locationId: bin.id });
    expect(data.text.lines).toEqual(["BIN 1", "DRAWER 2", "BIN 1×5 6U"]);
    expect(data.advice).toBe(
      "Stick it on the bin's label tab, where you see it from above, or on the front wall of a bin 3U or taller.",
    );
  });

  it("a bin with no height reads BIN 1×5 and a half bin BIN 0.5×1 3U", async () => {
    const drawer = await gridDrawer();
    const plain = await binIn(drawer.id);
    expect(await kindLine(plain.id)).toBe("BIN 1×5");
    const half = await binIn(drawer.id, {
      name: "Bin 14",
      rowIdx: 4,
      colIdx: 11,
      rowSpan: 2,
      colSpan: 1,
      heightUnits: 3,
    });
    expect(await kindLine(half.id)).toBe("BIN 0.5×1 3U");
  });

  it("leaves BIN out when the line is longer than 13 characters", async () => {
    const drawer = await gridDrawer();
    const bin = await binIn(drawer.id, {
      name: "Bin 3",
      rowIdx: 4,
      colIdx: 4,
      rowSpan: 3,
      colSpan: 3,
      heightUnits: 6,
    });
    // "BIN 1.5×1.5 6U" is 14 characters.
    expect(await kindLine(bin.id)).toBe("1.5×1.5 6U");
    const unmeasured = await binIn(drawer.id, {
      name: "Bin 4",
      rowIdx: 8,
      colIdx: 8,
      rowSpan: 3,
      colSpan: 3,
    });
    expect(await kindLine(unmeasured.id)).toBe("BIN 1.5×1.5");
  });

  it("a bin off the grid is still a bin, and a bin moved to a shelf prints what a box prints", async () => {
    const drawer = await gridDrawer();
    const off = await binIn(drawer.id, {
      rowIdx: null,
      colIdx: null,
      heightUnits: 6,
    });
    expect(await kindLine(off.id)).toBe("BIN 1×5 6U");
    const shelf = await makeLocation(t.db, { kind: "shelf", name: "Shelf A" });
    const moved = await makeLocation(t.db, {
      kind: "box",
      name: "Bin 9",
      parentId: shelf.id,
      rowSpan: 10,
      colSpan: 2,
      heightUnits: 6,
    });
    const data = await labelDataFor(t.db, { locationId: moved.id });
    expect(data.text.lines[2]).toBe("BOX");
    expect(data.advice).toBeNull();
  });

  it("an organiser box still reads ORGANISER 6×4, also on a grid, where its height is not printed", async () => {
    const room = await makeLocation(t.db, { kind: "room", name: "Workshop" });
    const alone = await makeLocation(t.db, {
      kind: "box",
      name: "Organiser 03",
      parentId: room.id,
      gridRows: 4,
      gridCols: 6,
    });
    expect(await kindLine(alone.id)).toBe("ORGANISER 6×4");
    const drawer = await gridDrawer();
    const placed = await makeLocation(t.db, {
      kind: "box",
      name: "Dividers",
      parentId: drawer.id,
      gridRows: 1,
      gridCols: 3,
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 2,
      colSpan: 6,
      heightUnits: 3,
    });
    const data = await labelDataFor(t.db, { locationId: placed.id });
    expect(data.text.lines[2]).toBe("ORGANISER 3×1");
    expect(data.advice).toBeNull();
  });

  it("a drawer, a shelf and a plain box without a grid read what they read before", async () => {
    const drawer = await makeLocation(t.db, {
      kind: "drawer",
      name: "Drawer 1",
    });
    const box = await makeLocation(t.db, {
      kind: "box",
      name: "Box 1",
      parentId: drawer.id,
    });
    expect(await kindLine(drawer.id)).toBe("DRAWER");
    expect(await kindLine(box.id)).toBe("BOX");
  });

  it("the 50 × 40 mm label gets the full text, not shortened by the 13-character rule", async () => {
    const drawer = await gridDrawer();
    const bin = await binIn(drawer.id, {
      name: "Bin 3",
      rowIdx: 4,
      colIdx: 4,
      rowSpan: 3,
      colSpan: 3,
      heightUnits: 6,
    });
    const large = await labelDataFor(
      t.db,
      { locationId: bin.id },
      { size: "50x40" },
    );
    expect(large.large?.pieces.map((piece) => piece.text)).toContain(
      "BIN 1.5×1.5 6U",
    );
    expect(large.advice).toBeNull();
    // The drawer's own label, too.
    const drawerLarge = await labelDataFor(
      t.db,
      { locationId: drawer.id },
      { size: "50x40" },
    );
    expect(drawerLarge.large?.pieces.map((piece) => piece.text)).toContain(
      "GRID 9×6",
    );
  });

  it("previewFor carries the advice for a bin's 35 × 15 mm label, a different one under one unit across, and none for the large label", async () => {
    const drawer = await gridDrawer();
    const bin = await binIn(drawer.id, { heightUnits: 6 });
    const narrow = await binIn(drawer.id, {
      name: "Bin 14",
      rowIdx: 4,
      colIdx: 11,
      rowSpan: 2,
      colSpan: 1,
    });
    const plain = await previewFor(t.db, { locationId: bin.id });
    expect(plain.advice).toBe(
      "Stick it on the bin's label tab, where you see it from above, or on the front wall of a bin 3U or taller.",
    );
    // The printer prints plain letters: the multiplication sign is folded to x.
    expect(plain.lines[2]).toBe("BIN 1x5 6U");
    expect((await previewFor(t.db, { locationId: narrow.id })).advice).toBe(
      "Stick it on the side wall or on top of a lid: it is wider than this bin's front.",
    );
    expect(
      (await previewFor(t.db, { locationId: bin.id }, { size: "50x40" }))
        .advice,
    ).toBeNull();
    expect(
      (await previewFor(t.db, { locationId: drawer.id })).advice,
    ).toBeNull();
    const item = await insert();
    expect((await previewFor(t.db, { itemId: item.id })).advice).toBeNull();
  });

  it("no existing label's text changes: the place line is 13 characters, as the spec says", async () => {
    const { PLACE_TEMPLATE } = await import("@/lib/labels");
    const meta = PLACE_TEMPLATE.fields.find((field) => field.id === "meta");
    expect(meta?.sizes[0]?.maxChars).toBe(13);
  });
});

describe("the label of a storage box and of a bag", () => {
  const RATIOS = [0.56, 0.6] as const;

  async function garage() {
    const room = await makeLocation(t.db, { kind: "room", name: "Garage" });
    const rack = await makeLocation(t.db, {
      kind: "shelf",
      name: "Wall rack",
      parentId: room.id,
    });
    return { room, rack };
  }
  async function box(
    parentId: string,
    name: string,
    notes: string | null = null,
  ) {
    return makeLocation(t.db, { kind: "storage_box", name, parentId, notes });
  }
  async function bag(
    parentId: string,
    name: string,
    notes: string | null = null,
  ) {
    return makeLocation(t.db, { kind: "bag", name, parentId, notes });
  }

  /** The fitted lines of the 35 x 15 mm label at one glyph ratio. */
  async function small(locationId: string, ratio: number) {
    const source = await labelDataFor(t.db, { locationId }, { size: "35x15" });
    const fitted = fitLabel({
      template: source.template,
      text: source.text,
      qrPayload: source.qrPayload,
      options: { glyphWidthRatio: ratio },
    });
    return { tier: fitted.tier, lines: [...fitted.lines] };
  }
  /** The fitted lines of the 50 x 40 mm label without its code line. */
  async function large(locationId: string, ratio: number) {
    const source = await labelDataFor(t.db, { locationId }, { size: "50x40" });
    const fitted = fitLargeLabel({
      template: source.template,
      content: source.large as LargeContent,
      qrPayload: source.qrPayload,
      options: { glyphWidthRatio: ratio },
    });
    return { tier: fitted.tier, lines: fitted.lines.slice(0, -1) };
  }

  type Row = {
    title: string;
    make: () => Promise<string>;
    at56: { tier: string; lines: string[] };
    at60?: { tier: string; lines: string[] };
  };
  const rows35: Row[] = [
    {
      title: 'Bag 1, "USB cables", in Box 07',
      make: async () => {
        const { rack } = await garage();
        const parent = await box(rack.id, "Box 07", "Cables and cards");
        return (await bag(parent.id, "Bag 1", "USB cables")).id;
      },
      at56: { tier: "A", lines: ["BAG 1", "USB CABLES", ""] },
    },
    {
      title: 'Bag 12, "USB cables and adapters", in Box 07',
      make: async () => {
        const { rack } = await garage();
        const parent = await box(rack.id, "Box 07", "Cables and cards");
        return (await bag(parent.id, "Bag 12", "USB cables and adapters")).id;
      },
      at56: { tier: "A", lines: ["BAG 12", "USB CABLES AND A..", ""] },
      at60: { tier: "A", lines: ["BAG 12", "USB CABLES AND..", ""] },
    },
    {
      title: "Bag 4, no description, in Garage / Wall rack / Box 07",
      make: async () => {
        const { rack } = await garage();
        const parent = await box(rack.id, "Box 07", "Cables and cards");
        return (await bag(parent.id, "Bag 4")).id;
      },
      at56: { tier: "A", lines: ["BAG 4", "WALL RACK / BOX 07", "BAG"] },
      at60: { tier: "A", lines: ["BAG 4", "WALL RACK / BOX..", "BAG"] },
    },
    {
      title: 'Bag 3, "Chargers", in a storage box named "Storage box 12"',
      make: async () => {
        const { rack } = await garage();
        const parent = await box(rack.id, "Storage box 12");
        return (await bag(parent.id, "Bag 3", "Chargers")).id;
      },
      at56: { tier: "A", lines: ["BAG 3", "CHARGERS", ""] },
    },
    {
      title: 'Box 07, "Cables and cards", on Wall rack',
      make: async () => {
        const { rack } = await garage();
        return (await box(rack.id, "Box 07", "Cables and cards")).id;
      },
      at56: { tier: "A", lines: ["BOX 07", "CABLES AND CARDS", ""] },
    },
    {
      title: "Box 07, no description",
      make: async () => {
        const { rack } = await garage();
        return (await box(rack.id, "Box 07")).id;
      },
      at56: {
        tier: "A",
        lines: ["BOX 07", "GARAGE / WALL RACK", "STORAGE BOX"],
      },
      at60: {
        tier: "A",
        lines: ["BOX 07", "GARAGE / WALL R..", "STORAGE BOX"],
      },
    },
    {
      title: 'A storage box "Storage box 12", no description',
      make: async () => {
        const { rack } = await garage();
        return (await box(rack.id, "Storage box 12")).id;
      },
      at56: {
        tier: "C",
        lines: ["STORAGE BOX..", "GARAGE / WALL RACK", "STORAGE BOX"],
      },
      at60: {
        tier: "C",
        lines: ["STORAGE BOX..", "GARAGE / WALL R..", "STORAGE BOX"],
      },
    },
  ];

  it.each(rows35)("35 × 15 mm, $title: $at56.lines", async (row) => {
    const id = await row.make();
    expect(await small(id, 0.56)).toEqual(row.at56);
    expect(await small(id, 0.6)).toEqual(row.at60 ?? row.at56);
  });

  type LargeRow = {
    title: string;
    make: () => Promise<string>;
    lines: string[];
  };
  const rows50: LargeRow[] = [
    {
      title: 'Box 07, "Cables and cards"',
      make: async () => {
        const { rack } = await garage();
        return (await box(rack.id, "Box 07", "Cables and cards")).id;
      },
      lines: [
        "BOX 07",
        "CABLES AND CARDS",
        "GARAGE /",
        "WALL RACK",
        "STORAGE BOX",
      ],
    },
    {
      title: "Box 07, no description",
      make: async () => {
        const { rack } = await garage();
        return (await box(rack.id, "Box 07")).id;
      },
      lines: ["BOX 07", "GARAGE / WALL RACK", "STORAGE BOX", "", ""],
    },
    {
      title: 'Bag 1, "USB cables"',
      make: async () => {
        const { rack } = await garage();
        const parent = await box(rack.id, "Box 07", "Cables and cards");
        return (await bag(parent.id, "Bag 1", "USB cables")).id;
      },
      lines: ["BAG 1", "USB CABLES", "GARAGE /", "WALL RACK /", "BOX 07"],
    },
  ];

  it.each(
    rows50,
  )("50 × 40 mm, $title is unchanged code: $lines", async (row) => {
    const id = await row.make();
    for (const ratio of RATIOS) {
      const fitted = await large(id, ratio);
      expect(fitted.tier).toBe("A");
      expect(fitted.lines).toEqual(row.lines);
    }
  });

  it("the same lines at 12 dots/mm, in the preview of a printer that has them", async () => {
    const zebra = await fake();
    await printerFor(zebra, { dpmm: 12 });
    const { rack } = await garage();
    const parent = await box(rack.id, "Box 07", "Cables and cards");
    const one = await bag(parent.id, "Bag 1", "USB cables");
    const twelve = await bag(parent.id, "Bag 12", "USB cables and adapters");
    const undescribed = await bag(parent.id, "Bag 4");
    expect((await previewFor(t.db, { locationId: one.id })).lines).toEqual([
      "BAG 1",
      "USB CABLES",
      "",
    ]);
    expect((await previewFor(t.db, { locationId: twelve.id })).lines).toEqual([
      "BAG 12",
      "USB CABLES AND A..",
      "",
    ]);
    expect(
      (await previewFor(t.db, { locationId: undescribed.id })).lines,
    ).toEqual(["BAG 4", "WALL RACK / BOX 07", "BAG"]);
    const preview = await previewFor(t.db, { locationId: one.id });
    expect(preview.dpmm).toBe(12);
  });

  it("a description is the first line of the notes, trimmed; a place that is not a storage box or a bag does not print it on the second line", async () => {
    const { rack } = await garage();
    const parent = await box(rack.id, "Box 07");
    const tidy = await bag(parent.id, "Bag 2", "  Chargers \nSecond line");
    expect((await small(tidy.id, 0.56)).lines).toEqual([
      "BAG 2",
      "CHARGERS",
      "",
    ]);
    const drawer = await makeLocation(t.db, {
      kind: "drawer",
      name: "Drawer 1",
      parentId: rack.id,
      notes: "Chargers",
    });
    expect((await small(drawer.id, 0.56)).lines).toEqual([
      "DRAWER 1",
      "GARAGE / WALL RACK",
      "DRAWER",
    ]);
    const blank = await bag(parent.id, "Bag 3", "   \nSecond line");
    expect((await small(blank.id, 0.56)).lines).toEqual([
      "BAG 3",
      "WALL RACK / BOX 07",
      "BAG",
    ]);
  });

  it("the job template stays place / place-50x40, and a bag's label never states a quantity", async () => {
    await setLargeLabels(t.db, true);
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const { rack } = await garage();
    const parent = await box(rack.id, "Box 07", "Cables and cards");
    const one = await bag(parent.id, "Bag 1", "USB cables");
    const small35 = await printLabels(t.db, {
      targets: [{ locationId: one.id }],
      size: "35x15",
      actor: ACTOR,
    });
    expect(small35.jobs.map((job) => job.template)).toEqual(["place"]);
    await setRoll(t.db, printer.id, "50x40");
    const big = await printLabels(t.db, {
      targets: [{ locationId: parent.id }],
      size: "50x40",
      actor: ACTOR,
    });
    expect(big.jobs.map((job) => job.template)).toEqual(["place-50x40"]);
    const source = await labelDataFor(t.db, { locationId: one.id });
    expect(source.kind).toBe("place");
    expect(source.text.lines.join(" ")).not.toMatch(/PCS/);
  });
});

describe("a storage box or a bag whose description has nothing the label can print", () => {
  it("is labelled as one with no description: the path and the kind word, not a blank line", async () => {
    const room = await makeLocation(t.db, { kind: "room", name: "Workshop" });
    const box = await makeLocation(t.db, {
      kind: "storage_box",
      name: "Box 07",
      notes: "\u{1F50C}\u{1F50B}",
      parentId: room.id,
    });
    const cjk = await makeLocation(t.db, {
      kind: "bag",
      name: "Bag 6",
      notes: "\u7535\u7EBF",
      parentId: box.id,
    });
    const mixed = await makeLocation(t.db, {
      kind: "bag",
      name: "Bag 7",
      notes: "\u7535\u7EBF cables",
      parentId: box.id,
    });
    const linesOf = async (id: string) =>
      (await labelDataFor(t.db, { locationId: id }, { size: "35x15" })).text
        .lines;
    expect(await linesOf(box.id)).toEqual([
      "BOX 07",
      "WORKSHOP",
      "STORAGE BOX",
    ]);
    expect(await linesOf(cjk.id)).toEqual([
      "BAG 6",
      "WORKSHOP / BOX 07",
      "BAG",
    ]);
    // A description that has some printable text keeps it, as before.
    expect((await linesOf(mixed.id))[1]).toContain("CABLES");
    expect((await linesOf(mixed.id))[2]).toBe("");
  });
});
