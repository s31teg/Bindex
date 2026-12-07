import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OK_BAR, ON_OK_BUTTON } from "@/components/ui/toast";
import { layoutFor, PART_TEMPLATE } from "@/lib/labels";
import { checkBaseUrl } from "./base-url";
import { FormatList, formatDescription } from "./format-list";
import { JobRow, type JobView, waitingReason } from "./job-row";
import { LabelControls } from "./label-controls";
import { type ActionOutcome, type Note, noteFrom, ResultNote } from "./note";
import { PRINT_CSS, PRINT_CSS_LARGE, PrintSheet } from "./print-sheet";
import {
  ageWords,
  describePrinterState,
  isStale,
  readStoredStatus,
} from "./printer-state";
import { PrinterStateChip } from "./printer-state-chip";
import { PrinterStateStrip } from "./printer-state-strip";
import { visibleReply } from "./raw-reply";
import {
  PrintResult,
  SENT_BAR,
  ON_OK_BUTTON as SENT_ON_OK_BUTTON,
} from "./sent-note";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);
const NOW = new Date("2026-11-27T14:00:00Z");

const status = (over: Record<string, unknown> = {}) => ({
  reachable: true,
  state: "ready",
  summary: "Ready",
  problems: [],
  warnings: [],
  labelLengthMm: 15,
  formatsInBuffer: 0,
  silentOnStatus: false,
  checkedAt: "2026-11-27T13:59:30Z",
  ...over,
});

describe("describePrinterState", () => {
  it("is not checked without a stored status, and ignores junk", () => {
    expect(describePrinterState(null, NOW).kind).toBe("not-checked");
    expect(readStoredStatus("nonsense")).toBeNull();
    expect(readStoredStatus({ checkedAt: 3 })).toBeNull();
  });

  it.each([
    [status(), "ready"],
    [
      status({
        state: "attention",
        problems: [{ code: "media-out", message: "Out of labels." }],
      }),
      "out-of-labels",
    ],
    [
      status({
        state: "attention",
        problems: [
          { code: "head-open", message: "Head." },
          { code: "media-out", message: "Out." },
        ],
      }),
      "head-open",
    ],
    [
      status({
        state: "attention",
        problems: [{ code: "paused", message: "Paused." }],
      }),
      "paused",
    ],
    [
      status({
        state: "attention",
        problems: [{ code: "no-status-reply", message: "Silent." }],
      }),
      "not-answering",
    ],
    [
      status({
        state: "attention",
        problems: [{ code: "head-hot", message: "Hot." }],
      }),
      "needs-attention",
    ],
    [
      status({
        reachable: false,
        state: "offline",
        problems: [{ code: "offline", message: "No." }],
      }),
      "not-answering",
    ],
  ])("maps %#", (stored, kind) => {
    expect(describePrinterState(readStoredStatus(stored), NOW).kind).toBe(kind);
  });

  it("ages in words", () => {
    expect(ageWords("2026-11-27T13:59:30Z", NOW)).toBe("just now");
    expect(ageWords("2026-11-27T13:55:00Z", NOW)).toBe("5 min ago");
    expect(ageWords("2026-11-27T11:00:00Z", NOW)).toBe("3 h ago");
    expect(ageWords("2026-11-24T14:00:00Z", NOW)).toBe("3 d ago");
    expect(ageWords(null, NOW)).toBe("never");
    expect(isStale("2026-11-27T10:00:00Z", NOW)).toBe(true);
  });
});

describe("PrinterStateStrip and chip", () => {
  it("shows the state in words with the problem sentence", () => {
    const view = describePrinterState(
      readStoredStatus(
        status({
          state: "attention",
          problems: [
            {
              code: "head-open",
              message: "The print head is open. Close it firmly.",
            },
          ],
        }),
      ),
      NOW,
    );
    const html = render(
      <PrinterStateStrip view={view} detail="Workshop Zebra · 35×15 mm" />,
    );
    expect(html).toContain("Head open");
    expect(html).toContain("The print head is open. Close it firmly.");
    expect(html).toContain('data-printer-state="head-open"');
    expect(html).toContain("35×15 mm");
  });

  it("the chip names the printer and state, and dates a stale one", () => {
    const fresh = render(
      <PrinterStateChip
        name="Workshop Zebra"
        kind="ready"
        checkedAt="2026-11-27T13:59:00Z"
        now={NOW}
      />,
    );
    expect(fresh).toContain("Workshop Zebra · Ready");
    expect(fresh).toContain('href="/settings/printer"');
    const stale = render(
      <PrinterStateChip
        name="Workshop Zebra"
        kind="ready"
        checkedAt="2026-11-26T14:00:00Z"
        now={NOW}
      />,
    );
    expect(stale).toContain("Ready · 24 h ago");
  });

  it("with no printer it says Set up printer", () => {
    const html = render(<PrinterStateChip kind="not-set-up" now={NOW} />);
    expect(html).toContain("Set up printer");
    expect(html).not.toContain("Printer: ");
  });
});

describe("notes", () => {
  it("a failure has the alert role and the warning icon text, success the status role", () => {
    expect(
      render(<ResultNote note={{ tone: "fail", text: "Not connected." }} />),
    ).toContain('role="alert"');
    expect(
      render(<ResultNote note={{ tone: "ok", text: "Saved." }} />),
    ).toContain('role="status"');
    expect(render(<ResultNote note={null} />)).toContain('role="status"');
  });

  it("a thrown error and a validation error become failure notes", () => {
    const thrown: ActionOutcome<Note> = {
      ok: false,
      error: { message: "Printer at 192.0.2.10:9100 refused the connection" },
    };
    expect(noteFrom(thrown)).toEqual({
      tone: "fail",
      text: "Printer at 192.0.2.10:9100 refused the connection",
    });
    const invalid: ActionOutcome<Note> = {
      ok: false,
      error: {
        message: "Invalid input",
        fields: { offsetX: "The X offset is 0 to 80" },
      },
    };
    expect(noteFrom(invalid).text).toBe("Not saved. The X offset is 0 to 80.");
  });

  it("renders facts and a link", () => {
    const html = render(
      <ResultNote
        note={{
          tone: "ok",
          text: "Connected.",
          facts: [["Model", "ZD420"]],
          link: { href: "/labels", label: "Open waiting labels" },
        }}
      />,
    );
    expect(html).toContain("ZD420");
    expect(html).toContain('href="/labels"');
  });
});

describe("FormatList at 320 px", () => {
  it("stacks a row under 360 px: code and state on one line, the description below, whole", () => {
    const html = render(
      <FormatList
        renderedAt={NOW.toISOString()}
        formats={[
          {
            name: "BXP1A",
            kind: "part",
            tier: "A",
            state: "installed",
            verifiedAt: null,
          } as never,
        ]}
      />,
    );
    expect(html).toContain("flex-wrap");
    expect(html).toContain("min-[360px]:flex-nowrap");
    expect(html).toContain("order-last");
    expect(html).toContain("basis-full");
    expect(html).toContain("min-[360px]:basis-0");
  });
});

describe("formatDescription", () => {
  it("names the size of a 50 × 40 mm format, and the kind of every other", () => {
    expect(formatDescription({ name: "BXW1A", kind: "part", tier: "A" })).toBe(
      "Label 50 × 40 mm, size A",
    );
    expect(formatDescription({ name: "BXP1B", kind: "part", tier: "B" })).toBe(
      "Part label, size B",
    );
    expect(formatDescription({ name: "BXT1A", kind: "tool", tier: "A" })).toBe(
      "Tool label",
    );
  });
});

describe("FormatList", () => {
  it("marks installed, out of date and missing in words", () => {
    const html = render(
      <FormatList
        renderedAt={NOW.toISOString()}
        formats={[
          {
            name: "BXP1A",
            kind: "part",
            tier: "A",
            state: "installed",
            verifiedAt: "2026-11-27T13:55:00Z",
          },
          {
            name: "BXP1B",
            kind: "part",
            tier: "B",
            state: "outdated",
            verifiedAt: null,
          },
          {
            name: "BXT1A",
            kind: "tool",
            tier: "A",
            state: "missing",
            verifiedAt: null,
          },
        ]}
      />,
    );
    expect(html).toContain("Installed");
    expect(html).toContain("Out of date");
    expect(html).toContain("Missing");
    expect(html).toContain("Seen on the printer 5 min ago");
    expect(html).toContain("Tool label");
  });
});

describe("JobRow", () => {
  const job: JobView = {
    id: 4,
    title: "Heat-set insert",
    kindWords: "Part label",
    copies: 2,
    status: "failed",
    error: "Printer at 192.0.2.10:9100 refused the connection",
    when: "Today 14:02",
    printerName: "Workshop Zebra",
  };
  it("shows what, when, why and the status word", () => {
    const html = render(
      <JobRow job={job} actions={<button type="button">Retry</button>} />,
    );
    expect(html).toContain("Heat-set insert");
    expect(html).toContain("2 copies");
    expect(html).toContain("Today 14:02");
    expect(html).toContain("Not sent");
    expect(html).toContain("refused the connection");
    expect(html).toContain("Retry");
  });
  it("a pending label warns that it may already have printed", () => {
    expect(waitingReason({ ...job, status: "pending", error: null })).toContain(
      "may already have printed",
    );
    expect(waitingReason({ ...job, status: "sent", error: null })).toBeNull();
  });
});

describe("browser print sheet", () => {
  it("is 35 mm x 15 mm, one label per page, zero margins", () => {
    expect(PRINT_CSS).toContain("@page { size: 35mm 15mm; margin: 0; }");
    expect(PRINT_CSS).toContain("width: 35mm");
    expect(PRINT_CSS).toContain("height: 15mm");
    expect(PRINT_CSS).toContain("break-after: page");
    const html = render(
      <PrintSheet
        labels={[
          {
            key: "a",
            svg: "<svg xmlns='http://www.w3.org/2000/svg'/>",
            alt: "Label: M3x5x4",
          },
          {
            key: "b",
            svg: "<svg xmlns='http://www.w3.org/2000/svg'/>",
            alt: "Label: M3x5x4",
          },
        ]}
      />,
    );
    expect(html.match(/class="bx-label"/g)).toHaveLength(2);
    expect(html).toContain('alt="Label: M3x5x4"');
  });
  it("uses no literal colours", () => {
    expect(PRINT_CSS).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });
});

describe("checkBaseUrl", () => {
  const template = layoutFor(PART_TEMPLATE, { dpmm: 8 });
  it("shows the example link and that it fits", () => {
    const check = checkBaseUrl("https://bindex.example.com", template);
    expect(check.valid && check.example).toBe(
      "HTTPS://BINDEX.EXAMPLE.COM/I/7K2Q9X",
    );
    expect(check.valid && check.tone).toBe("ok");
    expect(check.valid && check.verdict).toContain("of 38 characters");
  });
  it("warns when long and fails when too long or not an address", () => {
    expect(
      checkBaseUrl("https://workshop-inventory.example.com", template),
    ).toMatchObject({ tone: "warn" });
    expect(
      checkBaseUrl(`https://${"a".repeat(60)}.example.com`, template),
    ).toMatchObject({ tone: "fail" });
    expect(checkBaseUrl("bindex", template).valid).toBe(false);
  });
});

describe("LabelControls", () => {
  const base = {
    target: { itemId: "f08df3a1-99de-41a2-a818-c66d0f259c4e" },
    code: "7K2Q9X",
    template: PART_TEMPLATE,
    data: {
      tier: "A" as const,
      lines: ["M3x5x4", "HEAT-SET INSERT", "BRASS"],
      truncated: [false, false, false],
      qrPayload: "HTTPS://BINDEX.EXAMPLE.COM/I/7K2Q9X",
    },
    dpmm: 8 as const,
    glyphWidthRatio: 0.56,
    warnings: [] as string[],
    bag: { on: false, qty: 20 },
    defaultCopies: 1,
    printAction: async () => ({
      ok: true as const,
      data: { tone: "ok" as const, text: "x" },
    }),
    saveQtyAction: async () => ({
      ok: true as const,
      data: { tone: "ok" as const, text: "x" },
    }),
  };
  it("draws the preview with the glyph width ratio it is given", () => {
    const widths = (ratio: number) => {
      const html = render(
        <LabelControls {...base} glyphWidthRatio={ratio} printerName="W" />,
      );
      const src = /src="data:image\/svg\+xml;charset=utf-8,([^"]+)"/.exec(
        html,
      )?.[1];
      return [
        ...decodeURIComponent(src ?? "").matchAll(/textLength="(\d+)"/g),
      ].map((m) => Number(m[1]));
    };
    const reference = widths(0.6);
    const printer = widths(0.9);
    expect(reference.length).toBeGreaterThan(0);
    expect(printer).toHaveLength(reference.length);
    // A wider glyph ratio draws every line wider: the prop reaches the drawing.
    printer.forEach((width, i) => {
      expect(width).toBeGreaterThan(reference[i] ?? 0);
    });
  });
  it("marks its root data-label-block, so the height check knows the block's 52 px buttons", () => {
    const html = render(
      <LabelControls {...base} printerName="Workshop Zebra" />,
    );
    expect(html).toMatch(/^<div data-label-block=""/);
    expect(html.match(/data-label-block/g)).toHaveLength(1);
  });
  it("with a printer and primary: Print label is primary, Print in browser secondary", () => {
    const html = render(
      <LabelControls {...base} primary printerName="Workshop Zebra" />,
    );
    expect(html).toContain("In a bag: print quantity on label");
    expect(html).toContain("35 × 15 mm · 1 copy");
    expect(html).toContain("Print label");
    expect(html).toContain('href="/labels/print?item=7K2Q9X&amp;copies=1"');
    expect(html.indexOf("border-accent bg-accent")).toBeLessThan(
      html.indexOf("Print in browser"),
    );
  });
  it("with a from, Print in browser names the page the block is drawn on", () => {
    const html = render(
      <LabelControls
        {...base}
        primary
        printerName="Workshop Zebra"
        from="/inventory?item=7K2Q9X"
      />,
    );
    expect(html).toContain(
      'href="/labels/print?item=7K2Q9X&amp;copies=1&amp;from=%2Finventory%3Fitem%3D7K2Q9X"',
    );
    const bare = render(
      <LabelControls {...base} primary printerName="Workshop Zebra" />,
    );
    expect(bare).not.toContain("from=");
  });

  it("on a phone the action bar carries Print label, so the card does not repeat it", () => {
    const html = render(
      <LabelControls
        {...base}
        primary
        printerName="Workshop Zebra"
        barLead={<a href="#r">Reorder</a>}
      />,
    );
    // Two in the markup: the card's (hidden on a phone) and the bar's (hidden from 1024 px).
    const buttons = [...html.matchAll(/<button[^>]*>[\s\S]*?<\/button>/g)]
      .map((m) => m[0])
      .filter((tag) => tag.includes(">Print label<"));
    expect(buttons).toHaveLength(2);
    expect(buttons.filter((tag) => tag.includes("max-lg:hidden"))).toHaveLength(
      1,
    );
    expect(html).toContain('aria-label="Item actions"');
  });

  it("with no printer, a phone hears Print in browser once, and the setup link is a 44 px target", () => {
    const html = render(
      <LabelControls
        {...base}
        primary
        printerName={null}
        barLead={<a href="#r">Reorder</a>}
      />,
    );
    const links = html.match(/>Print in browser</g) ?? [];
    expect(links).toHaveLength(2); // the card's (from 1024 px) and the bar's (phone)
    expect(html).toMatch(/min-h-11[^>]*>Set up a printer</);
  });

  it("names the copies and the bag buttons after what they change", () => {
    const html = render(
      <LabelControls
        {...base}
        bag={{ on: true, qty: 20 }}
        printerName="Workshop Zebra"
      />,
    );
    expect(html).toContain('aria-label="Fewer copies"');
    expect(html).toContain('aria-label="More copies"');
    expect(html).not.toContain('aria-label="Remove 1"');
  });

  it("is secondary unless the screen says it is the primary", () => {
    const html = render(
      <LabelControls {...base} printerName="Workshop Zebra" />,
    );
    expect(html).toContain("Print label");
    expect(html).not.toContain("border-accent bg-accent");
  });
  it("with no printer the browser print is the only action, and primary when asked", () => {
    const html = render(<LabelControls {...base} primary printerName={null} />);
    expect(html).not.toContain(">Print label<");
    expect(html).toContain("border-accent bg-accent");
    expect(html).toContain("Set up a printer");
  });
  it("shows warnings in words and no bag toggle for a place", () => {
    const html = render(
      <LabelControls
        {...base}
        target={{ locationId: "f08df3a1-99de-41a2-a818-c66d0f259c4e" }}
        bag={null}
        printerName="W"
        warnings={['Line 1 is too long and was shortened to "ABCDEF..".']}
      />,
    );
    expect(html).toContain("was shortened");
    expect(html).not.toContain("In a bag");
    expect(html).toContain("?place=7K2Q9X");
  });
  it("shows the pieces stepper when the bag is on", () => {
    const html = render(
      <LabelControls {...base} bag={{ on: true, qty: 20 }} printerName="W" />,
    );
    expect(html).toContain("Pieces in the bag");
    expect(html).toContain('value="20"');
  });
  it("asks for the quantity instead of guessing when nothing gives a pack size", () => {
    const html = render(
      <LabelControls {...base} bag={{ on: true, qty: null }} printerName="W" />,
    );
    expect(html).toContain("Pieces in the bag");
    expect(html).toContain("Enter how many pieces the bag holds");
    expect(html).toContain("Enter the pieces in the bag to print.");
    expect(html).toMatch(/<button[^>]*disabled[^>]*>[\s\S]*Print label/);
  });
});

describe("LabelControls with one size", () => {
  const base = {
    target: { itemId: "f08df3a1-99de-41a2-a818-c66d0f259c4e" },
    code: "7K2Q9X",
    template: PART_TEMPLATE,
    data: {
      tier: "A" as const,
      lines: ["M3x5x4", "HEAT-SET INSERT", "BRASS"],
      truncated: [false, false, false],
      qrPayload: "HTTPS://BINDEX.EXAMPLE.COM/I/7K2Q9X",
    },
    dpmm: 8 as const,
    glyphWidthRatio: 0.56,
    warnings: [] as string[],
    bag: { on: false, qty: 20 },
    defaultCopies: 1,
    printAction: async () => ({
      ok: true as const,
      data: { tone: "ok" as const, text: "x" },
    }),
    saveQtyAction: async () => ({
      ok: true as const,
      data: { tone: "ok" as const, text: "x" },
    }),
  };
  const cases: Record<string, React.ReactElement> = {
    "printer, secondary": (
      <LabelControls {...base} printerName="ZD420-203dpi" />
    ),
    "printer, primary": (
      <LabelControls {...base} primary printerName="ZD420-203dpi" />
    ),
    "printer, primary, phone bar": (
      <LabelControls
        {...base}
        primary
        printerName="ZD420-203dpi"
        barLead={<a href="#r">Reorder</a>}
      />
    ),
    "no printer": <LabelControls {...base} primary printerName={null} />,
    "bag on, quantity unknown": (
      <LabelControls
        {...base}
        bag={{ on: true, qty: null }}
        printerName="ZD420-203dpi"
      />
    ),
    "place with a warning": (
      <LabelControls
        {...base}
        target={{ locationId: "f08df3a1-99de-41a2-a818-c66d0f259c4e" }}
        bag={null}
        warnings={['Line 1 is too long and was shortened to "ABCDEF..".']}
        printerName="ZD420-203dpi"
      />
    ),
  };
  // Taken from the controls as they were before the second label size: with
  // "Print 50 x 40 mm labels too" off, the markup before a press is the same.
  it("the markup before a press equals the snapshot taken before the second size", async () => {
    const all = Object.entries(cases)
      .map(([name, node]) => `<!-- ${name} -->\n${render(node)}\n`)
      .join("\n");
    await expect(all).toMatchFileSnapshot(
      "../../../test/fixtures/label-controls-one-size.txt",
    );
  });
});

describe("LabelControls with two sizes", () => {
  const base = {
    target: { itemId: "f08df3a1-99de-41a2-a818-c66d0f259c4e" },
    code: "7K2Q9X",
    template: PART_TEMPLATE,
    data: {
      tier: "A" as const,
      lines: ["M3x5x4", "HEAT-SET INSERT", "BRASS"],
      truncated: [false, false, false],
      qrPayload: "HTTPS://BINDEX.EXAMPLE.COM/I/7K2Q9X",
    },
    dpmm: 8 as const,
    glyphWidthRatio: 0.56,
    warnings: [] as string[],
    bag: { on: false, qty: 20 },
    defaultCopies: 1,
    printAction: async () => ({
      ok: true as const,
      data: { tone: "ok" as const, text: "x" },
    }),
    saveQtyAction: async () => ({
      ok: true as const,
      data: { tone: "ok" as const, text: "x" },
    }),
    large: {
      data: {
        tier: "B" as const,
        lines: ["HEAT-SET INSERT", "M3x5x4", "BRASS", "", "", "7K2Q9X"],
        truncated: [false, false, false, false, false, false],
        qrPayload: "HTTPS://BINDEX.EXAMPLE.COM/I/7K2Q9X",
      },
      warnings: [] as string[],
    },
    roll: {
      line: "ZD420-203dpi has the 35 × 15 mm roll in.",
      primary: "35x15" as const,
    },
  };
  const buttonsOf = (html: string) =>
    [...html.matchAll(/<(?:button|a)\b[^>]*>[\s\S]*?<\/(?:button|a)>/g)].map(
      (m) => m[0],
    );
  const named = (html: string, name: string) =>
    buttonsOf(html).filter(
      (tag) =>
        tag.includes(`>${name}<`) || tag.includes(`aria-label="${name}"`),
    );

  it("has the buttons Print 35 × 15 mm then Print 50 × 40 mm, the roll's size primary, one primary only", () => {
    const html = render(
      <LabelControls {...base} primary printerName="ZD420-203dpi" />,
    );
    const small = html.indexOf(">Print 35 × 15 mm<");
    const large = html.indexOf(">Print 50 × 40 mm<");
    expect(small).toBeGreaterThan(0);
    expect(large).toBeGreaterThan(small);
    expect(html).not.toContain(">Print label<");
    const [first] = named(html, "Print 35 × 15 mm");
    const [second] = named(html, "Print 50 × 40 mm");
    expect(first).toContain("border-accent bg-accent");
    expect(second).not.toContain("border-accent bg-accent");
    expect(html.match(/border-accent bg-accent/g)).toHaveLength(1);
    // The printer icon is on both, and the name is the text.
    expect(first).toContain("lucide-printer");
    expect(second).toContain("lucide-printer");
    expect(first).toContain("h-13");
  });

  it("moves only the fill when the 50 × 40 mm roll is in", () => {
    const html = render(
      <LabelControls
        {...base}
        primary
        printerName="ZD420-203dpi"
        roll={{
          line: "ZD420-203dpi has the 50 × 40 mm roll in.",
          primary: "50x40",
        }}
      />,
    );
    expect(html.indexOf(">Print 35 × 15 mm<")).toBeLessThan(
      html.indexOf(">Print 50 × 40 mm<"),
    );
    expect(named(html, "Print 50 × 40 mm")[0]).toContain(
      "border-accent bg-accent",
    );
    expect(named(html, "Print 35 × 15 mm")[0]).not.toContain(
      "border-accent bg-accent",
    );
  });

  it("on a screen without a primary both are secondary", () => {
    const html = render(<LabelControls {...base} printerName="ZD420-203dpi" />);
    expect(html).not.toContain("border-accent bg-accent");
  });

  it("shows both previews at one scale with captions that follow the copies", () => {
    const html = render(
      <LabelControls {...base} defaultCopies={3} printerName="ZD420-203dpi" />,
    );
    expect(html).toContain("35 × 15 mm · 3 copies");
    expect(html).toContain("50 × 40 mm · 3 copies");
    expect(html).toContain("flex-[35_1_0]");
    expect(html).toContain("flex-[50_1_0]");
    expect(html.indexOf("35 × 15 mm · 3")).toBeLessThan(
      html.indexOf("50 × 40 mm · 3"),
    );
    // The large preview is drawn on its own 400 × 320 layout.
    const sources = [
      ...html.matchAll(/src="data:image\/svg\+xml;charset=utf-8,([^"]+)"/g),
    ].map((m) => decodeURIComponent(m[1] ?? ""));
    expect(sources[0]).toContain('viewBox="0 0 280 120"');
    expect(sources[1]).toContain('viewBox="0 0 400 320"');
  });

  it("says the roll in words above the buttons", () => {
    const html = render(
      <LabelControls {...base} primary printerName="ZD420-203dpi" />,
    );
    expect(html).toContain("ZD420-203dpi has the 35 × 15 mm roll in.");
    expect(html.indexOf("has the 35 × 15 mm roll in.")).toBeLessThan(
      html.indexOf(">Print 35 × 15 mm<"),
    );
    const two = render(
      <LabelControls
        {...base}
        printerName="ZD420-203dpi"
        roll={{
          line: "35 × 15 mm prints on ZD420-203dpi. No printer has the 50 × 40 mm roll in.",
          primary: "35x15",
        }}
      />,
    );
    expect(two).toContain("No printer has the 50 × 40 mm roll in.");
  });

  it("has a browser row with the names and addresses of both sizes", () => {
    const html = render(
      <LabelControls {...base} primary printerName="ZD420-203dpi" />,
    );
    expect(html).toContain(">Print in browser<");
    const [small] = named(html, "Print in browser, 35 × 15 mm");
    const [large] = named(html, "Print in browser, 50 × 40 mm");
    expect(small).toContain(
      'href="/labels/print?item=7K2Q9X&amp;copies=1&amp;size=35x15"',
    );
    expect(large).toContain(
      'href="/labels/print?item=7K2Q9X&amp;copies=1&amp;size=50x40"',
    );
    expect(small).toContain(">35 × 15 mm<");
    expect(large).toContain(">50 × 40 mm<");
    // The row sits under the two buttons.
    expect(html.indexOf(">Print 50 × 40 mm<")).toBeLessThan(
      html.indexOf(">Print in browser<"),
    );
  });

  it("the browser row's caption has its own line, with the two sizes side by side under it", () => {
    const html = render(
      <LabelControls {...base} primary printerName="ZD420-203dpi" />,
    );
    const caption = html.indexOf(">Print in browser</span>");
    expect(caption).toBeGreaterThan(0);
    const row = html.indexOf("flex-wrap", caption);
    expect(row).toBeGreaterThan(caption);
    // Both buttons follow the caption inside the one row; nothing else sits between.
    expect(html.indexOf("Print in browser, 35", row)).toBeGreaterThan(row);
    expect(html.indexOf("Print in browser, 50", row)).toBeGreaterThan(row);
    expect(html.slice(caption, row)).not.toContain("<a ");
  });

  it("with no printer has two browser buttons and no browser row or roll line", () => {
    const html = render(
      <LabelControls {...base} primary printerName={null} roll={null} />,
    );
    const [small] = named(html, "Print in browser, 35 × 15 mm");
    const [large] = named(html, "Print in browser, 50 × 40 mm");
    expect(small).toContain("border-accent bg-accent");
    expect(large).not.toContain("border-accent bg-accent");
    expect(small).toContain("h-13");
    expect(html).not.toContain(">Print in browser<");
    expect(html).not.toContain("roll in");
    expect(html).toContain(
      "No printer is set up, so labels print from the browser.",
    );
    expect(html).toContain("Set up a printer");
  });

  it("on a phone the bar carries Print 35 × 15 without an icon, named Print 35 × 15 mm, and the card shows the other size", () => {
    const html = render(
      <LabelControls
        {...base}
        primary
        printerName="ZD420-203dpi"
        barLead={<a href="#r">Reorder</a>}
      />,
    );
    const bar = html.slice(html.indexOf('aria-label="Item actions"'));
    const [barButton] = buttonsOf(bar).filter((tag) =>
      tag.includes('aria-label="Print 35 × 15 mm"'),
    );
    expect(barButton).toBeDefined();
    expect(barButton).toContain(">Print 35 × 15<");
    expect(barButton).not.toContain("lucide-printer");
    expect(barButton).toContain("h-13");
    // The card's copy of the primary size is hidden on a phone; the other size is not.
    const card = html.slice(0, html.indexOf('aria-label="Item actions"'));
    const [cardSmall] = named(card, "Print 35 × 15 mm");
    const [cardLarge] = named(card, "Print 50 × 40 mm");
    expect(cardSmall).toContain("max-lg:hidden");
    expect(cardLarge).not.toContain("max-lg:hidden");
  });

  it("prefixes a warning of one size with that size, and shows a shared one once", () => {
    const html = render(
      <LabelControls
        {...base}
        printerName="ZD420-203dpi"
        warnings={["The QR is long."]}
        large={{
          ...base.large,
          warnings: ["The QR is long.", "Line 1 is too long."],
        }}
      />,
    );
    expect(html.match(/The QR is long\./g)).toHaveLength(1);
    expect(html).toContain("50 × 40 mm: Line 1 is too long.");
  });

  it("is disabled until the bag quantity is typed, for both sizes", () => {
    const html = render(
      <LabelControls
        {...base}
        bag={{ on: true, qty: null }}
        printerName="ZD420-203dpi"
      />,
    );
    expect(html).toMatch(/<button[^>]*disabled[^>]*>[\s\S]*Print 35 × 15 mm/);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>[\s\S]*Print 50 × 40 mm/);
    expect(html).toContain("Enter the pieces in the bag to print.");
  });
});

describe("PrintResult", () => {
  const sent: Note = {
    tone: "ok",
    text: "Label sent to ZD420-203dpi (192.0.2.10:9100).",
    details: [
      "The printer does not confirm a print: check the label that came out.",
    ],
    sent: { short: "Label sent to ZD420-203dpi." },
  };
  const result = (over: Partial<Parameters<typeof PrintResult>[0]> = {}) =>
    render(
      <PrintResult
        note={sent}
        short={false}
        closing={false}
        onKeepOpen={() => {}}
        onNote={() => {}}
        {...over}
      />,
    );

  it("a sent note renders bg-ok-fill text-on-ok-fill with role status; warn and fail never do", () => {
    const green = result();
    expect(green).toContain("bg-ok-fill");
    expect(green).toContain("text-on-ok-fill");
    expect(green).toContain('role="status"');
    expect(green).toContain('aria-atomic="true"');
    expect(green).toContain("min-h-13");
    expect(green).toContain("lucide-check");
    for (const note of [
      { tone: "fail", text: "Label not sent. Offline." },
      { tone: "warn", text: "Nothing was waiting for this printer." },
      { tone: "ok", text: "Saved." },
      {
        tone: "warn",
        text: "Nothing was sent. ZD420-203dpi has the 35 × 15 mm roll in.",
        roll: { printerId: "p", printerName: "ZD420-203dpi", load: "50x40" },
      },
    ] as Note[]) {
      const html = result({ note, short: true, closing: true });
      expect(html).not.toContain("bg-ok-fill");
      expect(html).not.toContain("on-ok-fill");
      expect(html).not.toContain("Keep open");
    }
    expect(result({ note: { tone: "fail", text: "x" } })).toContain(
      'role="alert"',
    );
  });

  it("draws its bar and its button from the classes of the shared green bar (the green pop-up uses the same two)", () => {
    expect(SENT_BAR).toBe(OK_BAR);
    expect(SENT_ON_OK_BUTTON).toBe(ON_OK_BUTTON);
    expect(result()).toContain(`class="${OK_BAR}"`);
    expect(result({ short: true, closing: true })).toContain(
      `class="${ON_OK_BUTTON} h-11"`,
    );
  });

  it("close mode shows the short sentence and Keep open", () => {
    const html = result({ short: true, closing: true });
    expect(html).toContain("Label sent to ZD420-203dpi.");
    expect(html).not.toContain("192.0.2.10");
    expect(html).not.toContain("does not confirm");
    expect(html).toMatch(/<button[^>]*h-11[^>]*>Keep open<\/button>/);
    // Once the close is cancelled the bar stays with the short sentence and no button.
    const kept = result({ short: true, closing: false });
    expect(kept).toContain("Label sent to ZD420-203dpi.");
    expect(kept).not.toContain("Keep open");
  });

  it("stay mode, the card and the panel show today's sentence and detail, and no Keep open", () => {
    const html = result({ short: false, closing: false });
    expect(html).toContain("Label sent to ZD420-203dpi (192.0.2.10:9100).");
    expect(html).toContain(
      "The printer does not confirm a print: check the label that came out.",
    );
    expect(html).toContain("type-caption");
    expect(html).not.toContain("Keep open");
  });

  it("the roll refusal renders the checklist and both buttons", () => {
    const note: Note = {
      tone: "warn",
      text: "Nothing was sent. ZD420-203dpi has the 35 × 15 mm roll in.",
      roll: { printerId: "p1", printerName: "ZD420-203dpi", load: "50x40" },
    };
    const html = result({
      note,
      rollActions: {
        calibrate: async () => ({ ok: true, data: { tone: "ok", text: "x" } }),
        setRoll: async () => ({ ok: true, data: { tone: "ok", text: "x" } }),
      },
    });
    expect(html).toContain(
      "Nothing was sent. ZD420-203dpi has the 35 × 15 mm roll in.",
    );
    expect(html).toContain("To print 50 × 40 mm:");
    expect(html).toContain("Load the 50 × 40 mm roll.");
    expect(html).toContain(
      "hold PAUSE and CANCEL on the printer for 2 seconds",
    );
    expect(html).toContain("<strong>Calibrate</strong>");
    expect(html).toContain("<strong>The 50 × 40 mm roll is in</strong>");
    expect(html).toContain("<ol");
    expect(html).toMatch(/<button[^>]*h-11[^>]*>Calibrate<\/button>/);
    expect(html).toMatch(
      /<button[^>]*h-11[^>]*>The 50 × 40 mm roll is in<\/button>/,
    );
    expect(html).toContain('role="status"');
    expect(html).not.toContain("bg-ok-fill");
    // The mirror case swaps the sizes.
    const mirror = result({
      note: {
        ...note,
        roll: { printerId: "p1", printerName: "ZD420-203dpi", load: "35x15" },
      },
    });
    expect(mirror).toContain("To print 35 × 15 mm:");
    expect(mirror).toContain("The 35 × 15 mm roll is in");
  });

  it("several printers: the refusal names none, links to Printer settings and has no buttons", () => {
    const html = result({
      note: {
        tone: "warn",
        text: "Nothing was sent. No printer has the 50 × 40 mm roll in.",
        link: { href: "/settings/printer", label: "Printer settings" },
        roll: { load: "50x40", several: true },
      },
    });
    expect(html).toContain("No printer has the 50 × 40 mm roll in.");
    expect(html).toContain('href="/settings/printer"');
    expect(html).not.toContain("<button");
    expect(html).not.toContain("To print");
  });

  it("with no note it is exactly the empty region a ResultNote is", () => {
    expect(result({ note: null })).toBe(render(<ResultNote note={null} />));
  });
});

describe("the print CSS of the two sizes", () => {
  it("PRINT_CSS unchanged; PRINT_CSS_LARGE is 50mm × 40mm", () => {
    expect(PRINT_CSS).toContain("@page { size: 35mm 15mm; margin: 0; }");
    expect(PRINT_CSS_LARGE).toContain("@page { size: 50mm 40mm; margin: 0; }");
    expect(PRINT_CSS_LARGE).toContain("width: 50mm; height: 40mm;");
    expect(PRINT_CSS_LARGE).not.toMatch(/35mm|15mm/);
    expect(PRINT_CSS_LARGE).toBe(
      PRINT_CSS.replaceAll("35mm", "50mm").replaceAll("15mm", "40mm"),
    );
    const html = render(
      <PrintSheet
        size="50x40"
        labels={[{ key: "a", svg: "<svg/>", alt: "Label: X" }]}
      />,
    );
    expect(html).toContain('width="50mm"');
    expect(html).toContain('height="40mm"');
    expect(html).toContain("size: 50mm 40mm");
    const small = render(
      <PrintSheet labels={[{ key: "a", svg: "<svg/>", alt: "Label: X" }]} />,
    );
    expect(small).toContain('width="35mm"');
  });
});

describe("visibleReply", () => {
  it("makes framing characters visible", () => {
    expect(visibleReply("\x02ZD420,V1\x03\r\n")).toBe("<STX>ZD420,V1<ETX>\r\n");
    expect(visibleReply("a\x00b")).toBe("a·b");
  });
});
