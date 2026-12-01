import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { labelPrintJobs } from "@/server/db/schema";
import { setSetting } from "@/server/services/settings";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import { makeItem, makePrinter } from "../../../test/helpers/factories";
import {
  type FakeZebra,
  startFakeZebra,
} from "../../../test/helpers/fake-zebra";
import { itemLabelHistory } from "./item-labels";
import { printLabels, recordBrowserPrint } from "./jobs";
import { setZebraTimeouts } from "./zebra-client";

const t = setupTestDb();

beforeEach(async () => {
  await resetData(t.db);
});

type Status = "pending" | "sent" | "failed" | "browser" | "cancelled";

async function job(
  itemId: string | null,
  status: Status,
  overrides: Partial<typeof labelPrintJobs.$inferInsert> = {},
) {
  const [row] = await t.db
    .insert(labelPrintJobs)
    .values({
      itemId,
      status,
      template: "part",
      copies: 1,
      requestedBy: "user:test",
      ...overrides,
    })
    .returning();
  if (!row) throw new Error("no row");
  return row;
}

const jobCount = async () => (await t.db.select().from(labelPrintJobs)).length;

describe("itemLabelHistory", () => {
  it("has no label and nothing waiting for an item with no job", async () => {
    const item = await makeItem(t.db);
    expect(await itemLabelHistory(t.db, item.id)).toEqual({
      lastSent: null,
      waiting: 0,
    });
  });

  it("reads a sent job by its sent time", async () => {
    const item = await makeItem(t.db);
    const sentAt = new Date(2026, 10, 12, 9, 30, 0);
    await job(item.id, "sent", { sentAt });
    expect(await itemLabelHistory(t.db, item.id)).toEqual({
      lastSent: { at: sentAt, how: "sent" },
      waiting: 0,
    });
  });

  it("reads a job printed from the browser by its creation time (it has no sent time)", async () => {
    const item = await makeItem(t.db);
    const createdAt = new Date(2026, 9, 3, 9, 0, 0);
    await job(item.id, "browser", { printerId: null, createdAt });
    expect(await itemLabelHistory(t.db, item.id)).toEqual({
      lastSent: { at: createdAt, how: "browser" },
      waiting: 0,
    });
  });

  it("takes the newest of several sent or browser jobs", async () => {
    const item = await makeItem(t.db);
    const older = new Date(2026, 8, 1, 8, 0, 0);
    const newer = new Date(2026, 10, 20, 8, 0, 0);
    await job(item.id, "browser", { createdAt: older });
    await job(item.id, "sent", { sentAt: newer });
    await job(item.id, "sent", { sentAt: new Date(2026, 9, 1, 8, 0, 0) });
    expect(await itemLabelHistory(t.db, item.id)).toEqual({
      lastSent: { at: newer, how: "sent" },
      waiting: 0,
    });
  });

  it("does not count cancelled, failed or pending jobs as sent, and a later failed retry does not hide an earlier sent label", async () => {
    const item = await makeItem(t.db);
    const sentAt = new Date(2026, 10, 12, 9, 30, 0);
    await job(item.id, "sent", { sentAt });
    await job(item.id, "failed", { error: "off" });
    await job(item.id, "pending");
    await job(item.id, "cancelled");
    const history = await itemLabelHistory(t.db, item.id);
    expect(history.lastSent).toEqual({ at: sentAt, how: "sent" });
  });

  it("counts failed and pending jobs as waiting in Labels, and cancelled, sent and browser ones as not", async () => {
    const item = await makeItem(t.db);
    await job(item.id, "failed", { error: "off" });
    await job(item.id, "failed", { error: "off" });
    await job(item.id, "pending");
    await job(item.id, "cancelled");
    await job(item.id, "sent", { sentAt: new Date() });
    await job(item.id, "browser", { printerId: null });
    expect(await itemLabelHistory(t.db, item.id)).toEqual({
      lastSent: expect.objectContaining({ how: expect.any(String) }),
      waiting: 3,
    });
  });

  it("counts labels, not jobs: one failed job of 3 copies is 3 waiting, and a pending job adds its copies", async () => {
    const item = await makeItem(t.db);
    await job(item.id, "failed", { error: "off", copies: 3 });
    expect((await itemLabelHistory(t.db, item.id)).waiting).toBe(3);
    await job(item.id, "pending", { copies: 2 });
    await job(item.id, "sent", { sentAt: new Date(), copies: 5 });
    await job(item.id, "cancelled", { copies: 4 });
    expect((await itemLabelHistory(t.db, item.id)).waiting).toBe(5);
  });

  it("never reads another item's jobs or a place's job", async () => {
    const item = await makeItem(t.db);
    const other = await makeItem(t.db);
    await job(other.id, "sent", { sentAt: new Date() });
    await job(other.id, "failed");
    await job(null, "sent", { sentAt: new Date() });
    expect(await itemLabelHistory(t.db, item.id)).toEqual({
      lastSent: null,
      waiting: 0,
    });
  });

  it("writes nothing and changes no row of the queue", async () => {
    const item = await makeItem(t.db);
    await job(item.id, "failed", { error: "off", attempts: 2 });
    await job(item.id, "pending");
    const before = await t.db.select().from(labelPrintJobs);
    await itemLabelHistory(t.db, item.id);
    await itemLabelHistory(t.db, item.id);
    expect(await jobCount()).toBe(2);
    expect(await t.db.select().from(labelPrintJobs)).toEqual(before);
  });
});

describe("itemLabelHistory with the fake printer", () => {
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
  afterEach(async () => {
    await Promise.all(fakes.splice(0).map((zebra) => zebra.close()));
  });

  async function printerOn(mode: "online" | "refuse") {
    const zebra = await startFakeZebra({ mode });
    fakes.push(zebra);
    await makePrinter(t.db, { name: "Workshop Zebra", port: zebra.port });
    await setSetting(t.db, "publicBaseUrl", "https://bindex.example.com");
    return zebra;
  }

  it("never sent: nothing recorded, and reading it prints nothing", async () => {
    const zebra = await printerOn("online");
    const item = await makeItem(t.db);
    expect(await itemLabelHistory(t.db, item.id)).toEqual({
      lastSent: null,
      waiting: 0,
    });
    expect(zebra.jobs).toEqual([]);
  });

  it("sent: a label the printer took is read as sent, with a time", async () => {
    const zebra = await printerOn("online");
    const item = await makeItem(t.db);
    await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: "user:test",
    });
    expect(zebra.jobs.length).toBeGreaterThan(0);
    const history = await itemLabelHistory(t.db, item.id);
    expect(history.waiting).toBe(0);
    expect(history.lastSent?.how).toBe("sent");
    expect(history.lastSent?.at).toBeInstanceOf(Date);
  });

  it("printed from the browser: read as browser", async () => {
    const item = await makeItem(t.db);
    await setSetting(t.db, "publicBaseUrl", "https://bindex.example.com");
    await recordBrowserPrint(t.db, {
      target: { itemId: item.id },
      copies: 1,
      actor: "user:test",
    });
    expect((await itemLabelHistory(t.db, item.id)).lastSent?.how).toBe(
      "browser",
    );
  });

  it("waiting in Labels: a label the printer refused is waiting, not sent, and a later retry does not hide an earlier sent label", async () => {
    const item = await makeItem(t.db);
    await printerOn("refuse");
    await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 1 }],
      actor: "user:test",
    });
    expect(await itemLabelHistory(t.db, item.id)).toEqual({
      lastSent: null,
      waiting: 1,
    });
    // An earlier sent label, recorded before: the failed one after it does not hide it.
    const sentAt = new Date(2026, 10, 1, 8, 0, 0);
    await job(item.id, "sent", { sentAt, createdAt: sentAt });
    const history = await itemLabelHistory(t.db, item.id);
    expect(history).toEqual({
      lastSent: { at: sentAt, how: "sent" },
      waiting: 1,
    });
  });

  it("reading the history changes nothing in the print queue", async () => {
    const item = await makeItem(t.db);
    await printerOn("refuse");
    await printLabels(t.db, {
      targets: [{ itemId: item.id, copies: 2 }],
      actor: "user:test",
    });
    const before = await t.db.select().from(labelPrintJobs);
    expect(before).toHaveLength(1);
    expect(before[0]?.status).toBe("failed");
    await itemLabelHistory(t.db, item.id);
    expect(await t.db.select().from(labelPrintJobs)).toEqual(before);
  });
});
