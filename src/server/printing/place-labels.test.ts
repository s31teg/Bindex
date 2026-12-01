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
import { formatLooseDate } from "@/lib/loose";
import {
  appSettings,
  labelPrintJobs,
  locations,
  publicCodes,
} from "@/server/db/schema";
import { ConflictError, NotFoundError, ValidationError } from "@/server/errors";
import { setSetting } from "@/server/services/settings";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import { makeLocation, makePrinter } from "../../../test/helpers/factories";
import {
  type FakeZebra,
  startFakeZebra,
} from "../../../test/helpers/fake-zebra";
import { printLabels, retryAllWaiting } from "./jobs";
import { boxLabelPlan, labelStates, printPlaceLabels } from "./place-labels";
import { setLargeLabels, setRoll } from "./rolls";
import { setZebraTimeouts } from "./zebra-client";

// printLabels is the real one unless a test says otherwise (to see a later group fail).
vi.mock("./jobs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./jobs")>();
  return { ...actual, printLabels: vi.fn(actual.printLabels) };
});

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
beforeEach(async () => {
  await resetData(t.db);
  await setSetting(t.db, "publicBaseUrl", BASE);
});
afterEach(async () => {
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

/** The connections that carried labels (a ^PQ), as the printer saw them. */
const labelWrites = (zebra: FakeZebra) =>
  zebra.jobs.filter((job) => job.commands.some((c) => c.includes("^PQ")));
/** Every label block the printer was sent, in order. */
const blocksOf = (zebra: FakeZebra) =>
  zebra.jobs.flatMap((job) => job.commands.filter((c) => c.includes("^PQ")));

/** Box 07 "Cables and cards" on Garage / Wall rack with Bag 1 to Bag 4, in that order. */
async function scene() {
  const room = await makeLocation(t.db, { kind: "room", name: "Garage" });
  const rack = await makeLocation(t.db, {
    kind: "shelf",
    name: "Wall rack",
    parentId: room.id,
  });
  const box = await makeLocation(t.db, {
    kind: "storage_box",
    name: "Box 07",
    notes: "Cables and cards",
    parentId: rack.id,
  });
  const descriptions = ["USB cables", "Chargers", "Audio leads", null];
  const bags = [];
  for (const [index, description] of descriptions.entries()) {
    bags.push(
      await makeLocation(t.db, {
        kind: "bag",
        name: `Bag ${index + 1}`,
        notes: description,
        parentId: box.id,
        sort: index + 1,
      }),
    );
  }
  return { room, rack, box, bags, all: [box, ...bags] };
}

async function workshop(zebra: FakeZebra, overrides = {}) {
  return makePrinter(t.db, {
    name: "Workshop Zebra",
    port: zebra.port,
    ...overrides,
  });
}
async function bench(zebra: FakeZebra, overrides = {}) {
  return makePrinter(t.db, {
    name: "Bench Zebra",
    port: zebra.port,
    ...overrides,
  });
}

const allJobs = () =>
  t.db.select().from(labelPrintJobs).orderBy(labelPrintJobs.id);

async function insertJob(
  locationId: string,
  status: "pending" | "sent" | "failed" | "browser" | "cancelled",
  overrides: Partial<typeof labelPrintJobs.$inferInsert> = {},
) {
  const [row] = await t.db
    .insert(labelPrintJobs)
    .values({
      locationId,
      status,
      template: "place",
      copies: 1,
      requestedBy: ACTOR,
      ...overrides,
    })
    .returning();
  if (!row) throw new Error("no row");
  return row;
}

describe("labelStates", () => {
  it("is none for a place that never had a label", async () => {
    const { all } = await scene();
    const states = await labelStates(
      t.db,
      all.map((place) => place.id),
    );
    expect([...states.values()]).toEqual(
      all.map(() => ({ state: "none", on: null })),
    );
  });

  it("reads each status: sent and browser carry a date as text, failed and pending do not", async () => {
    const { bags } = await scene();
    const sentAt = new Date(2026, 10, 30, 12, 0, 0);
    await insertJob(bags[0]?.id ?? "", "sent", { sentAt });
    await insertJob(bags[1]?.id ?? "", "browser", {
      printerId: null,
      createdAt: new Date(2026, 9, 3, 9, 0, 0),
    });
    await insertJob(bags[2]?.id ?? "", "failed", { error: "off" });
    await insertJob(bags[3]?.id ?? "", "pending");
    const states = await labelStates(
      t.db,
      bags.map((bag) => bag.id),
    );
    expect(states.get(bags[0]?.id ?? "")).toEqual({
      state: "sent",
      on: formatLooseDate(sentAt),
    });
    expect(states.get(bags[0]?.id ?? "")?.on).toBe("30 Nov 2026");
    expect(states.get(bags[1]?.id ?? "")).toEqual({
      state: "browser",
      on: "3 Oct 2026",
    });
    expect(states.get(bags[2]?.id ?? "")).toEqual({
      state: "failed",
      on: null,
    });
    expect(states.get(bags[3]?.id ?? "")).toEqual({
      state: "pending",
      on: null,
    });
  });

  it("a cancelled job alone is none, and the newest job that is not cancelled decides", async () => {
    const { bags } = await scene();
    const [one, two, three] = bags.map((bag) => bag.id);
    await insertJob(one ?? "", "cancelled");
    await insertJob(two ?? "", "sent", { sentAt: new Date(2026, 10, 2) });
    await insertJob(two ?? "", "browser", {
      printerId: null,
      createdAt: new Date(2026, 10, 5),
    });
    await insertJob(three ?? "", "sent", { sentAt: new Date(2026, 10, 2) });
    await insertJob(three ?? "", "failed");
    await insertJob(three ?? "", "cancelled");
    const states = await labelStates(t.db, [one ?? "", two ?? "", three ?? ""]);
    expect(states.get(one ?? "")?.state).toBe("none");
    expect(states.get(two ?? "")).toEqual({
      state: "browser",
      on: "5 Nov 2026",
    });
    // The newest job that is not cancelled is the failed one.
    expect(states.get(three ?? "")).toEqual({ state: "failed", on: null });
  });

  it("a job that still waits in Labels wins over a newer job that was sent, the newest waiting one by status", async () => {
    const { bags } = await scene();
    const [one, two, three] = bags.map((bag) => bag.id);
    // A failed job, then a label sent from the place's own page.
    await insertJob(one ?? "", "failed");
    await insertJob(one ?? "", "sent", { sentAt: new Date(2026, 10, 2) });
    // A pending job older than a sent one, and a failed job newer than it.
    await insertJob(two ?? "", "pending");
    await insertJob(two ?? "", "sent", { sentAt: new Date(2026, 10, 2) });
    await insertJob(two ?? "", "failed");
    // A waiting job that was cancelled does not wait.
    await insertJob(three ?? "", "failed", { status: "cancelled" });
    await insertJob(three ?? "", "sent", { sentAt: new Date(2026, 10, 2) });
    const states = await labelStates(t.db, [one ?? "", two ?? "", three ?? ""]);
    expect(states.get(one ?? "")).toEqual({ state: "failed", on: null });
    expect(states.get(two ?? "")).toEqual({ state: "failed", on: null });
    expect(states.get(three ?? "")).toEqual({
      state: "sent",
      on: "2 Nov 2026",
    });
  });

  it("writes nothing and takes at most 500 ids", async () => {
    const { all } = await scene();
    await insertJob(all[1]?.id ?? "", "failed");
    const before = await allJobs();
    await labelStates(
      t.db,
      all.map((place) => place.id),
    );
    expect(await allJobs()).toEqual(before);
    const ids = Array.from(
      { length: 501 },
      () => "00000000-0000-4000-8000-000000000000",
    );
    expect(await rejection(labelStates(t.db, ids))).toBeInstanceOf(
      ValidationError,
    );
  });
});

describe("boxLabelPlan", () => {
  it("S1, large labels off with one printer: one 35 × 15 mm group, the box first, every line as it will print", async () => {
    const { box, bags } = await scene();
    const zebra = await fake();
    const printer = await workshop(zebra);
    const plan = await boxLabelPlan(t.db, box.id);
    expect(plan.box).toMatchObject({ id: box.id, name: "Box 07" });
    // Reading the labels gave the box its short code, and the plan says it.
    const [stored] = await t.db
      .select({ id: publicCodes.locationId, code: publicCodes.code })
      .from(publicCodes)
      .where(eq(publicCodes.locationId, box.id));
    expect(plan.box.code).toBe(stored?.code);
    expect(plan.box.code).not.toBeNull();
    expect(plan).toMatchObject({
      address: true,
      printer: true,
      largeOn: false,
      rollLine: null,
    });
    expect(
      plan.rows.map((row) => [row.name, row.size, row.lines["35x15"]]),
    ).toEqual([
      ["Box 07", "35x15", ["BOX 07", "CABLES AND CARDS", ""]],
      ["Bag 1", "35x15", ["BAG 1", "USB CABLES", ""]],
      ["Bag 2", "35x15", ["BAG 2", "CHARGERS", ""]],
      ["Bag 3", "35x15", ["BAG 3", "AUDIO LEADS", ""]],
      ["Bag 4", "35x15", ["BAG 4", "WALL RACK / BOX 07", "BAG"]],
    ]);
    expect(plan.rows.every((row) => row.lines["50x40"] === undefined)).toBe(
      true,
    );
    expect(plan.rows.map((row) => row.locationId)).toEqual([
      box.id,
      ...bags.map((bag) => bag.id),
    ]);
    expect(plan.rows.every((row) => row.state.state === "none")).toBe(true);
    expect(plan.groups).toEqual([
      {
        size: "35x15",
        printer: { id: printer.id, name: "Workshop Zebra" },
        held: null,
      },
    ]);
    // Nothing was sent and nothing was recorded.
    expect(zebra.jobs).toHaveLength(0);
    expect(await allJobs()).toHaveLength(0);
  });

  it("S2, large labels on with the 35 × 15 mm roll in: the box is a 50 × 40 mm group that is held, with the printer's own sentence", async () => {
    const { box } = await scene();
    const zebra = await fake();
    const printer = await workshop(zebra);
    await setLargeLabels(t.db, true);
    const plan = await boxLabelPlan(t.db, box.id);
    expect(plan.largeOn).toBe(true);
    expect(plan.rollLine).toBe("Workshop Zebra has the 35 × 15 mm roll in.");
    const [boxRow, bag1] = plan.rows;
    expect(boxRow).toMatchObject({ name: "Box 07", size: "50x40" });
    expect(boxRow?.lines["35x15"]).toEqual(["BOX 07", "CABLES AND CARDS", ""]);
    const large = boxRow?.lines["50x40"] ?? [];
    expect(large.slice(0, 5)).toEqual([
      "BOX 07",
      "CABLES AND CARDS",
      "GARAGE /",
      "WALL RACK",
      "STORAGE BOX",
    ]);
    expect(large).toHaveLength(6);
    expect(large[5]).toMatch(/^[0-9A-Z]{4,12}$/);
    expect(bag1).toMatchObject({ name: "Bag 1", size: "35x15" });
    expect(plan.groups).toEqual([
      {
        size: "35x15",
        printer: { id: printer.id, name: "Workshop Zebra" },
        held: null,
      },
      {
        size: "50x40",
        printer: null,
        held: {
          reason: "roll",
          message:
            "Workshop Zebra has the 35 × 15 mm roll in, not the 50 × 40 mm roll.",
          printerId: printer.id,
          printerName: "Workshop Zebra",
          roll: "35x15",
        },
      },
    ]);
    expect(zebra.jobs).toHaveLength(0);
  });

  it("S3, the 50 × 40 mm roll left in: the small group is the one that is held", async () => {
    const { box } = await scene();
    const zebra = await fake();
    const printer = await workshop(zebra);
    await setLargeLabels(t.db, true);
    await setRoll(t.db, printer.id, "50x40");
    const plan = await boxLabelPlan(t.db, box.id);
    expect(plan.rollLine).toBe("Workshop Zebra has the 50 × 40 mm roll in.");
    expect(
      plan.groups.map((group) => [
        group.size,
        group.printer?.name ?? null,
        group.held?.roll ?? null,
      ]),
    ).toEqual([
      ["35x15", null, "50x40"],
      ["50x40", "Workshop Zebra", null],
    ]);
  });

  it("S4, two printers with a roll each: no group is held and each size has its printer", async () => {
    const { box } = await scene();
    const one = await fake();
    const two = await fake();
    const first = await workshop(one);
    const second = await bench(two);
    await setLargeLabels(t.db, true);
    await setRoll(t.db, second.id, "50x40");
    const plan = await boxLabelPlan(t.db, box.id);
    expect(plan.rollLine).toBe(
      "35 × 15 mm prints on Workshop Zebra. 50 × 40 mm prints on Bench Zebra.",
    );
    expect(plan.groups).toEqual([
      {
        size: "35x15",
        printer: { id: first.id, name: "Workshop Zebra" },
        held: null,
      },
      {
        size: "50x40",
        printer: { id: second.id, name: "Bench Zebra" },
        held: null,
      },
    ]);
  });

  it("S5, two printers with the small roll in: the large group is held for several printers", async () => {
    const { box } = await scene();
    await workshop(await fake());
    await bench(await fake());
    await setLargeLabels(t.db, true);
    const plan = await boxLabelPlan(t.db, box.id);
    expect(plan.rollLine).toBe(
      "35 × 15 mm prints on Workshop Zebra. No printer has the 50 × 40 mm roll in.",
    );
    expect(plan.groups[1]).toEqual({
      size: "50x40",
      printer: null,
      held: {
        reason: "roll",
        message: "No printer has the 50 × 40 mm roll in.",
        several: true,
      },
    });
  });

  it("S8, no printer: the rows and their text are there and nothing can be sent", async () => {
    const { box } = await scene();
    const plan = await boxLabelPlan(t.db, box.id);
    expect(plan).toMatchObject({
      address: true,
      printer: false,
      rollLine: null,
    });
    expect(plan.rows).toHaveLength(5);
    expect(plan.rows[1]?.lines["35x15"]).toEqual(["BAG 1", "USB CABLES", ""]);
    expect(plan.groups).toEqual([{ size: "35x15", printer: null, held: null }]);
  });

  it("S9, no label address: only the fact, nothing else is filled", async () => {
    const { box } = await scene();
    await workshop(await fake());
    await t.db.delete(appSettings);
    const plan = await boxLabelPlan(t.db, box.id);
    expect(plan).toEqual({
      box: { id: box.id, code: null, name: "Box 07" },
      address: false,
      printer: false,
      largeOn: false,
      rollLine: null,
      rows: [],
      groups: [],
    });
  });

  it("leaves an archived place out, reads the states, and refuses a place that is not a storage box", async () => {
    const { box, bags, rack } = await scene();
    await workshop(await fake());
    await t.db
      .update(locations)
      .set({ archivedAt: new Date() })
      .where(eq(locations.id, bags[3]?.id ?? ""));
    await insertJob(bags[0]?.id ?? "", "failed");
    await insertJob(bags[1]?.id ?? "", "sent", {
      sentAt: new Date(2026, 10, 30),
    });
    const plan = await boxLabelPlan(t.db, box.id);
    expect(plan.rows.map((row) => row.name)).toEqual([
      "Box 07",
      "Bag 1",
      "Bag 2",
      "Bag 3",
    ]);
    expect(plan.rows.map((row) => row.state.state)).toEqual([
      "none",
      "failed",
      "sent",
      "none",
    ]);
    const error = await rejection(boxLabelPlan(t.db, rack.id));
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as Error).message).toBe(
      'Labels for a box are printed from a storage box; "Wall rack" is not one.',
    );
    expect(
      await rejection(
        boxLabelPlan(t.db, "00000000-0000-4000-8000-000000000000"),
      ),
    ).toBeInstanceOf(NotFoundError);
  });
});

describe("printPlaceLabels", () => {
  it("S1: one connection with five blocks in the rows' order, one copy of each, and Bag 1's third line empty", async () => {
    const { box, bags, all } = await scene();
    const zebra = await fake();
    const printer = await workshop(zebra);
    const result = await printPlaceLabels(t.db, {
      boxId: box.id,
      targets: all.map((place) => ({
        locationId: place.id,
        size: "35x15" as const,
      })),
      actor: ACTOR,
    });
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0]).toMatchObject({
      size: "35x15",
      count: 5,
      outcome: "sent",
      printerId: printer.id,
    });
    expect(labelWrites(zebra)).toHaveLength(1);
    const blocks = blocksOf(zebra);
    expect(blocks).toHaveLength(5);
    for (const block of blocks) {
      expect(block).toContain("^XFE:BXL1");
      expect(block).toContain("^PQ1");
      expect(block).not.toMatch(/\^PQ(?!1\b)/);
    }
    expect(blocks[0]).toContain("BOX 07");
    expect(blocks[1]).toContain("BAG 1");
    expect(blocks[1]).toContain("USB CABLES");
    // The third line is one blank, as every blank line of a label is.
    expect(blocks[1]).toContain("^FN4^FH^FD ^FS");
    expect(blocks[4]).toContain("BAG 4");
    const rows = await allJobs();
    expect(rows.map((row) => row.locationId)).toEqual(
      all.map((place) => place.id),
    );
    expect(rows.every((row) => row.status === "sent" && row.copies === 1)).toBe(
      true,
    );
    expect(rows.every((row) => row.template === "place")).toBe(true);
    expect(bags).toHaveLength(4);
  });

  it("S2: the small group goes, the large one is held, nothing is recorded for the box and no 50 × 40 mm block reaches the printer; after the roll is changed one BXW1 block goes", async () => {
    const { box, bags } = await scene();
    const zebra = await fake();
    const printer = await workshop(zebra);
    await setLargeLabels(t.db, true);
    const targets = [
      ...bags.map((bag) => ({ locationId: bag.id, size: "35x15" as const })),
      { locationId: box.id, size: "50x40" as const },
    ];
    const first = await printPlaceLabels(t.db, {
      boxId: box.id,
      targets,
      actor: ACTOR,
    });
    expect(
      first.groups.map((group) => [group.size, group.outcome, group.count]),
    ).toEqual([
      ["35x15", "sent", 4],
      ["50x40", "held", 1],
    ]);
    expect(first.groups[1]?.held).toMatchObject({
      reason: "roll",
      printerId: printer.id,
      printerName: "Workshop Zebra",
      roll: "35x15",
    });
    expect(first.groups[1]?.jobs).toEqual([]);
    expect(blocksOf(zebra)).toHaveLength(4);
    expect(zebra.jobs.map((job) => job.data).join("")).not.toContain("^PW400");
    expect(zebra.jobs.map((job) => job.data).join("")).not.toContain("BXW");
    expect(
      (await allJobs()).filter((row) => row.locationId === box.id),
    ).toHaveLength(0);

    await setRoll(t.db, printer.id, "50x40");
    zebra.clearJobs();
    const second = await printPlaceLabels(t.db, {
      boxId: box.id,
      targets: [{ locationId: box.id, size: "50x40" }],
      actor: ACTOR,
    });
    expect(second.groups).toHaveLength(1);
    expect(second.groups[0]).toMatchObject({ outcome: "sent", size: "50x40" });
    const blocks = blocksOf(zebra);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toContain("^PW400");
    expect(blocks[0]).toContain("^XFE:BXW1");
    expect(blocks[0]).toContain("^PQ1");
    expect(
      (await allJobs()).filter((row) => row.locationId === box.id),
    ).toHaveLength(1);
  });

  it("S3: with the 50 × 40 mm roll in, the box goes and the small group is held", async () => {
    const { box, bags } = await scene();
    const zebra = await fake();
    const printer = await workshop(zebra);
    await setLargeLabels(t.db, true);
    await setRoll(t.db, printer.id, "50x40");
    const result = await printPlaceLabels(t.db, {
      boxId: box.id,
      targets: [
        ...bags.map((bag) => ({ locationId: bag.id, size: "35x15" as const })),
        { locationId: box.id, size: "50x40" as const },
      ],
      actor: ACTOR,
    });
    expect(result.groups.map((group) => [group.size, group.outcome])).toEqual([
      ["35x15", "held"],
      ["50x40", "sent"],
    ]);
    expect(result.groups[0]?.held).toMatchObject({ roll: "50x40" });
    expect(blocksOf(zebra)).toHaveLength(1);
    expect(blocksOf(zebra)[0]).toContain("^PW400");
    expect(await allJobs()).toHaveLength(1);
  });

  it("S4: two printers, one write each, 35 × 15 mm first, each to its own printer", async () => {
    const { box, bags } = await scene();
    const one = await fake();
    const two = await fake();
    const first = await workshop(one);
    const second = await bench(two);
    await setLargeLabels(t.db, true);
    await setRoll(t.db, second.id, "50x40");
    const result = await printPlaceLabels(t.db, {
      boxId: box.id,
      targets: [
        { locationId: box.id, size: "50x40" },
        ...bags.map((bag) => ({ locationId: bag.id, size: "35x15" as const })),
      ],
      actor: ACTOR,
    });
    expect(
      result.groups.map((group) => [
        group.size,
        group.outcome,
        group.printerId,
      ]),
    ).toEqual([
      ["35x15", "sent", first.id],
      ["50x40", "sent", second.id],
    ]);
    expect(labelWrites(one)).toHaveLength(1);
    expect(blocksOf(one)).toHaveLength(4);
    expect(labelWrites(two)).toHaveLength(1);
    expect(blocksOf(two)).toHaveLength(1);
    expect(one.jobs.map((job) => job.data).join("")).not.toContain("^PW400");
    expect(blocksOf(two)[0]).toContain("^PW400");
  });

  it("S5: two printers with the small roll in: the large label is held for several printers and nothing is sent for it", async () => {
    const { box } = await scene();
    const one = await fake();
    const two = await fake();
    await workshop(one);
    await bench(two);
    await setLargeLabels(t.db, true);
    const result = await printPlaceLabels(t.db, {
      boxId: box.id,
      targets: [{ locationId: box.id, size: "50x40" }],
      actor: ACTOR,
    });
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0]).toMatchObject({
      outcome: "held",
      held: {
        reason: "roll",
        several: true,
        message: "No printer has the 50 × 40 mm roll in.",
      },
    });
    expect(blocksOf(one)).toHaveLength(0);
    expect(blocksOf(two)).toHaveLength(0);
    expect(await allJobs()).toHaveLength(0);
  });

  it("S6: a printer that is off leaves every label failed; a press that names one is refused and records nothing; Retry all sends each once", async () => {
    const { box, bags, all } = await scene();
    const zebra = await fake({ mode: "refuse" });
    await workshop(zebra);
    const result = await printPlaceLabels(t.db, {
      boxId: box.id,
      targets: all.map((place) => ({
        locationId: place.id,
        size: "35x15" as const,
      })),
      actor: ACTOR,
    });
    expect(result.groups[0]).toMatchObject({ outcome: "failed", count: 5 });
    const rows = await allJobs();
    expect(rows).toHaveLength(5);
    expect(rows.every((row) => row.status === "failed")).toBe(true);

    await zebra.setMode("online");
    const error = await rejection(
      printPlaceLabels(t.db, {
        boxId: box.id,
        targets: [{ locationId: bags[0]?.id ?? "", size: "35x15" }],
        actor: ACTOR,
      }),
    );
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as Error).message).toBe(
      "Bag 1's label is waiting in Labels: send it from there. Close this and open it again.",
    );
    expect(await allJobs()).toEqual(rows);
    expect(blocksOf(zebra)).toHaveLength(0);

    const plan = await boxLabelPlan(t.db, box.id);
    expect(plan.rows.map((row) => row.state.state)).toEqual([
      "failed",
      "failed",
      "failed",
      "failed",
      "failed",
    ]);

    const retried = await retryAllWaiting(t.db);
    expect(retried.jobs).toHaveLength(5);
    expect(blocksOf(zebra)).toHaveLength(5);
    expect((await allJobs()).map((row) => row.status)).toEqual([
      "sent",
      "sent",
      "sent",
      "sent",
      "sent",
    ]);
    // Sent once: a second Retry all finds nothing waiting.
    const again = await retryAllWaiting(t.db);
    expect(again.jobs).toHaveLength(0);
    expect(blocksOf(zebra)).toHaveLength(5);
  });

  it("S7: a dropped connection records every label of the write as failed", async () => {
    const { box, all } = await scene();
    const zebra = await fake({ mode: "drop-mid-write" });
    await workshop(zebra);
    const result = await printPlaceLabels(t.db, {
      boxId: box.id,
      targets: all.map((place) => ({
        locationId: place.id,
        size: "35x15" as const,
      })),
      actor: ACTOR,
    });
    expect(result.groups[0]).toMatchObject({ outcome: "failed", count: 5 });
    const rows = await allJobs();
    expect(rows.every((row) => row.status === "failed")).toBe(true);
    expect(rows[0]?.error).toContain("dropped the connection");
    // Nothing is sent again by itself.
    const connections = zebra.jobs.length;
    await new Promise((done) => setTimeout(done, 300));
    expect(zebra.jobs).toHaveLength(connections);
  });

  it("S10: large labels turned off between the plan and the press: the small group is sent, the large group is off and nothing is recorded for it", async () => {
    const { box, bags } = await scene();
    const one = await fake();
    const two = await fake();
    await workshop(one);
    const second = await bench(two);
    await setLargeLabels(t.db, true);
    await setRoll(t.db, second.id, "50x40");
    const plan = await boxLabelPlan(t.db, box.id);
    expect(plan.groups.every((group) => group.held === null)).toBe(true);
    await setLargeLabels(t.db, false);
    const result = await printPlaceLabels(t.db, {
      boxId: box.id,
      targets: [
        ...bags.map((bag) => ({ locationId: bag.id, size: "35x15" as const })),
        { locationId: box.id, size: "50x40" as const },
      ],
      actor: ACTOR,
    });
    expect(result.groups.map((group) => [group.size, group.outcome])).toEqual([
      ["35x15", "sent"],
      ["50x40", "off"],
    ]);
    expect(blocksOf(one)).toHaveLength(4);
    expect(blocksOf(two)).toHaveLength(0);
    expect(
      (await allJobs()).filter((row) => row.locationId === box.id),
    ).toHaveLength(0);
    const after = await boxLabelPlan(t.db, box.id);
    expect(after.largeOn).toBe(false);
    expect(after.rows[0]?.size).toBe("35x15");
  });

  it("S11: the roll changed between the plan and the press: held, nothing recorded, no 50 × 40 mm block at a 35 × 15 mm printer", async () => {
    const { box, bags } = await scene();
    const zebra = await fake();
    const printer = await workshop(zebra);
    await setLargeLabels(t.db, true);
    await setRoll(t.db, printer.id, "50x40");
    const plan = await boxLabelPlan(t.db, box.id);
    expect(plan.groups[1]?.held).toBeNull();
    // Somebody swapped the roll back on another device.
    await setRoll(t.db, printer.id, "35x15");
    const result = await printPlaceLabels(t.db, {
      boxId: box.id,
      targets: [
        { locationId: box.id, size: "50x40" },
        ...bags.map((bag) => ({ locationId: bag.id, size: "35x15" as const })),
      ],
      actor: ACTOR,
    });
    expect(result.groups.map((group) => [group.size, group.outcome])).toEqual([
      ["35x15", "sent"],
      ["50x40", "held"],
    ]);
    expect(result.groups[1]?.held).toMatchObject({
      printerName: "Workshop Zebra",
      roll: "35x15",
    });
    expect(zebra.jobs.map((job) => job.data).join("")).not.toContain("^PW400");
    expect(
      (await allJobs()).filter((row) => row.locationId === box.id),
    ).toHaveLength(0);
  });

  it("^PQ1 on every block, whatever the device's copies default is", async () => {
    const { box, all } = await scene();
    const zebra = await fake();
    await workshop(zebra);
    await printPlaceLabels(t.db, {
      boxId: box.id,
      targets: all.map((place) => ({
        locationId: place.id,
        size: "35x15" as const,
      })),
      actor: ACTOR,
    });
    const blocks = blocksOf(zebra);
    expect(blocks).toHaveLength(5);
    expect(blocks.every((block) => /\^PQ1(?!\d)/.test(block))).toBe(true);
    expect((await allJobs()).every((row) => row.copies === 1)).toBe(true);
  });

  it("leaves the print queue alone: a row it did not create is exactly as it was, and a target that waits is refused", async () => {
    const { box, bags } = await scene();
    const zebra = await fake();
    await workshop(zebra);
    await insertJob(bags[1]?.id ?? "", "pending");
    await insertJob(bags[2]?.id ?? "", "failed", {
      template: "place-50x40",
      error: "The printer did not answer",
    });
    const before = await allJobs();
    const result = await printPlaceLabels(t.db, {
      boxId: box.id,
      targets: [
        { locationId: bags[0]?.id ?? "", size: "35x15" },
        { locationId: bags[3]?.id ?? "", size: "35x15" },
      ],
      actor: ACTOR,
    });
    expect(result.groups[0]).toMatchObject({ outcome: "sent", count: 2 });
    const after = await allJobs();
    expect(after.slice(0, 2)).toEqual(before);
    expect(after).toHaveLength(4);
    expect(after.slice(2).map((row) => row.locationId)).toEqual([
      bags[0]?.id,
      bags[3]?.id,
    ]);
    for (const wait of [bags[1], bags[2]]) {
      const error = await rejection(
        printPlaceLabels(t.db, {
          boxId: box.id,
          targets: [{ locationId: wait?.id ?? "", size: "35x15" }],
          actor: ACTOR,
        }),
      );
      expect(error).toBeInstanceOf(ConflictError);
      expect((error as Error).message).toContain(
        `${wait?.name}'s label is waiting in Labels`,
      );
    }
    expect(await allJobs()).toEqual(after);
    expect(blocksOf(zebra)).toHaveLength(2);
  });

  it("a label with an older failed job and a newer sent one waits in Labels: no checkbox, a press is refused, Retry all sends it once", async () => {
    const { box, bags } = await scene();
    const zebra = await fake();
    const printer = await workshop(zebra);
    const failed = await insertJob(bags[0]?.id ?? "", "failed", {
      printerId: printer.id,
      error: "The printer did not answer",
    });
    await insertJob(bags[0]?.id ?? "", "sent", {
      printerId: printer.id,
      sentAt: new Date(2026, 10, 2),
    });
    const plan = await boxLabelPlan(t.db, box.id);
    expect(plan.rows.find((row) => row.name === "Bag 1")?.state).toEqual({
      state: "failed",
      on: null,
    });
    const before = await allJobs();
    const error = await rejection(
      printPlaceLabels(t.db, {
        boxId: box.id,
        targets: [{ locationId: bags[0]?.id ?? "", size: "35x15" }],
        actor: ACTOR,
      }),
    );
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as Error).message).toBe(
      "Bag 1's label is waiting in Labels: send it from there. Close this and open it again.",
    );
    expect(await allJobs()).toEqual(before);
    expect(blocksOf(zebra)).toHaveLength(0);
    const retried = await retryAllWaiting(t.db);
    expect(retried.jobs.map((job) => job.id)).toEqual([failed.id]);
    expect(blocksOf(zebra)).toHaveLength(1);
    expect((await retryAllWaiting(t.db)).jobs).toHaveLength(0);
    expect(blocksOf(zebra)).toHaveLength(1);
  });

  it("refuses a place named at two sizes and a bag at 50 × 40 mm, and records nothing; the same label named twice is printed once", async () => {
    const { box, bags } = await scene();
    const zebra = await fake();
    await workshop(zebra);
    await setLargeLabels(t.db, true);
    const twice = await rejection(
      printPlaceLabels(t.db, {
        boxId: box.id,
        targets: [
          { locationId: box.id, size: "35x15" },
          { locationId: box.id, size: "50x40" },
        ],
        actor: ACTOR,
      }),
    );
    expect(twice).toBeInstanceOf(ValidationError);
    expect((twice as Error).message).toBe(
      "A label is printed once at a time: name each place at one size.",
    );
    const large = await rejection(
      printPlaceLabels(t.db, {
        boxId: box.id,
        targets: [{ locationId: bags[0]?.id ?? "", size: "50x40" }],
        actor: ACTOR,
      }),
    );
    expect(large).toBeInstanceOf(ValidationError);
    expect((large as Error).message).toBe(
      "Only the box's label is printed at 50 × 40 mm from this sheet.",
    );
    expect(await allJobs()).toHaveLength(0);
    expect(zebra.jobs).toHaveLength(0);
    const once = await printPlaceLabels(t.db, {
      boxId: box.id,
      targets: [
        { locationId: bags[0]?.id ?? "", size: "35x15" },
        { locationId: bags[0]?.id ?? "", size: "35x15" },
      ],
      actor: ACTOR,
    });
    expect(once.groups[0]).toMatchObject({ outcome: "sent", count: 1 });
    expect(blocksOf(zebra)).toHaveLength(1);
  });

  it("refuses, before anything is recorded: not a storage box, nothing ticked, a place that is not in the box, too many of one size", async () => {
    const { box, bags, rack } = await scene();
    const zebra = await fake();
    await workshop(zebra);
    const elsewhere = await makeLocation(t.db, {
      kind: "bag",
      name: "Bag 9",
      parentId: rack.id,
    });
    const notBox = await rejection(
      printPlaceLabels(t.db, {
        boxId: rack.id,
        targets: [{ locationId: rack.id, size: "35x15" }],
        actor: ACTOR,
      }),
    );
    expect((notBox as Error).message).toBe(
      'Labels for a box are printed from a storage box; "Wall rack" is not one.',
    );
    const none = await rejection(
      printPlaceLabels(t.db, { boxId: box.id, targets: [], actor: ACTOR }),
    );
    expect(none).toBeInstanceOf(ValidationError);
    expect((none as Error).message).toBe("Tick a label to print it.");
    const outside = await rejection(
      printPlaceLabels(t.db, {
        boxId: box.id,
        targets: [
          { locationId: bags[0]?.id ?? "", size: "35x15" },
          { locationId: elsewhere.id, size: "35x15" },
        ],
        actor: ACTOR,
      }),
    );
    expect(outside).toBeInstanceOf(ValidationError);
    expect((outside as Error).message).toBe(
      "Bag 9 is no longer in Box 07. Close this and open it again.",
    );
    await t.db
      .update(locations)
      .set({ archivedAt: new Date() })
      .where(eq(locations.id, bags[3]?.id ?? ""));
    const archived = await rejection(
      printPlaceLabels(t.db, {
        boxId: box.id,
        targets: [{ locationId: bags[3]?.id ?? "", size: "35x15" }],
        actor: ACTOR,
      }),
    );
    expect((archived as Error).message).toBe(
      "Bag 4 is no longer in Box 07. Close this and open it again.",
    );
    await t.db.insert(locations).values(
      Array.from({ length: 201 }, (_, index) => ({
        kind: "bag" as const,
        name: `Spare ${index + 1}`,
        parentId: box.id,
        sort: 100 + index,
      })),
    );
    const spare = await t.db
      .select({ id: locations.id, name: locations.name })
      .from(locations)
      .where(eq(locations.parentId, box.id));
    const crowd = await rejection(
      printPlaceLabels(t.db, {
        boxId: box.id,
        targets: spare
          .filter((row) => row.name.startsWith("Spare"))
          .map((row) => ({
            locationId: row.id,
            size: "35x15" as const,
          })),
        actor: ACTOR,
      }),
    );
    expect(crowd).toBeInstanceOf(ValidationError);
    expect((crowd as Error).message).toBe(
      "Tick at most 200 labels of one size at a time.",
    );
    expect(await allJobs()).toHaveLength(0);
    expect(zebra.jobs).toHaveLength(0);
  });

  it("the first group's other errors are thrown with nothing recorded", async () => {
    const { box, bags } = await scene();
    const error = await rejection(
      printPlaceLabels(t.db, {
        boxId: box.id,
        targets: [{ locationId: bags[0]?.id ?? "", size: "35x15" }],
        actor: ACTOR,
      }),
    );
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as Error).message).toContain("No printer is set up");
    expect(await allJobs()).toHaveLength(0);
  });

  it("an error from a later group becomes that group's outcome, so the labels already sent stay reported", async () => {
    const { box, bags } = await scene();
    const zebra = await fake();
    const printer = await workshop(zebra);
    await setLargeLabels(t.db, true);
    await setRoll(t.db, printer.id, "50x40");
    const real = (await vi.importActual<typeof import("./jobs")>("./jobs"))
      .printLabels;
    vi.mocked(printLabels)
      .mockImplementationOnce(real)
      .mockImplementationOnce(async () => {
        throw new Error("The database went away");
      });
    // 35 x 15 mm first: held for the roll (a refusal), then the large group fails otherwise.
    const result = await printPlaceLabels(t.db, {
      boxId: box.id,
      targets: [
        { locationId: bags[0]?.id ?? "", size: "35x15" },
        { locationId: box.id, size: "50x40" },
      ],
      actor: ACTOR,
    });
    expect(result.groups.map((group) => [group.size, group.outcome])).toEqual([
      ["35x15", "held"],
      ["50x40", "error"],
    ]);
    expect(result.groups[1]?.error).toEqual({
      message: "The database went away",
    });
    expect(blocksOf(zebra)).toHaveLength(0);
  });
});
