import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ScanCaption } from "./scan-caption";
import { cancelName, ScanWaitButton, ScanWaitNotice } from "./scan-wait";

const noop = () => {};
const place = { kind: "place", itemName: "Wing nut M6" } as const;
const label = { kind: "label" } as const;

describe("the waits of Put away", () => {
  it("name their Cancel by what it ends", () => {
    expect(cancelName(place)).toBe("Cancel scanning a place");
    expect(cancelName(label)).toBe("Cancel scanning a label");
  });

  it("put a 44 px Cancel on the scrim above the caption", () => {
    const html = renderToStaticMarkup(
      <ScanWaitButton wait={place} onCancel={noop} />,
    );
    expect(html).toContain('aria-label="Cancel scanning a place"');
    expect(html).toContain("bg-scrim");
    expect(html).toContain('data-size="md"');
    // It sits in the caption's own column, not at an offset of its own that a tall caption would cover.
    expect(html).not.toContain("absolute");
    expect(html).not.toContain("bottom-14");
  });

  it("puts what is above the caption in the caption's own column", () => {
    const html = renderToStaticMarkup(
      <ScanCaption
        text="A caption of three lines"
        above={<ScanWaitButton wait={place} onCancel={noop} />}
      />,
    );
    const column = html.indexOf("flex-col");
    expect(column).toBeGreaterThan(-1);
    expect(html.indexOf("data-scan-wait")).toBeGreaterThan(column);
    expect(html.indexOf("data-scan-wait")).toBeLessThan(
      html.indexOf("data-scan-caption"),
    );
  });

  it("say the sentence and put Cancel above the typed field when there is no camera", () => {
    const html = renderToStaticMarkup(
      <ScanWaitNotice wait={place} onCancel={noop} />,
    );
    expect(html).toContain(
      "Scan the label of the place where Wing nut M6 goes.",
    );
    expect(html).toContain('aria-label="Cancel scanning a place"');
    const other = renderToStaticMarkup(
      <ScanWaitNotice wait={label} onCancel={noop} />,
    );
    expect(other).toContain(
      "Scan the Bindex label of the item, or of the place it lives in.",
    );
    expect(other).toContain('aria-label="Cancel scanning a label"');
  });
});
