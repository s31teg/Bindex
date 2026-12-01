import { eq } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { printers } from "@/server/db/schema";
import { UnavailableError } from "@/server/errors";
import { setLargeLabels, setRoll } from "@/server/printing/rolls";
import { setZebraTimeouts } from "@/server/printing/zebra-client";
import { getSetting, setSetting } from "@/server/services/settings";
import { resetData, setupTestDb } from "../../../../../test/helpers/db";
import {
  makePrinter,
  makeUser,
  TEST_PASSWORD,
} from "../../../../../test/helpers/factories";
import {
  type FakeZebra,
  startFakeZebra,
} from "../../../../../test/helpers/fake-zebra";
import {
  networkRow,
  writeSignInRow,
} from "../../../../../test/helpers/sign-in";
import {
  applyMediaHandler,
  calibrateHandler,
  cancelAllHandler,
  createPrinterHandler,
  deletePrinterHandler,
  installOrVerifyHandler,
  printGlyphTestHandler,
  printTestLabelHandler,
  refreshStatusHandler,
  removeFormatsHandler,
  saveConnectionHandler,
  saveMediaHandler,
  saveTuningHandler,
  sendRawHandler,
  setRollHandler,
  setStoredFormatsHandler,
  testConnectionHandler,
} from "./handlers";
import { loadPrinterPage } from "./load";
import {
  applyMediaSchema,
  createPrinterSchema,
  saveConnectionSchema,
  saveMediaSchema,
  sendRawSchema,
  setRollSchema,
  tuningSchema,
} from "./schemas";

const t = setupTestDb();
const ctx = () => ({ db: t.db });

let restore: () => void;
beforeAll(() => {
  restore = setZebraTimeouts({
    connectMs: 500,
    idleMs: 200,
    hardMs: 600,
    sendMs: 1000,
    lingerMs: 30,
  });
});
afterAll(() => restore());

const fakes: FakeZebra[] = [];
async function fake(options?: Parameters<typeof startFakeZebra>[0]) {
  const zebra = await startFakeZebra(options);
  fakes.push(zebra);
  return zebra;
}
const printerFor = (
  zebra: FakeZebra,
  o: Partial<typeof printers.$inferInsert> = {},
) => makePrinter(t.db, { port: zebra.port, name: "Workshop Zebra", ...o });

beforeEach(async () => {
  await resetData(t.db);
  await setSetting(t.db, "publicBaseUrl", "https://bindex.example.com");
});
afterEach(async () => {
  await Promise.all(fakes.splice(0).map((zebra) => zebra.close()));
});

describe("create and connection", () => {
  it("adds the first printer and says where", async () => {
    const data = createPrinterSchema.parse({
      name: "Workshop Zebra",
      host: "192.0.2.10",
      port: 9100,
    });
    const result = await createPrinterHandler(data, ctx());
    expect(result.note.text).toContain("192.0.2.10:9100");
    const page = await loadPrinterPage(t.db);
    expect(page.printer?.name).toBe("Workshop Zebra");
    expect(page.formats).toHaveLength(7);
    expect(page.formats.every((format) => format.state === "missing")).toBe(
      true,
    );
  });

  it("rejects a bad port in words", () => {
    const parsed = createPrinterSchema.safeParse({
      name: "x",
      host: "192.0.2.10",
      port: Number.NaN,
    });
    expect(parsed.success).toBe(false);
  });

  it("saves the connection", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const note = await saveConnectionHandler(
      { printerId: printer.id, name: "Bench", host: "192.0.2.11", port: 9100 },
      ctx(),
    );
    expect(note.tone).toBe("ok");
    expect(note.text).toContain("192.0.2.11:9100");
  });

  it("test connection shows model, resolution and response time, and never a firmware version", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const note = await testConnectionHandler({ printerId: printer.id }, ctx());
    expect(note.tone).toBe("ok");
    expect(note.text).toContain(`127.0.0.1:${zebra.port}`);
    expect(note.facts?.map(([label]) => label)).toEqual([
      "Model",
      "Resolution",
      "Response time",
    ]);
    expect(note.facts?.find(([l]) => l === "Resolution")?.[1]).toBe(
      "203 dpi (8 dots/mm)",
    );
  });

  it("a refused connection is a failure that names the address", async () => {
    const zebra = await fake({ mode: "refuse" });
    const printer = await printerFor(zebra);
    const note = await testConnectionHandler({ printerId: printer.id }, ctx());
    expect(note.tone).toBe("fail");
    expect(note.text).toContain("Not connected");
    expect(note.text).toContain(`127.0.0.1:${zebra.port}`);
  });

  it("a printer that connects but says nothing is a failure", async () => {
    const zebra = await fake({ state: { silent: ["~HI"] } });
    const printer = await printerFor(zebra);
    const note = await testConnectionHandler({ printerId: printer.id }, ctx());
    expect(note.tone).toBe("fail");
    expect(note.text).toContain("did not say what it is");
  });
});

describe("status", () => {
  it("reports ready, and stores it for the chip", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const result = await refreshStatusHandler({ printerId: printer.id }, ctx());
    expect(result.state.kind).toBe("ready");
    const page = await loadPrinterPage(t.db);
    expect(page.printer?.state.kind).toBe("ready");
  });

  it("silent on status with media out reads out of labels", async () => {
    const zebra = await fake({ mode: "silent-on-status" });
    const printer = await printerFor(zebra);
    const result = await refreshStatusHandler({ printerId: printer.id }, ctx());
    expect(result.state.kind).toBe("out-of-labels");
  });

  it("head open and paused are named", async () => {
    const zebra = await fake();
    zebra.state.errors.headOpen = true;
    zebra.state.status.headOpen = true;
    const printer = await printerFor(zebra);
    expect(
      (await refreshStatusHandler({ printerId: printer.id }, ctx())).state.kind,
    ).toBe("head-open");
    zebra.state.errors.headOpen = false;
    zebra.state.status.headOpen = false;
    zebra.state.errors.paused = true;
    zebra.state.status.paused = true;
    expect(
      (await refreshStatusHandler({ printerId: printer.id }, ctx())).state.kind,
    ).toBe("paused");
  });

  it("an unreachable printer is not answering", async () => {
    const zebra = await fake({ mode: "refuse" });
    const printer = await printerFor(zebra);
    const result = await refreshStatusHandler({ printerId: printer.id }, ctx());
    expect(result.state.kind).toBe("not-answering");
  });
});

describe("media", () => {
  const media = (printerId: string) => ({
    printerId,
    dpmm: 8 as const,
    labelWidthMm: 35,
    labelHeightMm: 15,
    mediaTracking: "mark" as const,
    darkness: 20,
    speed: 3,
  });

  it("saves in Bindex without touching the printer", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const note = await saveMediaHandler(
      saveMediaSchema.parse(media(printer.id)),
      ctx(),
    );
    expect(note.text).toContain("printer itself has not been changed");
    expect(zebra.labelBlocks()).toHaveLength(0);
    const [row] = await t.db
      .select()
      .from(printers)
      .where(eq(printers.id, printer.id));
    expect(row).toMatchObject({
      mediaTracking: "mark",
      darkness: 20,
      speed: 3,
    });
  });

  it("applies and saves in the printer when asked", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const note = await applyMediaHandler(
      applyMediaSchema.parse({ ...media(printer.id), persist: true }),
      ctx(),
    );
    expect(note.text).toContain("saved them in the printer");
    expect(zebra.jobs.some((job) => job.data.includes("^JUS"))).toBe(true);
  });

  it("says so when settings are not saved in the printer", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const note = await applyMediaHandler(
      applyMediaSchema.parse({ ...media(printer.id), persist: false }),
      ctx(),
    );
    expect(note.text).toContain("until the printer is switched off");
    expect(zebra.jobs.some((job) => job.data.includes("^JUS"))).toBe(false);
  });

  it("a refused apply is a thrown failure", async () => {
    const zebra = await fake({ mode: "refuse" });
    const printer = await printerFor(zebra);
    await expect(
      applyMediaHandler(
        applyMediaSchema.parse({ ...media(printer.id), persist: true }),
        ctx(),
      ),
    ).rejects.toBeInstanceOf(UnavailableError);
  });
});

describe("stored formats", () => {
  it("install then verify, and the list says installed", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const first = await installOrVerifyHandler(
      { printerId: printer.id },
      ctx(),
    );
    expect(first.tone).toBe("ok");
    expect(first.text).toContain("Installed 7 formats");
    expect(zebra.state.files.size).toBe(7);
    const page = await loadPrinterPage(t.db);
    expect(page.formats.every((format) => format.state === "installed")).toBe(
      true,
    );
    const second = await installOrVerifyHandler(
      { printerId: printer.id },
      ctx(),
    );
    expect(second.text).toContain("All 7 stored formats are on the printer");
  });

  it("changing fine tuning makes the formats out of date, and the note says so", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    await installOrVerifyHandler({ printerId: printer.id }, ctx());
    const note = await saveTuningHandler(
      tuningSchema.parse({
        printerId: printer.id,
        offsetX: 6,
        offsetY: 0,
        qrYNudge: 0,
        qrMagnification: 3,
        glyphWidthRatio: 0.56,
        asciiFold: true,
      }),
      ctx(),
    );
    expect(note.details?.join(" ")).toContain("out of date");
    const page = await loadPrinterPage(t.db);
    expect(page.formats.every((format) => format.state === "outdated")).toBe(
      true,
    );
    const fixed = await installOrVerifyHandler(
      { printerId: printer.id },
      ctx(),
    );
    expect(fixed.text).toContain("Installed 7 formats");
  });

  it("a printer that will not list its files is installed blind and reported as unconfirmed", async () => {
    const zebra = await fake({ state: { silent: ["^HW"] } });
    const printer = await printerFor(zebra);
    const note = await installOrVerifyHandler({ printerId: printer.id }, ctx());
    expect(note.tone).toBe("warn");
    expect(note.text).toContain("not confirmed");
  });

  it("a refused printer fails the install in words", async () => {
    const zebra = await fake({ mode: "refuse" });
    const printer = await printerFor(zebra);
    const note = await installOrVerifyHandler({ printerId: printer.id }, ctx());
    expect(note.tone).toBe("fail");
    expect(note.text).toContain(`127.0.0.1:${zebra.port}`);
  });

  it("a full flash fails and names the formats", async () => {
    const zebra = await fake({ state: { flashFull: true } });
    const printer = await printerFor(zebra);
    const note = await installOrVerifyHandler({ printerId: printer.id }, ctx());
    expect(note.tone).toBe("fail");
    expect(note.text).toContain("did not keep");
  });

  it("removes Bindex formats and leaves foreign files alone", async () => {
    const zebra = await fake({ state: { files: { "E:BXFOREIGN.ZPL": "x" } } });
    const printer = await printerFor(zebra);
    await installOrVerifyHandler({ printerId: printer.id }, ctx());
    const note = await removeFormatsHandler({ printerId: printer.id }, ctx());
    expect(note.tone).toBe("ok");
    expect(note.text).toContain("Removed 7 Bindex formats");
    expect(note.details?.join(" ")).toContain("BXFOREIGN");
    expect([...zebra.state.files.keys()]).toEqual(["E:BXFOREIGN.ZPL"]);
  });

  it("the switch saves and explains", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const note = await setStoredFormatsHandler(
      { printerId: printer.id, useStoredFormats: false },
      ctx(),
    );
    expect(note.text).toContain("Stored formats are off");
    const page = await loadPrinterPage(t.db);
    expect(page.printer?.useStoredFormats).toBe(false);
  });
});

describe("test buttons", () => {
  it("print test label sends a label and says the printer does not confirm", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const note = await printTestLabelHandler({ printerId: printer.id }, ctx());
    expect(note.tone).toBe("ok");
    expect(note.text).toContain("does not confirm");
    expect(zebra.labelBlocks().length).toBeGreaterThan(0);
  });

  it("print test label without a label address points at the setting", async () => {
    await t.db.execute(`delete from app_settings` as never);
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const note = await printTestLabelHandler({ printerId: printer.id }, ctx());
    expect(note.tone).toBe("fail");
    expect(note.link?.href).toBe("/settings/labels");
    expect(zebra.labelBlocks()).toHaveLength(0);
  });

  it("character test, calibrate and cancel send their commands", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    expect(
      (await printGlyphTestHandler({ printerId: printer.id }, ctx())).tone,
    ).toBe("ok");
    expect(
      (await calibrateHandler({ printerId: printer.id }, ctx())).text,
    ).toContain("feeds");
    expect(
      (await cancelAllHandler({ printerId: printer.id }, ctx())).tone,
    ).toBe("ok");
    const sent = zebra.jobs.map((job) => job.data).join("");
    expect(sent).toContain("~JC");
    expect(sent).toContain("~JA");
  });

  it("a refused printer fails every test button by throwing", async () => {
    const zebra = await fake({ mode: "refuse" });
    const printer = await printerFor(zebra);
    for (const handler of [
      printGlyphTestHandler,
      calibrateHandler,
      cancelAllHandler,
    ]) {
      await expect(
        handler({ printerId: printer.id }, ctx()),
      ).rejects.toBeInstanceOf(UnavailableError);
    }
  });
});

describe("the result of a test names the size while the second size is on", () => {
  const SENT =
    "The printer does not confirm a print: check the label that came out.";
  const SMALL_DETAIL =
    "Scan its QR code. If the text or the code sits off the label, change the offsets under Fine tuning.";
  const GLYPH_DETAIL =
    "Look for × ° Ø µ · é on the label. If every one printed as itself, turn on “This printer prints × ° Ø correctly” under Fine tuning.";

  async function onePrinter() {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    return { zebra, printer, address: `127.0.0.1:${zebra.port}` };
  }

  it("test label, second size off: today's sentence and detail", async () => {
    const { printer, address } = await onePrinter();
    const note = await printTestLabelHandler({ printerId: printer.id }, ctx());
    expect(note).toEqual({
      tone: "ok",
      text: `Test label sent to ${address}. ${SENT}`,
      details: [SMALL_DETAIL],
    });
  });

  it("test label, on, 35 x 15 mm", async () => {
    const { printer, address } = await onePrinter();
    await setLargeLabels(t.db, true);
    const note = await printTestLabelHandler({ printerId: printer.id }, ctx());
    expect(note).toEqual({
      tone: "ok",
      text: `35 × 15 mm test label sent to ${address}. ${SENT}`,
      details: [SMALL_DETAIL],
    });
  });

  it("test label, on, 50 x 40 mm: names the size and says how to read it", async () => {
    const { zebra, printer, address } = await onePrinter();
    await setLargeLabels(t.db, true);
    await setRoll(t.db, printer.id, "50x40");
    const note = await printTestLabelHandler({ printerId: printer.id }, ctx());
    expect(note).toEqual({
      tone: "ok",
      text: `50 × 40 mm test label sent to ${address}. ${SENT}`,
      details: [
        "Scan its QR code from a hand-span, 20 to 30 cm.",
        "The offsets under Fine tuning do not move a 50 × 40 mm label: if the border or the text sits off the label, count the ticks along the top and the right edge to see by how much and write it down.",
        "If a line of letters runs past the right edge, raise the text width ratio under Fine tuning. It changes the 35 × 15 mm labels too.",
      ],
    });
    expect(zebra.jobs[0]?.data).toContain("^PW400");
  });

  it("character test: today's sentence off, the size's name on", async () => {
    const { zebra, printer, address } = await onePrinter();
    expect(
      await printGlyphTestHandler({ printerId: printer.id }, ctx()),
    ).toEqual({
      tone: "ok",
      text: `Character test sent to ${address}.`,
      details: [GLYPH_DETAIL],
    });
    await setLargeLabels(t.db, true);
    expect(
      (await printGlyphTestHandler({ printerId: printer.id }, ctx())).text,
    ).toBe(`35 × 15 mm character test sent to ${address}.`);
    await setRoll(t.db, printer.id, "50x40");
    expect(
      await printGlyphTestHandler({ printerId: printer.id }, ctx()),
    ).toEqual({
      tone: "ok",
      text: `50 × 40 mm character test sent to ${address}.`,
      details: [GLYPH_DETAIL],
    });
    expect(zebra.jobs.at(-1)?.data).toContain("50 X 40 MM");
  });

  it("the roll is read at the press, and the page reloaded after it shows the roll used", async () => {
    const { zebra, printer, address } = await onePrinter();
    await setLargeLabels(t.db, true);
    // The page the owner has open: the 35 x 15 mm roll.
    expect((await loadPrinterPage(t.db)).roll).toBe("35x15");
    // Another device says the 50 x 40 mm roll is in; then the press.
    await setRoll(t.db, printer.id, "50x40");
    const note = await printTestLabelHandler({ printerId: printer.id }, ctx());
    expect(note.text).toBe(`50 × 40 mm test label sent to ${address}. ${SENT}`);
    expect(zebra.jobs[0]?.data).toContain("^PW400");
    expect((await loadPrinterPage(t.db)).roll).toBe("50x40");
  });

  it("the second size turned off elsewhere: today's sentence", async () => {
    const { printer, address } = await onePrinter();
    await setLargeLabels(t.db, true);
    await setRoll(t.db, printer.id, "50x40");
    await setLargeLabels(t.db, false);
    const note = await printTestLabelHandler({ printerId: printer.id }, ctx());
    expect(note.text).toBe(`Test label sent to ${address}. ${SENT}`);
  });

  it("no label address: the same failure, and nothing is sent, with the large roll in", async () => {
    await t.db.execute(`delete from app_settings` as never);
    const zebra = await fake();
    const printer = await printerFor(zebra);
    await setLargeLabels(t.db, true);
    await setRoll(t.db, printer.id, "50x40");
    const note = await printTestLabelHandler({ printerId: printer.id }, ctx());
    expect(note.tone).toBe("fail");
    expect(note.link?.href).toBe("/settings/labels");
    expect(zebra.labelBlocks()).toHaveLength(0);
  });
});

describe("tuning validation", () => {
  it("rejects values outside the printer's limits in words", () => {
    const parsed = tuningSchema.safeParse({
      printerId: "f08df3a1-99de-41a2-a818-c66d0f259c4e",
      offsetX: 200,
      offsetY: 0,
      qrYNudge: 0,
      qrMagnification: 3,
      glyphWidthRatio: 0.56,
      asciiFold: true,
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues[0]?.message).toBe("The X offset is 0 to 80");
    }
  });

  it("the ascii switch turns the fallback off", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    await saveTuningHandler(
      tuningSchema.parse({
        printerId: printer.id,
        offsetX: 0,
        offsetY: 0,
        qrYNudge: 0,
        qrMagnification: 3,
        glyphWidthRatio: 0.56,
        asciiFold: false,
      }),
      ctx(),
    );
    expect((await loadPrinterPage(t.db)).printer?.asciiFold).toBe(false);
  });
});

describe("advanced", () => {
  it("raw ZPL shows the reply of a query", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const result = await sendRawHandler(
      { printerId: printer.id, text: "~HI" },
      ctx(),
    );
    expect(result.reply).toContain("ZD420");
  });

  it("raw ZPL to a silent printer warns that nothing came back", async () => {
    const zebra = await fake({ state: { silent: ["~HI"] } });
    const printer = await printerFor(zebra);
    const result = await sendRawHandler(
      { printerId: printer.id, text: "~HI" },
      ctx(),
    );
    expect(result.tone).toBe("warn");
  });

  it("deletes the printer", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const note = await deletePrinterHandler({ printerId: printer.id }, ctx());
    expect(note.text).toContain("Deleted Workshop Zebra");
    expect((await loadPrinterPage(t.db)).printer).toBeNull();
  });
});

describe("the roll of a printer", () => {
  it("setRoll saves it, says so, and sends nothing to the printer", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra, { name: "ZD420-203dpi" });
    await setLargeLabels(t.db, true);
    const note = await setRollHandler(
      setRollSchema.parse({ printerId: printer.id, roll: "50x40" }),
      ctx(),
    );
    expect(note).toEqual({
      tone: "ok",
      text: "Saved. ZD420-203dpi has the 50 × 40 mm roll in.",
    });
    expect(await getSetting(t.db, "labelRolls")).toEqual({
      [printer.id]: "50x40",
    });
    expect(zebra.jobs).toHaveLength(0);
    const page = await loadPrinterPage(t.db);
    expect(page.largeLabels).toBe(true);
    expect(page.roll).toBe("50x40");
  });

  it("the page data: setting off means no roll control and the 35 × 15 mm roll", async () => {
    const zebra = await fake();
    await printerFor(zebra);
    const page = await loadPrinterPage(t.db);
    expect(page.largeLabels).toBe(false);
    expect(page.roll).toBe("35x15");
    expect(page.formats).toHaveLength(7);
  });

  it("the page data carries the instant it was read at, with a printer and without", async () => {
    const before = Date.now();
    const without = await loadPrinterPage(t.db);
    expect(Date.parse(without.renderedAt)).toBeGreaterThanOrEqual(before);
    const zebra = await fake();
    await printerFor(zebra);
    const page = await loadPrinterPage(t.db);
    expect(Date.parse(page.renderedAt)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(page.renderedAt)).toBeLessThanOrEqual(Date.now());
    // The status the strip shows was made at that same moment's clock.
    expect(
      Date.parse(page.printer?.state.renderedAt ?? ""),
    ).toBeLessThanOrEqual(Date.parse(page.renderedAt));
  });

  it("the stored formats card lists the three BXW rows only for a 50 × 40 printer with the setting on", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    await setLargeLabels(t.db, true);
    expect((await loadPrinterPage(t.db)).formats).toHaveLength(7);
    await setRollHandler({ printerId: printer.id, roll: "50x40" }, ctx());
    const page = await loadPrinterPage(t.db);
    expect(page.formats.map((format) => format.name).slice(7)).toEqual([
      "BXW1A",
      "BXW1B",
      "BXW1C",
    ]);
    expect(page.formats.every((format) => format.state === "missing")).toBe(
      true,
    );
    // With the setting off it is the seven again.
    await setLargeLabels(t.db, false);
    expect((await loadPrinterPage(t.db)).formats).toHaveLength(7);
  });

  it("choosing the 50 × 40 mm roll with the setting off is refused in words", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    await expect(
      setRollHandler({ printerId: printer.id, roll: "50x40" }, ctx()),
    ).rejects.toThrow(
      "50 × 40 mm labels are turned off. Turn them on in Settings, Labels.",
    );
  });

  it("Install or verify on a fresh 35 × 15 printer still says Installed 7 formats, setting on or off", async () => {
    for (const on of [false, true]) {
      await resetData(t.db);
      await setSetting(t.db, "publicBaseUrl", "https://bindex.example.com");
      if (on) await setLargeLabels(t.db, true);
      const zebra = await fake();
      const printer = await printerFor(zebra);
      const note = await installOrVerifyHandler(
        { printerId: printer.id },
        ctx(),
      );
      expect(note.text).toMatch(
        /^Installed 7 formats \(BXP1A, BXP1B, BXP1C, BXL1A, BXL1B, BXL1C, BXT1A\)/,
      );
      expect(note.text).toContain("All 7 are now on the printer");
    }
  });

  it("Install or verify on a 50 × 40 printer installs ten, and Remove Bindex formats removes them all", async () => {
    await setLargeLabels(t.db, true);
    const zebra = await fake();
    const printer = await printerFor(zebra);
    await setRollHandler({ printerId: printer.id, roll: "50x40" }, ctx());
    const note = await installOrVerifyHandler({ printerId: printer.id }, ctx());
    expect(note.text).toContain("Installed 10 formats");
    expect(note.text).toContain("BXW1A");
    expect(zebra.state.files.size).toBe(10);
    const removed = await removeFormatsHandler(
      { printerId: printer.id },
      ctx(),
    );
    expect(removed.text).toContain("Removed 10 Bindex formats");
    expect(zebra.state.files.size).toBe(0);
  });
});

// --- While sign-in is off ------------------------------------------------------

describe("the changes that need the password while sign-in is off", () => {
  const NO_FIELD = (error: { details?: { issues?: unknown[] } }) =>
    error.details?.issues;
  const GATED = {
    path: "password",
    message: "Enter your password: sign-in is off, so this change needs it.",
  };

  async function turnOff() {
    const user = await makeUser(t.db);
    await writeSignInRow(t.db, networkRow(user.id));
    return user;
  }
  /** A port other than the fake printer's own that is still a valid one (the fake can be given 65535). */
  const otherPort = (port: number) => (port === 65535 ? port - 1 : port + 1);
  const connection = (
    printer: { id: string },
    extra: Record<string, unknown> = {},
  ) =>
    saveConnectionSchema.parse({
      printerId: printer.id,
      name: "Bench",
      host: "127.0.0.1",
      ...extra,
    });

  it("A5: saving a connection whose host and port did not change needs no password, in any state", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const same = connection(printer, { port: zebra.port });
    expect((await saveConnectionHandler(same, ctx())).tone).toBe("ok");
    await turnOff();
    expect((await saveConnectionHandler(same, ctx())).tone).toBe("ok");
  });

  it("A6 needed: a new host is saved without a password", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const note = await saveConnectionHandler(
      connection(printer, { host: "192.0.2.11", port: 9100 }),
      ctx(),
    );
    expect(note.text).toContain("192.0.2.11:9100");
  });

  it("A6 off: a new host or a new port without the password is a field error and nothing is saved", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    await turnOff();
    for (const change of [
      { host: "192.0.2.11", port: zebra.port },
      { host: "127.0.0.1", port: otherPort(zebra.port) },
    ]) {
      const error = await saveConnectionHandler(
        connection(printer, change),
        ctx(),
      ).catch((e) => e);
      expect(NO_FIELD(error)).toEqual([GATED]);
    }
    const [row] = await t.db
      .select()
      .from(printers)
      .where(eq(printers.id, printer.id));
    expect(row?.host).toBe("127.0.0.1");
    expect(row?.port).toBe(zebra.port);
  });

  it("A6 off: a wrong password is refused, the right one saves", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    await turnOff();
    const change = { host: "192.0.2.11", port: 9100 };
    await expect(
      saveConnectionHandler(
        connection(printer, { ...change, password: "wrong password" }),
        ctx(),
      ),
    ).rejects.toMatchObject({ message: "Wrong password." });
    const note = await saveConnectionHandler(
      connection(printer, { ...change, password: TEST_PASSWORD }),
      ctx(),
    );
    expect(note.text).toContain("192.0.2.11:9100");
  });

  it("A6 off: renaming alone (same address and port) needs no password", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    await turnOff();
    const note = await saveConnectionHandler(
      connection(printer, {
        name: "Renamed",
        port: zebra.port,
        host: " 127.0.0.1 ",
      }),
      ctx(),
    );
    expect(note.tone).toBe("ok");
  });

  it("A7 needed: a printer is added without a password", async () => {
    const result = await createPrinterHandler(
      createPrinterSchema.parse({
        name: "Zebra",
        host: "192.0.2.10",
        port: 9100,
      }),
      ctx(),
    );
    expect(result.printerId).toBeTruthy();
  });

  it("A7 off: adding a printer without the password is a field error and adds nothing; with it, it is added", async () => {
    await turnOff();
    const data = createPrinterSchema.parse({
      name: "Zebra",
      host: "192.0.2.10",
      port: 9100,
    });
    const error = await createPrinterHandler(data, ctx()).catch((e) => e);
    expect(NO_FIELD(error)).toEqual([GATED]);
    expect(await t.db.select().from(printers)).toHaveLength(0);
    const result = await createPrinterHandler(
      { ...data, password: TEST_PASSWORD },
      ctx(),
    );
    expect(result.note.text).toContain("192.0.2.10:9100");
    expect(await t.db.select().from(printers)).toHaveLength(1);
  });

  it("A19 needed: raw ZPL is sent without a password", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    const result = await sendRawHandler(
      sendRawSchema.parse({ printerId: printer.id, text: "~HI" }),
      ctx(),
    );
    expect(result.reply).toContain("ZD420");
    expect(zebra.jobs).toHaveLength(1);
  });

  it("A19 off: without the password nothing reaches the printer; with it, the command is sent", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    await turnOff();
    const error = await sendRawHandler(
      sendRawSchema.parse({ printerId: printer.id, text: "~HI" }),
      ctx(),
    ).catch((e) => e);
    expect(NO_FIELD(error)).toEqual([GATED]);
    await expect(
      sendRawHandler(
        sendRawSchema.parse({
          printerId: printer.id,
          text: "~HI",
          password: "wrong password",
        }),
        ctx(),
      ),
    ).rejects.toMatchObject({ message: "Wrong password." });
    expect(zebra.jobs).toHaveLength(0);

    const result = await sendRawHandler(
      sendRawSchema.parse({
        printerId: printer.id,
        text: "~HI",
        password: TEST_PASSWORD,
      }),
      ctx(),
    );
    expect(result.reply).toContain("ZD420");
    expect(zebra.jobs).toHaveLength(1);
  });

  it("D8: the actions that send to the printer already saved (test label, calibrate) and the roll setting need no password while off", async () => {
    const zebra = await fake();
    const printer = await printerFor(zebra);
    await setLargeLabels(t.db, true);
    await turnOff();
    const calibrated = await calibrateHandler({ printerId: printer.id }, ctx());
    expect(calibrated.tone).toBe("ok");
    expect(zebra.jobs.length).toBeGreaterThan(0);
    const roll = await setRollHandler(
      { printerId: printer.id, roll: "50x40" },
      ctx(),
    );
    expect(roll.tone).toBe("ok");
    const media = await saveMediaHandler(
      saveMediaSchema.parse({
        printerId: printer.id,
        dpmm: 8,
        labelWidthMm: 35,
        labelHeightMm: 15,
        mediaTracking: "gap",
        darkness: null,
        speed: null,
      }),
      ctx(),
    );
    expect(media.tone).toBe("ok");
  });
});
