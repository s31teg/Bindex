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

const render = (result: React.ComponentProps<typeof ScanSheet>["result"]) =>
  renderToStaticMarkup(
    <ScanSheet
      result={result}
      onClose={noop}
      onAmount={noop}
      onStartCheck={noop}
      status={null}
    />,
  );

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
