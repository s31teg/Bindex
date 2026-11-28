import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Progress, stepStates } from "./progress";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("Progress", () => {
  it("up to 40 steps draws one square per step with aria values", () => {
    const html = render(
      <Progress
        value={18}
        max={24}
        label="Stock check progress"
        title="Box 03 · stock check"
      />,
    );
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="18"');
    expect(html).toContain('aria-valuemax="24"');
    expect(html.match(/data-step="counted"/g)).toHaveLength(18);
    expect(html.match(/data-step="current"/g)).toHaveLength(1);
    expect(html.match(/data-step="todo"/g)).toHaveLength(5);
  });

  it("is readable without colour: the count is written out", () => {
    const html = render(<Progress value={18} max={24} label="Stock check" />);
    expect(html).toContain("18 of 24 counted");
    expect(html).toContain('aria-valuetext="18 of 24 counted"');
  });

  it("counted is ink, current is accent with an ink ring, remaining is outlined", () => {
    const html = render(<Progress value={1} max={3} label="x" />);
    expect(html).toContain("bg-inverse");
    expect(html).toContain("bg-accent");
    expect(html).toContain("border-ink");
    expect(html).toContain("border-y-2");
    expect(html).toContain("border-muted");
  });

  it("complete shows all counted and no current square", () => {
    const html = render(<Progress value={24} max={24} label="x" />);
    expect(html.match(/data-step="counted"/g)).toHaveLength(24);
    expect(html).not.toContain('data-step="current"');
    expect(html).toContain("24 of 24 counted");
  });

  it("above 40 steps becomes one continuous bar", () => {
    const html = render(<Progress value={112} max={240} label="Garage" />);
    expect(html).not.toContain("data-step");
    expect(html).toContain("width:46.66");
    expect(html).toContain('aria-valuenow="112"');
    expect(html).toContain("112 of 240 counted");
  });

  it("exactly 40 steps still uses squares", () => {
    expect(render(<Progress value={3} max={40} label="x" />)).toContain(
      "data-step",
    );
    expect(render(<Progress value={3} max={41} label="x" />)).not.toContain(
      "data-step",
    );
  });

  it("clamps the value into range", () => {
    const html = render(<Progress value={99} max={5} label="x" />);
    expect(html).toContain('aria-valuenow="5"');
  });
});

describe("Progress squares in working order", () => {
  it("after Matches on the first line and Skip on the second, the accent square is the current line's own place", () => {
    // Four lines: D1 counted, B2 skipped, D2 current (the third), the fourth still to do.
    const html = render(
      <Progress
        value={1}
        max={4}
        done={[true, false, false, false]}
        current={2}
        label="Stock check progress"
      />,
    );
    const states = [...html.matchAll(/data-step="(\w+)"/g)].map((m) => m[1]);
    expect(states).toEqual(["counted", "todo", "current", "todo"]);
    expect(html).toContain("1 of 4 counted");
  });

  it("stepStates: a skipped step stays remaining, a counted step after the current one stays counted", () => {
    expect(stepStates(4, 2, [true, false, true, false], 1)).toEqual([
      "counted",
      "current",
      "counted",
      "todo",
    ]);
  });

  it("stepStates: without the order it is the first value counted, then current", () => {
    expect(stepStates(3, 1)).toEqual(["counted", "current", "todo"]);
  });

  it("a revisited counted line is still drawn as the current one", () => {
    expect(stepStates(2, 2, [true, true], 0)).toEqual(["current", "counted"]);
  });
});
