import { beforeEach, describe, expect, it } from "vitest";
import {
  ConflictError,
  RollMismatchError,
  ValidationError,
} from "@/server/errors";
import { getSetting, setSetting } from "@/server/services/settings";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import { makePrinter } from "../../../test/helpers/factories";
import { deletePrinter } from "./printers";
import {
  assertRollsFit,
  choosePrinter,
  choosePrinterForRetry,
  LargeLabelsOffError,
  loadRollState,
  rollOf,
  setLargeLabels,
  setRoll,
} from "./rolls";

const t = setupTestDb();

beforeEach(async () => {
  await resetData(t.db);
});

const at = (minutes: number) => new Date(Date.UTC(2026, 0, 1, 10, minutes));

/** Two printers: "Alpha" (the default, older) and "Beta". */
async function twoPrinters() {
  const alpha = await makePrinter(t.db, { name: "Alpha", createdAt: at(0) });
  const beta = await makePrinter(t.db, { name: "Beta", createdAt: at(5) });
  return { alpha, beta };
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected a rejection");
}

describe("the roll of a printer", () => {
  it("a printer missing from labelRolls holds 35 × 15", async () => {
    const printer = await makePrinter(t.db);
    await setLargeLabels(t.db, true);
    expect(rollOf(await loadRollState(t.db), printer)).toBe("35x15");
  });

  it("with the setting off every printer holds 35 × 15, whatever was stored", async () => {
    const printer = await makePrinter(t.db);
    await setSetting(t.db, "labelRolls", { [printer.id]: "50x40" });
    expect(rollOf(await loadRollState(t.db), printer)).toBe("35x15");
    await setLargeLabels(t.db, true);
    // The store was kept while it was off (nothing cleared it): it counts again now.
    expect(rollOf(await loadRollState(t.db), printer)).toBe("50x40");
  });

  it("ids of printers that no longer exist are ignored on read", async () => {
    await setLargeLabels(t.db, true);
    const printer = await makePrinter(t.db);
    await setSetting(t.db, "labelRolls", {
      "0d0a6f0c-1b1d-4f0e-8d6e-2a5c3b9f7e10": "50x40",
    });
    expect(rollOf(await loadRollState(t.db), printer)).toBe("35x15");
  });
});

describe("choosePrinter", () => {
  it("setting off, 35 × 15: today's rule, nothing checked", async () => {
    const { alpha, beta } = await twoPrinters();
    expect((await choosePrinter(t.db, { size: "35x15" })).id).toBe(alpha.id);
    expect(
      (await choosePrinter(t.db, { size: "35x15", printerId: beta.id })).id,
    ).toBe(beta.id);
  });

  it("setting off, no printer: the usual message", async () => {
    const error = await rejection(choosePrinter(t.db, { size: "35x15" }));
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as Error).message).toBe(
      "No printer is set up. Add one in Settings first.",
    );
  });

  it("50 × 40 with the setting off is refused in words", async () => {
    await makePrinter(t.db);
    const error = await rejection(choosePrinter(t.db, { size: "50x40" }));
    expect(error).toBeInstanceOf(LargeLabelsOffError);
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as Error).message).toBe(
      "50 × 40 mm labels are turned off. Turn them on in Settings, Labels.",
    );
  });

  it("goes to the printer whose roll is the size, the default first, then the oldest", async () => {
    const { alpha, beta } = await twoPrinters();
    const gamma = await makePrinter(t.db, { name: "Gamma", createdAt: at(9) });
    await setLargeLabels(t.db, true);
    // Both Beta and Gamma hold 50 × 40: Beta is older.
    await setRoll(t.db, beta.id, "50x40");
    await setRoll(t.db, gamma.id, "50x40");
    expect((await choosePrinter(t.db, { size: "35x15" })).id).toBe(alpha.id);
    expect((await choosePrinter(t.db, { size: "50x40" })).id).toBe(beta.id);
    // The default holds the roll too: it comes first.
    await setRoll(t.db, alpha.id, "50x40");
    expect((await choosePrinter(t.db, { size: "50x40" })).id).toBe(alpha.id);
  });

  it("a named printer is the only candidate", async () => {
    const { alpha, beta } = await twoPrinters();
    await setLargeLabels(t.db, true);
    await setRoll(t.db, beta.id, "50x40");
    const error = await rejection(
      choosePrinter(t.db, { size: "50x40", printerId: alpha.id }),
    );
    expect(error).toBeInstanceOf(RollMismatchError);
    expect((error as Error).message).toBe(
      "Alpha has the 35 × 15 mm roll in, not the 50 × 40 mm roll.",
    );
    expect(
      (await choosePrinter(t.db, { size: "50x40", printerId: beta.id })).id,
    ).toBe(beta.id);
  });

  it("the refusal for one printer names it and its roll; for several it says none has the roll", async () => {
    const alpha = await makePrinter(t.db, { name: "ZD420-203dpi" });
    await setLargeLabels(t.db, true);
    const one = await rejection(choosePrinter(t.db, { size: "50x40" }));
    expect(one).toBeInstanceOf(RollMismatchError);
    expect(one).toBeInstanceOf(ConflictError);
    expect((one as RollMismatchError).status).toBe(409);
    expect((one as Error).message).toBe(
      "ZD420-203dpi has the 35 × 15 mm roll in, not the 50 × 40 mm roll.",
    );
    expect((one as RollMismatchError).details).toEqual({
      reason: "roll",
      size: "50x40",
      printerId: alpha.id,
      printerName: "ZD420-203dpi",
      roll: "35x15",
    });

    const second = await makePrinter(t.db, {
      name: "Other",
      createdAt: at(30),
    });
    const several = await rejection(choosePrinter(t.db, { size: "50x40" }));
    expect((several as Error).message).toBe(
      "No printer has the 50 × 40 mm roll in.",
    );
    expect((several as RollMismatchError).details).toEqual({
      reason: "roll",
      size: "50x40",
    });
    // The mirror: both hold 50 × 40, a small label has nowhere to go.
    await setRoll(t.db, alpha.id, "50x40");
    await setRoll(t.db, second.id, "50x40");
    const mirror = await rejection(choosePrinter(t.db, { size: "35x15" }));
    expect((mirror as Error).message).toBe(
      "No printer has the 35 × 15 mm roll in.",
    );
  });

  it("with the setting on and no printer: the usual message", async () => {
    await setLargeLabels(t.db, true);
    const error = await rejection(choosePrinter(t.db, { size: "35x15" }));
    expect((error as Error).message).toBe(
      "No printer is set up. Add one in Settings first.",
    );
  });
});

describe("choosePrinterForRetry", () => {
  it("setting off: a 35 × 15 job goes to its own printer as before; a 50 × 40 job is refused in words", async () => {
    const { beta } = await twoPrinters();
    const own = await choosePrinterForRetry(t.db, {
      size: "35x15",
      jobPrinterId: beta.id,
    });
    expect(own.id).toBe(beta.id);
    const error = await rejection(
      choosePrinterForRetry(t.db, { size: "50x40", jobPrinterId: beta.id }),
    );
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as Error).message).toBe(
      "Not sent: 50 × 40 mm labels are turned off. Turn them on in Settings, Labels, or cancel this label.",
    );
  });

  it("prefers the job's own printer, then re-routes, then refuses", async () => {
    const { alpha, beta } = await twoPrinters();
    await setLargeLabels(t.db, true);
    await setRoll(t.db, alpha.id, "50x40");
    await setRoll(t.db, beta.id, "50x40");
    // Own printer fits: it is used though the default is older.
    expect(
      (
        await choosePrinterForRetry(t.db, {
          size: "50x40",
          jobPrinterId: beta.id,
        })
      ).id,
    ).toBe(beta.id);
    // Own printer does not fit: the first that does.
    await setRoll(t.db, beta.id, "35x15");
    expect(
      (
        await choosePrinterForRetry(t.db, {
          size: "50x40",
          jobPrinterId: beta.id,
        })
      ).id,
    ).toBe(alpha.id);
    // Named printer: only that one is considered.
    const named = await rejection(
      choosePrinterForRetry(t.db, {
        size: "50x40",
        printerId: beta.id,
        jobPrinterId: alpha.id,
      }),
    );
    expect(named).toBeInstanceOf(RollMismatchError);
    // None fits.
    await setRoll(t.db, alpha.id, "35x15");
    expect(
      await rejection(
        choosePrinterForRetry(t.db, { size: "50x40", jobPrinterId: beta.id }),
      ),
    ).toBeInstanceOf(RollMismatchError);
  });

  it("a job whose printer was deleted goes to whichever printer fits", async () => {
    const { alpha } = await twoPrinters();
    await setLargeLabels(t.db, true);
    await setRoll(t.db, alpha.id, "50x40");
    const printer = await choosePrinterForRetry(t.db, {
      size: "50x40",
      jobPrinterId: null,
    });
    expect(printer.id).toBe(alpha.id);
  });
});

describe("assertRollsFit", () => {
  it("passes a size that fits and refuses one that does not, before anything else", async () => {
    const printer = await makePrinter(t.db, { name: "ZD420-203dpi" });
    await assertRollsFit(t.db, printer, ["35x15"]);
    expect(
      await rejection(assertRollsFit(t.db, printer, ["50x40"])),
    ).toBeInstanceOf(LargeLabelsOffError);
    await setLargeLabels(t.db, true);
    expect(
      await rejection(assertRollsFit(t.db, printer, ["35x15", "50x40"])),
    ).toBeInstanceOf(RollMismatchError);
    await setRoll(t.db, printer.id, "50x40");
    await assertRollsFit(t.db, printer, ["50x40"]);
    expect(
      await rejection(assertRollsFit(t.db, printer, ["35x15"])),
    ).toBeInstanceOf(RollMismatchError);
  });
});

describe("setRoll and the setting", () => {
  it("setRoll drops deleted printers' ids", async () => {
    const { alpha, beta } = await twoPrinters();
    await setLargeLabels(t.db, true);
    await setRoll(t.db, alpha.id, "50x40");
    await setRoll(t.db, beta.id, "50x40");
    expect(
      Object.keys((await getSetting(t.db, "labelRolls")) ?? {}),
    ).toHaveLength(2);
    await deletePrinter(t.db, alpha.id);
    // The id of the deleted printer is dropped on the next write.
    const gamma = await makePrinter(t.db, { name: "Gamma", createdAt: at(8) });
    await setRoll(t.db, gamma.id, "50x40");
    expect(await getSetting(t.db, "labelRolls")).toEqual({
      [beta.id]: "50x40",
      [gamma.id]: "50x40",
    });
  });

  it("setting a printer back to 35 × 15 removes its entry", async () => {
    const printer = await makePrinter(t.db);
    await setLargeLabels(t.db, true);
    await setRoll(t.db, printer.id, "50x40");
    await setRoll(t.db, printer.id, "35x15");
    expect(await getSetting(t.db, "labelRolls")).toEqual({});
  });

  it("choosing 50 × 40 while the setting is off is refused, and nothing is stored", async () => {
    const printer = await makePrinter(t.db);
    expect(await rejection(setRoll(t.db, printer.id, "50x40"))).toBeInstanceOf(
      LargeLabelsOffError,
    );
    expect(await getSetting(t.db, "labelRolls")).toBeUndefined();
  });

  it("an unknown printer is not found", async () => {
    await setLargeLabels(t.db, true);
    await expect(
      setRoll(t.db, "0d0a6f0c-1b1d-4f0e-8d6e-2a5c3b9f7e10", "50x40"),
    ).rejects.toThrow("Printer not found");
  });

  it("turning the setting off clears labelRolls", async () => {
    const printer = await makePrinter(t.db);
    await setLargeLabels(t.db, true);
    await setRoll(t.db, printer.id, "50x40");
    await setLargeLabels(t.db, false);
    expect(await getSetting(t.db, "largeLabels")).toBe(false);
    expect(await getSetting(t.db, "labelRolls")).toBeUndefined();
    // Turned on again, every printer starts from the 35 × 15 mm roll.
    await setLargeLabels(t.db, true);
    expect(rollOf(await loadRollState(t.db), printer)).toBe("35x15");
  });
});
