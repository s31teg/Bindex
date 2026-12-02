import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Note } from "@/components/printing/note";
import { BottomSheet, ToastProvider } from "@/components/ui";
import { footerSizes } from "@/components/ui/test-utils";
import {
  bagRows,
  boxRow,
  GO_LARGE,
  GO_SMALL,
  LARGE_WAITS_ONE,
  LARGE_WAITS_SEVERAL,
  plan,
  SMALL_WAITS_ONE,
} from "./box-labels-fixtures";
import {
  type BoxLabelsData,
  footerFor,
  printSmallInstead,
  reconcile,
  type SheetMemory,
} from "./box-labels-model";
import {
  BoxLabelsBody,
  type BoxLabelsBodyProps,
  BoxLabelsButton,
  BoxLabelsFooter,
} from "./box-labels-sheet";

vi.mock("@/app/(app)/labels/actions", () => ({
  loadBoxLabelsAction: async () => ({ ok: false }),
  printBoxLabelsAction: async () => ({ ok: false }),
  setRollAction: async () => ({ ok: false }),
  calibrateForRollAction: async () => ({ ok: false }),
}));

const render = (node: React.ReactElement) => renderToStaticMarkup(node);
const rollActions = {
  calibrate: async () => ({ ok: false as const, error: { message: "x" } }),
  setRoll: async () => ({ ok: false as const, error: { message: "x" } }),
};

function body(
  data: BoxLabelsData,
  overrides: Partial<BoxLabelsBodyProps> = {},
  memory: SheetMemory = reconcile(null, data),
) {
  return render(
    <BoxLabelsBody
      state={{ phase: "loaded", plan: data }}
      memory={memory}
      note={null}
      saved={null}
      short={false}
      closing={false}
      rollActions={rollActions}
      onTick={() => {}}
      onInstead={() => {}}
      onTryAgain={() => {}}
      onKeepOpen={() => {}}
      onRollNote={() => {}}
      {...overrides}
    />,
  );
}

const count = (html: string, text: string) => html.split(text).length - 1;
const checkboxes = (html: string) =>
  html.match(/type="checkbox"/g)?.length ?? 0;
const checked = (html: string) =>
  html.match(/<input[^>]*type="checkbox"[^>]*checked=""/g)?.length ?? 0;

describe("the button and the sheet around it", () => {
  it("is a secondary Print labels button with the printer icon that opens a dialog titled for the box", () => {
    const html = render(
      <ToastProvider>
        <BoxLabelsButton box={{ id: "b1", name: "Box 07" }} />
      </ToastProvider>,
    );
    expect(html).toContain(">Print labels<");
    expect(html).toContain("lucide-printer");
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain(">Labels for Box 07<");
    expect(html).toContain("One label of each. Tick the ones to print.");
    // Closed, it draws no body: nothing is loaded and nothing is sent.
    expect(html).not.toContain("data-skeleton");
  });

  it("with a name, is named by it, shows what the page puts in it, and draws the page's icon only", () => {
    const html = render(
      <ToastProvider>
        <BoxLabelsButton
          box={{ id: "b1", name: "Box 07" }}
          label={<span data-row-label="">Print</span>}
          name="Print labels"
          className="w-full"
        />
      </ToastProvider>,
    );
    const button =
      /<button[^>]*aria-haspopup="dialog"[^>]*>[\s\S]*?<\/button>/.exec(
        html,
      )?.[0];
    expect(button).toContain('aria-label="Print labels"');
    expect(button).toContain('<span data-row-label="">Print</span>');
    // No icon of its own: the page's RowLabel brings it.
    expect(button).not.toContain("<svg");
  });

  it("takes its words and variant from the page that places it", () => {
    const html = render(
      <ToastProvider>
        <BoxLabelsButton
          box={{ id: "b1", name: "Box 07" }}
          label="Print all labels"
          variant="primary"
        />
      </ToastProvider>,
    );
    expect(html).toContain(">Print all labels<");
    expect(html).toContain("border-accent");
  });

  it("the footer's two buttons are 52 px, Close included, and Close alone when nothing can print", () => {
    const p = plan();
    const memory = reconcile(null, p);
    const two = render(
      <BottomSheet
        open
        onClose={() => {}}
        title="Labels for Box 07"
        footer={
          <BoxLabelsFooter
            footer={footerFor(p, memory)}
            busy={false}
            onClose={() => {}}
            onPrint={() => {}}
          />
        }
      />,
    );
    expect(footerSizes(two)).toEqual(["lg", "lg"]);
    expect(two).toContain(">Close<");
    expect(two).toContain(">Print 5 labels<");
    const one = render(
      <BottomSheet
        open
        onClose={() => {}}
        title="Labels for Box 07"
        footer={
          <BoxLabelsFooter
            footer={footerFor(plan({ printer: false }), memory)}
            busy={false}
            onClose={() => {}}
            onPrint={() => {}}
          />
        }
      />,
    );
    expect(footerSizes(one)).toEqual(["lg"]);
  });

  it("the print button reads Sending… while busy, and is held, not disabled, with nothing ticked (focus stays on it)", () => {
    const p = plan();
    const memory = reconcile(null, p);
    const busy = render(
      <BoxLabelsFooter
        footer={footerFor(p, memory, true)}
        busy
        onClose={() => {}}
        onPrint={() => {}}
      />,
    );
    expect(busy).toContain("Sending…");
    expect(busy).toContain('aria-busy="true"');
    const none = plan({ rows: [boxRow(false), ...bagRows()] });
    const untick = { ...reconcile(null, none), ticks: {} };
    const idle = render(
      <BoxLabelsFooter
        footer={footerFor(none, untick)}
        busy={false}
        onClose={() => {}}
        onPrint={() => {}}
      />,
    );
    expect(idle).toContain(">Print labels<");
    // aria-disabled, not the disabled attribute: a key press that sent the last
    // labels leaves keyboard focus on the button.
    const button = /<button[^>]*data-box-labels-print[^>]*>/.exec(idle)?.[0];
    expect(button).toContain('aria-disabled="true"');
    expect(button).not.toMatch(/\sdisabled=""/);
  });
});

describe("the body", () => {
  it("loads with a placeholder and the same in words, in a status region", () => {
    const html = render(
      <BoxLabelsBody
        state={{ phase: "loading" }}
        memory={reconcile(null, plan())}
        note={null}
        saved={null}
        short={false}
        closing={false}
        onTick={() => {}}
        onInstead={() => {}}
        onTryAgain={() => {}}
        onKeepOpen={() => {}}
        onRollNote={() => {}}
      />,
    );
    expect(html).toMatch(/^<output/);
    expect(html).toContain("Loading the labels…");
    expect(html).toContain("data-skeleton");
  });

  it("when it cannot load it says so and offers Try again, or a link to sign in", () => {
    const failed = (signInHref: string | null) =>
      render(
        <BoxLabelsBody
          state={{
            phase: "failed",
            failure: { message: "Something went wrong.", signInHref },
          }}
          memory={reconcile(null, plan())}
          note={null}
          saved={null}
          short={false}
          closing={false}
          onTick={() => {}}
          onInstead={() => {}}
          onTryAgain={() => {}}
          onKeepOpen={() => {}}
          onRollNote={() => {}}
        />,
      );
    const retry = failed(null);
    expect(retry).toContain('role="alert"');
    expect(retry).toContain(
      "The labels could not be loaded. Something went wrong.",
    );
    expect(retry).toContain(">Try again<");
    const signIn = failed("/login?next=%2Fplaces");
    expect(signIn).toContain(">Sign in<");
    expect(signIn).not.toContain("Try again");
  });

  it("S9: with no label address it shows the existing notice and nothing else", () => {
    const html = body(
      plan({ address: false, printer: false, rows: [], groups: [] }),
    );
    expect(html).toContain("Labels cannot be printed yet.");
    expect(html).toContain(">Set the label address<");
    expect(html).not.toContain("<h3");
    expect(checkboxes(html)).toBe(0);
  });

  it("S8: with no printer there are no checkboxes, the words and the link are there, and every row still shows its text and state", () => {
    const html = body(
      plan({
        printer: false,
        groups: [{ size: "35x15", printer: null, held: null }],
      }),
    );
    expect(checkboxes(html)).toBe(0);
    expect(html).toContain(
      "No printer is set up, so these labels cannot be sent from here. Print each one in the browser from its own page, or set up a printer.",
    );
    expect(html).toContain('href="/settings/printer"');
    expect(html).toContain(">Set up a printer<");
    expect(html).toContain("BAG 1 · USB CABLES");
    expect(count(html, ">No label yet<")).toBe(5);
  });

  it("S1: one section, its count, the line with the link to the switch, five ticked rows with their text and state", () => {
    const html = body(plan());
    expect(html).toContain(">35 × 15 mm · 5 labels<");
    expect(count(html, "<h3")).toBe(1);
    expect(html).toContain(
      "50 × 40 mm labels are turned off in Settings, Labels, so Box 07&#x27;s label is 35 × 15 mm too.",
    );
    expect(html).toContain('href="/settings/labels"');
    expect(html).toContain(">Turn on 50 × 40 mm labels<");
    expect(checkboxes(html)).toBe(5);
    expect(checked(html)).toBe(5);
    expect(html).toContain("BOX 07 · CABLES AND CARDS");
    expect(html).toContain("BAG 4 · WALL RACK / BOX 07 · BAG");
    expect(count(html, ">No label yet<")).toBe(5);
    // The description of a checkbox is read with it.
    expect(html).toContain("Prints BAG 1, USB CABLES. No label yet.");
    expect(html).toMatch(/aria-describedby="box-labels-[^"]+-about"/);
    // No roll line while large labels are off.
    expect(html).not.toContain("roll in");
  });

  it("a row whose label waits in Labels has no checkbox and the same three lines", () => {
    const html = body(
      plan({
        rows: [
          boxRow(false),
          ...bagRows([
            { state: "failed", on: null },
            { state: "pending", on: null },
          ]),
        ],
      }),
    );
    expect(checkboxes(html)).toBe(3);
    expect(html).toContain("Not sent: waiting in Labels");
    expect(html).toContain("Not confirmed: waiting in Labels");
    expect(html).toContain("BAG 1 · USB CABLES");
    expect(html).toContain("BAG 2 · CHARGERS");
    expect(html).not.toContain(
      'aria-describedby="box-labels-00000000-0000-4000-8000-000000000001-about"',
    );
  });

  it("the date of a label that was sent is the text the server wrote", () => {
    const html = body(
      plan({
        rows: [
          boxRow(false, { state: "sent", on: "30 Nov 2026" }),
          ...bagRows([{ state: "browser", on: "30 Nov 2026" }]),
        ],
      }),
    );
    expect(html).toContain("Sent 30 Nov 2026");
    expect(html).toContain("Printed from the browser 30 Nov 2026");
    // Sent or printed from the browser: a checkbox, unticked.
    expect(checkboxes(html)).toBe(5);
    expect(checked(html)).toBe(3);
  });

  it("S2: the roll line, the 35 × 15 mm section first, then the 50 × 40 mm section with its waiting note and steps, then 'instead'", () => {
    const html = body(
      plan({
        largeOn: true,
        rollLine: "Workshop Zebra has the 35 × 15 mm roll in.",
        groups: [GO_SMALL, LARGE_WAITS_ONE],
      }),
    );
    expect(html).toContain("Workshop Zebra has the 35 × 15 mm roll in.");
    const small = html.indexOf(">35 × 15 mm · 4 labels<");
    const large = html.indexOf(">50 × 40 mm · 1 label<");
    expect(small).toBeGreaterThan(-1);
    expect(large).toBeGreaterThan(small);
    expect(html).not.toContain("turned off in Settings");
    expect(html).toContain(
      "BOX 07 · CABLES AND CARDS · GARAGE / · WALL RACK · STORAGE BOX · 4F7HQX",
    );
    const note = html.indexOf(
      "This label waits: Workshop Zebra has the 35 × 15 mm roll in.",
    );
    expect(note).toBeGreaterThan(large);
    expect(html).toContain("To print 50 × 40 mm:");
    expect(html).toContain("Load the 50 × 40 mm roll.");
    expect(count(html, ">Calibrate</button>")).toBe(1);
    expect(count(html, ">The 50 × 40 mm roll is in</button>")).toBe(1);
    const instead = html.indexOf(">Print it at 35 × 15 mm instead<");
    expect(instead).toBeGreaterThan(
      html.indexOf(">The 50 × 40 mm roll is in</button>"),
    );
    // The held note is a warning, never the green bar.
    expect(html).not.toContain("bg-ok-fill");
  });

  it("S3: the small section waits with 'These 4 labels wait' and there is no 'instead'", () => {
    const html = body(
      plan({ largeOn: true, groups: [SMALL_WAITS_ONE, GO_LARGE] }),
    );
    expect(html).toContain(
      "These 4 labels wait: Workshop Zebra has the 50 × 40 mm roll in.",
    );
    expect(html).toContain("To print 35 × 15 mm:");
    expect(html).not.toContain("instead");
  });

  it("S5: several printers give the sentence and the link to Printer settings, with no steps", () => {
    const html = body(
      plan({ largeOn: true, groups: [GO_SMALL, LARGE_WAITS_SEVERAL] }),
    );
    expect(html).toContain(
      "This label waits: no printer has the 50 × 40 mm roll in.",
    );
    expect(html).toContain('href="/settings/printer"');
    expect(html).toContain(">Printer settings<");
    expect(html).not.toContain("To print 50 × 40 mm:");
    expect(html).toContain(">Print it at 35 × 15 mm instead<");
  });

  it("'instead' moves the box into the small section and the note goes", () => {
    const p = plan({ largeOn: true, groups: [GO_SMALL, LARGE_WAITS_ONE] });
    const memory = printSmallInstead(reconcile(null, p), p);
    const html = body(p, {}, memory);
    expect(html).toContain(">35 × 15 mm · 5 labels<");
    expect(html).not.toContain(">50 × 40 mm");
    expect(html).not.toContain("This label waits");
  });

  it("the roll said to be in is a small line under the roll line", () => {
    const html = body(
      plan({
        largeOn: true,
        rollLine: "Workshop Zebra has the 50 × 40 mm roll in.",
      }),
      {
        saved: "Saved: Workshop Zebra has the 50 × 40 mm roll in.",
      },
    );
    expect(html).toContain("Saved: Workshop Zebra has the 50 × 40 mm roll in.");
  });

  it("with a held plan and the note of a press of only waiting labels, Calibrate and the roll button each appear once and the result area says Nothing was sent", () => {
    const p = plan({ largeOn: true, groups: [GO_SMALL, LARGE_WAITS_ONE] });
    const note: Note = {
      tone: "warn",
      text: "Nothing was sent. Workshop Zebra has the 35 × 15 mm roll in.",
    };
    const html = body(p, { note });
    expect(count(html, ">Calibrate</button>")).toBe(1);
    expect(count(html, ">The 50 × 40 mm roll is in</button>")).toBe(1);
    expect(html).toContain(
      "Nothing was sent. Workshop Zebra has the 35 × 15 mm roll in.",
    );
    expect(count(html, "To print 50 × 40 mm:")).toBe(1);
  });

  it("the result area is always there: a status region, an alert for a failure, the green bar for a sent note", () => {
    const empty = body(plan());
    expect(empty).toContain('role="status"');
    const failure: Note = {
      tone: "fail",
      text: "5 labels not sent. Printer at 192.0.2.10:9100 did not answer",
      link: { href: "/labels", label: "Open waiting labels" },
    };
    const failed = body(plan(), { note: failure });
    expect(failed).toContain('role="alert"');
    expect(failed).toContain("Printer at 192.0.2.10:9100 did not answer");
    expect(failed).toContain(">Open waiting labels<");
    expect(failed).not.toContain("bg-ok-fill");
    const ok: Note = {
      tone: "ok",
      text: "5 labels sent to Workshop Zebra (192.0.2.10:9100).",
      details: [
        "The printer does not confirm a print: check the label that came out.",
      ],
      sent: { short: "5 labels sent to Workshop Zebra." },
    };
    const sent = body(plan(), { note: ok });
    expect(sent).toContain("bg-ok-fill");
    expect(sent).toContain(
      "5 labels sent to Workshop Zebra (192.0.2.10:9100).",
    );
    const short = body(plan(), { note: ok, short: true, closing: true });
    expect(short).toContain(">5 labels sent to Workshop Zebra.<");
    expect(short).toContain(">Keep open<");
  });
});
