import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ActionBar } from "./action-bar";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("ActionBar", () => {
  it("is a labelled group of its buttons", () => {
    const html = render(
      <ActionBar label="Item actions">
        <button type="button">Reorder</button>
        <button type="button">Print label</button>
      </ActionBar>,
    );
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="Item actions"');
    expect(html).toContain("data-action-bar");
  });

  it("never lets a button shrink below its content, so a label is not clipped at 320 px", () => {
    const html = render(
      <ActionBar>
        <button type="button">Reorder</button>
      </ActionBar>,
    );
    // min-w-min (the content's minimum), not min-w-0 (which lets a flex item shrink under its content).
    const classes = /class="([^"]*)"/
      .exec(html)?.[1]
      ?.replaceAll("&amp;", "&")
      .replaceAll("&gt;", ">");
    expect(classes).toContain("[&>*]:min-w-min");
    expect(html).not.toContain("min-w-0");
  });

  it("is marked data-bar in every placement, so the height check finds it", () => {
    for (const placement of ["above-tabs", "flow", "inline"] as const) {
      const html = render(
        <ActionBar placement={placement}>
          <button type="button">Save</button>
        </ActionBar>,
      );
      expect(html).toContain('data-bar=""');
    }
  });

  it("is not marked as a fixed bar when inline", () => {
    const html = render(
      <ActionBar placement="inline">
        <button type="button">Save</button>
      </ActionBar>,
    );
    expect(html).not.toContain("data-action-bar");
  });
});
