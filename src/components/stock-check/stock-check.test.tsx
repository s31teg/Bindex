import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  NoPastChecks,
  NothingToCount,
  OpenCheckCard,
  PastCheckRow,
  resultText,
} from "./check-lists";
import { CheckMap } from "./check-map";
import { ChangeList, DifferenceList } from "./difference-list";
import { formatWhen } from "./format";
import { reviewOf } from "./logic";
import type { CheckBoxView, CheckLineView } from "./types";

function line(
  locationId: string,
  itemId: string,
  expectedQty: number,
  countedQty: number | null,
  currentQty = expectedQty,
  movedSinceCount = 0,
): CheckLineView {
  return {
    key: `${locationId}.${itemId}`,
    itemId,
    locationId,
    itemName: `Item ${itemId}`,
    itemSpec: "M3×5×4",
    itemCode: null,
    unit: "pcs",
    place: `Box 01 / ${locationId}`,
    placeName: locationId,
    expectedQty,
    countedQty,
    currentQty,
    movedSinceCount,
    commitQty:
      countedQty === null ? null : Math.max(0, countedQty + movedSinceCount),
    photoSrc: null,
    itemPictureChoice: null,
  };
}

const box: CheckBoxView = {
  id: "box",
  name: "Box 01",
  rows: 2,
  cols: 3,
  cells: [
    { id: "A1", rowIdx: 0, colIdx: 0, rowSpan: 1, colSpan: 1, name: "A1" },
    { id: "B1", rowIdx: 0, colIdx: 1, rowSpan: 1, colSpan: 1, name: "B1" },
    { id: "C1", rowIdx: 0, colIdx: 2, rowSpan: 1, colSpan: 1, name: "C1" },
    { id: "A2", rowIdx: 1, colIdx: 0, rowSpan: 1, colSpan: 1, name: "A2" },
    { id: "B2", rowIdx: 1, colIdx: 1, rowSpan: 1, colSpan: 1, name: "B2" },
    { id: "C2", rowIdx: 1, colIdx: 2, rowSpan: 2, colSpan: 1, name: "C2" },
  ],
};

describe("CheckMap", () => {
  const lines = [
    line("A1", "a", 5, 5),
    line("B1", "b", 5, null),
    line("B1", "c", 5, 4),
    line("C1", "d", 5, null),
  ];
  const html = renderToStaticMarkup(
    <CheckMap box={box} lines={lines} currentId="C1" onSelect={() => {}} />,
  );

  it("says each cell's state in words, not only in colour", () => {
    expect(html).toContain('aria-label="A1, counted"');
    expect(html).toContain('aria-label="B1, partly counted"');
    expect(html).toContain('aria-label="C1, current, not counted"');
    expect(html).toContain('aria-label="A2, nothing to count"');
  });

  it("marks counted with a tick, the current cell with 'now', and partly counted with a fraction", () => {
    expect(html).toMatch(/data-progress="counted"[^>]*>.*?<svg/);
    expect(html).toContain(">now<");
    expect(html).toContain("1/2");
    expect(html).toContain('aria-current="true"');
  });

  it("labels the columns A to C and the rows 1 and 2, and has a key", () => {
    for (const text of [">A<", ">B<", ">C<", ">1<", ">2<"]) {
      expect(html).toContain(text);
    }
    expect(html).toContain('aria-label="Key"');
    expect(html).toContain("Nothing to count");
  });

  it("makes only cells with something to count buttons", () => {
    expect(html.match(/<button/g)).toHaveLength(3);
  });
});

describe("DifferenceList", () => {
  const review = reviewOf(
    [line("B2", "b", 132, 128), line("D1", "d", 0, 3), line("A1", "a", 20, 20)],
    false,
  );

  it("lists only the differences with a signed number and words", () => {
    const html = renderToStaticMarkup(<DifferenceList rows={review.rows} />);
    expect(html).toContain("4 fewer than expected");
    expect(html).toContain("−4");
    expect(html).toContain("3 more than expected");
    expect(html).toContain("132 → 128");
    expect(html).not.toContain("Item a");
  });

  it("links a row to its line when asked", () => {
    const html = renderToStaticMarkup(
      <DifferenceList
        rows={review.rows}
        hrefFor={(r) => `/check/x?line=${r.line.key}`}
      />,
    );
    expect(html).toContain('href="/check/x?line=B2.b"');
  });

  it("adds up a line whose stock moved after the count: stock now to what Finish sets", () => {
    // Counted 125 while stock was 129, then 2 taken out: stock 127, Finish sets 123.
    const moved = reviewOf([line("B2", "b", 129, 125, 127, -2)], false);
    const html = renderToStaticMarkup(<DifferenceList rows={moved.rows} />);
    expect(html).toContain("4 fewer than expected");
    expect(html).toContain("−4");
    expect(html).toContain("127 → 123");
    expect(html).toContain("2 taken out since you counted 125");
    expect(html).not.toContain("the count replaces it");
  });

  it("says what was added since the count, and has no note when nothing moved", () => {
    const added = reviewOf([line("B2", "b", 20, 18, 25, 5)], false);
    expect(
      renderToStaticMarkup(<DifferenceList rows={added.rows} />),
    ).toContain("5 added since you counted 18");
    expect(
      renderToStaticMarkup(<DifferenceList rows={review.rows} />),
    ).not.toContain("since you counted");
  });
});

describe("name and spec in the review rows (320 px)", () => {
  /** The classes of the element whose text is exactly `text`. */
  const classesOf = (html: string, text: string) =>
    new RegExp(`<span class="([^"]*)">${text}</span>`).exec(html)?.[1] ?? "";

  it("DifferenceList wraps the name and never truncates the spec", () => {
    const review = reviewOf([line("B2", "b", 132, 128)], false);
    const html = renderToStaticMarkup(<DifferenceList rows={review.rows} />);
    expect(classesOf(html, "M3×5×4")).not.toMatch(
      /truncate|line-clamp|whitespace-nowrap/,
    );
    expect(classesOf(html, "M3×5×4")).toContain("break-words");
    expect(classesOf(html, "Item b")).not.toMatch(
      /truncate|line-clamp|whitespace-nowrap/,
    );
    expect(classesOf(html, "Item b")).toContain("break-words");
    // The name and spec sit in a wrapping row, so the spec can go on its own line.
    expect(html).toMatch(/flex min-w-0 flex-wrap[^"]*"><span[^>]*>Item b</);
  });

  it("ChangeList wraps the name and never truncates the spec", () => {
    const html = renderToStaticMarkup(
      <ChangeList
        changes={[
          {
            key: "a",
            itemName: "Heat-set insert",
            itemSpec: "M3×5×4 brass",
            place: "Box 01 / B2",
            delta: -5,
            from: 145,
            to: 140,
          },
        ]}
      />,
    );
    expect(classesOf(html, "M3×5×4 brass")).not.toMatch(
      /truncate|line-clamp|whitespace-nowrap/,
    );
    expect(classesOf(html, "M3×5×4 brass")).toContain("break-words");
    expect(classesOf(html, "Heat-set insert")).not.toMatch(
      /truncate|line-clamp|whitespace-nowrap/,
    );
    expect(html).toMatch(/flex min-w-0 flex-wrap/);
  });
});

describe("check lists", () => {
  const NOW = new Date("2026-11-27T16:00:00");
  const entry = {
    id: "id1",
    name: "Box 01",
    path: "Office / Shelf A / Box 01",
    status: "open" as const,
    startedAt: "2026-11-27T11:00:00.000Z",
    total: 9,
    counted: 6,
    differences: 1,
    adjusted: 0,
    totalAdded: 0,
    totalRemoved: 0,
  };

  it("shows progress in words and a link that resumes the check", () => {
    const html = renderToStaticMarkup(
      <OpenCheckCard check={entry} now={NOW} />,
    );
    expect(html).toContain("6 of 9 counted");
    expect(html).toContain('href="/check/id1"');
    expect(html).toContain("Resume");
  });

  it("describes what a check changed", () => {
    expect(resultText({ ...entry, status: "abandoned" })).toBe(
      "Abandoned. No stock changed.",
    );
    expect(resultText({ ...entry, status: "committed" })).toBe(
      "No stock changed.",
    );
    expect(
      resultText({
        ...entry,
        status: "committed",
        adjusted: 3,
        totalAdded: 5,
        totalRemoved: 9,
      }),
    ).toBe("3 lines changed: +5 and −9 in total");
    expect(
      renderToStaticMarkup(
        <PastCheckRow check={{ ...entry, status: "committed" }} now={NOW} />,
      ),
      // The app's one date format (never the long "27 Nov 2026"), whatever day the test runs.
    ).toContain(formatWhen(entry.startedAt, NOW));
  });
});

describe("empty states", () => {
  it("uses the EmptyState recipe, with an Add a place action", () => {
    const html = renderToStaticMarkup(<NothingToCount />);
    expect(html).toContain("<h3");
    expect(html).toContain("Nothing to count yet");
    expect(html).toContain('href="/places"');
    expect(html).toContain("Add a place");
    expect(renderToStaticMarkup(<NoPastChecks />)).toContain("<h3");
  });
});

describe("ChangeList", () => {
  it("lists every changed line with the real change and the stock it found", () => {
    const html = renderToStaticMarkup(
      <ChangeList
        changes={[
          {
            key: "a",
            itemName: "Washer",
            itemSpec: "M3",
            place: "Box 01 / B2",
            delta: -5,
            from: 145,
            to: 140,
          },
          {
            key: "b",
            itemName: "Heat-set insert",
            itemSpec: null,
            place: "Box 01 / C1",
            delta: 3,
            from: 20,
            to: 23,
          },
        ]}
      />,
    );
    expect(html).toContain("145 → 140");
    expect(html).toContain("−5");
    expect(html).toContain("Removed 5");
    expect(html).toContain("20 → 23");
    expect(html).toContain("+3");
    expect(html).toContain("Added 3");
    expect(html).not.toContain("150");
  });
});
