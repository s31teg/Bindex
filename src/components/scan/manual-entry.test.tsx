import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ManualEntry } from "./manual-entry";
import {
  ENTRY_HELP,
  PUT_AWAY_ENTRY_HELP,
  submitTyped,
} from "./manual-entry-logic";

const render = (extra: Record<string, unknown> = {}) =>
  renderToStaticMarkup(
    <ManualEntry onSubmitText={() => {}} onPhoto={() => {}} {...extra} />,
  );

describe("submitTyped", () => {
  it("empties the field after a Find when asked to (Put away), so a second reader scan is not appended to the first", () => {
    expect(submitTyped(" 5012345678900 ", true)).toEqual({
      text: "5012345678900",
      next: "",
    });
  });

  it("leaves the text where it was without it (Look up, Take out, Count), as it always did", () => {
    expect(submitTyped("7K2Q9X", false)).toEqual({
      text: "7K2Q9X",
      next: "7K2Q9X",
    });
  });

  it("looks nothing up for spaces, and keeps what is there", () => {
    expect(submitTyped("   ", true)).toEqual({ text: null, next: "   " });
    expect(submitTyped("", false)).toEqual({ text: null, next: "" });
  });
});

describe("ManualEntry help", () => {
  it("says what a label is, unless the screen gives other words", () => {
    expect(render()).toContain(ENTRY_HELP);
    expect(render()).not.toContain(PUT_AWAY_ENTRY_HELP);
  });

  it("says in Put away that a barcode's number may be typed too, and keeps its label and placeholder", () => {
    const html = render({ help: PUT_AWAY_ENTRY_HELP, clearAfterSubmit: true });
    expect(html).toContain(
      "The six characters on a Bindex label, or the number under a barcode.",
    );
    expect(html).not.toContain(ENTRY_HELP);
    expect(html).toContain("Or type the code");
    expect(html).toContain('placeholder="7K2Q9X"');
  });
});
