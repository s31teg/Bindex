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
import type { Database } from "@/server/db/types";
import { createApiFixtures } from "@/server/http/test-harness";
import { setLargeLabels, setRoll } from "@/server/printing/rolls";
import { setZebraTimeouts } from "@/server/printing/zebra-client";
import { createItem } from "@/server/services/items";
import { createLocation } from "@/server/services/locations";
import { setSetting } from "@/server/services/settings";
import { resetData, setupTestDb } from "../../../../../test/helpers/db";
import { makePrinter, makeUser } from "../../../../../test/helpers/factories";
import {
  type FakeZebra,
  startFakeZebra,
} from "../../../../../test/helpers/fake-zebra";
import * as cancel from "../print-jobs/[id]/cancel/route";
import * as retry from "../print-jobs/[id]/retry/route";
import * as retryPending from "../print-jobs/retry-pending/route";
import * as jobsCollection from "../print-jobs/route";
import * as applyMedia from "../printers/[id]/apply-media/route";
import * as calibrate from "../printers/[id]/calibrate/route";
import * as glyphTest from "../printers/[id]/glyph-test/route";
import * as installFormats from "../printers/[id]/install-formats/route";
import * as raw from "../printers/[id]/raw/route";
import * as removeFormats from "../printers/[id]/remove-formats/route";
import * as printerOne from "../printers/[id]/route";
import * as status from "../printers/[id]/status/route";
import * as testConnection from "../printers/[id]/test-connection/route";
import * as testPrint from "../printers/[id]/test-print/route";
import * as verifyFormats from "../printers/[id]/verify-formats/route";
import * as printersCollection from "../printers/route";
import * as preview from "./preview/route";
import * as print from "./print/route";

vi.mock("next/server", () => ({ connection: async () => {} }));
const holder = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@/server/db/client", () => ({ getDb: () => holder.db }));

const t = setupTestDb();
let api: Awaited<ReturnType<typeof createApiFixtures>>;
let restoreTimeouts: () => void;
const fakes: FakeZebra[] = [];
let zebra: FakeZebra;
let printer: { id: string };
let item: { id: string; code: string | null };
let shelf: { id: string; code: string | null };

beforeAll(() => {
  restoreTimeouts = setZebraTimeouts({
    connectMs: 500,
    idleMs: 200,
    hardMs: 600,
    sendMs: 1000,
    lingerMs: 60,
  });
  process.env.DATABASE_URL = "postgres://bindex@127.0.0.1:5432/bindex_unused";
});
afterAll(() => restoreTimeouts());

beforeEach(async () => {
  await resetData(t.db);
  holder.db = t.db as Database;
  api = await createApiFixtures(t.db, (await makeUser(t.db)).id);
  await setSetting(t.db, "publicBaseUrl", "https://bindex.example.com");
  zebra = await startFakeZebra();
  fakes.push(zebra);
  printer = await makePrinter(t.db, { port: zebra.port });
  shelf = await createLocation(t.db, { kind: "shelf", name: "Shelf A" });
  item = await createItem(
    t.db,
    {
      kind: "part",
      name: "Heat-set insert",
      spec: "M3x5x4",
      material: "Brass",
      placement: { locationId: shelf.id, quantity: 20 },
    },
    "user:test",
  );
});
afterEach(async () => {
  await Promise.all(fakes.splice(0).map((fake) => fake.close()));
});

type Call = Parameters<typeof api.call>[0];
const post = (
  handler: Call,
  body?: unknown,
  extra: Record<string, unknown> = {},
) => api.call(handler, { method: "POST", path: "/x", body, ...extra });
const pid = () => ({ params: { id: printer.id } });

describe("GET /labels/preview", () => {
  it("returns the label as SVG with its text lines, for an item or a place", async () => {
    const forItem = await api.call(preview.GET, {
      path: `/labels/preview?itemId=${item.code}`,
      as: "read",
    });
    expect(forItem.status).toBe(200);
    expect(forItem.body.svg).toMatch(/^<svg/);
    expect(forItem.body).toMatchObject({
      template: "part",
      warnings: expect.any(Array),
      widthMm: 35,
      heightMm: 15,
    });
    expect(forItem.body.lines.join(" ")).toMatch(/HEAT-SET INSERT/);
    const forPlace = await api.call(preview.GET, {
      path: `/labels/preview?locationId=${shelf.id}&printerId=${printer.id}`,
      as: "read",
    });
    expect(forPlace.body.template).toBe("place");
  });

  it("needs exactly one target, and the target must exist", async () => {
    expect(
      (await api.call(preview.GET, { path: "/labels/preview" })).status,
    ).toBe(400);
    expect(
      (
        await api.call(preview.GET, {
          path: `/labels/preview?itemId=${item.id}&locationId=${shelf.id}`,
        })
      ).status,
    ).toBe(400);
    expect(
      (await api.call(preview.GET, { path: "/labels/preview?itemId=ZZZZZZ" }))
        .status,
    ).toBe(404);
    expect(
      (
        await api.call(preview.GET, {
          path: `/labels/preview?itemId=${item.id}`,
          as: "print",
        })
      ).status,
    ).toBe(403);
  });

  it("asks for the public address when none is set", async () => {
    const { clearSetting } = await import("@/server/services/settings");
    await clearSetting(t.db, "publicBaseUrl");
    delete process.env.PUBLIC_BASE_URL;
    const { resetEnvCache } = await import("@/server/env");
    resetEnvCache();
    const answer = await api.call(preview.GET, {
      path: `/labels/preview?itemId=${item.id}`,
    });
    expect(answer.status).toBe(400);
    expect(answer.body.error.message).toMatch(/address/i);
  });
});

describe("POST /labels/print", () => {
  it("prints labels for an item and a place, by short code, and sends them to the printer", async () => {
    const answer = await post(
      print.POST,
      {
        targets: [{ itemId: item.code, copies: 2 }, { locationId: shelf.code }],
      },
      { as: "print" },
    );
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    expect(answer.body).toMatchObject({
      ok: true,
      printerId: printer.id,
      jobs: [
        { status: "sent", copies: 2, itemId: item.id },
        { status: "sent", locationId: shelf.id },
      ],
    });
    expect(answer.body.jobs[0]).not.toHaveProperty("zpl");
    expect(answer.body.jobs[0].requestedBy).toMatch(/^token:/);
    expect(zebra.labelBlocks().length).toBeGreaterThan(0);
  });

  it("validates the request", async () => {
    for (const body of [
      { targets: [] },
      { targets: [{ itemId: item.id, copies: 0 }] },
      { targets: [{ itemId: item.id, locationId: shelf.id }] },
      { targets: [{ itemId: item.id }], extra: 1 },
      { targets: [{ itemId: item.id, colour: 1 }] },
    ]) {
      const answer = await post(print.POST, body, { as: "print" });
      expect(answer.status, JSON.stringify(body)).toBe(400);
    }
    expect(
      (await post(print.POST, { targets: [{ itemId: "ZZZZZZ" }] })).status,
    ).toBe(404);
  });

  it("needs the print scope", async () => {
    const answer = await post(
      print.POST,
      { targets: [{ itemId: item.id }] },
      { as: "read" },
    );
    expect(answer.status).toBe(403);
    expect(answer.body.error.details.requiredScope).toBe("print");
  });

  it("says so when no printer is set up", async () => {
    await resetPrinters();
    const answer = await post(print.POST, { targets: [{ itemId: item.id }] });
    expect(answer.status).toBe(400);
    expect(answer.body.error.message).toMatch(/printer/i);
  });

  it("records a failed job and answers ok:false when the printer is unreachable", async () => {
    await zebra.setMode("refuse");
    const answer = await post(print.POST, { targets: [{ itemId: item.id }] });
    expect(answer.status).toBe(200);
    expect(answer.body.ok).toBe(false);
    expect(answer.body.jobs[0]).toMatchObject({
      status: "failed",
      error: expect.any(String),
    });
  });
});

async function resetPrinters() {
  const { printers } = await import("@/server/db/schema");
  await t.db.delete(printers);
}

describe("print jobs", () => {
  async function failedJob() {
    await zebra.setMode("refuse");
    const answer = await post(print.POST, { targets: [{ itemId: item.id }] });
    await zebra.setMode("online");
    return answer.body.jobs[0] as { id: number };
  }

  it("lists history newest first, filtered by status, with a cursor", async () => {
    const failed = await failedJob();
    await post(print.POST, { targets: [{ itemId: item.id }] });
    const all = await api.call(jobsCollection.GET, {
      path: "/print-jobs",
      as: "print",
    });
    expect(all.body.items).toHaveLength(2);
    expect(all.body.items[0]).toMatchObject({
      status: "sent",
      itemName: "Heat-set insert",
      printerName: expect.any(String),
    });
    expect(all.body.items[0]).not.toHaveProperty("zpl");
    const tray = await api.call(jobsCollection.GET, {
      path: "/print-jobs?status=failed,pending",
      as: "print",
    });
    expect(tray.body.items.map((j: { id: number }) => j.id)).toEqual([
      failed.id,
    ]);
    const first = await api.call(jobsCollection.GET, {
      path: "/print-jobs?limit=1",
    });
    expect(first.body.nextCursor).toEqual(expect.any(String));
    const second = await api.call(jobsCollection.GET, {
      path: `/print-jobs?limit=1&cursor=${first.body.nextCursor}`,
    });
    expect(second.body.items[0].id).toBe(failed.id);
    expect(second.body.nextCursor).toBeNull();
    expect(
      (await api.call(jobsCollection.GET, { path: "/print-jobs?status=bogus" }))
        .status,
    ).toBe(400);
  });

  it("retries a failed job once the printer is back, and refuses to retry a sent one", async () => {
    const failed = await failedJob();
    const retried = await post(
      retry.POST,
      {},
      { params: { id: String(failed.id) } },
    );
    expect(retried.status, JSON.stringify(retried.body)).toBe(200);
    expect(retried.body).toMatchObject({
      ok: true,
      jobs: [{ id: failed.id, status: "sent", attempts: expect.any(Number) }],
    });
    const again = await post(
      retry.POST,
      {},
      { params: { id: String(failed.id) } },
    );
    expect(again.status).toBe(409);
    expect(
      (await post(retry.POST, {}, { params: { id: "99999" } })).status,
    ).toBe(404);
    expect((await post(retry.POST, {}, { params: { id: "x" } })).status).toBe(
      404,
    );
  });

  it("cancels a waiting job but not a sent one", async () => {
    const failed = await failedJob();
    const cancelled = await post(cancel.POST, undefined, {
      params: { id: String(failed.id) },
    });
    expect(cancelled.body.status).toBe("cancelled");
    const sent = (await post(print.POST, { targets: [{ itemId: item.id }] }))
      .body.jobs[0];
    expect(
      (await post(cancel.POST, undefined, { params: { id: String(sent.id) } }))
        .status,
    ).toBe(409);
  });

  it("retries everything waiting for a printer", async () => {
    await failedJob();
    await failedJob();
    const answer = await post(retryPending.POST, {});
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({
      ok: true,
      jobs: [{ status: "sent" }, { status: "sent" }],
    });
    const none = await post(retryPending.POST, {});
    expect(none.body).toMatchObject({ ok: true, mode: "none", jobs: [] });
  });
});

describe("two label sizes", () => {
  const jobRows = async () => {
    const { labelPrintJobs } = await import("@/server/db/schema");
    return t.db.select().from(labelPrintJobs);
  };

  it("size defaults to 35x15: the call is what it was, and jobs carry template as the kind and a size", async () => {
    const answer = await post(
      print.POST,
      { targets: [{ itemId: item.id }] },
      { as: "print" },
    );
    expect(answer.status).toBe(200);
    expect(answer.body.jobs[0]).toMatchObject({
      status: "sent",
      template: "part",
      size: "35x15",
    });
    expect(answer.body).not.toHaveProperty("left");
    const explicit = await post(
      print.POST,
      { targets: [{ itemId: item.id }], size: "35x15" },
      { as: "print" },
    );
    expect(explicit.body.jobs[0]).toMatchObject({
      template: "part",
      size: "35x15",
    });
    expect((await jobRows()).map((job) => job.template)).toEqual([
      "part",
      "part",
    ]);
  });

  it("50x40 with the setting off is 400 in words, and nothing is recorded or sent", async () => {
    const answer = await post(
      print.POST,
      { targets: [{ itemId: item.id }], size: "50x40" },
      { as: "print" },
    );
    expect(answer.status).toBe(400);
    expect(answer.body.error.message).toBe(
      "50 × 40 mm labels are turned off. Turn them on in Settings, Labels.",
    );
    expect(zebra.jobs).toHaveLength(0);
    expect(await jobRows()).toHaveLength(0);
  });

  it("an unknown size is 400", async () => {
    const answer = await post(
      print.POST,
      { targets: [{ itemId: item.id }], size: "60x60" },
      { as: "print" },
    );
    expect(answer.status).toBe(400);
  });

  it("a roll refusal is 409 with the message, and nothing is recorded or sent", async () => {
    await setLargeLabels(t.db, true);
    const answer = await post(
      print.POST,
      { targets: [{ itemId: item.id }], size: "50x40" },
      { as: "print" },
    );
    expect(answer.status).toBe(409);
    expect(answer.body.error.code).toBe("conflict");
    expect(answer.body.error.message).toMatch(
      /^.+ has the 35 × 15 mm roll in, not the 50 × 40 mm roll\.$/,
    );
    expect(answer.body.error.details).toMatchObject({
      reason: "roll",
      size: "50x40",
      printerId: printer.id,
      roll: "35x15",
    });
    expect(zebra.jobs).toHaveLength(0);
    expect(await jobRows()).toHaveLength(0);
    // The mirror: a printer holding the 50 x 40 mm roll refuses small labels.
    await setRoll(t.db, printer.id, "50x40");
    const small = await post(
      print.POST,
      { targets: [{ itemId: item.id }] },
      { as: "print" },
    );
    expect(small.status).toBe(409);
    expect(zebra.jobs).toHaveLength(0);
    expect(await jobRows()).toHaveLength(0);
  });

  it("a 50x40 print on the 50 × 40 roll is sent and its jobs carry the size", async () => {
    await setLargeLabels(t.db, true);
    await setRoll(t.db, printer.id, "50x40");
    const answer = await post(
      print.POST,
      {
        targets: [{ itemId: item.id }, { locationId: shelf.id }],
        size: "50x40",
      },
      { as: "print" },
    );
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    expect(answer.body.ok).toBe(true);
    expect(
      answer.body.jobs.map((job: { template: string; size: string }) => [
        job.template,
        job.size,
      ]),
    ).toEqual([
      ["part", "50x40"],
      ["place", "50x40"],
    ]);
    expect((await jobRows()).map((job) => job.template)).toEqual([
      "part-50x40",
      "place-50x40",
    ]);
    expect(zebra.jobs.map((job) => job.data).join("")).toContain("^PW400");
    const listed = await api.call(jobsCollection.GET, {
      path: "/print-jobs",
      as: "print",
    });
    expect(
      listed.body.items.map((job: { template: string; size: string }) => [
        job.template,
        job.size,
      ]),
    ).toEqual([
      ["place", "50x40"],
      ["part", "50x40"],
    ]);
  });

  it("retry keeps the size and is refused for the wrong roll with 409", async () => {
    await setLargeLabels(t.db, true);
    await setRoll(t.db, printer.id, "50x40");
    await zebra.setMode("refuse");
    const failed = (
      await post(
        print.POST,
        { targets: [{ itemId: item.id }], size: "50x40" },
        { as: "print" },
      )
    ).body.jobs[0] as { id: number; size: string };
    expect(failed.size).toBe("50x40");
    await zebra.setMode("online");
    await setRoll(t.db, printer.id, "35x15");
    zebra.clearJobs();
    const refused = await post(
      retry.POST,
      {},
      { params: { id: String(failed.id) } },
    );
    expect(refused.status).toBe(409);
    expect(zebra.jobs).toHaveLength(0);
    await setRoll(t.db, printer.id, "50x40");
    const retried = await post(
      retry.POST,
      {},
      { params: { id: String(failed.id) } },
    );
    expect(retried.body.jobs[0]).toMatchObject({
      status: "sent",
      template: "part",
      size: "50x40",
    });
  });

  it("retry of a 50x40 job with the setting off is 409 in words, and the job still waits", async () => {
    await setLargeLabels(t.db, true);
    await setRoll(t.db, printer.id, "50x40");
    await zebra.setMode("refuse");
    const failed = (
      await post(
        print.POST,
        { targets: [{ itemId: item.id }], size: "50x40" },
        { as: "print" },
      )
    ).body.jobs[0] as { id: number };
    await zebra.setMode("online");
    await setLargeLabels(t.db, false);
    zebra.clearJobs();
    const refused = await post(
      retry.POST,
      {},
      { params: { id: String(failed.id) } },
    );
    expect(refused.status).toBe(409);
    expect(refused.body.error.message).toBe(
      "Not sent: 50 × 40 mm labels are turned off. Turn them on in Settings, Labels, or cancel this label.",
    );
    expect(zebra.jobs).toHaveLength(0);
    expect((await jobRows())[0]?.status).toBe("failed");
  });

  it("retry-pending takes what fits the printer's roll and reports left", async () => {
    await setLargeLabels(t.db, true);
    await zebra.setMode("refuse");
    await post(print.POST, { targets: [{ itemId: item.id }] }, { as: "print" });
    await setRoll(t.db, printer.id, "50x40");
    await post(
      print.POST,
      { targets: [{ itemId: item.id }], size: "50x40" },
      { as: "print" },
    );
    await zebra.setMode("online");
    await setRoll(t.db, printer.id, "35x15");
    zebra.clearJobs();
    const answer = await post(retryPending.POST, {});
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({
      ok: true,
      jobs: [{ status: "sent", template: "part", size: "35x15" }],
      left: [{ size: "50x40", count: 1 }],
    });
    expect(zebra.jobs.map((job) => job.data).join("")).not.toContain("^PW400");
    const none = await post(retryPending.POST, {});
    expect(none.body).toMatchObject({
      mode: "none",
      jobs: [],
      left: [{ size: "50x40", count: 1 }],
    });
  });

  it("preview takes size and returns that size's SVG, lines, warnings and dimensions", async () => {
    const small = await api.call(preview.GET, {
      path: `/labels/preview?itemId=${item.code}`,
      as: "read",
    });
    expect(small.body).toMatchObject({
      size: "35x15",
      widthMm: 35,
      heightMm: 15,
    });
    const large = await api.call(preview.GET, {
      path: `/labels/preview?itemId=${item.code}&size=50x40`,
      as: "read",
    });
    expect(large.status).toBe(200);
    expect(large.body).toMatchObject({
      size: "50x40",
      template: "part",
      widthMm: 50,
      heightMm: 40,
      warnings: expect.any(Array),
    });
    expect(large.body.svg).toContain('viewBox="0 0 400 320"');
    expect(large.body.lines[0]).toBe("HEAT-SET INSERT");
    expect(
      (
        await api.call(preview.GET, {
          path: `/labels/preview?itemId=${item.code}&size=7x7`,
        })
      ).status,
    ).toBe(400);
  });
});

describe("printers", () => {
  const body = {
    name: "Bench printer",
    host: "192.0.2.10",
    port: 9100,
    labelWidthMm: 35,
    labelHeightMm: 15,
  };

  it("is admin only: a print token is refused", async () => {
    expect(
      (
        await api.call(printersCollection.GET, {
          path: "/printers",
          as: "print",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await api.call(printersCollection.GET, {
          path: "/printers",
          as: "write",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await api.call(printersCollection.GET, {
          path: "/printers",
          as: "admin",
        })
      ).status,
    ).toBe(200);
  });

  it("creates, lists, reads, edits and deletes a printer, with numbers as numbers", async () => {
    const created = await post(printersCollection.POST, body);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body).toMatchObject({
      name: "Bench printer",
      host: "192.0.2.10",
      labelWidthMm: 35,
      labelHeightMm: 15,
      glyphWidthRatio: 0.56,
      isDefault: false,
    });
    const id = created.body.id;

    const listed = await api.call(printersCollection.GET, {
      path: "/printers",
    });
    expect(listed.body.items.map((p: { id: string }) => p.id)).toEqual([
      printer.id,
      id,
    ]);
    const one = await api.call(printerOne.GET, { path: "/x", params: { id } });
    expect(one.body.id).toBe(id);

    const patched = await api.call(printerOne.PATCH, {
      method: "PATCH",
      path: "/x",
      params: { id },
      body: { darkness: 20, isDefault: true },
    });
    expect(patched.body).toMatchObject({ darkness: 20, isDefault: true });
    expect(
      (
        await api.call(printerOne.GET, {
          path: "/x",
          params: { id: printer.id },
        })
      ).body.isDefault,
    ).toBe(false);

    const deleted = await api.call(printerOne.DELETE, {
      method: "DELETE",
      path: "/x",
      params: { id },
    });
    expect(deleted.body).toEqual({ deleted: true });
    expect(
      (await api.call(printerOne.GET, { path: "/x", params: { id } })).status,
    ).toBe(404);
  });

  it("rejects a bad host, an unknown field and a duplicate default", async () => {
    expect(
      (
        await post(printersCollection.POST, {
          ...body,
          host: "http://192.0.2.10",
        })
      ).status,
    ).toBe(400);
    expect(
      (await post(printersCollection.POST, { ...body, colour: "red" })).status,
    ).toBe(400);
    expect(
      (await post(printersCollection.POST, { host: "192.0.2.10" })).status,
    ).toBe(400);
    expect(
      (
        await api.call(printerOne.PATCH, {
          method: "PATCH",
          path: "/x",
          ...pid(),
          body: { isDefault: false },
        })
      ).status,
    ).toBe(400);
  });

  it("tests the connection and reads the status, reporting an offline printer instead of failing", async () => {
    const ok = await post(testConnection.POST, undefined, pid());
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ ok: true, model: expect.any(String) });
    const state = await api.call(status.GET, { path: "/x", ...pid() });
    expect(state.status).toBe(200);
    expect(state.body).toHaveProperty("reachable", true);
    await zebra.setMode("refuse");
    const down = await post(testConnection.POST, undefined, pid());
    expect(down.status).toBe(200);
    expect(down.body).toMatchObject({ ok: false, error: expect.any(String) });
    expect((await post(status.POST, undefined, pid())).status).toBe(200);
  });

  it("installs, verifies and removes the stored formats", async () => {
    const installed = await post(installFormats.POST, {}, pid());
    expect(installed.status, JSON.stringify(installed.body)).toBe(200);
    expect(installed.body.verified).toBe(true);
    expect(installed.body.formats.length).toBeGreaterThan(0);
    const verified = await post(verifyFormats.POST, undefined, pid());
    expect(verified.body.missing).toEqual([]);
    expect(verified.body.ok.length).toBe(installed.body.formats.length);
    const removed = await post(removeFormats.POST, undefined, pid());
    expect(removed.body.removed.length).toBe(installed.body.formats.length);
    expect((await post(verifyFormats.POST, undefined, pid())).body.ok).toEqual(
      [],
    );
    expect((await post(installFormats.POST, { only: "x" }, pid())).status).toBe(
      400,
    );
  });

  it("answers 503 unavailable when a command cannot reach the printer", async () => {
    await zebra.setMode("refuse");
    const answer = await post(calibrate.POST, undefined, pid());
    expect(answer.status).toBe(503);
    expect(answer.body.error.code).toBe("unavailable");
  });

  it("sends media set-up, calibration and the test labels", async () => {
    const media = await post(applyMedia.POST, { persist: true }, pid());
    expect(media.body.zpl).toMatch(/\^JUS/);
    expect((await post(applyMedia.POST, {}, pid())).body.zpl).not.toMatch(
      /\^JUS/,
    );
    expect((await post(calibrate.POST, undefined, pid())).body).toEqual({
      sent: true,
    });
    expect((await post(testPrint.POST, { copies: 2 }, pid())).body.zpl).toMatch(
      /\^PQ2/,
    );
    expect((await post(glyphTest.POST, {}, pid())).body.zpl).toEqual(
      expect.any(String),
    );
    expect((await post(testPrint.POST, { copies: 0 }, pid())).status).toBe(400);
    expect(
      (await post(calibrate.POST, undefined, { params: { id: "nope" } }))
        .status,
    ).toBe(404);
  });

  it("test-print and glyph-test answer the size they were made for: 35 x 15 mm with the second size off", async () => {
    const test = await post(testPrint.POST, {}, pid());
    expect(test.status, JSON.stringify(test.body)).toBe(200);
    expect(Object.keys(test.body).sort()).toEqual(["size", "zpl"]);
    expect(test.body.size).toBe("35x15");
    expect(test.body.zpl).toContain("^PW280");
    const glyphs = await post(glyphTest.POST, {}, pid());
    expect(Object.keys(glyphs.body).sort()).toEqual(["size", "zpl"]);
    expect(glyphs.body.size).toBe("35x15");
    expect(glyphs.body.zpl).toContain("^PW280");
  });

  it("test-print and glyph-test make the 50 x 40 mm labels for a printer set to that roll", async () => {
    await setLargeLabels(t.db, true);
    await setRoll(t.db, printer.id, "50x40");
    const test = await post(testPrint.POST, { copies: 2 }, pid());
    expect(test.status, JSON.stringify(test.body)).toBe(200);
    expect(Object.keys(test.body).sort()).toEqual(["size", "zpl"]);
    expect(test.body.size).toBe("50x40");
    expect(test.body.zpl).toContain("^PW400");
    expect(test.body.zpl).toContain("^LH0,0");
    expect(test.body.zpl).toContain("^PQ2");
    expect(zebra.jobs.at(-1)?.data).toBe(test.body.zpl);
    const glyphs = await post(glyphTest.POST, {}, pid());
    expect(Object.keys(glyphs.body).sort()).toEqual(["size", "zpl"]);
    expect(glyphs.body.size).toBe("50x40");
    expect(glyphs.body.zpl).toContain("^PW400");
    expect(glyphs.body.zpl).toContain("50 X 40 MM");
    expect(zebra.jobs.at(-1)?.data).toBe(glyphs.body.zpl);
  });

  it("sends raw ZPL only for a signed-in session, never for a token", async () => {
    const ok = await post(
      raw.POST,
      { text: "~HS" },
      { as: "session", ...pid() },
    );
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.reply).toEqual(expect.any(String));
    const token = await post(
      raw.POST,
      { text: "~HS" },
      { as: "admin", ...pid() },
    );
    expect(token.status).toBe(403);
    expect(token.body.error.details).toEqual({ sessionOnly: true });
    for (const scope of ["read", "write", "print"] as const) {
      const narrow = await post(
        raw.POST,
        { text: "~HS" },
        { as: scope, ...pid() },
      );
      expect(narrow.status, scope).toBe(403);
      expect(narrow.body.error.details, scope).toEqual({ sessionOnly: true });
    }
    expect(
      (await post(raw.POST, { text: "~HS" }, { as: "none", ...pid() })).status,
    ).toBe(401);
    expect(
      (await post(raw.POST, { text: "   " }, { as: "session", ...pid() }))
        .status,
    ).toBe(400);
    expect(
      (
        await post(
          raw.POST,
          { text: "x".repeat(6000) },
          { as: "session", ...pid() },
        )
      ).status,
    ).toBe(400);
  });
});
