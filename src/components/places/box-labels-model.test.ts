import { describe, expect, it } from "vitest";
import type { LabelState } from "@/lib/bags";
import {
  BOX_ID,
  bagRows,
  boxRow,
  GO_LARGE,
  GO_SMALL,
  LARGE_WAITS_ONE,
  LARGE_WAITS_SEVERAL,
  plan,
  SMALL_WAITS_ONE,
  SMALL_WAITS_SEVERAL,
} from "./box-labels-fixtures";
import {
  describeRow,
  EMPTY_MEMORY,
  footerFor,
  hasCheckbox,
  mayClose,
  printSmallInstead,
  reconcile,
  savedRollWords,
  sections,
  sheetRows,
  tick,
  untick,
} from "./box-labels-model";

const none: LabelState = { state: "none", on: null };
const sent: LabelState = { state: "sent", on: "30 Nov 2026" };
const browser: LabelState = { state: "browser", on: "30 Nov 2026" };
const failed: LabelState = { state: "failed", on: null };
const pending: LabelState = { state: "pending", on: null };

/** The sheet as it opens: the memory made from the plan alone. */
const opened = (p = plan()) => ({ plan: p, memory: reconcile(null, p) });

describe("ticks and checkboxes", () => {
  it("only a row with no label yet is ticked when the sheet opens", () => {
    const p = plan({
      rows: [
        boxRow(false, sent),
        ...bagRows([
          { state: "none", on: null },
          sent,
          browser,
          { state: "none", on: null },
        ]),
      ],
    });
    const rows = sheetRows(p, reconcile(null, p));
    expect(rows.map((row) => [row.name, row.ticked])).toEqual([
      ["Box 07", false],
      ["Bag 1", true],
      ["Bag 2", false],
      ["Bag 3", false],
      ["Bag 4", true],
    ]);
    // A label that was sent has a checkbox, so it can be printed again.
    expect(rows.every((row) => row.checkbox)).toBe(true);
  });

  it("a label that waits in Labels has no checkbox and is never ticked", () => {
    const p = plan({ rows: [boxRow(false), ...bagRows([failed, pending])] });
    const rows = sheetRows(p, reconcile(null, p));
    expect(rows.map((row) => [row.name, row.checkbox, row.ticked])).toEqual([
      ["Box 07", true, true],
      ["Bag 1", false, false],
      ["Bag 2", false, false],
      ["Bag 3", true, true],
      ["Bag 4", true, true],
    ]);
    expect(rows[1]?.stateWord).toBe("Not sent: waiting in Labels");
    expect(rows[2]?.stateWord).toBe("Not confirmed: waiting in Labels");
    const first = p.rows[1];
    expect(first && hasCheckbox(p, first)).toBe(false);
    // Ticking it by hand does not give it a tick.
    const forced = tick(reconcile(null, p), p.rows[1]?.locationId ?? "", true);
    expect(sheetRows(p, forced)[1]?.ticked).toBe(false);
  });

  it("with no printer no row has a checkbox", () => {
    const p = plan({
      printer: false,
      groups: [{ size: "35x15", printer: null, held: null }],
    });
    const rows = sheetRows(p, reconcile(null, p));
    expect(rows.every((row) => !row.checkbox && !row.ticked)).toBe(true);
  });

  it("a row's words: the lines it will print, empty ones left out, and its checkbox description", () => {
    const { plan: p, memory } = opened();
    const rows = sheetRows(p, memory);
    expect(rows[0]?.text).toBe("BOX 07 · CABLES AND CARDS");
    expect(rows[1]?.text).toBe("BAG 1 · USB CABLES");
    expect(rows[4]?.text).toBe("BAG 4 · WALL RACK / BOX 07 · BAG");
    expect(rows[1] && describeRow(rows[1])).toBe(
      "Prints BAG 1, USB CABLES. No label yet.",
    );
    const large = plan({ largeOn: true, groups: [GO_SMALL, GO_LARGE] });
    expect(sheetRows(large, reconcile(null, large))[0]?.text).toBe(
      "BOX 07 · CABLES AND CARDS · GARAGE / · WALL RACK · STORAGE BOX · 4F7HQX",
    );
  });
});

describe("the reload rule", () => {
  it("a row whose state did not change keeps the owner's tick, one that changed takes its default", () => {
    const first = plan();
    // The owner unticked Bag 1 (its default is ticked); Bag 2 stays ticked.
    const memory = tick(
      reconcile(null, first),
      first.rows[1]?.locationId ?? "",
      false,
    );
    // Bag 2 was printed meanwhile, on another device; nothing else changed.
    const second = plan({
      rows: [boxRow(false), ...bagRows([none, sent, none, none])],
    });
    const rows = sheetRows(second, reconcile(memory, second));
    expect(rows.map((row) => [row.name, row.ticked])).toEqual([
      ["Box 07", true],
      // Kept: unticked by the owner although its default is ticked.
      ["Bag 1", false],
      // Changed to Sent: the default, unticked, although the owner had it ticked.
      ["Bag 2", false],
      ["Bag 3", true],
      ["Bag 4", true],
    ]);
    // And the other way: a label that was sent and is now "No label yet" is ticked again.
    const third = plan({
      rows: [boxRow(false), ...bagRows([none, none, none, none])],
    });
    expect(
      sheetRows(third, reconcile(reconcile(memory, second), third))[2]?.ticked,
    ).toBe(true);
  });

  it("a label that came to wait in Labels loses its tick and its checkbox", () => {
    const first = plan();
    const memory = reconcile(null, first);
    const second = plan({ rows: [boxRow(false), ...bagRows([failed])] });
    const rows = sheetRows(second, reconcile(memory, second));
    expect(rows[1]).toMatchObject({ checkbox: false, ticked: false });
    expect(rows[2]).toMatchObject({ checkbox: true, ticked: true });
  });

  it("an unchanged box keeps the size 'instead' gave it, a changed box does not", () => {
    const first = plan({ largeOn: true, groups: [GO_SMALL, LARGE_WAITS_ONE] });
    const memory = printSmallInstead(reconcile(null, first), first);
    const same = reconcile(memory, first);
    expect(sheetRows(first, same)[0]?.size).toBe("35x15");
    const printed = plan({
      largeOn: true,
      rows: [boxRow(true, sent), ...bagRows()],
      groups: [GO_SMALL, LARGE_WAITS_ONE],
    });
    expect(sheetRows(printed, reconcile(memory, printed))[0]?.size).toBe(
      "50x40",
    );
  });
});

describe("the sections", () => {
  it("S1: one 35 × 15 mm section of five labels with the line and the link for the switch", () => {
    const { plan: p, memory } = opened();
    const [only, ...rest] = sections(p, memory);
    expect(rest).toEqual([]);
    expect(only?.heading).toBe("35 × 15 mm · 5 labels");
    expect(only?.largeOffLine).toBe(
      "50 × 40 mm labels are turned off in Settings, Labels, so Box 07's label is 35 × 15 mm too.",
    );
    expect(only?.held).toBeNull();
    expect(only?.instead).toBe(false);
  });

  it("S2: 35 × 15 mm first, then the box's 50 × 40 mm section with its note, its roll data and 'instead'", () => {
    const p = plan({ largeOn: true, groups: [GO_SMALL, LARGE_WAITS_ONE] });
    const memory = reconcile(null, p);
    const [small, large] = sections(p, memory);
    expect(small?.heading).toBe("35 × 15 mm · 4 labels");
    expect(small?.largeOffLine).toBeNull();
    expect(small?.held).toBeNull();
    expect(large?.heading).toBe("50 × 40 mm · 1 label");
    expect(large?.held).toEqual({
      tone: "warn",
      text: "This label waits: Workshop Zebra has the 35 × 15 mm roll in.",
      roll: {
        printerId: "p-workshop",
        printerName: "Workshop Zebra",
        load: "50x40",
      },
    });
    expect(large?.instead).toBe(true);
  });

  it("S3: the small section waits, with 'These 4 labels wait' and no 'instead' for it", () => {
    const p = plan({ largeOn: true, groups: [SMALL_WAITS_ONE, GO_LARGE] });
    const [small, large] = sections(p, reconcile(null, p));
    expect(small?.held?.text).toBe(
      "These 4 labels wait: Workshop Zebra has the 50 × 40 mm roll in.",
    );
    expect(small?.held?.roll).toEqual({
      printerId: "p-workshop",
      printerName: "Workshop Zebra",
      load: "35x15",
    });
    expect(small?.instead).toBe(false);
    expect(large?.held).toBeNull();
  });

  it("the several-printers forms, for both sizes, carry the link and no steps", () => {
    const p = plan({ largeOn: true, groups: [GO_SMALL, LARGE_WAITS_SEVERAL] });
    const [, large] = sections(p, reconcile(null, p));
    expect(large?.held).toEqual({
      tone: "warn",
      text: "This label waits: no printer has the 50 × 40 mm roll in.",
      link: { href: "/settings/printer", label: "Printer settings" },
      roll: { load: "50x40", several: true },
    });
    const q = plan({ largeOn: true, groups: [SMALL_WAITS_SEVERAL, GO_LARGE] });
    const [small] = sections(q, reconcile(null, q));
    expect(small?.held?.text).toBe(
      "These 4 labels wait: no printer has the 35 × 15 mm roll in.",
    );
    expect(small?.held?.roll).toEqual({ load: "35x15", several: true });
  });

  it("'This label' or 'These N labels' counts the ticked rows, and no row ticked means no note", () => {
    const p = plan({ largeOn: true, groups: [SMALL_WAITS_ONE, GO_LARGE] });
    let memory = reconcile(null, p);
    memory = tick(memory, p.rows[1]?.locationId ?? "", false);
    memory = tick(memory, p.rows[2]?.locationId ?? "", false);
    expect(sections(p, memory)[0]?.held?.text).toMatch(
      /^These 2 labels wait: /,
    );
    memory = tick(memory, p.rows[3]?.locationId ?? "", false);
    expect(sections(p, memory)[0]?.held?.text).toMatch(/^This label waits: /);
    memory = tick(memory, p.rows[4]?.locationId ?? "", false);
    expect(sections(p, memory)[0]?.held).toBeNull();
  });

  it("'Print it at 35 × 15 mm instead' moves the box into the small section with its small text, and the large section and its note go", () => {
    const p = plan({ largeOn: true, groups: [GO_SMALL, LARGE_WAITS_ONE] });
    const memory = printSmallInstead(reconcile(null, p), p);
    const all = sections(p, memory);
    expect(all).toHaveLength(1);
    expect(all[0]?.heading).toBe("35 × 15 mm · 5 labels");
    expect(all[0]?.rows[0]).toMatchObject({
      name: "Box 07",
      text: "BOX 07 · CABLES AND CARDS",
      size: "35x15",
    });
    expect(all[0]?.held).toBeNull();
    expect(footerFor(p, memory).button?.label).toBe("Print 5 labels");
  });

  it("with only the box and large labels on, 'instead' still has the small group to go to", () => {
    const p = plan({
      largeOn: true,
      rows: [boxRow(true)],
      groups: [GO_SMALL, LARGE_WAITS_ONE],
    });
    const memory = printSmallInstead(reconcile(null, p), p);
    expect(sections(p, memory).map((section) => section.size)).toEqual([
      "35x15",
    ]);
    expect(footerFor(p, memory)).toMatchObject({ now: 1, waiting: 0 });
  });
});

describe("the footer, 11.2", () => {
  it("N > 0 and W = 0: Print N labels, primary; Print 1 label for one", () => {
    const { plan: p, memory } = opened();
    expect(footerFor(p, memory).button).toEqual({
      label: "Print 5 labels",
      variant: "primary",
      disabled: false,
    });
    let m = memory;
    for (const row of p.rows.slice(1)) m = tick(m, row.locationId, false);
    expect(footerFor(p, m).button?.label).toBe("Print 1 label");
  });

  it("S2: N > 0 and W > 0: the size that can go now, primary, and a press sends only those", () => {
    const p = plan({ largeOn: true, groups: [GO_SMALL, LARGE_WAITS_ONE] });
    const footer = footerFor(p, reconcile(null, p));
    expect(footer.button).toEqual({
      label: "Print 4 labels of 35 × 15 mm",
      variant: "primary",
      disabled: false,
    });
    expect(footer).toMatchObject({ now: 4, waiting: 1 });
    expect(footer.targets).toEqual(
      p.rows
        .slice(1)
        .map((row) => ({ locationId: row.locationId, size: "35x15" })),
    );
  });

  it("S3: the same the other way round", () => {
    const p = plan({ largeOn: true, groups: [SMALL_WAITS_ONE, GO_LARGE] });
    const footer = footerFor(p, reconcile(null, p));
    expect(footer.button?.label).toBe("Print 1 label of 50 × 40 mm");
    expect(footer.button?.variant).toBe("primary");
    expect(footer.targets).toEqual([{ locationId: BOX_ID, size: "50x40" }]);
  });

  it("N = 0 and W > 0: secondary, naming the waiting size; a press sends the waiting ones so the server can say why not", () => {
    const p = plan({
      largeOn: true,
      rows: [boxRow(true), ...bagRows([sent, sent, sent, sent])],
      groups: [GO_SMALL, LARGE_WAITS_ONE],
    });
    const footer = footerFor(p, reconcile(null, p));
    expect(footer.button).toEqual({
      label: "Print 1 label of 50 × 40 mm",
      variant: "secondary",
      disabled: false,
    });
    expect(footer).toMatchObject({ now: 0, waiting: 1 });
    expect(footer.targets).toEqual([{ locationId: BOX_ID, size: "50x40" }]);
  });

  it("rows with no checkbox are in neither N nor W", () => {
    const p = plan({
      rows: [boxRow(false, sent), ...bagRows([failed, pending, sent, sent])],
    });
    const footer = footerFor(p, reconcile(null, p));
    expect(footer).toMatchObject({ now: 0, waiting: 0 });
    expect(footer.button).toEqual({
      label: "Print labels",
      variant: "primary",
      disabled: true,
    });
    expect(footer.targets).toEqual([]);
  });

  it("nothing ticked is a disabled Print labels, busy is Sending…, and no printer or no address has no button", () => {
    const { plan: p, memory } = opened();
    let m = memory;
    for (const row of p.rows) m = tick(m, row.locationId, false);
    expect(footerFor(p, m).button).toEqual({
      label: "Print labels",
      variant: "primary",
      disabled: true,
    });
    expect(footerFor(p, memory, true).button).toEqual({
      label: "Sending…",
      variant: "primary",
      disabled: true,
    });
    expect(footerFor(plan({ printer: false }), memory).button).toBeNull();
    expect(
      footerFor(plan({ address: false, rows: [], groups: [] }), EMPTY_MEMORY)
        .button,
    ).toBeNull();
  });
});

describe("when the sheet may close", () => {
  it("only when every group was sent and nothing ticked is left after the reload", () => {
    const p = plan({ largeOn: true, groups: [GO_SMALL, LARGE_WAITS_ONE] });
    // S2 step 3: the four bags were sent, the box is still ticked.
    const afterFour = plan({
      largeOn: true,
      rows: [boxRow(true), ...bagRows([sent, sent, sent, sent])],
      groups: [GO_SMALL, LARGE_WAITS_ONE],
    });
    const memory = reconcile(reconcile(null, p), afterFour);
    expect(mayClose(true, afterFour, memory)).toBe(false);
    // S2 step 5: the box was sent too.
    const done = plan({
      largeOn: true,
      rows: [boxRow(true, sent), ...bagRows([sent, sent, sent, sent])],
      groups: [GO_SMALL, GO_LARGE],
    });
    expect(mayClose(true, done, reconcile(memory, done))).toBe(true);
    expect(mayClose(false, done, reconcile(memory, done))).toBe(false);
  });
});

describe("a label printed again", () => {
  it("reads the same after the press, so reconcile keeps its tick and untick clears it (the sheet then closes)", () => {
    // The owner ticks the box and Bag 2, which both read "Sent 30 Nov 2026", and prints them again today.
    const again = plan({
      rows: [boxRow(false, sent), ...bagRows([sent, sent, sent, sent])],
    });
    let memory = reconcile(null, again);
    memory = tick(
      tick(memory, BOX_ID, true),
      bagRows([sent])[0]?.locationId ?? "",
      true,
    );
    // The plan after the press is the same plan: the newest job is dated the same day.
    const after = reconcile(memory, again);
    expect(sheetRows(again, after).filter((row) => row.ticked)).toHaveLength(2);
    expect(mayClose(true, again, after)).toBe(false);
    const cleared = untick(after, [
      BOX_ID,
      bagRows([sent])[0]?.locationId ?? "",
    ]);
    expect(sheetRows(again, cleared).filter((row) => row.ticked)).toHaveLength(
      0,
    );
    expect(mayClose(true, again, cleared)).toBe(true);
    // Nothing printed: the memory is returned as it was.
    expect(untick(after, [])).toBe(after);
  });
});

describe("the roll saved words", () => {
  it("keeps 'Saved: Workshop Zebra has the 50 × 40 mm roll in.' and drops the step for a button this sheet does not have", () => {
    expect(
      savedRollWords(
        "Saved: Workshop Zebra has the 50 × 40 mm roll in. Press Print 50 × 40 mm.",
      ),
    ).toBe("Saved: Workshop Zebra has the 50 × 40 mm roll in.");
    expect(savedRollWords("Something else")).toBe("Something else");
  });
});
