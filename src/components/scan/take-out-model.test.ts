import { describe, expect, it } from "vitest";
import {
  archivedItemView,
  archivedPlaceView,
  b2EmptiedView,
  fromA1,
  fromB2,
  fromBag2,
  noneView,
  noPlaceView,
  oneView,
  takeItem,
  takeView,
  threeView,
  toolView,
  twoView,
} from "./take-out-fixtures";
import {
  ALREADY_BACK,
  afterAnswer,
  amountError,
  blockedReason,
  canSend,
  chipsShown,
  doneText,
  isAlreadyUndone,
  LOCKED_TAKE_LINE,
  locked,
  openTake,
  scanWhileTakeOpen,
  statusLine,
  stepperKey,
  stepperShown,
  stepTake,
  type TakeEvent,
  type TakeState,
  takeButton,
  takeChips,
  takeFailureText,
  takeKeyOf,
  takeNotice,
  there,
  undoAnswerShown,
  undoFailureText,
  undoneText,
  undoToast,
} from "./take-out-model";

const run = (state: TakeState, ...events: TakeEvent[]) =>
  events.reduce(stepTake, state);

const B2 = fromB2().locationId;
const BAG2 = fromBag2().locationId;
const A1 = fromA1().locationId;
const NAME = "Heat-set insert M3×5×4";

const v132 = oneView;
const s = openTake(v132);
const two = openTake(twoView);
const LOST =
  "Could not reach Bindex. It may or may not have been taken. Press Take out again: within two minutes it is not taken twice.";
const place = (locationId: string): TakeEvent => ({
  type: "place",
  locationId,
});
const amount = (value: number): TakeEvent => ({ type: "amount", value });
const over = (value: boolean): TakeEvent => ({ type: "over", value });
const press: TakeEvent = { type: "press" };
const view = (v: TakeState["view"]): TakeEvent => ({ type: "view", view: v });
const notice = (text: string): TakeEvent => ({ type: "notice", text });

describe("the sheet's transitions", () => {
  it("open: editing, amount 1, no status, no notice", () => {
    expect(s.phase).toBe("editing");
    expect(s.amount).toBe(1);
    expect(s.status.kind).toBe("none");
    expect(s.notice).toBeNull();
    expect(s.over).toBe(false);
    expect(s.unknown).toBe(false);
  });

  it("open blocked: the reason as ink, of block", () => {
    const blocked = openTake(noneView);
    expect(blocked.status.kind).toBe("status");
    expect(blocked.status.of).toBe("block");
  });

  it("amount clamps to 1..there", () => {
    expect(run(s, amount(999)).amount).toBe(132);
    expect(run(s, amount(0)).amount).toBe(1);
  });

  it("over sets over", () => {
    expect(run(s, over(true)).over).toBe(true);
  });

  it("place: another place that holds some becomes from", () => {
    expect(run(two, place(BAG2)).view.from?.locationId).toBe(BAG2);
  });

  it("place: amount clamped to the new place's count", () => {
    expect(run(two, amount(100), place(BAG2)).amount).toBe(40);
  });

  it("place: over cleared", () => {
    expect(run(two, over(true), place(BAG2)).over).toBe(false);
  });

  it("place: unknown id or the same place -> unchanged", () => {
    expect(run(two, place("nowhere"))).toBe(two);
    expect(run(two, place(B2))).toBe(two);
  });

  it("place: an answer's alert is cleared by a change of place", () => {
    const r = run(
      two,
      press,
      { type: "refused", message: "Only 2 in Office / Shelf A / Box 01 / B2" },
      place(BAG2),
    );
    expect(r.status.kind).toBe("none");
  });

  it("place: a notice is kept by a change of place", () => {
    const r = run(two, notice("5012345678900"), place(BAG2));
    expect(r.notice).toBe(takeNotice("5012345678900"));
  });

  it("press blocked -> alert of block, no taking, notice cleared", () => {
    const t = run(openTake(noneView), notice("X"), press);
    expect(t.phase).toBe("editing");
    expect(t.status.kind).toBe("alert");
    expect(t.status.of).toBe("block");
    expect(t.notice).toBeNull();
  });

  it("press over -> unchanged (inert)", () => {
    const a = run(s, over(true));
    expect(run(a, press)).toBe(a);
  });

  const taking = run(s, amount(3), press);

  it("press sendable -> taking", () => {
    expect(taking.phase).toBe("taking");
  });

  it("taking: amount, over and place unchanged (locked)", () => {
    expect(run(taking, amount(7)).amount).toBe(3);
    expect(run(taking, over(true)).over).toBe(false);
    expect(run(two, press, place(BAG2)).view.from?.locationId).toBe(B2);
  });

  it("taking: press unchanged (one request for a double tap)", () => {
    expect(run(taking, press)).toBe(taking);
  });

  const done = run(taking, { type: "taken" });

  it("taking -> taken: done (the sheet closes; the pop-up says it)", () => {
    expect(done.phase).toBe("done");
    expect(takeButton(done).inert).toBe(true);
  });

  it("done: every later event changes nothing", () => {
    const events: TakeEvent[] = [
      press,
      amount(1),
      over(true),
      place(B2),
      view(takeView([fromB2(5)])),
      notice("X"),
      { type: "refused", message: "m" },
      { type: "unknown", text: "t" },
      { type: "taken" },
    ];
    for (const event of events) expect(run(done, event)).toBe(done);
  });

  const refused = run(taking, {
    type: "refused",
    message: "Only 2 in Office / Shelf A / Box 01 / B2",
  });

  it("taking -> refused: editing, alert of answer, not unknown", () => {
    expect(refused.phase).toBe("editing");
    expect(refused.status.kind).toBe("alert");
    expect(refused.status.of).toBe("answer");
    expect(refused.unknown).toBe(false);
  });

  const unknown = run(taking, { type: "unknown", text: LOST });

  it("taking -> unknown: editing, unknown, alert", () => {
    expect(unknown.phase).toBe("editing");
    expect(unknown.unknown).toBe(true);
    expect(unknown.status.kind).toBe("alert");
    expect(unknown.status.text).toBe(LOST);
  });

  it("unknown: amount, over and place locked", () => {
    expect(run(unknown, amount(9)).amount).toBe(3);
    expect(run(unknown, over(true)).over).toBe(false);
    expect(locked(unknown)).toBe(true);
  });

  it("unknown: press sends again with the same amount and place", () => {
    const again = run(unknown, press);
    expect(again.phase).toBe("taking");
    expect(again.amount).toBe(3);
    expect(again.view.from?.locationId).toBe(B2);
  });

  it("view while taking or unknown -> unchanged", () => {
    expect(run(taking, view(takeView([fromB2(50)])))).toBe(taking);
    expect(run(unknown, view(takeView([fromB2(50)])))).toBe(unknown);
  });

  const redrawn = run(refused, view(takeView([fromB2(2)])));

  it("view not blocked: number falls to what is there, an answer's alert kept", () => {
    expect(redrawn.amount).toBe(2);
    expect(redrawn.status.kind).toBe("alert");
    expect(redrawn.status.of).toBe("answer");
    expect(takeButton(redrawn).text).toBe("Take out 2");
  });

  it("view blocked: the reason, as alert when the line held an alert", () => {
    const blocked = run(refused, view(takeView([fromB2(0)])));
    expect(blocked.status.kind).toBe("alert");
    expect(blocked.status.of).toBe("block");
    expect(blocked.status.text).toBe(
      "There are none in Box 01 / B2 to take out.",
    );
  });

  it("view blocked over an ink line: the reason in ink", () => {
    expect(run(s, view(takeView([fromB2(0)]))).status.kind).toBe("status");
  });

  it("view that stops a block: the reason goes", () => {
    const b = openTake(takeView([fromB2(0)]));
    const u = run(b, view(takeView([fromB2(4)])));
    expect(u.status.kind).toBe("none");
    expect(takeButton(u).text).toBe("Take out 1");
  });

  it("notice while editing: kept apart, drawn after the status", () => {
    const n = run(s, notice("5012345678900"));
    expect(n.notice).toBe(
      "Scanned 5012345678900. Take out or close this one first.",
    );
    expect(statusLine(n)).toEqual({ kind: "status", text: n.notice });
  });

  it("notice while taking: kept", () => {
    expect(run(taking, notice("X")).notice).not.toBeNull();
  });

  it("scanWhileTakeOpen: open -> notice; closed underneath -> handle", () => {
    expect(scanWhileTakeOpen({ closedUnderneath: false })).toBe("notice");
    expect(scanWhileTakeOpen({ closedUnderneath: true })).toBe("handle");
  });
});

describe("derived values", () => {
  const taking = run(s, amount(3), press);

  it("takeButton: Take out 3 / Taking out… / Take out (blocked, not inert) / Take out (over, inert)", () => {
    expect(takeButton(run(s, amount(3))).text).toBe("Take out 3");
    expect(takeButton(taking).text).toBe("Taking out…");
    expect(takeButton(openTake(noneView))).toEqual({
      text: "Take out",
      unavailable: true,
      inert: false,
    });
    expect(takeButton(run(s, over(true)))).toEqual({
      text: "Take out",
      unavailable: true,
      inert: true,
    });
  });

  it("amountError: from 1 to 132 / only 1", () => {
    expect(amountError(run(s, over(true)))).toBe(
      "Enter an amount from 1 to 132.",
    );
    expect(amountError(run(openTake(takeView([fromB2(1)])), over(true)))).toBe(
      "Only 1 is in B2: enter 1.",
    );
  });

  it("amountError follows the chosen place", () => {
    expect(amountError(run(two, place(BAG2), over(true)))).toBe(
      "Enter an amount from 1 to 40.",
    );
  });

  it("blockedReason order: archived item, no place, archived place, none there", () => {
    expect(
      blockedReason(
        takeView([fromB2(0, { archived: true })], {
          total: 0,
          item: { archived: true },
        }),
      ),
    ).toContain("is archived. Restore");
    expect(blockedReason(noPlaceView)).toContain("has no place yet");
    expect(
      blockedReason(takeView([fromB2(0, { archived: true })], { total: 0 })),
    ).toContain("archived or inside");
    expect(blockedReason(noneView)).toBe(
      "There are none in Box 01 / B2 to take out.",
    );
  });

  it("stepperShown only when not blocked", () => {
    expect(stepperShown(s)).toBe(true);
    expect(stepperShown(openTake(noneView))).toBe(false);
  });

  it("takeChips: none for one place", () => {
    expect(takeChips(v132)).toEqual([]);
  });

  it("takeChips: one per place that holds some, most first, with the count", () => {
    expect(takeChips(two.view)).toEqual([
      { value: B2, label: "Box 01 / B2", detail: "132", detailLabel: "132" },
      {
        value: BAG2,
        label: "Box 07 / Bag 2",
        detail: "40",
        detailLabel: "40",
      },
    ]);
  });

  it("takeChips: a place of 0 is not offered", () => {
    expect(takeChips(takeView([fromB2(132), fromBag2(0)]))).toEqual([]);
  });

  it("takeChips: the chosen place stays drawn when it holds none now", () => {
    expect(
      takeChips(takeView([fromBag2(40)], { from: fromB2(0) })).map(
        (chip) => chip.detail,
      ),
    ).toEqual(["40", "0"]);
  });

  it("chipsShown: two places yes, one no, archived part no, none-here-some-elsewhere yes", () => {
    expect(chipsShown(two)).toBe(true);
    expect(chipsShown(s)).toBe(false);
    expect(
      chipsShown(
        openTake(
          takeView([fromB2(132), fromBag2(40)], { item: { archived: true } }),
        ),
      ),
    ).toBe(false);
    expect(chipsShown(openTake(b2EmptiedView))).toBe(true);
  });
});

describe("the edges the model decides", () => {
  const taking = run(s, amount(3), press);
  const refused = run(taking, {
    type: "refused",
    message: "Only 2 in Office / Shelf A / Box 01 / B2",
  });
  const unknown = run(taking, { type: "unknown", text: LOST });

  it("none there: blocked from the start, press says it as the alert, no request", () => {
    const b = openTake(noneView);
    const p = run(b, press);
    expect(canSend(b)).toBe(false);
    expect(p.phase).toBe("editing");
    expect(p.status.kind).toBe("alert");
  });

  it("fewer there than asked: refused, redraw, Take out 2", () => {
    expect(takeButton(run(refused, view(takeView([fromB2(2)])))).text).toBe(
      "Take out 2",
    );
  });

  it("several places: opens on the fullest; choosing Bag 2 makes 40 the limit", () => {
    expect(two.view.from?.locationId).toBe(B2);
    expect(run(two, place(BAG2), amount(99)).amount).toBe(40);
  });

  it("bagged part: + moves one piece", () => {
    expect(run(s, amount(s.amount + 1)).amount).toBe(2);
  });

  it("tool with 1: Take out 1, sendable", () => {
    const t = openTake(toolView);
    expect(takeButton(t).text).toBe("Take out 1");
    expect(canSend(t)).toBe(true);
    expect(run(t, amount(2)).amount).toBe(1);
  });

  it("archived part: blocked with its sentence", () => {
    expect(blockedReason(archivedItemView)).toBe(
      `${NAME} is archived. Restore it from its page to take stock out.`,
    );
  });

  it("archived place offered (stock put there through the API): choosing it blocks, choosing back unblocks", () => {
    const v = takeView([fromB2(132), fromA1(5)]);
    const a = run(openTake(v), place(A1));
    const b = run(a, place(B2));
    expect(a.status.text.startsWith("Box 03 / A1 is archived")).toBe(true);
    expect(b.status.kind).toBe("none");
    expect(canSend(b)).toBe(true);
  });

  it("no place yet: blocked", () => {
    expect(blockedReason(noPlaceView)).toBe(
      "Wing nut M6 has no place yet, so there is nothing to take out.",
    );
    expect(stepperShown(openTake(noPlaceView))).toBe(false);
    expect(takeChips(noPlaceView)).toEqual([]);
  });

  const emptied = run(
    run(two, amount(3), press),
    { type: "refused", message: "Only 0 in Office / Shelf A / Box 01 / B2" },
    view(b2EmptiedView),
  );

  it("none here any more, some elsewhere: the reason names the other place; both chips drawn", () => {
    expect(emptied.status.text).toBe(
      "There are none in Box 01 / B2 to take out. Choose Box 07 / Bag 2 above: it has 40.",
    );
    expect(takeChips(emptied.view)).toHaveLength(2);
  });

  it("... choosing the other place: not blocked, the line clears, and the person's number is offered, not 1", () => {
    const c = run(emptied, place(BAG2));
    expect(c.status.kind).toBe("none");
    expect(takeButton(c).text).toBe("Take out 3");
  });

  it("network failure: locked, same amount and place on the next press", () => {
    expect(locked(unknown)).toBe(true);
    expect(run(unknown, place(BAG2))).toBe(unknown);
  });

  it("double tap: one request", () => {
    expect(run(taking, press)).toBe(taking);
  });

  it("reader scan on a blocked sheet: the reason, then the notice, ink", () => {
    expect(
      statusLine(run(openTake(noneView), notice("5012345678900"))),
    ).toEqual({
      kind: "status",
      text: "There are none in Box 01 / B2 to take out. Scanned 5012345678900. Take out or close this one first.",
    });
  });

  it("reader scan on an unknown answer: the alert kept, the notice after it", () => {
    const l = statusLine(run(unknown, notice("5012345678900")));
    expect(l.kind).toBe("alert");
    expect(l.text).toBe(
      `${LOST} Scanned 5012345678900. Take out or close this one first.`,
    );
  });

  it("a second scan replaces the first notice; any answer clears it", () => {
    const n = run(taking, notice("A"), notice("B"));
    expect(n.notice).toContain("Scanned B.");
    expect(run(n, { type: "refused", message: "m" }).notice).toBeNull();
  });

  it("a typed 999, then a blocked redraw: over false, no range error", () => {
    const o = run(s, over(true), view(takeView([fromB2(0)])));
    expect(o.over).toBe(false);
    expect(amountError(o)).toBeNull();
  });

  it("a redraw for the old place after the person chose another: the chosen place is kept, its count fresh", () => {
    const c = run(two, place(BAG2));
    const r = run(c, view(takeView([fromB2(130), fromBag2(38)])));
    expect(r.view.from?.locationId).toBe(BAG2);
    expect(r.view.from?.quantity).toBe(38);
  });

  it("... and when the chosen place holds none in that redraw: 0, blocked", () => {
    const c = run(two, place(BAG2));
    const r = run(c, view(takeView([fromB2(130)])));
    expect(r.view.from?.quantity).toBe(0);
    expect(r.status.text.startsWith("There are none in Box 07 / Bag 2")).toBe(
      true,
    );
  });

  it("item deleted: refused alert; place deleted: refused with the gone sentence", () => {
    expect(
      run(taking, { type: "refused", message: "Item not found" }).status.text,
    ).toBe("Item not found");
    const gone = run(taking, {
      type: "refused",
      message: "That place is gone. Close this and scan the label again.",
    });
    expect(gone.status.kind).toBe("alert");
  });

  it("a blocked redraw keeps the number; a redraw that can act fits it", () => {
    expect(run(s, amount(7), view(takeView([fromB2(0)]))).amount).toBe(7);
    expect(run(s, amount(7), view(takeView([fromB2(5)]))).amount).toBe(5);
  });
});

describe("what a redraw keeps", () => {
  it("a redraw for the old place, after the person chose another place, keeps the chosen place and does not block it", () => {
    const f1 = run(
      run(two, amount(3), press),
      { type: "refused", message: "Only 0 in Office / Shelf A / Box 01 / B2" },
      place(BAG2),
      view(b2EmptiedView),
    );
    expect(f1.view.from?.locationId).toBe(BAG2);
    expect(f1.view.from?.quantity).toBe(40);
    expect(blockedReason(f1.view)).toBeNull();
    expect(takeButton(f1).text).toBe("Take out 3");
    expect(canSend(f1)).toBe(true);
  });

  it("... the change of place cleared the old alert, and the redraw writes no reason", () => {
    const f1 = run(
      run(two, amount(3), press),
      { type: "refused", message: "Only 0 in Office / Shelf A / Box 01 / B2" },
      place(BAG2),
      view(b2EmptiedView),
    );
    expect(f1.status.kind).toBe("none");
  });

  it("... what reading the received view would have done: it names B2", () => {
    expect(
      blockedReason(b2EmptiedView)?.startsWith("There are none in Box 01 / B2"),
    ).toBe(true);
  });

  it("a redraw that raises the count drops a number held as typed: over false, no error line, Take out 3", () => {
    const f5 = run(
      run(s, amount(3), press),
      { type: "refused", message: "Only 2 in …" },
      over(true),
      view(takeView([fromB2(200)])),
    );
    expect(f5.over).toBe(false);
    expect(amountError(f5)).toBeNull();
    expect(takeButton(f5).text).toBe("Take out 3");
  });

  it("... and the stepper's key changes, so it remounts and drops its draft", () => {
    const f5 = run(
      run(s, amount(3), press),
      { type: "refused", message: "m" },
      over(true),
      view(takeView([fromB2(200)])),
    );
    expect(stepperKey(f5)).toBe(`${B2}:200`);
    expect(stepperKey(run(s, over(true)))).toBe(`${B2}:132`);
  });

  it("a redraw with the same count keeps a number held as typed (the stepper is not remounted)", () => {
    const same = run(
      run(s, amount(3), press),
      { type: "refused", message: "m" },
      over(true),
      view(takeView([fromB2(132)])),
    );
    expect(same.over).toBe(true);
    expect(amountError(same)).toBe("Enter an amount from 1 to 132.");
    expect(stepperKey(same)).toBe(`${B2}:132`);
  });

  it("a redraw that lowers the count fits a valid number to it and remounts the stepper", () => {
    const down = run(
      run(s, amount(100), press),
      { type: "refused", message: "Only 50 in …" },
      view(takeView([fromB2(50)])),
    );
    expect(down.amount).toBe(50);
    expect(takeButton(down).text).toBe("Take out 50");
    expect(stepperKey(down)).toBe(`${B2}:50`);
  });

  it("the stepper's key names no place for a part with none", () => {
    expect(stepperKey(openTake(noPlaceView))).toBe("none:0");
    expect(there(noPlaceView)).toBe(0);
  });
});

describe("the archived place's sentence", () => {
  const f10 = openTake(
    takeView([fromB2(132, { archived: true }), fromBag2(40)]),
  );

  it("an archived fullest place with another that holds some: the sentence points to it", () => {
    expect(f10.status.text).toBe(
      "Box 01 / B2 is archived or inside an archived place, so nothing can be taken out of it. Choose Box 07 / Bag 2 above: it has 40.",
    );
    expect(chipsShown(f10)).toBe(true);
    expect(blockedReason(archivedPlaceView)).toContain(
      "Choose Box 07 / Bag 2 above: it has 40.",
    );
  });

  it("... no pointer when the only other place is archived too, or when there is none", () => {
    expect(
      openTake(
        takeView([
          fromB2(132, { archived: true }),
          fromBag2(40, { archived: true }),
        ]),
      ).status.text.endsWith("taken out of it."),
    ).toBe(true);
    expect(
      openTake(
        takeView([fromB2(132, { archived: true })]),
      ).status.text.endsWith("taken out of it."),
    ).toBe(true);
  });

  it("... choosing Bag 2 unblocks at the number kept", () => {
    const c = run(f10, place(BAG2));
    expect(c.status.kind).toBe("none");
    expect(canSend(c)).toBe(true);
    expect(takeButton(c).text).toBe("Take out 1");
  });
});

describe("Undo's answer over a newer pop-up", () => {
  const item = takeItem({ quantity: 132 });

  it("with no newer pop-up it is shown, whatever it is", () => {
    for (const kind of ["done", "info", "error"] as const) {
      expect(undoAnswerShown({ kind, message: "m" }, false)).toBe(true);
    }
  });

  it("over a newer pop-up a success and 'already put back' are dropped, an error is shown", () => {
    const conflict = {
      ok: false as const,
      error: { code: "conflict", message: "x", details: { movementId: 41 } },
    };
    expect(
      undoAnswerShown(undoToast({ ok: true, item }, 41, 3, null), true),
    ).toBe(false);
    expect(undoAnswerShown(undoToast(conflict, 41, 3, null), true)).toBe(false);
    expect(
      undoAnswerShown(undoToast({ thrown: "silent" }, 41, 3, null), true),
    ).toBe(true);
  });
});

describe("the pop-ups' words", () => {
  const item = takeItem({ quantity: 132 });
  const conflict = (movementId?: number) => ({
    ok: false as const,
    error: {
      code: "conflict",
      message: "That movement was already undone",
      ...(movementId === undefined ? {} : { details: { movementId } }),
    },
  });

  it("after a take: the number, the part's name as the sheet's item row shows it, the count and the low sentence", () => {
    expect(doneText(3, takeItem({ quantity: 129 }))).toBe(
      "Removed 3 Heat-set insert M3×5×4. 129 left.",
    );
    expect(
      doneText(
        1,
        takeItem({
          quantity: 3,
          state: "low",
          min: 10,
          minByDefault: true,
        }),
      ),
    ).toBe(
      "Removed 1 Heat-set insert M3×5×4. 3 left. Low, default minimum 10.",
    );
    expect(
      doneText(
        1,
        takeItem({ quantity: 3, state: "low", min: 20, minByDefault: false }),
      ),
    ).toBe("Removed 1 Heat-set insert M3×5×4. 3 left. Low, minimum 20.");
    expect(doneText(3, takeItem({ quantity: 0, state: "out" }))).toBe(
      "Removed 3 Heat-set insert M3×5×4. None left.",
    );
  });

  it("a part with no spec is named by its name alone", () => {
    expect(doneText(1, takeItem({ name: "Deburring tool", spec: null }))).toBe(
      "Removed 1 Deburring tool. 132 left.",
    );
    expect(undoneText(1, { name: "Deburring tool", spec: null }, 1)).toBe(
      "Put back 1 Deburring tool. 1 left.",
    );
  });

  it("after Undo: green, all of them, with the name", () => {
    expect(undoneText(3, item, 132)).toBe(
      "Put back 3 Heat-set insert M3×5×4. 132 left.",
    );
    expect(undoToast({ ok: true, item }, 41, 3, null)).toEqual({
      kind: "done",
      message: "Put back 3 Heat-set insert M3×5×4. 132 left.",
    });
  });

  it("after Undo refused 'already undone' with the count read: green Put back", () => {
    expect(undoToast(conflict(41), 41, 3, item)).toEqual({
      kind: "done",
      message: "Put back 3 Heat-set insert M3×5×4. 132 left.",
    });
  });

  it("... without the count: ink info", () => {
    expect(undoToast(conflict(41), 41, 3, null)).toEqual({
      kind: "info",
      message: ALREADY_BACK,
    });
  });

  it("another movement's conflict, insufficient stock, not found: error with the server's words", () => {
    for (const [code, id] of [
      ["conflict", 7],
      ["insufficient_stock", 41],
      ["not_found", 41],
    ] as const) {
      const out = undoToast(
        {
          ok: false,
          error: { code, message: "m", details: { movementId: id } },
        },
        41,
        3,
        item,
      );
      expect(out).toEqual({ kind: "error", message: "m" });
    }
    expect(
      undoToast(
        {
          ok: false,
          error: {
            code: "conflict",
            message: "That movement is itself an undo",
          },
        },
        41,
        3,
        item,
      ).kind,
    ).toBe("error");
    expect(undoToast(conflict(), 41, 3, item).kind).toBe("error");
  });

  it("a lost Undo answer: error, no retry on the pop-up", () => {
    expect(undoToast({ thrown: "silent" }, 41, 3, null)).toEqual({
      kind: "error",
      message: undoFailureText("silent"),
    });
    expect(undoToast({ thrown: "thrown" }, 41, 3, null).message).toBe(
      "Could not reach Bindex. It may or may not have been put back. Scan the label again to see how many are left.",
    );
    expect(undoFailureText("silent")).toBe(
      "No answer from Bindex. It may or may not have been put back. Scan the label again to see how many are left.",
    );
  });

  it("isAlreadyUndone: a conflict with the same movementId only", () => {
    const error = (code: string, details?: Record<string, unknown>) => ({
      code,
      message: "m",
      details,
    });
    expect(isAlreadyUndone(error("conflict", { movementId: 41 }), 41)).toBe(
      true,
    );
    expect(isAlreadyUndone(error("conflict", { movementId: 7 }), 41)).toBe(
      false,
    );
    expect(
      isAlreadyUndone(error("insufficient_stock", { movementId: 41 }), 41),
    ).toBe(false);
    expect(isAlreadyUndone(error("not_found", { movementId: 41 }), 41)).toBe(
      false,
    );
    expect(isAlreadyUndone(error("conflict"), 41)).toBe(false);
  });
});

describe("the words and keys of a press", () => {
  it("takeFailureText says the three kinds, each with the way to try again", () => {
    expect(takeFailureText("silent")).toBe(
      "No answer from Bindex. It may or may not have been taken. Press Take out again: within two minutes it is not taken twice.",
    );
    expect(takeFailureText("thrown")).toBe(LOST);
    expect(takeFailureText("unknown", "Something failed.")).toBe(
      "Something failed. It may or may not have been taken. Press Take out again: within two minutes it is not taken twice.",
    );
  });

  it("the locked line says why nothing moves", () => {
    expect(LOCKED_TAKE_LINE).toBe(
      "Kept as it was until Bindex answers, so it is not taken twice.",
    );
  });

  it("the key's subject names the part, the chosen place and the number", () => {
    expect(takeKeyOf("item-1", B2, 3)).toBe(`item-1.${B2}.3`);
    expect(takeKeyOf("item-1", BAG2, 3)).not.toBe(takeKeyOf("item-1", B2, 3));
    expect(takeKeyOf("item-1", B2, 4)).not.toBe(takeKeyOf("item-1", B2, 3));
  });

  it("a reader's scan is said as Take out or close this one first", () => {
    expect(takeNotice("5012345678900")).toBe(
      "Scanned 5012345678900. Take out or close this one first.",
    );
  });

  it("three bolts: Take out 3 is the top, and one more is refused", () => {
    const t = openTake(threeView);
    expect(run(t, amount(9)).amount).toBe(3);
  });
});

describe("an answer that comes after the sheet is gone", () => {
  it("a success with the sheet open spends the key, shows the pop-up and closes the sheet", () => {
    expect(afterAnswer("ok", false, false)).toEqual({
      key: "ok",
      toast: true,
      closeSheet: true,
    });
  });

  it("a success with the sheet gone and nothing open is shown, closes nothing and spends the key: the person was told", () => {
    expect(afterAnswer("ok", true, false)).toEqual({
      key: "ok",
      toast: true,
      closeSheet: false,
    });
  });

  it("a success with the sheet gone and another sheet open is shown beneath it and keeps the key two minutes", () => {
    expect(afterAnswer("ok", true, true)).toEqual({
      key: "unknown",
      toast: true,
      closeSheet: false,
    });
  });

  it("a refusal spends the key, shows no pop-up and closes nothing, whether the sheet is open or gone and whatever else is open", () => {
    for (const gone of [false, true]) {
      for (const covered of [false, true]) {
        expect(afterAnswer("refused", gone, covered)).toEqual({
          key: "refused",
          toast: false,
          closeSheet: false,
        });
      }
    }
  });

  it("an unknown answer keeps the key, shows no pop-up and closes nothing, whether the sheet is open or gone and whatever else is open", () => {
    for (const gone of [false, true]) {
      for (const covered of [false, true]) {
        expect(afterAnswer("unknown", gone, covered)).toEqual({
          key: "unknown",
          toast: false,
          closeSheet: false,
        });
      }
    }
  });
});
