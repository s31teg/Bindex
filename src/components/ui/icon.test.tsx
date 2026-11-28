import { Check } from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Icon } from "./icon";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("Icon", () => {
  it("is decorative by default", () => {
    const html = render(<Icon icon={Check} />);
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain("aria-label");
    expect(html).not.toContain('role="img"');
  });

  it("is a labelled image when given a label", () => {
    const html = render(<Icon icon={Check} label="Done" />);
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Done"');
    expect(html).not.toContain("aria-hidden");
  });

  it("draws a 2 px stroke with square caps and miter joins", () => {
    const html = render(<Icon icon={Check} />);
    expect(html).toContain('stroke-width="2"');
    expect(html).toContain('stroke-linecap="square"');
    expect(html).toContain('stroke-linejoin="miter"');
  });

  it.each([24, 20, 16] as const)("renders at %i px", (size) => {
    const html = render(<Icon icon={Check} size={size} />);
    expect(html).toContain(`width="${size}"`);
    expect(html).toContain(`height="${size}"`);
  });

  it("defaults to 24 px", () => {
    expect(render(<Icon icon={Check} />)).toContain('width="24"');
  });
});
