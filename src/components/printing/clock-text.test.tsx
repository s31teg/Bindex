import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Ago } from "./ago";
import { FormatList } from "./format-list";
import { describePrinterState, readStoredStatus } from "./printer-state";
import { PrinterStateStrip } from "./printer-state-strip";

/**
 * Hydration: the server's render and the browser's first render must write the
 * same text. These render with the machine's clock far from the time the
 * server rendered at, as a browser whose clock runs ahead does, and expect the
 * text counted from `renderedAt`.
 */

const RENDERED_AT = "2026-11-27T14:00:00.000Z";

afterEach(() => {
  vi.useRealTimers();
});

function clockAhead(ms: number) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(Date.parse(RENDERED_AT) + ms));
}

describe.each([
  ["90 seconds", 90_000],
  ["61 minutes", 61 * 60_000],
  ["3 days", 3 * 24 * 3_600_000],
])("with the clock %s ahead of the server's render", (_name, ahead) => {
  it("Ago counts from the render time", () => {
    clockAhead(ahead);
    expect(
      renderToStaticMarkup(
        <Ago iso="2026-11-27T13:55:00.000Z" renderedAt={RENDERED_AT} />,
      ),
    ).toBe("5 min ago");
  });

  it("the printer strip writes the age the server wrote", () => {
    clockAhead(ahead);
    const view = describePrinterState(
      readStoredStatus({
        reachable: true,
        state: "ready",
        summary: "Ready",
        problems: [],
        warnings: [],
        checkedAt: "2026-11-27T13:59:30.000Z",
      }),
      new Date(RENDERED_AT),
    );
    const html = renderToStaticMarkup(<PrinterStateStrip view={view} />);
    expect(html).toContain("Checked");
    expect(html).toContain("just now");
    expect(html).not.toMatch(/min ago|h ago|d ago/);
  });

  it("the format list writes the age the server wrote", () => {
    clockAhead(ahead);
    const html = renderToStaticMarkup(
      <FormatList
        renderedAt={RENDERED_AT}
        formats={[
          {
            name: "BXP1A",
            kind: "part",
            tier: "A",
            state: "installed",
            verifiedAt: "2026-11-27T13:55:00.000Z",
          },
        ]}
      />,
    );
    expect(html).toContain("Seen on the printer");
    expect(html).toContain("5 min ago");
  });
});

describe("describePrinterState", () => {
  it("stamps the view with the time it was made at, checked or not", () => {
    const now = new Date(RENDERED_AT);
    expect(describePrinterState(null, now).renderedAt).toBe(RENDERED_AT);
    const checked = describePrinterState(
      readStoredStatus({
        reachable: false,
        state: "offline",
        summary: "",
        problems: [],
        warnings: [],
        checkedAt: "2026-11-27T13:00:00.000Z",
      }),
      now,
    );
    expect(checked.renderedAt).toBe(RENDERED_AT);
  });

  it("stamps the clock's own time when the caller passes it", () => {
    clockAhead(0);
    expect(describePrinterState(null, new Date()).renderedAt).toBe(RENDERED_AT);
  });
});
