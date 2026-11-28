import { describe, expect, it } from "vitest";
import { type Note, noteFrom } from "./note";
import { LatestSave } from "./pending-save";
import { NOT_SAVED_NOT_PRINTED, savedBeforePrint } from "./saved-before-print";
import { saveWhenHidden, unsaved } from "./use-latest-save";

/**
 * The bag quantity as LabelControls wires it (the repository has no DOM to
 * mount the component in): a LatestSave of notes whose failure is a "fail"
 * note, and the print buttons going through savedBeforePrint.
 */
function bag(database: { up: boolean; qty: number | null }) {
  const saver = new LatestSave<number | null, Note>(
    async (qty) => {
      if (!database.up)
        return unsaved("The quantity", {
          tone: "fail",
          text: "Something went wrong.",
        });
      database.qty = qty;
      return { tone: "ok", text: `Saved. The label shows ${qty} pcs.` };
    },
    { isFailure: (note) => note.tone === "fail" },
  );
  /** What Print label does: save first, print only when that worked. */
  const printed: Array<number | null> = [];
  async function print() {
    const refused = await savedBeforePrint(saver);
    if (refused) return refused;
    printed.push(database.qty);
    return null;
  }
  return { saver, print, printed };
}

describe("printing after a bag quantity whose save failed", () => {
  it("says the quantity was not saved, not only that something went wrong", () => {
    const note = unsaved("The quantity", {
      tone: "fail",
      text: "Something went wrong.",
    });
    expect(note.text).toBe("The quantity was not saved. Something went wrong.");
    expect(
      unsaved("The quantity", {
        tone: "fail",
        text: "Not saved. Pieces must be at least 1.",
      }).text,
    ).toBe("The quantity was not saved. Pieces must be at least 1.");
    expect(
      unsaved(
        "The quantity",
        noteFrom({ ok: false, error: { message: "Something went wrong." } }),
      ).tone,
    ).toBe("fail");
  });

  it("saved 10, database down while 33 is typed, database back: Print label saves 33 first and prints 33", async () => {
    const database = { up: true, qty: 10 as number | null };
    const { saver, print, printed } = bag(database);
    database.up = false;
    saver.submit(33);
    await saver.flush(); // the failed save has answered
    expect(database.qty).toBe(10);
    expect(saver.unsaved).toBe(true);

    database.up = true;
    expect(await print()).toBeNull();
    expect(database.qty).toBe(33);
    expect(printed).toEqual([33]); // never "10 PCS" under a field that shows 33
  });

  it("does not print when the save fails again, and says so", async () => {
    const database = { up: false, qty: 10 as number | null };
    const { saver, print, printed } = bag(database);
    saver.submit(33);
    await saver.flush();
    const refused = await print();
    expect(refused).toEqual(NOT_SAVED_NOT_PRINTED);
    expect(refused?.text).toContain("was not saved");
    expect(refused?.text).toContain("nothing was printed");
    expect(printed).toEqual([]);
    // And the next print, with the database back, goes through.
    database.up = true;
    expect(await print()).toBeNull();
    expect(printed).toEqual([33]);
  });

  it("prints at once when nothing is waiting", async () => {
    const database = { up: true, qty: 10 as number | null };
    const { print, printed } = bag(database);
    expect(await print()).toBeNull();
    expect(printed).toEqual([10]);
  });
});

describe("saveWhenHidden", () => {
  function page() {
    const doc = Object.assign(new EventTarget(), {
      visibilityState: "visible",
    });
    const win = new EventTarget();
    return { doc, win };
  }
  const saver = () => {
    const calls: string[] = [];
    return { calls, flush: async () => void calls.push("flush") };
  };

  it("saves at once on pagehide (a reload, a closed tab)", () => {
    const { doc, win } = page();
    const s = saver();
    saveWhenHidden(s, doc, win);
    win.dispatchEvent(new Event("pagehide"));
    expect(s.calls).toEqual(["flush"]);
  });

  it("saves when the page becomes hidden, and not when it becomes visible", () => {
    const { doc, win } = page();
    const s = saver();
    saveWhenHidden(s, doc, win);
    doc.visibilityState = "hidden";
    doc.dispatchEvent(new Event("visibilitychange"));
    doc.visibilityState = "visible";
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(s.calls).toEqual(["flush"]);
  });

  it("stops listening when told to", () => {
    const { doc, win } = page();
    const s = saver();
    saveWhenHidden(s, doc, win)();
    win.dispatchEvent(new Event("pagehide"));
    expect(s.calls).toEqual([]);
  });

  it("a quantity typed a moment before the page goes is saved (the quiet moment is cut short)", async () => {
    const { doc, win } = page();
    const saved: number[] = [];
    const real = new LatestSave<number, string>(async (v) => {
      saved.push(v);
      return "ok";
    });
    saveWhenHidden(real, doc, win);
    real.type(20, 700);
    win.dispatchEvent(new Event("pagehide"));
    await real.flush();
    expect(saved).toEqual([20]);
  });
});
