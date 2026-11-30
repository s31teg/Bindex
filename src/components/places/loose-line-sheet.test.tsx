import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LooseLineSheet } from "./loose-line-sheet";

const render = (line: string, removing = false) =>
  renderToStaticMarkup(
    <LooseLineSheet
      open
      onClose={() => {}}
      line={line}
      placeName="Bin 4"
      placeCode="B4K9QX"
      removing={removing}
      onRemove={() => {}}
    />,
  );

describe("M26, the line sheet", () => {
  const html = render("Power bank");

  it("is titled with the line and says it is on the list of the place and not counted", () => {
    expect(html).toMatch(/<h2[^>]*>Power bank<\/h2>/);
    expect(html).toContain("On the list of Bin 4. Not counted.");
  });

  /** The attributes of the tag that holds `text`, in the order of the markup. */
  const tagOf = (markup: string, tag: string, text: string) =>
    [
      ...markup.matchAll(
        new RegExp(`<${tag}\\b[^>]*>(?:(?!</${tag}>).)*${text}</${tag}>`, "gs"),
      ),
    ][0]?.[0] ?? "";

  it("'Make it an item' is a 52 px link to the by-hand form: a tool of 1 for a line with no count", () => {
    const link = tagOf(html, "a", "Make it an item");
    expect(link).toContain('data-size="lg"');
    expect(link).toContain(
      'href="/inventory/new?kind=tool&amp;place=B4K9QX&amp;name=Power%20bank&amp;loose=Power%20bank"',
    );
    expect(html).toContain(
      "Gives it a short code, a label and a count. The line leaves the list when the item is saved.",
    );
  });

  it("a trailing count makes a part with that count and keeps the line as it is", () => {
    const sticks = render("USB sticks ×6");
    expect(sticks).toContain(
      "kind=part&amp;place=B4K9QX&amp;name=USB%20sticks&amp;qty=6",
    );
    expect(sticks).toContain("loose=USB%20sticks%20%C3%976");
  });

  it("'Remove from the list' is a 52 px ghost button, and busy while it works", () => {
    expect(html).toMatch(
      /<button[^>]*data-size="lg"[^>]*>.*Remove from the list<\/button>/,
    );
    expect(html).not.toContain("data-modal-footer");
    expect(render("Power bank", true)).toContain("Removing…");
  });
});
