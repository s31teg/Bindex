import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { BarcodesView, type BarcodesViewProps } from "./item-barcodes";
import {
  addFlow,
  type BarcodeActions,
  type BarcodeRow,
  cameWords,
  NO_ANSWER,
  removeFlow,
  undoRemoveFlow,
} from "./item-barcodes-logic";

const noop = () => {};
const row = (over: Partial<BarcodeRow> = {}): BarcodeRow => ({
  id: "b1",
  text: "5012345678900",
  source: "scan",
  came: "Remembered in Put away, 30 Nov 2026",
  alsoOn: [],
  ...over,
});

const render = (over: Partial<BarcodesViewProps> = {}) =>
  renderToStaticMarkup(
    <BarcodesView
      rows={[row()]}
      archived={false}
      open={false}
      text=""
      error={null}
      busy={null}
      onOpen={noop}
      onCancel={noop}
      onText={noop}
      onSubmit={noop}
      onRemove={noop}
      {...over}
    />,
  );

describe("the words of a row", () => {
  it("say how it came and when, for each of the four sources", () => {
    const when = "12 Nov 2026";
    expect(cameWords("scan", when)).toBe("Remembered in Put away, 12 Nov 2026");
    expect(cameWords("photo", when)).toBe(
      "Read from its photo when it was added, 12 Nov 2026",
    );
    expect(cameWords("typed", when)).toBe("Typed in, 12 Nov 2026");
    expect(cameWords("api", when)).toBe("Added through the API, 12 Nov 2026");
  });
});

describe("the Barcodes card", () => {
  it("is a card under a level 2 heading with each barcode, how it came and a named Remove", () => {
    const html = render({
      rows: [
        row(),
        row({
          id: "b2",
          text: "0012345678905",
          source: "photo",
          came: cameWords("photo", "12 Nov 2026"),
        }),
      ],
    });
    expect(html).toMatch(/<h2[^>]*>Barcodes<\/h2>/);
    expect(html).toContain("5012345678900");
    expect(html).toContain("Remembered in Put away, 30 Nov 2026");
    expect(html).toContain(
      "Read from its photo when it was added, 12 Nov 2026",
    );
    expect(html).toContain('aria-label="Remove barcode 5012345678900"');
    expect(html).toContain('aria-label="Remove barcode 0012345678905"');
    // A 44 px button in a card (amendment 40), not a native-disabled one.
    expect(html).toMatch(/data-size="md"[^>]*>Remove<|>Remove<\/button>/);
    expect(html).not.toMatch(/<button[^>]*\sdisabled[=\s>]/);
    // The barcode is in the field role of the mono face.
    expect(html).toMatch(/type-mono-field[^"]*"[^>]*>5012345678900</);
  });

  it("lists the other items that carry the same barcode, each a link to its page", () => {
    const html = render({
      rows: [
        row({
          alsoOn: [
            { name: "Hex nut M4", href: "/i/7K2Q9X" },
            { name: "Wing nut M4", href: "/i/3H8M4R" },
          ],
        }),
      ],
    });
    expect(html).toContain("Also on");
    expect(html).toMatch(/<a[^>]*href="\/i\/7K2Q9X"[^>]*>Hex nut M4<\/a>/);
    expect(html).toMatch(/<a[^>]*href="\/i\/3H8M4R"[^>]*>Wing nut M4<\/a>/);
    // Each link is a 44 px target.
    expect(html).toMatch(
      /<a[^>]*min-h-11[^>]*href="\/i\/7K2Q9X"|<a[^>]*href="\/i\/7K2Q9X"[^>]*min-h-11/,
    );
  });

  it("says nothing about other items when there are none", () => {
    expect(render()).not.toContain("Also on");
  });

  it("has Add a barcode as a secondary 44 px button and no primary", () => {
    const html = render();
    expect(html).toMatch(
      /<button[^>]*data-size="md"[^>]*>Add a barcode<\/button>/,
    );
    expect(html).not.toContain("border-accent bg-accent");
  });

  it("says what to do when it holds nothing", () => {
    const html = render({ rows: [] });
    expect(html).toContain(
      "No barcodes yet. Scan one of its packets in Put away, or add one here.",
    );
    expect(html).toContain("Add a barcode");
    expect(html).not.toContain(">Remove<");
  });

  it("opens the field with a visible label, its help, a 16 px mono field and Cancel and Add", () => {
    const html = render({ open: true, text: "50123" });
    expect(html).toContain(">Barcode</label>");
    expect(html).toContain(
      "Type the digits under the bars, or scan them with a hand-held reader. Bindex never looks a barcode up anywhere.",
    );
    expect(html).toContain('maxLength="200"');
    expect(html).toContain('autoComplete="off"');
    expect(html).toContain('autoCorrect="off"');
    expect(html).toContain('enterKeyHint="done"');
    expect(html).toContain('value="50123"');
    expect(html).toContain(">Cancel<");
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*>Add<\/button>/);
    // Open, the card offers Add and Cancel instead of Add a barcode.
    expect(html).not.toContain("Add a barcode");
  });

  it("shows a refusal as an alert under the field", () => {
    const html = render({
      open: true,
      text: "heat insert",
      error:
        "That reads as words, not a barcode. Type the digits under the bars, or scan them.",
    });
    expect(html).toMatch(
      /<span role="alert">That reads as words, not a barcode\./,
    );
    expect(html).toContain('aria-invalid="true"');
  });

  it("an archived item keeps its rows and Remove and has no Add a barcode", () => {
    const html = render({ archived: true });
    expect(html).toContain("5012345678900");
    expect(html).toContain("Remove barcode 5012345678900");
    expect(html).not.toContain("Add a barcode");
    expect(html).not.toContain(">Barcode</label>");
    const none = render({ archived: true, rows: [] });
    expect(none).not.toContain("add one here");
    expect(none).not.toContain("Add a barcode");
  });

  it("holds the other buttons, not disabling them, while one press works", () => {
    const html = render({
      rows: [row(), row({ id: "b2", text: "BX-4417-M3" })],
      busy: { kind: "remove", id: "b1" },
    });
    // Both Remove buttons keep focus: aria-disabled, never the native attribute.
    expect(html.match(/aria-disabled="true"/g)?.length).toBe(2);
    expect(html).toContain('aria-busy="true"');
    expect(html).not.toMatch(/<button[^>]*\sdisabled[=\s>]/);
  });
});

function fakeActions(over: Partial<BarcodeActions> = {}) {
  const rows = [row()];
  const actions: BarcodeActions = {
    remember: vi.fn(async ({ text }) => ({
      ok: true as const,
      data: {
        added: true,
        barcodeId: "b1",
        text,
        name: "Heat-set insert M3×5×4",
        rows,
      },
    })),
    forget: vi.fn(async () => ({
      ok: true as const,
      data: {
        removed: { id: "b1", text: "5012345678900", source: "scan" as const },
        name: "Heat-set insert M3×5×4",
        rows: [],
      },
    })),
    ...over,
  };
  return actions;
}

describe("adding a barcode", () => {
  it("remembers the text as typed in, and says so", async () => {
    const actions = fakeActions();
    const outcome = await addFlow(actions, "item-1", " 5 012345 678900 ");
    expect(actions.remember).toHaveBeenCalledWith({
      itemId: "item-1",
      text: "5012345678900",
      source: "typed",
    });
    expect(outcome).toMatchObject({
      kind: "added",
      toast: {
        message: "Remembered 5012345678900 for Heat-set insert M3×5×4.",
        kind: "success",
      },
    });
  });

  it("says the item already has it, and changes nothing", async () => {
    const actions = fakeActions({
      remember: vi.fn(async ({ text }) => ({
        ok: true as const,
        data: {
          added: false,
          barcodeId: "b1",
          text,
          name: "Heat-set insert M3×5×4",
          rows: [row()],
        },
      })),
    });
    const outcome = await addFlow(actions, "item-1", "5012345678900");
    expect(outcome).toMatchObject({
      kind: "already",
      toast: {
        message: "Heat-set insert M3×5×4 already has 5012345678900.",
        kind: "info",
      },
    });
  });

  it("refuses each text barcodeKey refuses, with its sentence, without asking the server", async () => {
    const actions = fakeActions();
    const cases: [string, string][] = [
      ["   ", "Type or scan the barcode."],
      ["123", "A barcode has at least 4 characters."],
      ["1".repeat(65), "Bindex keeps barcodes of up to 64 characters."],
      [
        "7K2Q9X",
        "That reads as a Bindex code, so a scan would take it for a label. Bindex cannot remember it as a barcode.",
      ],
      ["https://shop.example.net/p/1", "That is a web address, not a barcode."],
      [
        "heat insert",
        "That reads as words, not a barcode. Type the digits under the bars, or scan them.",
      ],
      ["abc€1234", "That has characters no barcode uses."],
    ];
    for (const [text, message] of cases) {
      expect(await addFlow(actions, "item-1", text)).toEqual({
        kind: "refused",
        message,
      });
    }
    expect(actions.remember).not.toHaveBeenCalled();
  });

  it("shows the server's sentence when it refuses (archived, 20 barcodes, no such item)", async () => {
    const actions = fakeActions({
      remember: vi.fn(async () => ({
        ok: false as const,
        error: {
          message:
            "Heat-set insert M3×5×4 already has 20 barcodes. Remove one before adding another.",
        },
      })),
    });
    expect(await addFlow(actions, "item-1", "5012345678900")).toEqual({
      kind: "refused",
      message:
        "Heat-set insert M3×5×4 already has 20 barcodes. Remove one before adding another.",
    });
  });

  it("says so when the server does not answer at all", async () => {
    const actions = fakeActions({
      remember: vi.fn(async () => {
        throw new Error("offline");
      }),
    });
    expect(await addFlow(actions, "item-1", "5012345678900")).toEqual({
      kind: "refused",
      message: NO_ANSWER,
    });
  });
});

describe("removing a barcode and its Undo", () => {
  it("removes at once, says which barcode left which item, and keeps what the Undo needs", async () => {
    const actions = fakeActions();
    const outcome = await removeFlow(actions, "item-1", "b1");
    expect(actions.forget).toHaveBeenCalledWith({
      itemId: "item-1",
      barcodeId: "b1",
    });
    expect(outcome).toEqual({
      kind: "removed",
      rows: [],
      toast: {
        message: "Removed barcode 5012345678900 from Heat-set insert M3×5×4.",
      },
      undo: { text: "5012345678900", source: "scan" },
    });
  });

  it("the Undo remembers the barcode again with the removed row's own text and source", async () => {
    const actions = fakeActions({
      forget: vi.fn(async () => ({
        ok: true as const,
        data: {
          removed: {
            id: "b2",
            text: "0012345678905",
            source: "photo" as const,
          },
          name: "Heat-set insert M3×5×4",
          rows: [],
        },
      })),
    });
    const removed = await removeFlow(actions, "item-1", "b2");
    if (removed.kind !== "removed") throw new Error("not removed");
    const again = await undoRemoveFlow(actions, "item-1", removed.undo);
    expect(actions.remember).toHaveBeenCalledWith({
      itemId: "item-1",
      text: "0012345678905",
      source: "photo",
    });
    expect(again.kind).toBe("added");
  });

  it("says why when the barcode is no longer on the item, and when the server does not answer", async () => {
    const gone = fakeActions({
      forget: vi.fn(async () => ({
        ok: false as const,
        error: { message: "That barcode is no longer on this item." },
      })),
    });
    expect(await removeFlow(gone, "item-1", "b1")).toEqual({
      kind: "refused",
      message: "That barcode is no longer on this item.",
    });
    const silent = fakeActions({
      forget: vi.fn(async () => {
        throw new Error("offline");
      }),
    });
    expect(await removeFlow(silent, "item-1", "b1")).toEqual({
      kind: "refused",
      message: NO_ANSWER,
    });
  });
});
