import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ChangeSizeSheet, FillSheet, fillSentence } from "./bin-sheets";

const plan = { count: 27, first: 13, last: 39, halvesStay: false };

describe("the Fill sheet", () => {
  it("says the numbers and the warning, and follows the height", () => {
    expect(fillSentence(plan, null)).toBe(
      "Bins 13 to 39 go on every free unit, row by row. Use this only when each free unit really holds a 1×1 bin.",
    );
    expect(fillSentence(plan, 3)).toBe(
      "Bins 13 to 39 go on every free unit, row by row, each 3U high. Use this only when each free unit really holds a 1×1 bin.",
    );
    expect(fillSentence({ ...plan, halvesStay: true }, null)).toMatch(
      / Free halves stay free\.$/,
    );
    expect(
      fillSentence({ count: 1, first: 5, last: 5, halvesStay: false }, null),
    ).toMatch(/^Bin 5 goes on every free unit/);
  });

  it("opens with its own height field, at the height for new bins", () => {
    const html = renderToStaticMarkup(
      <FillSheet
        open
        onClose={() => {}}
        onConfirm={() => {}}
        busy={false}
        plan={plan}
        height={3}
        onHeight={() => {}}
      />,
    );
    expect(html).toContain("Add 27 bins of 1×1?");
    expect(html).toContain("Height of the new bins");
    expect(html).toMatch(
      /<option value="3" selected="">3U · 21 mm, 25 with lip/,
    );
    expect(html).toContain("Add 27 bins");
    expect(html).toContain("each 3U high");
  });
});

describe("the change-size sheet", () => {
  it("names the bin in the way and says it is removed and its label still opens it", () => {
    const html = renderToStaticMarkup(
      <ChangeSizeSheet
        open
        onClose={() => {}}
        onConfirm={() => {}}
        busy={false}
        binName="Bin 5"
        place="F1-G1"
        removes={[{ name: "Bin 6", place: "G1" }]}
      />,
    );
    expect(html).toContain("Change Bin 5 to F1-G1?");
    expect(html).toContain(
      "Bin 6 (G1) is in the way. It is empty, so it is removed. Its label still opens it.",
    );
    expect(html).toContain("Change size");
  });
});
