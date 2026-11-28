import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Lockup } from "./lockup";
import { Mark } from "./mark";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("Mark", () => {
  it("is decorative by default and uses ink and accent tokens only", () => {
    const html = render(<Mark />);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("fill-ink");
    expect(html).toContain("fill-accent");
    expect(html).not.toMatch(/#[0-9a-f]{3,6}/i);
  });

  it("keeps the published geometry", () => {
    const html = render(<Mark />);
    expect(html).toContain('d="M0 0H60V180H180V90H240V240H0Z"');
    expect(html).toContain('x="90" y="90" width="60" height="60"');
  });

  it("can carry a name", () => {
    expect(render(<Mark label="Bindex" size={48} />)).toContain(
      'aria-label="Bindex"',
    );
  });
});

describe("Lockup", () => {
  it("has the accessible name Bindex", () => {
    const html = render(<Lockup />);
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Bindex"');
  });

  it("keeps the blue module and the blue i-dot, drawn with tokens", () => {
    const html = render(<Lockup />);
    expect(html.match(/fill-accent/g)).toHaveLength(2);
    expect(html).toContain("fill-ink");
    expect(html).not.toMatch(/#[0-9a-f]{3,6}/i);
  });

  it("scales width with the 336 x 64 artwork", () => {
    const html = render(<Lockup height={32} />);
    expect(html).toContain('width="168"');
    expect(html).toContain('height="32"');
  });
});
