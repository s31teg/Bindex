import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { InventoryRow } from "./inventory-row";
import { RowList } from "./row-list";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

const part = {
  href: "/inventory/7K2Q9X",
  name: "Heat-set insert",
  kind: "part",
  spec: "M3×5×4",
  material: "Brass",
  pictureChoice: null,
  location: "Box 01 / B2",
  quantity: 132,
  min: 20,
} as const;

describe("InventoryRow", () => {
  it("is one link, at least 80 px tall, with no link inside it", () => {
    const html = render(<InventoryRow {...part} />);
    expect(html.match(/<a /g)).toHaveLength(1);
    expect(html).toContain('href="/inventory/7K2Q9X"');
    expect(html).toContain("min-h-20");
    expect(html).toMatch(/^<li/);
  });

  it("shows name, spec, material, location chip and quantity", () => {
    const html = render(<InventoryRow {...part} />);
    expect(html).toContain("Heat-set insert");
    expect(html).toContain("M3×5×4");
    expect(html).toContain("· Brass");
    expect(html).toContain("Box 01 / B2");
    expect(html).toContain(">132<");
    expect(html).toContain('aria-label="In stock"');
    expect(html).not.toContain("Low");
    expect(html).not.toContain(">Out<");
  });

  it("marks low with the outlined glyph and a LOW chip that names the minimum", () => {
    const html = render(
      <InventoryRow {...part} quantity={6} min={10} spec="M3×23" />,
    );
    expect(html).toContain('aria-label="Low stock"');
    expect(html).toContain("Low · min 10");
  });

  it("names the default minimum when the row follows it, and an own minimum otherwise", () => {
    const byDefault = render(
      <InventoryRow {...part} quantity={6} min={10} minByDefault />,
    );
    expect(byDefault).toContain("Low · default 10");
    expect(byDefault).not.toContain("min 10");
    // An out row has no minimum words either way.
    const out = render(
      <InventoryRow {...part} quantity={0} min={10} minByDefault />,
    );
    expect(out).toContain(">Out<");
    expect(out).not.toContain("default");
    // minByDefault false (or left out): the markup is the own-minimum row's, byte for byte.
    expect(
      render(
        <InventoryRow {...part} quantity={6} min={10} minByDefault={false} />,
      ),
    ).toBe(render(<InventoryRow {...part} quantity={6} min={10} />));
  });

  it("takes the item's state from `state`, whatever this place holds", () => {
    // 10 here, 142 in all, minimum 20: the row for this place is not low.
    const html = render(
      <InventoryRow {...part} quantity={10} min={20} state="ok" />,
    );
    expect(html).toContain('aria-label="In stock"');
    expect(html).toContain(">10<");
    expect(html).not.toContain("Low");
    // A place with none of an item that is in stock elsewhere: 0, no OUT.
    const none = render(
      <InventoryRow {...part} quantity={0} min={20} state="ok" />,
    );
    expect(none).toContain(">0<");
    expect(none).not.toContain(">Out<");
    expect(none).not.toContain("Out of stock");
  });

  it("marks out with the empty-bin glyph and an OUT chip, with 0 shown", () => {
    const html = render(<InventoryRow {...part} quantity={0} />);
    expect(html).toContain('aria-label="Out of stock"');
    expect(html).toContain(">Out<");
    expect(html).toContain(">0<");
  });

  it("does not colour the quantity", () => {
    const html = render(<InventoryRow {...part} quantity={0} />);
    expect(html).toMatch(/inline-flex items-baseline gap-1 text-ink/);
  });

  it("a selected row carries the tint, the 8 px marker and aria-current", () => {
    const html = render(<InventoryRow {...part} selected />);
    expect(html).toContain('aria-current="true"');
    expect(html).toContain("bg-accent-quiet");
    expect(html).toContain("data-row-marker");
    expect(html).toContain("size-2");
    const plain = render(<InventoryRow {...part} />);
    expect(plain).not.toContain("aria-current");
    expect(plain).not.toContain("data-row-marker");
  });

  it("a tool shows its path as a muted line and no location chip", () => {
    const html = render(
      <InventoryRow
        href="/inventory/T1"
        name="2.5 mm hex driver"
        kind="tool"
        pictureChoice={null}
        location="Garage / Tool cabinet / Drawer 2"
        quantity={1}
      />,
    );
    // The steps before the drawer can be cut; the drawer never is.
    expect(html).toContain("Garage / Tool cabinet</span>");
    expect(html).toMatch(/flex-none whitespace-nowrap">Drawer 2</);
    expect(html).not.toContain("bg-surface-2 px-2");
    expect(html).toContain('aria-label="In stock"');
  });

  it("a dowel pin row keeps the 40 px picture slot", () => {
    const html = render(
      <InventoryRow
        {...part}
        name="D3 Dowel Pin"
        spec="3×16 mm"
        material="Stainless Steel"
      />,
    );
    expect(html).toContain("<picture");
    expect(html).toContain("type=dowel&amp;length=16&amp;od=3");
    expect(html).toContain('width="40"');
    expect(html).toContain('height="40"');
    expect(html.indexOf("<picture")).toBeLessThan(html.indexOf("D3 Dowel Pin"));
  });

  it("keeps glyphs in one column with a 3ch quantity box", () => {
    expect(render(<InventoryRow {...part} />)).toContain("min-width:3ch");
  });

  it("shows the photo frame only when asked", () => {
    // A part Bindex cannot draw: no picture, so no <img> unless a photo is asked for.
    const undrawn = { ...part, name: "Wing nut", spec: "M3" };
    expect(render(<InventoryRow {...undrawn} />)).not.toContain("<img");
    const withPhoto = render(
      <InventoryRow {...undrawn} photo={{ src: "/media/items/1.jpg" }} />,
    );
    expect(withPhoto).toContain('src="/media/items/1.jpg"');
    expect(withPhoto).toContain('loading="lazy"');
  });

  it("shows the part's picture before the name, 40 px, with an empty alt and a dark source", () => {
    const html = render(<InventoryRow {...part} />);
    expect(html).toContain("<picture");
    expect(html).toContain('media="(prefers-color-scheme: dark)"');
    expect(html).toContain("type=insert&amp;thread=M3&amp;length=4&amp;od=5");
    expect(html).toContain("material=brass");
    expect(html).toContain('width="40"');
    expect(html).toContain('height="40"');
    expect(html).toContain('alt=""');
    expect(html.indexOf("<picture")).toBeLessThan(
      html.indexOf("Heat-set insert"),
    );
    expect(html).not.toContain("data-picture-space");
  });

  it("takes a black oxide screw from its material and a length from its spec", () => {
    const html = render(
      <InventoryRow
        {...part}
        name="Socket Head Cap Screw"
        spec="M3×8"
        material="Black Oxide"
      />,
    );
    expect(html).toContain(
      "type=shcs&amp;thread=M3&amp;length=8&amp;material=black",
    );
  });

  it("with no picture it shows none and reserves nothing, unless the list asks for the space", () => {
    const undrawn = { ...part, name: "Compression spring", spec: "8×20" };
    const alone = render(<InventoryRow {...undrawn} />);
    expect(alone).not.toContain("<picture");
    expect(alone).not.toContain("data-picture-space");
    const aligned = render(<InventoryRow {...undrawn} alignPictures />);
    expect(aligned).not.toContain("<picture");
    expect(aligned).toContain("data-picture-space");
    expect(aligned).toContain('aria-hidden="true"');
  });

  it("a chosen drawing is drawn on a name Bindex does not read, and a chosen none keeps the room only when asked", () => {
    const chosen = render(
      <InventoryRow
        {...part}
        name="Coupling nut"
        spec="M4"
        material={null}
        pictureChoice={{
          source: "drawing",
          drawing: {
            type: "nut",
            thread: "M4",
            length: null,
            outerDiameter: null,
            material: "steel",
          },
        }}
      />,
    );
    expect(chosen).toContain("<picture");
    expect(chosen).toContain("type=nut&amp;thread=M4");
    const none = { source: "none" } as const;
    const alone = render(<InventoryRow {...part} pictureChoice={none} />);
    expect(alone).not.toContain("<picture");
    expect(alone).not.toContain("data-picture-space");
    const aligned = render(
      <InventoryRow {...part} pictureChoice={none} alignPictures />,
    );
    expect(aligned).not.toContain("<picture");
    expect(aligned).toContain("data-picture-space");
  });

  it("a chosen none with a photo shows the photo frame, not a picture", () => {
    const html = render(
      <InventoryRow
        {...part}
        pictureChoice={{ source: "none" }}
        photo={{ src: "/media/abc/thumb.webp" }}
      />,
    );
    expect(html).not.toContain("<picture");
    expect(html).toContain("/media/abc/thumb.webp");
  });

  it("a tool never gets a picture", () => {
    const tool = render(
      <InventoryRow
        href="/i/T1"
        name="Hex Nut"
        kind="tool"
        pictureChoice={null}
        spec="M3"
        location="Garage / Drawer 2"
        quantity={1}
      />,
    );
    expect(tool).not.toContain("<picture");
  });

  it("with a photo frame asked for, the picture takes the frame's 48 px", () => {
    const html = render(<InventoryRow {...part} photo={{ src: "/m/1.jpg" }} />);
    expect(html).toContain('width="48"');
    expect(html).not.toContain("/m/1.jpg");
  });

  it("sits in a RowList card with hairlines", () => {
    const html = render(
      <RowList label="Results">
        <InventoryRow {...part} />
      </RowList>,
    );
    expect(html).toMatch(/^<ul aria-label="Results"/);
    expect(html).toContain("divide-line");
    expect(html).toContain("border-wall");
  });
});

describe("InventoryRow spec line", () => {
  const html = render(<InventoryRow {...part} />);

  it("wraps the second line, so nothing lies over the state column", () => {
    expect(html).toMatch(/flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1/);
    expect(html).not.toContain("flex-nowrap");
    // The right column (glyph, quantity, LOW chip) never shrinks.
    expect(html).toMatch(
      /<span class="flex flex-none flex-col items-end gap-1 self-stretch">/,
    );
  });

  it("never cuts the spec: no truncate, no nowrap, no ellipsis", () => {
    const spec = html.match(/<span class="type-spec[^"]*"/)?.[0] ?? "";
    expect(spec).toContain("max-w-full");
    expect(spec).not.toMatch(/truncate|overflow-hidden|text-ellipsis|nowrap/);
    // A spec with nothing to break at wraps inside the line rather than sticking out.
    expect(spec).toContain("[overflow-wrap:anywhere]");
    expect(html).toContain(">M3×5×4<");
  });

  it("lets the place chip give way: it may shrink and truncate its text, within the line", () => {
    const chip = html.match(/<span class="type-code[^"]*"/)?.[0] ?? "";
    expect(chip).toContain("max-w-full");
    expect(html).toMatch(/<span class="min-w-0 truncate">Box 01 \/ B2<\/span>/);
  });

  it("puts the material on the name line, so it shows at phone widths", () => {
    expect(html).toMatch(
      /Heat-set insert<\/span><span class="type-small[^"]*">· Brass</,
    );
    expect(html).not.toContain("sr-only");
    expect(html).not.toContain("@container");
  });

  it("cuts the material before the name when the line is full", () => {
    const name = html.match(/<span class="type-body-strong[^"]*"/)?.[0] ?? "";
    const material = html.match(/<span class="type-small[^"]*"/)?.[0] ?? "";
    expect(name).toContain("flex-none");
    expect(name).toContain("max-w-full");
    expect(material).toContain("min-w-0");
    expect(material).toContain("truncate");
    expect(material).not.toContain("flex-none");
  });

  it("an item in several places says so next to its main one", () => {
    const two = render(<InventoryRow {...part} morePlaces={1} />);
    expect(two).toContain(">Box 01 / B2</span>");
    // The "+1" is its own piece beside the text that truncates, so it is never cut.
    expect(two).toMatch(/<span class="flex-none whitespace-pre"> \+1<\/span>/);
    expect(html).not.toContain("+1");
  });

  it("does not show a material on a tool", () => {
    const tool = render(
      <InventoryRow {...part} kind="tool" spec={null} location="Drawer 2" />,
    );
    expect(tool).not.toContain("Brass");
  });
});

describe("InventoryRow as a choice (onSelect)", () => {
  const { href: _href, ...rest } = part;

  it("is one button with the same layout and content, and no link", () => {
    const link = render(<InventoryRow {...part} />);
    const button = render(<InventoryRow {...rest} onSelect={() => {}} />);
    expect(button).toMatch(/^<li[^>]*><button type="button"/);
    expect(button).not.toContain("<a ");
    expect(button).not.toContain("href=");
    expect(button).toContain("min-h-20");
    // Same name: the words a screen reader hears are the row's own text.
    const words = (html: string) =>
      html
        .replace(/<[^>]*>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    expect(words(button)).toBe(words(link));
  });

  it("can say why it is offered, in its own small line", () => {
    const html = render(
      <InventoryRow
        {...rest}
        onSelect={() => {}}
        note="The barcode is in its photo."
      />,
    );
    expect(html).toContain("The barcode is in its photo.");
    expect(render(<InventoryRow {...part} />)).not.toContain("photo.");
  });
});
