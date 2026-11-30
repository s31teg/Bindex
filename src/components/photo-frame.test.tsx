import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EmptyPhoto, PhotoFrame } from "./photo-frame";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("PhotoFrame", () => {
  it("renders a plain lazy <img> with alt text and fixed dimensions", () => {
    const html = render(
      <PhotoFrame
        src="/media/items/42.jpg"
        alt="Packaging of the insert"
        size={96}
      />,
    );
    expect(html).toMatch(/<img [^>]*src="\/media\/items\/42\.jpg"/);
    expect(html).toContain('alt="Packaging of the insert"');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('width="96"');
    expect(html).toContain('height="96"');
    expect(html).toContain("size-24");
    expect(html).toContain("object-cover");
  });

  it("uses a fixed 4:3 ratio in the wide size", () => {
    expect(render(<PhotoFrame src="/a.jpg" alt="x" size="wide" />)).toContain(
      "aspect-[4/3]",
    );
  });

  it('draws the whole picture with object-contain when fit is "contain"; the default is unchanged', () => {
    const contain = render(
      <PhotoFrame src="/a.jpg" alt="x" size="wide" fit="contain" />,
    );
    expect(contain).toContain("object-contain");
    expect(contain).not.toContain("object-cover");
    expect(contain).toContain("bg-surface-2");
    const plain = render(<PhotoFrame src="/a.jpg" alt="x" size="wide" />);
    expect(plain).toContain("object-cover");
    expect(plain).not.toContain("object-contain");
  });

  it("without a source shows the placeholder, not an image", () => {
    const html = render(<PhotoFrame alt="No photo yet" />);
    expect(html).not.toContain("<img");
    expect(html).toContain("bg-surface-2");
    expect(html).toContain('aria-label="No photo yet"');
  });

  it("captions the frame", () => {
    const html = render(
      <PhotoFrame alt="" caption="Packaging photo" size="wide" />,
    );
    expect(html).toContain("<figure");
    expect(html).toContain("Packaging photo");
  });
});

describe("EmptyPhoto", () => {
  it("is a 96 px button with a dashed muted border and the words Add photo", () => {
    const html = render(<EmptyPhoto />);
    expect(html).toMatch(/^<button type="button"/);
    expect(html).toContain("border-dashed");
    expect(html).toContain("border-muted");
    expect(html).toContain("size-24");
    expect(html).toContain("Add photo");
  });

  it("is a link when given an href", () => {
    expect(render(<EmptyPhoto href="/inventory/1/photo" />)).toMatch(/^<a /);
  });
});
