/**
 * Reads the elements back out of an SVG made by renderLabelSvg, so tests can
 * compare the preview's coordinates with the ZPL's. Not a general SVG parser.
 */

/** Pulls the elements back out of an SVG string. */
export function parseSvg(svg: string) {
  const attr = (tag: string, name: string) =>
    new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
  const tags = [...svg.matchAll(/<(text|path|rect)\b[^>]*>/g)].map((m) => m[0]);
  const elements = tags.map((tag) => ({
    tag,
    field: attr(tag, "data-field") ?? "",
    d: attr(tag, "d"),
    x: Number(attr(tag, "x")),
    y: Number(attr(tag, "y")),
    fontSize: Number(attr(tag, "font-size")),
    textLength: Number(attr(tag, "textLength")),
  }));
  const texts = [...svg.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)].map(
    (m) => m[1],
  );
  return { elements, texts, viewBox: /viewBox="([^"]*)"/.exec(svg)?.[1] };
}

/** The filled rectangles of a path made of M x y h w v h h -w z subpaths. */
export function pathRects(d: string) {
  return [...d.matchAll(/M(-?\d+) (-?\d+)h(-?\d+)v(-?\d+)h-?\d+z/g)].map(
    (m) => ({
      x: Number(m[1]),
      y: Number(m[2]),
      w: Number(m[3]),
      h: Number(m[4]),
    }),
  );
}
