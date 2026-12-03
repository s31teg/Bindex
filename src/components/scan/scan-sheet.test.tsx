import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { insertItem } from "./put-away-fixtures";
import { ScanSheet } from "./scan-sheet";
import type { ScanItem } from "./types";

const noop = () => {};
const low: ScanItem = {
  ...insertItem,
  state: "low",
  quantity: 6,
  min: 10,
  minByDefault: true,
};
const ownLow: ScanItem = {
  ...insertItem,
  id: "33333333-3333-4333-8333-333333333333",
  name: "Socket cap screw",
  state: "low",
  quantity: 6,
  min: 20,
  minByDefault: false,
};

const render = (
  result: React.ComponentProps<typeof ScanSheet>["result"],
  status: React.ComponentProps<typeof ScanSheet>["status"] = null,
) =>
  renderToStaticMarkup(
    <ScanSheet
      result={result}
      onClose={noop}
      onAmount={noop}
      onStartCheck={noop}
      status={status}
    />,
  );

const region = (html: string) =>
  html.match(/<(?:div|p)[^>]*data-scan="status"[^>]*>/)?.[0] ?? "";
/** From the status region's opening tag to its own closing tag (a note holds a `p`, so this counts the nesting). */
const inside = (html: string) => {
  const start = html.search(/<(?:div|p)[^>]*data-scan="status"/);
  if (start < 0) return "";
  const name = html.slice(start + 1).match(/^\w+/)?.[0] ?? "div";
  let depth = 0;
  for (const m of html
    .slice(start)
    .matchAll(new RegExp(`<${name}[\\s>]|</${name}>`, "g"))) {
    depth += m[0].startsWith("</") ? -1 : 1;
    if (depth === 0) return html.slice(start, start + m.index + m[0].length);
  }
  return html.slice(start);
};

describe("Look up: the scan result sheet", () => {
  it("says DEFAULT in the chip of a part low by the default minimum", () => {
    const html = render({ kind: "item", item: low });
    expect(html).toContain("Low · default 10");
    expect(html).not.toContain("Low · min");
    expect(html).toContain(">Reorder<");
  });

  it("keeps MIN for a part low by its own minimum", () => {
    const html = render({ kind: "item", item: ownLow });
    expect(html).toContain("Low · min 20");
    expect(html).not.toContain("default");
  });

  it("says DEFAULT in the rows of the matches list, and MIN in the others", () => {
    const html = render({
      kind: "matches",
      query: "5012345678917",
      items: [low, ownLow],
      total: 2,
    });
    expect(html).toContain("Low · default 10");
    expect(html).toContain("Low · min 20");
  });
});

describe("Look up: what the sheet says about a quick amount", () => {
  it.each([
    "Removed 1. 4 left.",
    "Added 1. 5 left.",
    "Undone. 5 left.",
  ])("draws %j as the green note, with the Check icon and one live region", (message) => {
    const html = render(
      { kind: "item", item: low },
      { kind: "ok", message, undo: noop },
    );
    const tagged = region(html);
    expect(tagged).toContain('role="status"');
    expect(tagged).toContain('aria-atomic="true"');
    expect(tagged).toContain("bg-ok-fill");
    expect(tagged).toContain("text-on-ok-fill");
    expect(inside(html)).toContain("lucide-check");
    expect(inside(html)).toContain(message);
    expect(html.match(/data-scan="status"/g)).toHaveLength(1);
  });

  it("puts the Undo inside the note at 44 px: it is a line of the sheet's content, not its footer (amendment 40)", () => {
    const html = render(
      { kind: "item", item: low },
      { kind: "ok", message: "Removed 1. 4 left.", undo: noop },
    );
    const undo = inside(html).match(/<button[^>]*>/)?.[0] ?? "";
    expect(undo).toContain("h-11");
    expect(undo).not.toContain("h-13");
    expect(undo).toContain("border-on-ok-fill");
    expect(inside(html)).toContain("Undo");
  });

  it("has no button when the change has nothing to take back", () => {
    const html = render(
      { kind: "item", item: low },
      { kind: "ok", message: "Undone. 5 left." },
    );
    expect(inside(html)).not.toContain("<button");
  });

  it("keeps a refusal ink, with role alert, a bold sentence and a ghost Undo: never green", () => {
    const html = render(
      { kind: "item", item: low },
      { kind: "error", message: "Not enough in stock.", undo: noop },
    );
    const tagged = region(html);
    expect(tagged).toContain('role="alert"');
    expect(tagged).toContain("text-ink");
    expect(tagged).not.toContain("bg-ok-fill");
    expect(inside(html)).not.toContain("lucide-check");
    expect(inside(html)).toContain("font-semibold");
  });

  it("draws nothing when it has said nothing", () => {
    expect(render({ kind: "item", item: low })).not.toContain(
      'data-scan="status"',
    );
  });
});
