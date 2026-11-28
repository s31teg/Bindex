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
  cancelJobHandler,
  finishJobsHandler,
  loadLabelBlockHandler,
  printLabelHandler,
  recordBrowserPrintHandler,
  retryAllHandler,
  retryJobHandler,
  saveLabelQtyHandler,
} from "./handlers";
import { drawPlan, planPrint } from "./print/resolve";
import {
  loadLabelBlockSchema,
  printLabelSchema,
  saveLabelQtySchema,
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
      entries: [{ target: { itemId: item.id }, copies: 1, jobId: null }],
      problems: [],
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

  it("takes an item id and nothing else", () => {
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
