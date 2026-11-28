import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { layoutFor, PART_TEMPLATE } from "@/lib/labels";
import { checkBaseUrl } from "./base-url";
import { FormatList } from "./format-list";
import { JobRow, type JobView, waitingReason } from "./job-row";
import { LabelControls } from "./label-controls";
import { type ActionOutcome, type Note, noteFrom, ResultNote } from "./note";
import { PRINT_CSS, PrintSheet } from "./print-sheet";
import {
  ageWords,
  describePrinterState,
  isStale,
  readStoredStatus,
} from "./printer-state";
import { PrinterStateChip } from "./printer-state-chip";
import { PrinterStateStrip } from "./printer-state-strip";
import { visibleReply } from "./raw-reply";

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
    expect(describePrinterState(null).kind).toBe("not-checked");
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
    expect(describePrinterState(readStoredStatus(stored)).kind).toBe(kind);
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
    const html = render(<PrinterStateChip kind="not-set-up" />);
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

describe("FormatList", () => {
  it("marks installed, out of date and missing in words", () => {
    const html = render(
      <FormatList
        now={NOW}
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

describe("visibleReply", () => {
  it("makes framing characters visible", () => {
    expect(visibleReply("\x02ZD420,V1\x03\r\n")).toBe("<STX>ZD420,V1<ETX>\r\n");
    expect(visibleReply("a\x00b")).toBe("a·b");
  });
});
