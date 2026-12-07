import { describe, expect, it } from "vitest";
import type { Note } from "@/components/printing/note";
import { b2, bag2, c4, printerLabel } from "./put-away-fixtures";
import {
  addButton,
  addedStatus,
  addedToast,
  addFailureText,
  amountError,
  canPrint,
  chipsKeepingOwnName,
  closedLine,
  controlsLocked,
  endingRow,
  foundByParts,
  labelLine,
  OTHER_PLACE,
  placeChips,
  placeLink,
  placeSentence,
  putKeyOf,
  quantityLine,
  queuedCopies,
  recordedCopies,
  rememberedStatus,
  showsPath,
  stepperFor,
  tookBackToast,
  validAmount,
} from "./put-away-model";
import { createTakeKeys, KEY_REUSE_MS } from "./take-keys";
import type { PutLabel } from "./types";

const label = (over: Partial<PutLabel> = {}): PutLabel => ({
  ...printerLabel,
  ...over,
});
const loose = (over: Partial<PutLabel> = {}) =>
  label({ bagSize: null, ...over });
const line = (
  amount: number,
  over: Partial<PutLabel> = {},
  printedHere = 0,
  targetKind: string | null = "compartment",
) => labelLine({ label: label(over), amount, targetKind, printedHere });

describe("the amount", () => {
  it("is a whole number from 1 to 100,000", () => {
    expect(validAmount(1)).toBe(true);
    expect(validAmount(100_000)).toBe(true);
    for (const bad of [0, -1, 100_001, 1.5, Number.NaN]) {
      expect(validAmount(bad)).toBe(false);
    }
  });

  it("says so under the stepper, also for a number typed above the maximum", () => {
    expect(amountError(20, false)).toBeNull();
    expect(amountError(0, false)).toBe("Enter an amount from 1 to 100,000.");
    expect(amountError(20, true)).toBe("Enter an amount from 1 to 100,000.");
  });
});

describe("the stepper", () => {
  it("steps by the pack and says so", () => {
    expect(
      stepperFor({ amount: 20, step: 20, from: "pack" }, "compartment"),
    ).toEqual({
      step: 20,
      labels: { down: "One pack fewer", up: "One pack more" },
      help: "A pack is 20.",
    });
  });

  it("steps by the bag, and by the packet going into a place of kind bag", () => {
    const start = { amount: 20, step: 20, from: "bag" } as const;
    expect(stepperFor(start, "compartment")).toEqual({
      step: 20,
      labels: { down: "One bag fewer", up: "One bag more" },
      help: "A bag holds 20.",
    });
    expect(stepperFor(start, "bag")).toEqual({
      step: 20,
      labels: { down: "One packet fewer", up: "One packet more" },
      help: "A packet holds 20.",
    });
  });

  it("steps by one with no help for anything else (a tool, a loose part)", () => {
    expect(
      stepperFor({ amount: 1, step: 1, from: "one" }, "compartment"),
    ).toEqual({
      step: 1,
      labels: { down: "One fewer", up: "One more" },
      help: null,
    });
  });
});

describe("the label line of a bagged part (8.3)", () => {
  it("says each new bag needs a label for a whole number of bags, and counts them", () => {
    const one = line(20);
    expect(one.sentence).toBe(
      "Kept in bags of 20, so each new bag needs a label.",
    );
    expect(one.button).toEqual({
      words: "Print 1 label",
      variant: "secondary",
      copies: 1,
    });
    expect(one.needed).toBe(1);
    expect(one.wanted).toBe(1);
    const two = line(40);
    expect(two.sentence).toBe(
      "Kept in bags of 20, so each new bag needs a label.",
    );
    expect(two.button?.words).toBe("Print 2 labels");
    expect(two.button?.copies).toBe(2);
  });

  it("says less than one bag is one bag of that many, and that its label says the bag size", () => {
    const short = line(12);
    expect(short.sentence).toBe(
      "Kept in bags of 20: this is 1 bag of 12. Its label says 20.",
    );
    expect(short.button?.words).toBe("Print 1 label");
  });

  it("says a part-filled last bag in words, because every label states the bag size", () => {
    const l37 = line(37);
    expect(l37.sentence).toBe(
      "Kept in bags of 20: this makes 1 full bag and 1 of 17. Each label says 20.",
    );
    expect(l37.button?.words).toBe("Print 2 labels");
    expect(line(57).sentence).toBe(
      "Kept in bags of 20: this makes 2 full bags and 1 of 17. Each label says 20.",
    );
    expect(line(57).button?.words).toBe("Print 3 labels");
  });

  it("rounds up with ceil and stops at 100 labels, with the words that say so", () => {
    expect(line(37).needed).toBe(2);
    const many = line(2001);
    expect(many.needed).toBe(100);
    expect(many.button?.words).toBe("Print 100 labels");
    expect(many.capped).toBe(true);
    expect(line(2000).needed).toBe(100);
    expect(line(2000).capped).toBe(false);
  });

  it("calls the bags packets going into a place of kind bag, in all three sentences", () => {
    const into = (amount: number) => line(amount, {}, 0, "bag").sentence;
    expect(into(20)).toBe(
      "Kept in packets of 20 with a label each, so each new packet needs one.",
    );
    expect(into(12)).toBe(
      "Kept in packets of 20 with a label each: this is 1 packet of 12. Its label says 20.",
    );
    expect(into(37)).toBe(
      "Kept in packets of 20 with a label each: this makes 1 full packet and 1 of 17. Each label says 20.",
    );
    expect(into(37)).not.toContain("bag");
  });

  it("says how many are waiting in Labels after the sentence", () => {
    expect(line(20, { waiting: 1 }).sentence).toBe(
      "Kept in bags of 20, so each new bag needs a label. One is waiting in Labels.",
    );
    expect(line(20, { waiting: 2 }).sentence).toBe(
      "Kept in bags of 20, so each new bag needs a label. 2 are waiting in Labels.",
    );
    expect(line(20, { waiting: 1 }).wanted).toBe(1);
  });

  it("counts the labels printed from the sheet: Print N more, then Print again", () => {
    // 1 printed, the amount raised to 60: 3 bags, 2 more.
    const more = line(60, {}, 1);
    expect(more.wanted).toBe(2);
    expect(more.button).toEqual({
      words: "Print 2 more labels",
      variant: "secondary",
      copies: 2,
    });
    expect(line(40, {}, 1).button?.words).toBe("Print 1 more label");
    // 2 printed for 40: nothing more is wanted, and Print again prints the full count.
    const done = line(40, {}, 2);
    expect(done.wanted).toBe(0);
    expect(done.button).toEqual({
      words: "Print again",
      variant: "ghost",
      copies: 2,
    });
    // More printed than wanted never goes below 0.
    expect(line(20, {}, 3).wanted).toBe(0);
  });

  it("reads an invalid amount as one bag, so the line still has words", () => {
    expect(line(0).sentence).toBe(
      "Kept in bags of 20, so each new bag needs a label.",
    );
    expect(line(Number.NaN).needed).toBe(1);
  });
});

describe("the label line after a print that failed (8.2)", () => {
  it("of a bagged part offers no second press for copies that wait in Labels, and links to them", () => {
    const failed = labelLine({
      label: label(),
      amount: 20,
      targetKind: "compartment",
      printedHere: 1,
      queuedHere: 1,
    });
    expect(failed.wanted).toBe(0);
    expect(failed.button).toBeNull();
    // The failed press's own result carries the link to Labels; the line does not say it twice.
    expect(failed.waitingLink).toBeNull();
    // A press that was sent still offers Print again, and has nothing to link to.
    const sent = labelLine({
      label: label(),
      amount: 20,
      targetKind: "compartment",
      printedHere: 1,
      queuedHere: 0,
    });
    expect(sent.button).toMatchObject({ words: "Print again" });
    expect(sent.waitingLink).toBeNull();
    // A part still wanted after a failed press asks for the difference only.
    const more = labelLine({
      label: label(),
      amount: 60,
      targetKind: "compartment",
      printedHere: 1,
      queuedHere: 1,
    });
    expect(more.button).toMatchObject({
      words: "Print 2 more labels",
      copies: 2,
    });
    expect(more.waitingLink).toBeNull();
  });

  it("of any other item says its label is waiting, with no print button, as the server will say once it is drawn again", () => {
    const failed = labelLine({
      label: loose(),
      amount: 5,
      targetKind: null,
      printedHere: 1,
      queuedHere: 1,
    });
    expect(failed.sentence).toBe(
      "Its label is waiting in Labels and has not been sent.",
    );
    expect(failed.button).toBeNull();
    expect(failed.waitingLink).toBeNull();
    expect(failed.wanted).toBe(0);
  });

  it("counts the copies of a note that wait in Labels, and no others", () => {
    const failedNote: Note = {
      tone: "fail",
      text: "Label not sent.",
      link: { href: "/labels", label: "Open waiting labels" },
    };
    const sentNote: Note = {
      tone: "ok",
      text: "Label sent.",
      sent: { short: "Label sent." },
    };
    expect(queuedCopies(failedNote, 3)).toBe(3);
    expect(queuedCopies(sentNote, 3)).toBe(0);
    expect(queuedCopies({ tone: "fail", text: "Could not reach." }, 3)).toBe(0);
    expect(queuedCopies(null, 3)).toBe(0);
  });
});

describe("the label line of any other item (8.3)", () => {
  it("has no record of a label: one is needed, and Print label sends 1", () => {
    const first = labelLine({
      label: loose(),
      amount: 5,
      targetKind: null,
      printedHere: 0,
    });
    expect(first.sentence).toBe("Bindex has no record of a label for it.");
    expect(first.button).toEqual({
      words: "Print label",
      variant: "secondary",
      copies: 1,
    });
    expect(first.needed).toBe(1);
    expect(first.wanted).toBe(1);
  });

  it("waits for Labels when its first label is already waiting, with no print button and no second job", () => {
    const waiting = labelLine({
      label: loose({ waiting: 1 }),
      amount: 5,
      targetKind: null,
      printedHere: 0,
    });
    expect(waiting.sentence).toBe(
      "Its label is waiting in Labels and has not been sent.",
    );
    expect(waiting.button).toBeNull();
    expect(waiting.waitingLink).toEqual({
      href: "/labels",
      label: "Open waiting labels",
    });
    expect(waiting.wanted).toBe(0);
  });

  it("says when a label was last sent or printed from the browser, and offers Print again only", () => {
    const sent = labelLine({
      label: loose({ lastSent: { on: "12 Nov 2026", how: "sent" } }),
      amount: 5,
      targetKind: null,
      printedHere: 0,
    });
    expect(sent.sentence).toBe(
      "Label sent 12 Nov 2026. Print another only if it is missing.",
    );
    expect(sent.button).toEqual({
      words: "Print again",
      variant: "ghost",
      copies: 1,
    });
    expect(sent.wanted).toBe(0);
    const browser = labelLine({
      label: loose({ lastSent: { on: "12 Nov 2026", how: "browser" } }),
      amount: 5,
      targetKind: null,
      printedHere: 0,
    });
    expect(browser.sentence).toBe(
      "Label printed from the browser 12 Nov 2026. Print another only if it is missing.",
    );
  });

  it("after a print from the sheet wants no more and says Print again", () => {
    const after = labelLine({
      label: loose(),
      amount: 5,
      targetKind: null,
      printedHere: 1,
    });
    expect(after.wanted).toBe(0);
    expect(after.button?.words).toBe("Print again");
  });

  it("is the same for a tool, which never has a bag size", () => {
    expect(
      labelLine({
        label: loose(),
        amount: 1,
        targetKind: "drawer",
        printedHere: 0,
      }).sentence,
    ).toBe("Bindex has no record of a label for it.");
  });
});

describe("when nothing can print", () => {
  it("leaves the label block's own notice for no public address and for a label that cannot be made, with no button", () => {
    const none = line(20, { print: { kind: "no-address" } });
    expect(none.notice).toBe("no-address");
    expect(none.sentence).toBeNull();
    expect(none.button).toBeNull();
    expect(none.wanted).toBe(0);
    const bad = line(20, {
      print: { kind: "unmakeable", warnings: ["too long"] },
    });
    expect(bad.notice).toBe("unmakeable");
    expect(bad.wanted).toBe(0);
    expect(canPrint(label({ print: { kind: "no-address" } }))).toBe(false);
    expect(
      canPrint(label({ print: { kind: "unmakeable", warnings: [] } })),
    ).toBe(false);
    expect(canPrint(label())).toBe(true);
    expect(
      canPrint(
        label({
          print: {
            kind: "browser",
            href: "/labels/print?item=7K2Q9X&size=35x15",
          },
        }),
      ),
    ).toBe(true);
  });
});

describe("what a print recorded (8.2)", () => {
  const sent: Note = {
    tone: "ok",
    text: "Label sent.",
    sent: { short: "Label sent." },
  };
  const waiting: Note = {
    tone: "fail",
    text: "Label not sent.",
    link: { href: "/labels", label: "Open waiting labels" },
  };
  it("counts a label that was sent, and one that failed and so waits in Labels", () => {
    expect(recordedCopies(sent, 2)).toBe(2);
    expect(recordedCopies(waiting, 3)).toBe(3);
  });

  it("counts nothing for a roll refusal, a failed call or no note", () => {
    expect(
      recordedCopies(
        {
          tone: "warn",
          text: "Nothing was sent.",
          roll: { load: "50x40", several: true },
        },
        2,
      ),
    ).toBe(0);
    expect(
      recordedCopies({ tone: "fail", text: "Could not reach Bindex." }, 2),
    ).toBe(0);
    expect(
      recordedCopies({ tone: "warn", text: "Large labels are off." }, 2),
    ).toBe(0);
    expect(recordedCopies(null, 2)).toBe(0);
  });
});

describe("the Add button", () => {
  it("names the amount and the place", () => {
    expect(
      addButton({ amount: 20, over: false, target: b2, adding: false }),
    ).toEqual({
      text: "Add 20 to Box 01 / B2",
      unavailable: false,
      inert: false,
    });
  });

  it("reads Add and is unavailable for an amount outside 1 to 100,000, or one typed above the maximum", () => {
    for (const [amount, over] of [
      [0, false],
      [100_001, false],
      [20, true],
    ] as const) {
      expect(addButton({ amount, over, target: b2, adding: false })).toEqual({
        text: "Add",
        unavailable: true,
        inert: true,
      });
    }
  });

  it("reads Add 20 with no place, unavailable but not inert: a press says why", () => {
    expect(
      addButton({ amount: 20, over: false, target: null, adding: false }),
    ).toEqual({
      text: "Add 20",
      unavailable: true,
      inert: false,
    });
  });

  it("reads Adding… while the request runs", () => {
    expect(
      addButton({ amount: 20, over: false, target: b2, adding: true }),
    ).toEqual({
      text: "Adding…",
      unavailable: true,
      inert: true,
    });
  });
});

describe("what is locked until Add has an answer", () => {
  it("locks while it runs and after an answer that is not known, and releases on a known one", () => {
    expect(controlsLocked({ unknown: false, adding: false })).toBe(false);
    expect(controlsLocked({ unknown: false, adding: true })).toBe(true);
    expect(controlsLocked({ unknown: true, adding: false })).toBe(true);
  });

  it("makes the key from the item, the place and the amount", () => {
    expect(putKeyOf("i", "l", 20)).toBe("i.l.20");
    expect(putKeyOf("i", "l", 40)).not.toBe(putKeyOf("i", "l", 20));
  });

  it("says in words that it may or may not have been added, and that a second press is safe for two minutes", () => {
    expect(addFailureText("silent")).toBe(
      "No answer from Bindex. It may or may not have been added. Press Add again: within two minutes it is not added twice.",
    );
    expect(addFailureText("thrown")).toBe(
      "Could not reach Bindex. It may or may not have been added. Press Add again: within two minutes it is not added twice.",
    );
    expect(addFailureText("unknown", "Something went wrong.")).toContain(
      "Something went wrong. It may or may not have been added.",
    );
  });
});

describe("the words after Add", () => {
  it("says what was added, there, and in the toast with the item", () => {
    expect(addedStatus(20, "Box 01 / B2", 152)).toBe(
      "Added 20 to Box 01 / B2. 152 there now.",
    );
    expect(
      addedToast(
        { name: "Heat-set insert", spec: "M3×5×4" },
        20,
        "Box 01 / B2",
        152,
      ),
    ).toBe("Added 20 Heat-set insert M3×5×4 to Box 01 / B2. 152 there now.");
    expect(
      tookBackToast({ name: "Heat-set insert", spec: "M3×5×4" }, 20, 132),
    ).toBe("Took back 20 Heat-set insert M3×5×4. 132 left.");
  });

  it("says a pairing that already existed, with no promise of an Undo", () => {
    expect(rememberedStatus("5012345678900", true)).toBe(
      "Remembered 5012345678900 for this item.",
    );
    expect(rememberedStatus("5012345678900", false)).toBe(
      "Bindex already pairs 5012345678900 with this item.",
    );
  });
});

describe("the ending row after Add (11.4)", () => {
  const ending = (
    amount: number,
    over: Partial<PutLabel> = {},
    printedHere = 0,
  ) => {
    const l = label(over);
    return endingRow(
      labelLine({ label: l, amount, targetKind: "compartment", printedHere }),
      l,
      printedHere,
    );
  };

  it("stays with Done and Print for a label still wanted", () => {
    expect(ending(20)).toEqual({
      after: "stay",
      print: { words: "Print 1 label", copies: 1 },
    });
    expect(ending(40).print).toEqual({ words: "Print 2 labels", copies: 2 });
  });

  it("asks for the difference after an earlier print, and closes when the prints cover it", () => {
    expect(ending(40, {}, 1)).toEqual({
      after: "stay",
      print: { words: "Print 1 more label", copies: 1 },
    });
    expect(ending(60, {}, 1).print?.words).toBe("Print 2 more labels");
    expect(ending(40, {}, 2)).toEqual({ after: "close", print: null });
  });

  it("closes when no label is needed", () => {
    expect(
      ending(5, {
        bagSize: null,
        lastSent: { on: "12 Nov 2026", how: "sent" },
      }),
    ).toEqual({
      after: "close",
      print: null,
    });
  });

  it("closes when the first label is already waiting in Labels, which sends it", () => {
    expect(ending(5, { bagSize: null, waiting: 1 }).after).toBe("close");
  });

  it("closes when nothing can print: no address, or a label that cannot be made", () => {
    expect(ending(20, { print: { kind: "no-address" } }).after).toBe("close");
    expect(
      ending(20, { print: { kind: "unmakeable", warnings: [] } }).after,
    ).toBe("close");
  });

  it("stays for a label by the browser too", () => {
    expect(
      ending(20, {
        print: {
          kind: "browser",
          href: "/labels/print?item=7K2Q9X&size=35x15",
        },
      }).after,
    ).toBe("stay");
  });
});

describe("the place block", () => {
  it("is read as one sentence, with the path when it has three steps or more", () => {
    expect(placeSentence(b2)).toBe(
      "Goes in Box 01, B2. Office / Shelf A / Box 01 / B2.",
    );
    expect(showsPath(b2)).toBe(true);
    const shelf = {
      ...b2,
      parent: "Office",
      name: "Shelf A",
      path: "Office / Shelf A",
    };
    expect(placeSentence(shelf)).toBe("Goes in Office, Shelf A.");
    expect(showsPath(shelf)).toBe(false);
    const top = { ...b2, parent: null, name: "Workbench", path: "Workbench" };
    expect(placeSentence(top)).toBe("Goes in Workbench.");
  });

  it("says the words before the place that the sheet gives it: Take out says where it comes from", () => {
    expect(placeSentence(b2, "Comes from")).toBe(
      "Comes from Box 01, B2. Office / Shelf A / Box 01 / B2.",
    );
    const top = { ...b2, parent: null, name: "Workbench", path: "Workbench" };
    expect(placeSentence(top, "Comes from")).toBe("Comes from Workbench.");
    expect(placeSentence(top, "Goes in")).toBe(placeSentence(top));
  });

  it("links to the map for a compartment and to the page for any other place", () => {
    expect(placeLink(b2)).toEqual({
      text: "Show on the map",
      name: "Show on the map: Box 01 / B2",
    });
    expect(placeLink(bag2)).toEqual({ text: "Open Bag 2", name: "Open Bag 2" });
  });

  it("says how many are there now, and that a place it does not live in yet is new", () => {
    expect(quantityLine(b2)).toBe("132 in B2 now");
    expect(quantityLine(c4)).toBe("0 in C4 now · a new place for it");
  });

  it("names the closed places, archived, on one line", () => {
    expect(closedLine([])).toBeNull();
    expect(closedLine(["Garage / Box 09"])).toBe(
      "Also in Garage / Box 09 (archived).",
    );
  });
});

describe("Found by", () => {
  it("says how the item was found, the code apart from the words", () => {
    expect(foundByParts({ by: "barcode", text: "5012345678900" })).toEqual({
      before: "Found by its barcode",
      code: "5012345678900",
    });
    expect(foundByParts({ by: "label", text: "7K2Q9X" })).toEqual({
      before: "Found by its Bindex label",
      code: "7K2Q9X",
    });
    expect(foundByParts({ by: "store-code", text: "AB012" })).toEqual({
      before: "Found by its store code",
      code: "AB012",
    });
    expect(foundByParts({ by: "name" })).toEqual({
      before: "Found by name. Check it is the right item.",
      code: null,
    });
    expect(foundByParts(null)).toBeNull();
  });
});

describe("the chips of Where it goes", () => {
  it("has a chip per place with its quantity, then Another place…", () => {
    expect(placeChips([b2, bag2], b2)).toEqual([
      {
        value: b2.locationId,
        label: "Box 01 / B2",
        detail: "132",
        detailLabel: "132",
      },
      {
        value: bag2.locationId,
        label: "Box 07 / Bag 2",
        detail: "40",
        detailLabel: "40",
      },
      { value: OTHER_PLACE, label: "Another place…" },
    ]);
  });

  it("adds a chip for a place chosen with Another place…, marked new", () => {
    const chips = placeChips([b2], c4);
    expect(chips[1]).toEqual({
      value: c4.locationId,
      label: "Box 03 / C4",
      detail: "new",
      detailLabel: "new",
    });
    expect(chips.at(-1)?.value).toBe(OTHER_PLACE);
  });

  it("has only Another place… for an item with no place", () => {
    expect(placeChips([], null)).toEqual([
      { value: OTHER_PLACE, label: "Another place…" },
    ]);
  });
});

describe("chipsKeepingOwnName", () => {
  it("marks the last step of a path, with its separator, as the part that is never cut", () => {
    const chips = chipsKeepingOwnName([
      { value: "a", label: "Assortment box of small brass fittings / A1" },
      { value: "b", label: "Box 07 / Bag 2" },
      { value: "c", label: "Workshop" },
      { value: OTHER_PLACE, label: "Another place\u2026" },
    ]);
    expect(chips.map((chip) => chip.keep)).toEqual([
      " / A1",
      " / Bag 2",
      undefined,
      undefined,
    ]);
    // Every other field of the chip is kept, and the label stays whole.
    expect(chips[0]).toMatchObject({
      value: "a",
      label: "Assortment box of small brass fittings / A1",
    });
    expect(chips[2]).not.toHaveProperty("keep");
  });

  it("keeps only the last step when the path has several", () => {
    const [chip] = chipsKeepingOwnName([
      { label: "Shop / Bench / Box 01 / B2" },
    ]);
    expect(chip?.keep).toBe(" / B2");
  });
});

describe("the key of an Add, kept until the answer is known", () => {
  it("is the same for a retry within two minutes of an unknown answer, and new after a known one", () => {
    let n = 0;
    const keys = createTakeKeys(() => `key-${++n}`);
    const subject = putKeyOf("item", "place", 20);
    const first = keys.keyFor(subject, 0);
    keys.settle(subject, "unknown", 1000);
    expect(keys.keyFor(subject, 5000)).toBe(first);
    expect(keys.keyFor(subject, 1000 + KEY_REUSE_MS + 1)).not.toBe(first);
    const again = keys.keyFor(subject, 200_000);
    keys.settle(subject, "ok", 200_100);
    expect(keys.keyFor(subject, 200_200)).not.toBe(again);
  });

  it("is another key for another amount or place, which is why they are locked until an answer", () => {
    const keys = createTakeKeys(() => crypto.randomUUID());
    const one = keys.keyFor(putKeyOf("i", "l", 20), 0);
    expect(keys.keyFor(putKeyOf("i", "l", 40), 1)).not.toBe(one);
    expect(keys.keyFor(putKeyOf("i", "m", 20), 1)).not.toBe(one);
  });
});
