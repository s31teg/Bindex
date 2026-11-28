import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PrinterChip, PrinterStatusStrip } from "./printer-status-strip";
import { Button } from "./ui";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("PrinterStatusStrip", () => {
  it.each([
    ["ready", "Printer ready"],
    ["offline", "Printer offline"],
    ["out-of-labels", "Out of labels"],
    ["not-set-up", "Printer not set up"],
  ] as const)("%s says so in words and announces changes", (state, title) => {
    const html = render(<PrinterStatusStrip state={state} />);
    expect(html).toContain(title);
    expect(html).toMatch(/^<output/);
    expect(html).toContain(`data-printer-state="${state}"`);
  });

  it("shows the detail and the action slot", () => {
    const html = render(
      <PrinterStatusStrip
        state="offline"
        detail="192.0.2.10:9100"
        action={<Button>Retry</Button>}
      />,
    );
    expect(html).toContain("192.0.2.10:9100");
    expect(html).toContain("Retry");
    expect(html).toContain("lucide-wifi-off");
  });

  it("out of labels is a warn-fill strip with ink text", () => {
    const html = render(<PrinterStatusStrip state="out-of-labels" />);
    expect(html).toContain("bg-warn-fill");
    expect(html).toContain("text-on-warn-fill");
    expect(html).toContain("lucide-triangle-alert");
  });

  it("is at least 56 px tall", () => {
    expect(render(<PrinterStatusStrip state="ready" />)).toContain("min-h-14");
  });
});

describe("PrinterChip", () => {
  it("is a 44 px link that reads 'name · state'", () => {
    const html = render(<PrinterChip state="ready" name="ZD420-203dpi" />);
    expect(html).toContain('href="/settings/printer"');
    expect(html).toContain("h-11");
    expect(html).toContain("ZD420-203dpi · Ready");
  });
});
