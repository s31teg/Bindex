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
import { items, labelPrintJobs } from "@/server/db/schema";
import { listJobs } from "@/server/printing/jobs";
import { setLargeLabels, setRoll } from "@/server/printing/rolls";
import { setZebraTimeouts } from "@/server/printing/zebra-client";
import { setSetting } from "@/server/services/settings";
import { resetData, setupTestDb } from "../../../../test/helpers/db";
import {
  makeItem,
  makeLocation,
  makePrinter,
} from "../../../../test/helpers/factories";
import {
  type FakeZebra,
  startFakeZebra,
} from "../../../../test/helpers/fake-zebra";
import {
  calibrateForRollHandler,
  cancelJobHandler,
  finishJobsHandler,
  loadLabelBlockHandler,
  printLabelHandler,
  recordBrowserPrintHandler,
  retryAllHandler,
  retryJobHandler,
  saveLabelQtyHandler,
  setRollHandler,
} from "./handlers";
import { loadLabelsPage } from "./load";
import {
  drawPlan,
  otherSizeWords,
  planPrint,
  sizeParam,
} from "./print/resolve";
import {
  calibrateForRollSchema,
  loadLabelBlockSchema,
  printLabelSchema,
  recordBrowserPrintSchema,
  saveLabelQtySchema,
  setRollSchema,
} from "./schemas";

// The block reads the copies cookie, which exists only inside a request.
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
}));

const t = setupTestDb();
const ctx = () => ({ db: t.db, actor: "user:test" });

let restore: () => void;
beforeAll(() => {
  restore = setZebraTimeouts({
    connectMs: 500,
    idleMs: 200,
    hardMs: 600,
    sendMs: 1000,
    lingerMs: 60,
  });
});
afterAll(() => restore());

const fakes: FakeZebra[] = [];
async function fake(options?: Parameters<typeof startFakeZebra>[0]) {
  const zebra = await startFakeZebra(options);
  fakes.push(zebra);
  return zebra;
}
beforeEach(async () => {
  await resetData(t.db);
  await setSetting(t.db, "publicBaseUrl", "https://bindex.example.com");
});
afterEach(async () => {
  await Promise.all(fakes.splice(0).map((zebra) => zebra.close()));
});

async function setup(options?: Parameters<typeof startFakeZebra>[0]) {
  const zebra = await fake(options);
  const printer = await makePrinter(t.db, {
    port: zebra.port,
    name: "Workshop Zebra",
  });
  const item = await makeItem(t.db, {
    name: "Heat-set insert",
    spec: "M3×5×4",
    material: "Brass",
  });
  return { zebra, printer, item };
}

describe("print label", () => {
  it("says Label sent and records a sent job", async () => {
    const { zebra, item } = await setup();
    const note = await printLabelHandler(
      printLabelSchema.parse({ target: { itemId: item.id }, copies: 2 }),
      ctx(),
    );
    expect(note.tone).toBe("ok");
    expect(note.text).toMatch(/^Label sent to Workshop Zebra/);
    expect(zebra.labelBlocks().join("")).toContain("^PQ2");
    const { jobs } = await listJobs(t.db);
    expect(jobs[0]).toMatchObject({ status: "sent", copies: 2 });
  });

  it("a refused printer is a failure that links to the waiting labels", async () => {
    const { item } = await setup({ mode: "refuse" });
    const note = await printLabelHandler(
      printLabelSchema.parse({ target: { itemId: item.id }, copies: 1 }),
      ctx(),
    );
    expect(note.tone).toBe("fail");
    expect(note.text).toContain("not sent");
    expect(note.link?.href).toBe("/labels");
    const { jobs } = await listJobs(t.db, { status: "failed" });
    expect(jobs).toHaveLength(1);
  });

  it("refuses without a label address", async () => {
    const { item } = await setup();
    await t.db.execute("delete from app_settings" as never);
    await expect(
      printLabelHandler(
        printLabelSchema.parse({ target: { itemId: item.id }, copies: 1 }),
        ctx(),
      ),
    ).rejects.toThrow(/public address/);
  });

  it("copies are validated", () => {
    expect(
      printLabelSchema.safeParse({ target: { itemId: "x" }, copies: 0 })
        .success,
    ).toBe(false);
    expect(
      printLabelSchema.safeParse({
        target: { itemId: "f08df3a1-99de-41a2-a818-c66d0f259c4e" },
        copies: 101,
      }).success,
    ).toBe(false);
  });
});

describe("label quantity", () => {
  it("saves and clears the bag quantity", async () => {
    const { item } = await setup();
    const on = await saveLabelQtyHandler(
      saveLabelQtySchema.parse({ itemId: item.id, labelQty: 20 }),
      ctx(),
    );
    expect(on.text).toContain("20");
    const [row] = await t.db.select().from(items).where(eq(items.id, item.id));
    expect(row?.labelQty).toBe(20);
    await saveLabelQtyHandler(
      saveLabelQtySchema.parse({ itemId: item.id, labelQty: null }),
      ctx(),
    );
    const [off] = await t.db.select().from(items).where(eq(items.id, item.id));
    expect(off?.labelQty).toBeNull();
  });

  it("a tool carries no quantity", async () => {
    const tool = await makeItem(t.db, { kind: "tool", name: "Flush cutters" });
    const note = await saveLabelQtyHandler(
      saveLabelQtySchema.parse({ itemId: tool.id, labelQty: 5 }),
      ctx(),
    );
    expect(note.tone).toBe("fail");
  });

  it("rejects 0 and fractions", () => {
    const id = "f08df3a1-99de-41a2-a818-c66d0f259c4e";
    expect(
      saveLabelQtySchema.safeParse({ itemId: id, labelQty: 0 }).success,
    ).toBe(false);
    expect(
      saveLabelQtySchema.safeParse({ itemId: id, labelQty: 1.5 }).success,
    ).toBe(false);
  });
});

describe("the waiting list", () => {
  async function failOne() {
    const { zebra, item } = await setup({ mode: "refuse" });
    await printLabelHandler(
      printLabelSchema.parse({ target: { itemId: item.id }, copies: 1 }),
      ctx(),
    );
    const { jobs } = await listJobs(t.db, { status: "failed" });
    return { zebra, item, job: jobs[0] };
  }

  it("nothing reprints by itself", async () => {
    const { zebra } = await failOne();
    await zebra.setMode("online");
    await new Promise((done) => setTimeout(done, 100));
    expect(zebra.labelBlocks()).toHaveLength(0);
  });

  it("retry sends it and says so", async () => {
    const { zebra, job } = await failOne();
    await zebra.setMode("online");
    const note = await retryJobHandler({ jobId: job?.id ?? 0 }, ctx());
    expect(note.tone).toBe("ok");
    expect(zebra.labelBlocks()).toHaveLength(1);
  });

  it("retry while the printer is still down stays a failure", async () => {
    const { job } = await failOne();
    const note = await retryJobHandler({ jobId: job?.id ?? 0 }, ctx());
    expect(note.tone).toBe("fail");
  });

  it("retry all sends every waiting label in one go", async () => {
    const { zebra, item } = await failOne();
    await printLabelHandler(
      printLabelSchema.parse({ target: { itemId: item.id }, copies: 1 }),
      ctx(),
    );
    await zebra.setMode("online");
    const note = await retryAllHandler({}, ctx());
    expect(note.text).toContain("2 labels sent");
  });

  it("cancel takes it off the list", async () => {
    const { job } = await failOne();
    await cancelJobHandler({ jobId: job?.id ?? 0 }, ctx());
    expect(
      (await listJobs(t.db, { status: ["failed", "pending"] })).jobs,
    ).toHaveLength(0);
    await expect(
      cancelJobHandler({ jobId: job?.id ?? 0 }, ctx()),
    ).rejects.toThrow(/already cancelled/);
  });
});

describe("browser printing", () => {
  it("records each label in the history with no printer", async () => {
    const { item } = await setup();
    const place = await makeLocation(t.db, { name: "Box 01" });
    const note = await recordBrowserPrintHandler(
      {
        labels: [
          { target: { itemId: item.id }, copies: 2 },
          { target: { locationId: place.id }, copies: 1 },
        ],
      },
      ctx(),
    );
    expect(note.text).toContain("Recorded 2 labels");
    const rows = await t.db.select().from(labelPrintJobs);
    expect(rows.map((row) => row.status)).toEqual(["browser", "browser"]);
    expect(rows.every((row) => row.printerId === null)).toBe(true);
  });

  it("finishing removes the waiting labels it replaced", async () => {
    const { item } = await setup({ mode: "refuse" });
    await printLabelHandler(
      printLabelSchema.parse({ target: { itemId: item.id }, copies: 1 }),
      ctx(),
    );
    const { jobs } = await listJobs(t.db, { status: "failed" });
    const note = await finishJobsHandler(
      { jobIds: jobs.map((job) => job.id) },
      ctx(),
    );
    expect(note.text).toContain("Removed 1 label");
  });

  it("plans ?item, ?place and ?jobs", async () => {
    const { item } = await setup({ mode: "refuse" });
    const place = await makeLocation(t.db, { name: "Box 01" });
    const { allocateCode } = await import("@/server/services/codes");
    const itemCode = await allocateCode(t.db, { itemId: item.id });
    const placeCode = await allocateCode(t.db, { locationId: place.id });
    await printLabelHandler(
      printLabelSchema.parse({ target: { itemId: item.id }, copies: 3 }),
      ctx(),
    );
    const { jobs } = await listJobs(t.db, { status: "failed" });
    const plan = await planPrint(t.db, {
      item: itemCode,
      place: placeCode,
      jobs: `${jobs[0]?.id},9999`,
      copies: "2",
    });
    expect(plan.entries.map((entry) => entry.copies)).toEqual([2, 2, 3]);
    expect(plan.problems).toEqual(["Label 9999 was not found."]);
    const drawn = await drawPlan(t.db, plan);
    expect(drawn.labels).toHaveLength(7);
    expect(drawn.labels[0]?.svg).toContain("<svg");
  });

  it("draws at the size the address names, 35 × 15 mm without one", async () => {
    const { item } = await setup();
    const { allocateCode } = await import("@/server/services/codes");
    const code = await allocateCode(t.db, { itemId: item.id });
    const small = await planPrint(t.db, { item: code });
    expect(small).toMatchObject({ size: "35x15", other: null });
    expect(small.entries[0]?.size).toBe("35x15");
    const asked = await planPrint(t.db, { item: code, size: "50x40" });
    expect(asked.size).toBe("50x40");
    expect(asked.entries[0]?.size).toBe("50x40");
    const drawn = await drawPlan(t.db, asked);
    expect(drawn.labels).toHaveLength(1);
    expect(drawn.labels[0]?.svg).toContain('viewBox="0 0 400 320"');
    const smallDrawn = await drawPlan(t.db, small);
    expect(smallDrawn.labels[0]?.svg).toContain('viewBox="0 0 280 120"');
    // Anything else is no size.
    expect(sizeParam("50x40")).toBe("50x40");
    expect(sizeParam("35x15")).toBe("35x15");
    expect(sizeParam("60x40")).toBeNull();
    expect(sizeParam(undefined)).toBeNull();
    expect((await planPrint(t.db, { item: code, size: "huge" })).size).toBe(
      "35x15",
    );
  });

  it("a list of waiting labels is drawn at its first label's size; the others are named, not drawn", async () => {
    const { printer, item } = await setup({ mode: "refuse" });
    await setLargeLabels(t.db, true);
    await printLabelHandler(
      printLabelSchema.parse({ target: { itemId: item.id }, copies: 1 }),
      ctx(),
    );
    await setRoll(t.db, printer.id, "50x40");
    await printLabelHandler(
      printLabelSchema.parse({
        target: { itemId: item.id },
        copies: 2,
        size: "50x40",
      }),
      ctx(),
    );
    const { jobs } = await listJobs(t.db, { status: "failed" });
    expect(jobs).toHaveLength(2);
    const small = jobs.find((job) => job.template === "part");
    const large = jobs.find((job) => job.template === "part-50x40");
    if (!small || !large) throw new Error("both jobs expected");

    const list = `${small.id},${large.id}`;
    const first = await planPrint(t.db, { jobs: list });
    expect(first.size).toBe("35x15");
    expect(first.entries.map((entry) => entry.jobId)).toEqual([small.id]);
    expect(first.other).toEqual({ size: "50x40", labels: 2 });
    expect(otherSizeWords(first.other as NonNullable<typeof first.other>)).toBe(
      "2 labels are 50 × 40 mm: print them in browser at 50 × 40 mm",
    );
    // The same list at the other size draws the other labels.
    const second = await planPrint(t.db, { jobs: list, size: "50x40" });
    expect(second.size).toBe("50x40");
    expect(second.entries.map((entry) => entry.jobId)).toEqual([large.id]);
    expect(second.other).toEqual({ size: "35x15", labels: 1 });
    expect(
      otherSizeWords(second.other as NonNullable<typeof second.other>),
    ).toBe("1 label is 35 × 15 mm: print it in browser at 35 × 15 mm");
    // A list that starts with the large label is drawn large.
    const reversed = await planPrint(t.db, { jobs: `${large.id},${small.id}` });
    expect(reversed.size).toBe("50x40");
  });

  it("an unknown code and an empty request are explained", async () => {
    await setup();
    expect((await planPrint(t.db, { item: "ZZZZZZ" })).problems).toEqual([
      "No item has the code ZZZZZZ.",
    ]);
    expect((await planPrint(t.db, {})).problems[0]).toContain("Choose a label");
  });

  it("without a label address nothing is drawn and it says why", async () => {
    const { item } = await setup();
    await t.db.execute("delete from app_settings" as never);
    const drawn = await drawPlan(t.db, {
      entries: [
        { target: { itemId: item.id }, copies: 1, jobId: null, size: "35x15" },
      ],
      problems: [],
      size: "35x15",
      other: null,
    });
    expect(drawn.labels).toHaveLength(0);
    expect(drawn.problems[0]).toMatch(/public address/);
  });
});

describe("load label block", () => {
  it("returns the item's label block, the same data the item page renders", async () => {
    const { item, printer } = await setup();
    const block = await loadLabelBlockHandler(
      loadLabelBlockSchema.parse({ itemId: item.id }),
      ctx(),
    );
    expect(block.status).toBe("ready");
    if (block.status !== "ready") return;
    expect(block.controls.target).toEqual({ itemId: item.id });
    expect(block.controls.printerName).toBe(printer.name);
    expect(block.controls.data.lines.join(" ")).toContain("HEAT-SET INSERT");
    expect(block.controls.bag).toEqual({ on: false, qty: null });
  });

  it("shows a saved bag quantity, so a sheet that reloads after a save previews what will print", async () => {
    const { item } = await setup();
    await saveLabelQtyHandler(
      saveLabelQtySchema.parse({ itemId: item.id, labelQty: 20 }),
      ctx(),
    );
    const on = await loadLabelBlockHandler({ itemId: item.id }, ctx());
    if (on.status !== "ready") throw new Error(on.status);
    expect(on.controls.bag).toEqual({ on: true, qty: 20 });
    expect(on.controls.data.lines.join(" ")).toContain("20 PCS");
    await saveLabelQtyHandler(
      saveLabelQtySchema.parse({ itemId: item.id, labelQty: null }),
      ctx(),
    );
    const off = await loadLabelBlockHandler({ itemId: item.id }, ctx());
    if (off.status !== "ready") throw new Error(off.status);
    expect(off.controls.bag).toEqual({ on: false, qty: null });
    expect(off.controls.data.lines.join(" ")).not.toContain("PCS");
  });

  it("says not-found for an unknown item", async () => {
    expect(
      await loadLabelBlockHandler(
        { itemId: "f08df3a1-99de-41a2-a818-c66d0f259c4e" },
        ctx(),
      ),
    ).toEqual({ status: "not-found" });
  });

  it("takes an item id or a place id, and nothing else", () => {
    expect(
      loadLabelBlockSchema.safeParse({
        locationId: "f08df3a1-99de-41a2-a818-c66d0f259c4e",
      }).success,
    ).toBe(true);
    expect(
      loadLabelBlockSchema.safeParse({
        locationId: "f08df3a1-99de-41a2-a818-c66d0f259c4e",
        itemId: "f08df3a1-99de-41a2-a818-c66d0f259c4e",
      }).success,
    ).toBe(false);
    expect(loadLabelBlockSchema.safeParse({ itemId: "x" }).success).toBe(false);
    expect(loadLabelBlockSchema.safeParse({}).success).toBe(false);
    expect(
      loadLabelBlockSchema.safeParse({
        itemId: "f08df3a1-99de-41a2-a818-c66d0f259c4e",
      }).success,
    ).toBe(true);
    // An extra key is refused, not ignored.
    expect(
      loadLabelBlockSchema.safeParse({
        itemId: "f08df3a1-99de-41a2-a818-c66d0f259c4e",
        labelQty: 5,
      }).success,
    ).toBe(false);
  });
});

describe("two label sizes", () => {
  const print = (itemId: string, size?: "35x15" | "50x40", copies = 1) =>
    printLabelHandler(
      printLabelSchema.parse({ target: { itemId }, copies, size }),
      ctx(),
    );

  it("size defaults to 35 × 15 in the schema, and only the two sizes are accepted", () => {
    const target = { itemId: "f08df3a1-99de-41a2-a818-c66d0f259c4e" };
    expect(printLabelSchema.parse({ target, copies: 1 }).size).toBe("35x15");
    expect(
      printLabelSchema.parse({ target, copies: 1, size: "50x40" }).size,
    ).toBe("50x40");
    expect(
      printLabelSchema.safeParse({ target, copies: 1, size: "60x60" }).success,
    ).toBe(false);
  });

  it("with the setting off the sent note is today's, and carries the short sentence", async () => {
    const { printer, item } = await setup();
    const note = await print(item.id);
    expect(note).toEqual({
      tone: "ok",
      text: `Label sent to Workshop Zebra (127.0.0.1:${printer.port}).`,
      details: [
        "The printer does not confirm a print: check the label that came out.",
      ],
      sent: { short: "Label sent to Workshop Zebra." },
    });
  });

  it("with two sizes on, the sent note names the size", async () => {
    const { printer, item } = await setup();
    await setLargeLabels(t.db, true);
    const small = await print(item.id);
    expect(small.text).toBe(
      `35 × 15 mm label sent to Workshop Zebra (127.0.0.1:${printer.port}).`,
    );
    expect(small.sent?.short).toBe("35 × 15 mm label sent to Workshop Zebra.");
    await setRoll(t.db, printer.id, "50x40");
    const large = await print(item.id, "50x40");
    expect(large.tone).toBe("ok");
    expect(large.text).toBe(
      `50 × 40 mm label sent to Workshop Zebra (127.0.0.1:${printer.port}).`,
    );
    expect(large.sent?.short).toBe("50 × 40 mm label sent to Workshop Zebra.");
  });

  it("a failure is never a sent note", async () => {
    const { printer, item } = await setup({ mode: "refuse" });
    await setLargeLabels(t.db, true);
    await setRoll(t.db, printer.id, "50x40");
    const note = await print(item.id, "50x40");
    expect(note.tone).toBe("fail");
    expect(note.sent).toBeUndefined();
    expect(note.roll).toBeUndefined();
  });

  it("a roll refusal becomes the warn note with the roll, and nothing was sent or recorded", async () => {
    const { zebra, printer, item } = await setup();
    await setLargeLabels(t.db, true);
    const note = await print(item.id, "50x40");
    expect(note).toEqual({
      tone: "warn",
      text: "Nothing was sent. Workshop Zebra has the 35 × 15 mm roll in.",
      roll: {
        printerId: printer.id,
        printerName: "Workshop Zebra",
        load: "50x40",
      },
    });
    // The mirror.
    await setRoll(t.db, printer.id, "50x40");
    const mirror = await print(item.id);
    expect(mirror).toMatchObject({
      tone: "warn",
      text: "Nothing was sent. Workshop Zebra has the 50 × 40 mm roll in.",
      roll: { printerId: printer.id, load: "35x15" },
    });
    expect(zebra.jobs).toHaveLength(0);
    expect((await listJobs(t.db)).jobs).toHaveLength(0);
  });

  it("with several printers none holds the roll: the note says so and links to Printer settings", async () => {
    const { zebra, item } = await setup();
    await makePrinter(t.db, { port: zebra.port, name: "Second" });
    await setLargeLabels(t.db, true);
    const note = await print(item.id, "50x40");
    expect(note).toEqual({
      tone: "warn",
      text: "Nothing was sent. No printer has the 50 × 40 mm roll in.",
      link: { href: "/settings/printer", label: "Printer settings" },
      roll: { load: "50x40", several: true },
    });
    expect(zebra.jobs).toHaveLength(0);
  });

  it("50 × 40 with the setting off is a warn note in the words of the setting", async () => {
    const { zebra, item } = await setup();
    const note = await print(item.id, "50x40");
    expect(note).toEqual({
      tone: "warn",
      text: "50 × 40 mm labels are turned off. Turn them on in Settings, Labels.",
    });
    expect(zebra.jobs).toHaveLength(0);
    expect((await listJobs(t.db)).jobs).toHaveLength(0);
  });

  it("setRoll saves the roll without printing, and says what to press", async () => {
    const { zebra, printer } = await setup();
    await setLargeLabels(t.db, true);
    const note = await setRollHandler(
      setRollSchema.parse({ printerId: printer.id, roll: "50x40" }),
      ctx(),
    );
    expect(note).toEqual({
      tone: "ok",
      text: "Saved: Workshop Zebra has the 50 × 40 mm roll in. Press Print 50 × 40 mm.",
    });
    expect(zebra.jobs).toHaveLength(0);
    const back = await setRollHandler(
      setRollSchema.parse({ printerId: printer.id, roll: "35x15" }),
      ctx(),
    );
    expect(back.text).toBe(
      "Saved: Workshop Zebra has the 35 × 15 mm roll in. Press Print 35 × 15 mm.",
    );
  });

  it("calibrate sends ~JC and says when to press the roll button", async () => {
    const { zebra, printer } = await setup();
    const note = await calibrateForRollHandler(
      calibrateForRollSchema.parse({ printerId: printer.id, roll: "50x40" }),
      ctx(),
    );
    expect(note).toEqual({
      tone: "ok",
      text: "Calibration sent to Workshop Zebra. When it stops feeding, press The 50 × 40 mm roll is in.",
    });
    expect(zebra.jobs.map((job) => job.data).join("")).toContain("~JC");
  });

  it("a retry refused for its roll is a warn note, and the label stays waiting", async () => {
    const { zebra, printer, item } = await setup({ mode: "refuse" });
    await setLargeLabels(t.db, true);
    await setRoll(t.db, printer.id, "50x40");
    await print(item.id, "50x40");
    const [job] = (await listJobs(t.db, { status: "failed" })).jobs;
    await setRoll(t.db, printer.id, "35x15");
    await zebra.setMode("online");
    zebra.clearJobs();
    const note = await retryJobHandler({ jobId: job?.id ?? 0 }, ctx());
    expect(note).toEqual({
      tone: "warn",
      text: "Nothing was sent. Workshop Zebra has the 35 × 15 mm roll in, not the 50 × 40 mm roll.",
      link: { href: "/settings/printer", label: "Printer settings" },
    });
    expect(zebra.jobs).toHaveLength(0);
    expect((await listJobs(t.db, { status: "failed" })).jobs).toHaveLength(1);
  });

  it("Retry all with the setting off is today's retry; labels of 50 × 40 mm left are named", async () => {
    const { zebra, printer, item } = await setup({ mode: "refuse" });
    await setLargeLabels(t.db, true);
    await print(item.id);
    await setRoll(t.db, printer.id, "50x40");
    await print(item.id, "50x40");
    await setRoll(t.db, printer.id, "35x15");
    await setLargeLabels(t.db, false);
    await zebra.setMode("online");
    const note = await retryAllHandler({}, ctx());
    expect(note.tone).toBe("ok");
    expect(note.text).toBe(
      `Label sent to Workshop Zebra (127.0.0.1:${printer.port}).`,
    );
    expect(note.details).toEqual([
      "The printer does not confirm a print: check the label that came out.",
      "1 label of 50 × 40 mm is still waiting: 50 × 40 mm labels are turned off.",
    ]);
    expect(note.sent?.short).toBe("Label sent to Workshop Zebra.");
  });

  it("Retry all with two sizes on sends each to its roll and names what is left", async () => {
    const { zebra, printer, item } = await setup({ mode: "refuse" });
    await setLargeLabels(t.db, true);
    await print(item.id);
    await print(item.id);
    await setRoll(t.db, printer.id, "50x40");
    await print(item.id, "50x40");
    await setRoll(t.db, printer.id, "35x15");
    await zebra.setMode("online");
    const note = await retryAllHandler({}, ctx());
    expect(note.tone).toBe("ok");
    expect(note.text).toBe(
      `2 labels of 35 × 15 mm sent to Workshop Zebra (127.0.0.1:${printer.port}).`,
    );
    expect(note.sent?.short).toBe(
      "2 labels of 35 × 15 mm sent to Workshop Zebra.",
    );
    expect(note.details).toContain(
      "1 label of 50 × 40 mm is still waiting: no printer has that roll in.",
    );
  });

  it("Retry all with only labels that fit no printer says nothing was sent", async () => {
    const { zebra, printer, item } = await setup({ mode: "refuse" });
    await setLargeLabels(t.db, true);
    await setRoll(t.db, printer.id, "50x40");
    await print(item.id, "50x40");
    await print(item.id, "50x40");
    await setRoll(t.db, printer.id, "35x15");
    await zebra.setMode("online");
    const note = await retryAllHandler({}, ctx());
    expect(note).toEqual({
      tone: "warn",
      text: "Nothing was sent.",
      details: [
        "2 labels of 50 × 40 mm are still waiting: no printer has that roll in.",
      ],
      // The toast of Retry all carries these: the inline note leaves with the button.
      left: [
        "2 labels of 50 × 40 mm are still waiting: no printer has that roll in.",
      ],
      link: { href: "/labels", label: "Open waiting labels" },
    });
    expect(zebra.labelBlocks()).toHaveLength(0);
  });

  it("the Labels page names the size of a 50 × 40 mm label and leaves the others as they were", async () => {
    const { printer, item } = await setup({ mode: "refuse" });
    await setLargeLabels(t.db, true);
    await print(item.id);
    await setRoll(t.db, printer.id, "50x40");
    await print(item.id, "50x40");
    const page = await loadLabelsPage(t.db, {});
    expect(page.waiting.map((job) => job.kindWords)).toEqual([
      "Part label",
      "Part label · 50 × 40 mm",
    ]);
  });

  it("the status strip names the roll the owner said is in, not the stored media size", async () => {
    const { printer } = await setup();
    expect((await loadLabelsPage(t.db, {})).printer?.size).toBe("35×15 mm");
    await setLargeLabels(t.db, true);
    expect((await loadLabelsPage(t.db, {})).printer?.size).toBe(
      "35 × 15 mm roll",
    );
    await setRoll(t.db, printer.id, "50x40");
    expect((await loadLabelsPage(t.db, {})).printer?.size).toBe(
      "50 × 40 mm roll",
    );
  });

  it("a browser print records the size of its label", async () => {
    const { item } = await setup();
    const labels = recordBrowserPrintSchema.parse({
      labels: [
        { target: { itemId: item.id }, copies: 1 },
        { target: { itemId: item.id }, copies: 2, size: "50x40" },
      ],
    }).labels;
    expect(labels.map((label) => label.size)).toEqual([undefined, "50x40"]);
    await recordBrowserPrintHandler({ labels }, ctx());
    const { jobs } = await listJobs(t.db);
    expect(jobs.map((job) => [job.template, job.status, job.copies])).toEqual([
      ["part-50x40", "browser", 2],
      ["part", "browser", 1],
    ]);
  });
});
