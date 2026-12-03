import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Note } from "@/components/printing/note";
import { isAriaDisabled, isDisabled } from "@/components/ui/test-utils";
import {
  b2,
  bag2,
  c4,
  insertItem,
  printerLabel,
  putView,
} from "./put-away-fixtures";
import { PutAwayFrame, type PutAwayFrameProps } from "./put-away-sheet";
import type { PutAwayView, PutPlace } from "./types";

vi.mock("@/app/(app)/scan/actions", () => ({
  forgetPairing: async () => ({ ok: false }),
  putAwayStock: async () => ({ ok: false }),
  putAwayViewAction: async () => ({ ok: false }),
  putPlaces: async () => ({ ok: false }),
  undoFromScan: async () => ({ ok: false }),
}));
vi.mock("@/app/(app)/labels/actions", () => ({
  calibrateForRollAction: async () => ({ ok: false }),
  printLabelAction: async () => ({ ok: false }),
  setRollAction: async () => ({ ok: false }),
}));
vi.mock("@/app/(app)/places/actions", () => ({
  loadBoxMap: async () => ({ ok: false }),
}));

const noop = () => {};

function frame(over: Partial<PutAwayFrameProps> = {}): string {
  const view = over.view ?? putView();
  return renderToStaticMarkup(
    <PutAwayFrame
      open
      onClose={noop}
      view={view}
      target={view.target}
      amount={view.start.amount}
      over={false}
      phase="editing"
      unknown={false}
      status={{ kind: "none", text: "" }}
      picker={{
        open: false,
        places: null,
        failed: false,
        error: null,
        pending: null,
      }}
      print={{ note: null, busy: false, printedHere: 0 }}
      onAmount={noop}
      onOverMax={noop}
      onTarget={noop}
      onAnotherPlace={noop}
      onPickPlace={noop}
      onUsePlace={noop}
      onScanWhere={noop}
      onAdd={noop}
      onPrint={noop}
      onNote={noop}
      onRollSaved={noop}
      onDone={noop}
      {...over}
    />,
  );
}

/** The text of the markup: tags dropped, white space folded. */
const words = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const tag = (html: string, pattern: RegExp) => html.match(pattern)?.[0] ?? "";
const footer = (html: string) =>
  html.match(/data-modal-footer=""[^>]*>([\s\S]*)<\/div><\/dialog>/)?.[1] ?? "";
const primaries = (html: string) =>
  html.match(/border-accent bg-accent/g) ?? [];

describe("a chosen picture in the put-away item row (amendment 48)", () => {
  const coupling = {
    ...insertItem,
    name: "Coupling nut",
    spec: "M4",
    material: null,
  };

  it("a chosen drawing replaces the photo frame, on a name Bindex does not read", () => {
    const html = frame({
      view: putView({
        item: {
          ...coupling,
          pictureChoice: {
            source: "drawing",
            drawing: {
              type: "nut",
              thread: "M4",
              length: null,
              outerDiameter: null,
              material: "steel",
            },
          },
        },
      }),
    });
    expect(html).toContain("<picture");
    expect(html).toContain("type=nut&amp;thread=M4");
  });

  it("with no choice the same name has no picture, and a chosen none shows the photo frame for a part Bindex draws", () => {
    expect(frame({ view: putView({ item: coupling }) })).not.toContain(
      "<picture",
    );
    expect(frame()).toContain("<picture");
    const none = frame({
      view: putView({
        item: { ...insertItem, pictureChoice: { source: "none" } },
      }),
    });
    expect(none).not.toContain("<picture");
  });
});

describe("M31 before Add", () => {
  const html = frame();

  it("says where it goes first, in the words of 11.3, with the place's own name in display", () => {
    const text = words(html);
    expect(text).toContain("Put away");
    expect(text.indexOf("Goes in")).toBeLessThan(
      text.indexOf("How many came in"),
    );
    expect(html).toMatch(/<h3 class="type-h2[^"]*"[^>]*>Box 01<\/h3>/);
    expect(html).toMatch(/<p class="type-display[^"]*"[^>]*>B2<\/p>/);
    expect(text).toContain("Office / Shelf A / Box 01 / B2");
    // Read as one sentence; the lines of the block are hidden from a screen reader.
    expect(text).toContain(
      "Goes in Box 01, B2. Office / Shelf A / Box 01 / B2.",
    );
    expect(
      tag(html, /<div aria-hidden="true" class="flex flex-col">/),
    ).not.toBe("");
    // The place is never Index Blue.
    expect(html).not.toMatch(/type-display[^"]*text-accent/);
  });

  it("is the item as one link, found by its barcode, with the number in the code role", () => {
    expect(html).toContain('aria-label="Open Heat-set insert M3×5×4"');
    expect(html).toContain('href="/i/7K2Q9X"');
    expect(html).toMatch(
      /Found by its barcode <span class="type-code[^"]*">5012345678900<\/span>/,
    );
  });

  it("links to the map for a compartment, named with its place", () => {
    expect(html).toContain('aria-label="Show on the map: Box 01 / B2"');
    expect(html).toContain('href="/places/BX01B2"');
    expect(words(html)).toContain("Show on the map");
  });

  it("says how many are there now, and the chips carry each place with its quantity", () => {
    expect(words(html)).toContain("132 in B2 now");
    expect(html).toContain('aria-label="Box 01 / B2, 132"');
    expect(html).toMatch(/<legend class="sr-only">Where it goes<\/legend>/);
    expect(words(html)).toContain("Another place…");
  });

  it("has the stepper How many came in at the pack, with its named buttons and its help", () => {
    expect(html).toContain('aria-label="One pack fewer"');
    expect(html).toContain('aria-label="One pack more"');
    expect(html).toContain('aria-valuenow="20"');
    expect(html).toContain('aria-valuemax="100000"');
    expect(words(html)).toContain("A pack is 20.");
    expect(html).toMatch(/<label for="[^"]+">How many came in<\/label>/);
  });

  it("has the label line, a section named by its eyebrow, with its 44 px Print button", () => {
    expect(html).toContain('<section aria-labelledby="put-label-title"');
    expect(words(html)).toContain(
      "Kept in bags of 20, so each new bag needs a label.",
    );
    const print = tag(html, /<button[^>]*data-print-size="35x15"[^>]*>/);
    expect(print).toContain('data-size="md"');
    expect(words(html)).toContain("Print 1 label");
  });

  it("has one primary, Add 20 to Box 01 / B2, 52 px and full width, in the sheet's footer", () => {
    expect(primaries(html)).toHaveLength(1);
    const ending = footer(html);
    expect(ending).toContain("Add 20 to Box 01 / B2");
    const add = tag(ending, /<button[^>]*data-put="add"[^>]*>/);
    expect(add).toContain('data-size="lg"');
    expect(add).toContain("w-full");
    expect(isAriaDisabled(add)).toBe(false);
    expect(isDisabled(add)).toBe(false);
  });

  it("has one status region that is always there, and focus can be put on it", () => {
    const status = tag(html, /<div[^>]*data-put="status"[^>]*>/);
    expect(status).toContain('role="status"');
    expect(status).toContain('tabindex="-1"');
  });

  it("keeps the status line in the footer, above the ending row, and out of the scrolling content (L11)", () => {
    const at = html.indexOf('data-put="status"');
    expect(at).toBeGreaterThan(html.indexOf('data-modal-footer=""'));
    expect(at).toBeLessThan(html.indexOf('data-put="add"'));
    // Empty, it takes no room at all: no height, no margin.
    const status = tag(html, /<div[^>]*data-put="status"[^>]*>/);
    expect(status).not.toContain("min-h-11");
    expect(status).not.toContain("mb-2");
    // It is the same one element: a status region that focus can reach.
    expect(html.match(/data-put="status"/g)).toHaveLength(1);
  });

  it("gives the status line its row and a gap above the ending only when it says something", () => {
    const said = frame({
      status: { kind: "alert", text: "Choose where it goes first." },
    });
    const status = tag(said, /<div[^>]*data-put="status"[^>]*>/);
    expect(status).toContain('role="alert"');
    expect(status).toContain("min-h-11");
    expect(status).toContain("mb-2");
    const inFooter = footer(said);
    expect(words(inFooter)).toMatch(
      /^Choose where it goes first\. Add 20 to Box 01 \/ B2/,
    );
  });

  it("states LOW and OUT in words beside the glyph, never colour alone", () => {
    const low = frame({
      view: putView({ item: { ...insertItem, state: "low", quantity: 6 } }),
    });
    expect(words(low)).toContain("Low · min 20");
    const out = frame({
      view: putView({ item: { ...insertItem, state: "out", quantity: 0 } }),
    });
    expect(words(out)).toContain("Out");
  });

  it("says DEFAULT in the quantity line's chip when the minimum is the default minimum", () => {
    const view = putView({
      item: {
        ...insertItem,
        state: "low",
        quantity: 6,
        min: 10,
        minByDefault: true,
      },
    });
    const html = frame({ view });
    expect(words(html)).toContain("Low · default 10");
    expect(words(html)).not.toContain("Low · min");
  });

  it("names the closed places, archived", () => {
    const closed = frame({ view: putView({ closed: ["Garage / Box 09"] }) });
    expect(words(closed)).toContain("Also in Garage / Box 09 (archived).");
  });

  it("opens the place picker under the chips, with its help", () => {
    const open = frame({
      picker: {
        open: true,
        places: [],
        failed: false,
        error: null,
        pending: null,
      },
    });
    expect(words(open)).toContain("Another place");
    expect(words(open)).toContain(
      "Where this packet goes. It becomes one of its places too.",
    );
    const loading = frame({
      picker: {
        open: true,
        places: null,
        failed: false,
        error: null,
        pending: null,
      },
    });
    expect(words(loading)).toContain("Loading the places…");
    const refused = frame({
      picker: {
        open: true,
        places: [],
        failed: false,
        pending: null,
        error:
          "That place cannot take stock: it is archived or inside an archived place. Choose another.",
      },
    });
    expect(refused).toMatch(/role="alert"[^>]*>That place cannot take stock/);
    // A drawer with a grid of bins waits for Use <drawer> or a tap on a bin.
    const drawer = frame({
      picker: {
        open: true,
        places: [],
        failed: false,
        error: null,
        pending: { id: "d", path: "Garage / Drawer 2" },
      },
    });
    expect(words(drawer)).toContain("Use Garage / Drawer 2");
    expect(words(open)).not.toContain("Use ");
  });
});

describe("M31 with several places, or a chosen new one", () => {
  it("draws a chip for each place with the target chosen, and the stepper words follow the target", () => {
    const view = putView({ places: [b2, bag2], target: b2 });
    const html = frame({ view });
    expect(html).toContain('aria-label="Box 01 / B2, 132"');
    expect(html).toContain('aria-label="Box 07 / Bag 2, 40"');
    expect(
      tag(html, /<button[^>]*aria-label="Box 01 \/ B2, 132"[^>]*>/),
    ).toContain('aria-pressed="true"');
    expect(
      tag(html, /<button[^>]*aria-label="Box 07 \/ Bag 2, 40"[^>]*>/),
    ).toContain('aria-pressed="false"');
    // Going into a bag, the item's bags are packets.
    const inBag = frame({ view, target: bag2 });
    expect(words(inBag)).toContain(
      "Kept in packets of 20 with a label each, so each new packet needs one.",
    );
    expect(words(inBag)).toContain("Add 20 to Box 07 / Bag 2");
    expect(words(inBag)).toContain("Open Bag 2");
    expect(inBag).not.toContain("Show on the map");
  });

  it("shows a place chosen with Another place… as a chip marked new, and says it is a new place for it", () => {
    const view = putView({ places: [b2], target: c4 });
    const html = frame({ view });
    expect(html).toContain('aria-label="Box 03 / C4, new"');
    expect(words(html)).toContain("0 in C4 now · a new place for it");
    expect(words(html)).toContain("Add 20 to Box 03 / C4");
  });
});

describe("M31 with no place yet", () => {
  const view = putView({
    places: [],
    target: null,
    foundBy: { by: "label", text: "7K2Q9X" },
  });
  const html = frame({ view });

  it("asks for one, with the two ways, and no quantity line or chips", () => {
    const text = words(html);
    expect(text).toContain("No place yet");
    expect(text).toContain(
      "Choose where it lives. This packet goes there, and so will the next one.",
    );
    expect(text).toContain("Scan where it goes");
    expect(text).toContain("Choose a place");
    expect(text).not.toContain("in B2 now");
    expect(html).not.toContain('data-put="chips"');
    expect(html).toContain("lucide-scan-line");
  });

  it("keeps the stepper and the label line, and its Add reads Add 20, unavailable but not disabled", () => {
    expect(words(html)).toContain("How many came in");
    expect(words(html)).toContain("Kept in bags of 20");
    const add = tag(footer(html), /<button[^>]*data-put="add"[^>]*>/);
    expect(words(footer(html))).toContain("Add 20");
    expect(isAriaDisabled(add)).toBe(true);
    expect(isDisabled(add)).toBe(false);
  });

  it("makes the two buttons 52 px, full width", () => {
    const where = tag(
      html,
      /<button[^>]*>(?:(?!<\/button>)[\s\S])*Scan where it goes/,
    );
    expect(where).toContain('data-size="lg"');
    expect(where).toContain("w-full");
  });
});

describe("M31 of a tool", () => {
  it("steps by one with no help, and follows the not-bagged label rows", () => {
    const tool = putView({
      item: { ...insertItem, kind: "tool", spec: null, name: "Pliers" },
      start: { amount: 1, step: 1, from: "one" },
      label: { ...printerLabel, bagSize: null },
    });
    const html = frame({ view: tool });
    expect(html).toContain('aria-label="One fewer"');
    expect(html).toContain('aria-label="One more"');
    expect(words(html)).not.toContain("A pack is");
    expect(words(html)).toContain("Bindex has no record of a label for it.");
    expect(words(html)).toContain("Print label");
    expect(words(html)).toContain("Add 1 to Box 01 / B2");
  });
});

describe("M31 of an archived item", () => {
  const view = putView({ item: { ...insertItem, archived: true } });
  const html = frame({ view });

  it("says so, with Open item as the ending row and no place block, stepper, label line or Add", () => {
    expect(words(html)).toContain(
      "Heat-set insert M3×5×4 is archived. Restore it from its page to put stock away.",
    );
    expect(words(footer(html))).toBe("Open item");
    expect(tag(footer(html), /<a[^>]*>/)).toContain('data-size="lg"');
    expect(html).not.toContain("How many came in");
    expect(html).not.toContain("Goes in");
    expect(html).not.toContain('aria-labelledby="put-label-title"');
    expect(html).not.toContain('data-put="add"');
  });
});

describe("the amount", () => {
  it("shows its sentence under the stepper and makes Add read Add and be unavailable", () => {
    for (const over of [
      { amount: 0, over: false },
      { amount: 20, over: true },
    ]) {
      const html = frame(over);
      expect(html).toMatch(
        /role="alert"[^>]*>Enter an amount from 1 to 100,000\./,
      );
      const add = tag(footer(html), /<button[^>]*data-put="add"[^>]*>/);
      expect(words(footer(html))).toBe("Add");
      expect(isAriaDisabled(add)).toBe(true);
      expect(isDisabled(add)).toBe(false);
    }
  });

  it("is in no form: Enter in the amount field does nothing", () => {
    expect(frame()).not.toContain("<form");
  });

  it("follows the stepper in the label line: 37 of 20 is two labels, in words", () => {
    const html = frame({ amount: 37 });
    expect(words(html)).toContain(
      "Kept in bags of 20: this makes 1 full bag and 1 of 17. Each label says 20.",
    );
    expect(words(html)).toContain("Print 2 labels");
    expect(words(html)).toContain("Add 37 to Box 01 / B2");
  });
});

describe("while an Add has no known answer", () => {
  it("locks the chips and the stepper and says why, and keeps Add", () => {
    const html = frame({
      view: putView({ places: [b2, bag2] }),
      unknown: true,
      status: {
        kind: "alert",
        text: "No answer from Bindex. It may or may not have been added. Press Add again: within two minutes it is not added twice.",
      },
    });
    expect(words(html)).toContain(
      "Kept as it was until Bindex answers, so it is not added twice.",
    );
    // The stepper's three controls are disabled, with nothing focused in them; the chips are static.
    expect(
      isDisabled(tag(html, /<button[^>]*aria-label="One pack fewer"[^>]*>/)),
    ).toBe(true);
    expect(isDisabled(tag(html, /<input[^>]*role="spinbutton"[^>]*>/))).toBe(
      true,
    );
    expect(html).not.toMatch(/<button[^>]*aria-label="Box 01 \/ B2, 132"/);
    expect(html).toContain('aria-current="true"');
    expect(tag(html, /<div[^>]*data-put="status"[^>]*>/)).toContain(
      'role="alert"',
    );
    const add = tag(footer(html), /<button[^>]*data-put="add"[^>]*>/);
    expect(isDisabled(add)).toBe(false);
    expect(isAriaDisabled(add)).toBe(false);
  });

  it("is unlocked and says nothing of the sort when the answer is known", () => {
    const html = frame({ view: putView({ places: [b2, bag2] }) });
    expect(words(html)).not.toContain("Kept as it was");
    expect(html).toContain('aria-pressed="true"');
  });
});

describe("Adding", () => {
  it("reads Adding… on a button that is aria-disabled, not disabled, so focus stays on it", () => {
    const html = frame({ phase: "adding" });
    const add = tag(footer(html), /<button[^>]*data-put="add"[^>]*>/);
    expect(words(footer(html))).toContain("Adding…");
    expect(isAriaDisabled(add)).toBe(true);
    expect(isDisabled(add)).toBe(false);
  });
});

describe("M31 after Add, with a label still wanted", () => {
  const view = putView();
  const html = frame({
    view,
    phase: "added",
    status: {
      kind: "done",
      text: "Added 20 to Box 01 / B2. 152 there now.",
      undo: noop,
    },
  });

  it("says what was added, with Undo, in the one status line", () => {
    const status =
      html.match(/<div[^>]*data-put="status"[\s\S]*?<\/div>/)?.[0] ?? "";
    expect(words(status)).toContain("Added 20 to Box 01 / B2. 152 there now.");
    expect(words(status)).toContain("Undo");
    expect(status).toContain("lucide-undo-2");
  });

  it("draws the sentence as the green note, with its Undo inside at 52 px like every button in a sheet's footer (amendment 40)", () => {
    const status =
      html.match(/<div[^>]*data-put="status"[\s\S]*?<\/button>/)?.[0] ?? "";
    const region = tag(status, /<div[^>]*data-put="status"[^>]*>/);
    expect(region).toContain("bg-ok-fill");
    expect(region).toContain("text-on-ok-fill");
    expect(region).toContain('role="status"');
    expect(region).toContain('aria-atomic="true"');
    expect(status).toContain("lucide-check");
    const undo = tag(status, /<button[^>]*>/);
    expect(undo).toContain("h-13");
    expect(undo).toContain("border-on-ok-fill");
    expect(undo).not.toContain("h-11");
    // The other buttons of the footer keep their 52 px: Done and Print 1 label.
    const sizes = [...footer(html).matchAll(/data-size="(\w+)"/g)].map(
      (m) => m[1],
    );
    expect(sizes).toEqual(["lg", "lg"]);
  });

  it("ends with Done and Print 1 label side by side, both 52 px, and Print is the one primary", () => {
    // The status line sits above the ending row in the same footer (L11): the row is what follows it.
    const ending = footer(html).replace(
      /<div[^>]*data-put="status"[\s\S]*?<\/div>/,
      "",
    );
    expect(words(ending)).toBe("Done Print 1 label");
    const sizes = [...ending.matchAll(/data-size="(\w+)"/g)].map((m) => m[1]);
    expect(sizes).toEqual(["lg", "lg"]);
    expect(primaries(html)).toHaveLength(1);
    expect(tag(ending, /<button[^>]*data-put="done"[^>]*>/)).not.toContain(
      "border-accent",
    );
    expect(ending).not.toContain('data-put="add"');
  });

  it("keeps the label line's sentence and loses its own button", () => {
    const section =
      html.match(
        /<section aria-labelledby="put-label-title"[\s\S]*?<\/section>/,
      )?.[0] ?? "";
    expect(words(section)).toContain(
      "Kept in bags of 20, so each new bag needs a label.",
    );
    expect(section).not.toContain("<button");
  });

  it("lets the chips and the stepper give way to the status line", () => {
    expect(html).not.toContain("How many came in");
    expect(html).not.toContain('data-put="chips"');
    expect(html).not.toContain('role="spinbutton"');
    // Where it went is still said.
    expect(words(html)).toContain("Goes in");
  });

  it("asks for the difference after a print from the sheet", () => {
    const more = frame({
      view,
      phase: "added",
      amount: 40,
      print: { note: null, busy: false, printedHere: 1 },
    });
    expect(words(footer(more))).toBe("Done Print 1 more label");
  });

  it("ends with Done alone once the prints cover what is wanted, and for a label that cannot be printed", () => {
    const covered = frame({
      view,
      phase: "added",
      print: { note: null, busy: false, printedHere: 1 },
    });
    expect(words(footer(covered))).toBe("Done");
    expect(primaries(covered)).toHaveLength(0);
    const none = frame({
      view: putView({
        label: { ...printerLabel, print: { kind: "no-address" } },
      }),
      phase: "added",
    });
    expect(words(footer(none))).toBe("Done");
  });
});

describe("the sent bar", () => {
  const sent: Note = {
    tone: "ok",
    text: "Label sent to Workshop Zebra (192.0.2.10:9100).",
    details: [
      "The printer does not confirm a print: check the label that came out.",
    ],
    sent: { short: "Label sent to Workshop Zebra." },
  };

  it("before Add is the Label card's: the whole sentence and its detail, and the button becomes Print again", () => {
    const html = frame({ print: { note: sent, busy: false, printedHere: 1 } });
    expect(words(html)).toContain(
      "Label sent to Workshop Zebra (192.0.2.10:9100).",
    );
    expect(words(html)).toContain("The printer does not confirm a print");
    expect(words(html)).toContain("Print again");
    expect(html).toContain("bg-ok-fill");
    expect(words(html)).not.toContain("Keep open");
  });

  it("after Add is the popup's: the short sentence", () => {
    const html = frame({
      phase: "added",
      print: { note: sent, busy: false, printedHere: 1 },
    });
    expect(words(html)).toContain("Label sent to Workshop Zebra.");
    expect(words(html)).not.toContain("The printer does not confirm a print");
  });

  it("is only ever green for a sent label: a failure is an alert with Open waiting labels", () => {
    const failed: Note = {
      tone: "fail",
      text: "Label not sent. Could not connect to Workshop Zebra (192.0.2.10:9100).",
      details: [
        "The unsent labels are waiting. Nothing is sent again by itself.",
      ],
      link: { href: "/labels", label: "Open waiting labels" },
    };
    const html = frame({
      print: { note: failed, busy: false, printedHere: 1 },
    });
    expect(html).not.toContain("bg-ok-fill");
    expect(html).toMatch(/role="alert"/);
    expect(words(html)).toContain("Open waiting labels");
  });

  it("names the printer on the button while it sends", () => {
    const html = frame({ print: { note: null, busy: true, printedHere: 0 } });
    expect(words(html)).toContain("Sending to Workshop Zebra…");
    const busy = tag(html, /<button[^>]*data-print-size="35x15"[^>]*>/);
    expect(isAriaDisabled(busy)).toBe(true);
    expect(isDisabled(busy)).toBe(false);
  });
});

describe("the label line when nothing prints by the printer", () => {
  it("with no printer, the case's own words are a link to the browser print page with the copies", () => {
    const view = putView({
      label: {
        ...printerLabel,
        print: {
          kind: "browser",
          href: "/labels/print?item=7K2Q9X&size=35x15",
        },
      },
    });
    const html = frame({ view, amount: 40 });
    expect(html).toContain(
      'href="/labels/print?item=7K2Q9X&amp;size=35x15&amp;copies=2"',
    );
    expect(words(html)).toContain("Print 2 labels");
    expect(html).not.toContain("data-print-size");
  });

  it("with no public address, shows the label block's notice and no button", () => {
    const html = frame({
      view: putView({
        label: { ...printerLabel, print: { kind: "no-address" } },
      }),
    });
    expect(words(html)).toContain("Labels cannot be printed yet.");
    expect(words(html)).toContain("Set the label address");
    expect(html).not.toContain("data-print-size");
  });

  it("with a QR code that cannot be made, shows the label block's notice, its warnings and no button", () => {
    const html = frame({
      view: putView({
        label: {
          ...printerLabel,
          print: {
            kind: "unmakeable",
            warnings: ["The address is too long for a QR code."],
          },
        },
      }),
    });
    expect(words(html)).toContain("This label cannot be printed yet.");
    expect(words(html)).toContain("The address is too long for a QR code.");
    expect(words(html)).toContain("Change the label address");
    expect(html).not.toContain("data-print-size");
  });

  it("with a first label already waiting in Labels, links to Labels and prints nothing", () => {
    const view = putView({
      label: { ...printerLabel, bagSize: null, waiting: 1 },
    });
    const html = frame({ view });
    expect(words(html)).toContain(
      "Its label is waiting in Labels and has not been sent.",
    );
    expect(html).toContain('href="/labels"');
    expect(words(html)).toContain("Open waiting labels");
    expect(html).not.toContain("data-print-size");
  });
});

describe("the read of a view built for the sheet", () => {
  it("never shows a quantity of the label in a sentence that is not about the bag size", () => {
    const view: PutAwayView = putView({
      label: {
        ...printerLabel,
        bagSize: null,
        lastSent: { on: "12 Nov 2026", how: "sent" },
      },
    });
    const html = frame({ view });
    expect(words(html)).toContain(
      "Label sent 12 Nov 2026. Print another only if it is missing.",
    );
    expect(words(html)).toContain("Print again");
    expect(words(footer(html))).toContain("Add 20 to Box 01 / B2");
  });
});

describe("the footer stays in view (the lead's decision D1)", () => {
  // The sheet is about 1000 px tall: its ending row is the shell's own sticky
  // footer, so Add (or Done and Print) is in view when the sheet opens and the
  // content scrolls under it. Nothing else of the shell is changed.
  const stuck = /data-modal-footer="" class="[^"]*\bsticky bottom-0\b/;

  it("sticks the ending row before Add, with Add in it", () => {
    const html = frame();
    expect(html).toMatch(stuck);
    expect(html).toContain("scroll-pb-28");
    expect(footer(html)).toContain("Add 20 to Box 01 / B2");
  });

  it("sticks it after Add, with Done and Print, and for a sheet with no place", () => {
    expect(
      frame({
        phase: "added",
        status: { kind: "done", text: "Added 20.", undo: noop },
      }),
    ).toMatch(stuck);
    const none = putView({ places: [], target: null });
    expect(frame({ view: none, target: null })).toMatch(stuck);
  });

  it("sticks the archived sheet's Open item row too", () => {
    const view = putView({ item: { ...insertItem, archived: true } });
    expect(frame({ view })).toMatch(stuck);
  });
});

describe("long names (a place or an item the owner named at length)", () => {
  const longPlace: PutPlace = {
    ...b2,
    name: "Upper shelf above the long bench beside the window",
    parent: "Garage",
    path: "House / Garage / Upper shelf above the long bench beside the window",
    short: "Garage / Upper shelf above the long bench beside the window",
    link: "page",
    kind: "shelf",
  };
  const longName =
    "Heat-set threaded insert for thermoplastic prints, knurled body";
  const view = putView({
    item: { ...insertItem, name: longName },
    places: [longPlace],
    target: longPlace,
  });
  const html = frame({ view });

  it("lets Add's words wrap, so the amount is always on the button", () => {
    const add = tag(footer(html), /<button[^>]*data-put="add"[^>]*>/);
    expect(add).toContain("whitespace-normal");
    expect(add).toContain("min-h-13");
    expect(add).not.toMatch(/ h-13 /);
    expect(add).not.toContain("whitespace-nowrap");
    expect(words(footer(html))).toContain(
      "Add 20 to Garage / Upper shelf above the long bench beside the window",
    );
  });

  it("lets the link to the place wrap and never leave the sheet", () => {
    const link = tag(html, /<a[^>]*aria-label="Open Upper shelf[^>]*>/);
    expect(link).toContain("whitespace-normal");
    expect(link).toContain("max-w-full");
  });

  it("cuts a chip's label, not its quantity, and shows the item's name whole", () => {
    // The path is cut first; the place's own name is the part that is kept (R2).
    expect(html).toContain(
      '<span class="min-w-0 shrink-[1000] truncate">Garage</span><span class="min-w-0 shrink truncate whitespace-pre"> / Upper shelf',
    );
    expect(html).toContain(
      'aria-label="Garage / Upper shelf above the long bench beside the window, 132"',
    );
    const name = tag(
      html,
      new RegExp(`<span class="[^"]*">${longName}</span>`),
    );
    expect(name).not.toBe("");
    expect(name).not.toContain("truncate");
    expect(name).toContain("break-words");
  });
});

describe("the label line after a failed press", () => {
  it("shows the waiting sentence and no print button when the copies wait in Labels", () => {
    const html = frame({
      print: {
        note: {
          tone: "fail",
          text: "Label not sent.",
          link: { href: "/labels", label: "Open waiting labels" },
        },
        busy: false,
        printedHere: 1,
        queuedHere: 1,
      },
      view: putView({ label: { ...printerLabel, bagSize: null } }),
    });
    expect(words(html)).toContain(
      "Its label is waiting in Labels and has not been sent.",
    );
    expect(tag(html, /<button[^>]*data-print-size="35x15"[^>]*>/)).toBe("");
    expect(words(html)).not.toContain("Print again");
  });
});

describe("the green note (the status line when something has just succeeded)", () => {
  const region = (html: string) =>
    tag(html, /<div[^>]*data-put="status"[^>]*>/);
  const inside = (html: string) =>
    html.match(/<div[^>]*data-put="status"[\s\S]*?<\/div>/)?.[0] ?? "";

  it.each([
    ["Remembered 5012345678900 for this item.", noop],
    ["Bindex no longer pairs 5012345678900 with this item.", undefined],
    ["Added 20 to Box 01 / B2. 152 there now.", noop],
    ["Undone. 132 in B2 now.", undefined],
    ["Undone.", undefined],
  ])("draws %j as the green bar with the Check icon, one live region, no Index Blue", (text, undo) => {
    const html = frame({
      status: { kind: "done", text, undo },
    });
    const tagged = region(html);
    expect(tagged).toContain('role="status"');
    expect(tagged).toContain('aria-atomic="true"');
    expect(tagged).toContain('tabindex="-1"');
    expect(tagged).toContain("bg-ok-fill");
    expect(tagged).toContain("text-on-ok-fill");
    expect(tagged).toContain("min-h-13");
    expect(tagged).toContain("rounded-md");
    expect(tagged).toContain("outline-none");
    expect(tagged).not.toContain("accent");
    expect(html.match(/data-put="status"/g)).toHaveLength(1);
    const said = inside(html);
    expect(said).toContain("lucide-check");
    expect(words(said)).toContain(text);
    expect(said).toContain("type-body-strong");
    // The sentence is the words; the green is never the only sign.
    expect(said).not.toContain("type-small");
  });

  it("has the Undo inside the note when there is one, and none when there is not", () => {
    const withUndo = inside(
      frame({ status: { kind: "done", text: "Added 20.", undo: noop } }),
    );
    expect(withUndo).toContain("lucide-undo-2");
    expect(words(withUndo)).toContain("Undo");
    const without = inside(
      frame({ status: { kind: "done", text: "Undone.", undo: undefined } }),
    );
    expect(without).not.toContain("<button");
  });

  it("keeps a plain status ink at the small size, with no icon and no green", () => {
    const html = frame({
      status: {
        kind: "status",
        text: "Bindex already pairs 5012345678900 with this item.",
      },
    });
    const tagged = region(html);
    expect(tagged).toContain("type-small");
    expect(tagged).toContain("text-ink");
    expect(tagged).not.toContain("bg-ok-fill");
    expect(tagged).toContain('role="status"');
    expect(inside(html)).not.toContain("lucide-check");
  });

  it("keeps an alert ink with role alert and a ghost retry Undo, never green", () => {
    const html = frame({
      status: { kind: "alert", text: "Could not undo.", undo: noop },
    });
    const tagged = region(html);
    expect(tagged).toContain('role="alert"');
    expect(tagged).not.toContain("bg-ok-fill");
    expect(inside(html)).not.toContain("lucide-check");
    expect(inside(html)).toContain('data-size="lg"');
  });

  it("takes no room when it says nothing", () => {
    const tagged = region(frame());
    expect(tagged).not.toContain("bg-ok-fill");
    expect(tagged).not.toContain("min-h-13");
    expect(tagged).not.toContain("mb-2");
  });

  it("leaves a gap above the ending row, as the plain line does", () => {
    const tagged = region(
      frame({ status: { kind: "done", text: "Undone.", undo: undefined } }),
    );
    expect(tagged).toContain("mb-2");
  });
});
