import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ToastProvider } from "@/components/ui";
import { NEW_TAB_WORDS } from "@/components/ui/pressable";
import { ItemHero, ItemMovements, ItemReorder, TagChip } from "./item-sections";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("ItemHero", () => {
  const base = {
    name: "Heat-set insert",
    kind: "part" as const,
    spec: "M3×5×4",
    material: "Brass",
    pictureChoice: null,
    category: "Inserts",
    code: "7K2Q9X",
    photoId: null,
  };

  it("shows the name, the spec in the specLarge role and the chips", () => {
    const html = render(<ItemHero {...base} />);
    expect(html).toContain("Heat-set insert");
    // The role (Martian Mono 20/28, 600) is pinned against tokens.json in globals.test.ts.
    const spec = /<p class="([^"]*)">M3×5×4</.exec(html)?.[1] ?? "";
    expect(spec.split(" ")).toContain("type-spec-large");
    expect(spec).not.toContain("text-[");
    expect(html).toContain(">Brass<");
    expect(html).toContain(">Inserts<");
    expect(html).toContain("Part · 7K2Q9X");
  });

  it("the photo's link says it opens a new tab", () => {
    const html = render(<ItemHero {...base} photoId="photo-1" />);
    expect(html).toContain(
      `aria-label="Open the full photo of Heat-set insert${NEW_TAB_WORDS}"`,
    );
    expect(html).toContain('target="_blank"');
  });

  it("a read category says read from its name and size; a typed one does not", () => {
    const read = render(
      <ItemHero {...base} category="Machine screws" categorySource="read" />,
    );
    expect(read).toContain(">Machine screws<");
    expect(read).toContain("read from its name and size");
    // The words follow the chip and are outside it.
    expect(read.indexOf("read from its name and size")).toBeGreaterThan(
      read.indexOf(">Machine screws<"),
    );
    expect(read).not.toMatch(
      /<span[^>]*type-chip[^>]*>[^<]*read from its name and size/,
    );
    const typed = render(<ItemHero {...base} categorySource="typed" />);
    expect(typed).not.toContain("read from its name and size");
    expect(render(<ItemHero {...base} />)).not.toContain(
      "read from its name and size",
    );
    // No category at all: no chip and no words.
    expect(
      render(<ItemHero {...base} category={null} categorySource="read" />),
    ).not.toContain("read from its name and size");
  });

  // A part Bindex cannot draw: it keeps the photo frame, empty or not.
  const undrawn = { ...base, name: "Compression spring", spec: "8×20" };

  it("has a placeholder when there is no photo and no picture", () => {
    const html = render(<ItemHero {...undrawn} />);
    expect(html).toContain("No photo yet");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<picture");
  });

  it("leads with the picture of a part it can draw, 120 px, in place of the empty placeholder", () => {
    const html = render(<ItemHero {...base} />);
    expect(html).toContain("<picture");
    expect(html).toContain("size=120x120");
    expect(html).toContain('width="120"');
    expect(html).toContain('alt=""');
    expect(html).toContain('loading="eager"');
    expect(html).not.toContain("No photo yet");
    expect(html.indexOf("<picture")).toBeLessThan(
      html.indexOf("Heat-set insert"),
    );
  });

  const chosenNut = {
    source: "drawing",
    drawing: {
      type: "nut",
      thread: "M4",
      length: null,
      outerDiameter: null,
      material: "steel",
    },
  } as const;

  it("a chosen none on a part Bindex would draw shows the photo frame, 96 px, and no picture", () => {
    const html = render(
      <ItemHero {...base} pictureChoice={{ source: "none" }} />,
    );
    expect(html).not.toContain("<picture");
    expect(html).toContain("No photo yet");
    expect(html).toContain("size-24");
  });

  it("a chosen none in the desktop panel shows the 72 px photo frame", () => {
    const html = render(
      <ItemHero {...base} photoSize={72} pictureChoice={{ source: "none" }} />,
    );
    expect(html).not.toContain("<picture");
    expect(html).toContain("size-[72px]");
  });

  it("a chosen drawing on a name Bindex does not read leads with the 120 px picture and shrinks a photo to 48 px", () => {
    const coupling = {
      ...base,
      name: "Coupling nut",
      spec: "M4",
      material: null,
      pictureChoice: chosenNut,
    };
    const bare = render(<ItemHero {...coupling} />);
    expect(bare).toContain("<picture");
    expect(bare).toContain("type=nut&amp;thread=M4");
    expect(bare).toContain("size=120x120");
    expect(bare).not.toContain("No photo yet");
    const photographed = render(<ItemHero {...coupling} photoId="abc-123" />);
    expect(photographed).toContain("<picture");
    expect(photographed).toContain('src="/media/abc-123/thumb.webp"');
    expect(photographed).toContain('width="48"');
  });

  it("draws 96 px in the narrower desktop panel", () => {
    const html = render(<ItemHero {...base} photoSize={72} />);
    expect(html).toContain("size=96x96");
    expect(html).toContain('width="96"');
  });

  it("keeps the packaging photo as a 48 px thumbnail link when the part has a picture", () => {
    const html = render(<ItemHero {...base} photoId="abc-123" />);
    expect(html).toContain("<picture");
    expect(html).toContain('src="/media/abc-123/thumb.webp"');
    expect(html).toContain('href="/media/abc-123/full.jpg"');
    expect(html).toContain('width="48"');
    expect(html.indexOf("<picture")).toBeLessThan(
      html.indexOf("/media/abc-123"),
    );
  });

  it("serves the thumbnail and links the full photo", () => {
    const html = render(<ItemHero {...undrawn} photoId="abc-123" />);
    expect(html).toContain('src="/media/abc-123/thumb.webp"');
    expect(html).toContain('href="/media/abc-123/full.jpg"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("leaves out what the detail panel already says", () => {
    const html = render(<ItemHero {...base} hideName hideMeta />);
    expect(html).not.toContain("<h2");
    expect(html).not.toContain("Part · 7K2Q9X");
  });

  it("leaves out empty chips", () => {
    const html = render(
      <ItemHero {...base} material={null} category={null} spec={null} />,
    );
    expect(html).not.toContain("type-chip");
  });
});

describe("TagChip", () => {
  it("is static text, not a link or a button", () => {
    const html = render(<TagChip>Brass</TagChip>);
    expect(html).not.toMatch(/<(a|button)/);
  });
});

describe("ItemMovements", () => {
  const NOW = new Date("2026-11-27T15:00:00");
  const movement = (
    id: number,
    delta: number,
    reason: "consume" | "count",
  ) => ({
    id,
    reason,
    delta,
    createdAt: new Date("2026-11-02T10:00:00"),
    counted: reason === "count" ? 116 : undefined,
  });

  it("says so when nothing has happened", () => {
    expect(
      render(<ItemMovements movements={[]} showAllHref="/x" now={NOW} />),
    ).toContain("Nothing has been counted or moved yet.");
  });

  it("shows a count's quantity and a removal's sign", () => {
    const html = render(
      <ItemMovements
        movements={[movement(2, -4, "consume"), movement(1, 4, "count")]}
        showAllHref="/x"
        now={NOW}
      />,
    );
    expect(html).toContain("−4");
    expect(html).toContain(">116<");
    expect(html).toContain("Counted");
    expect(html).not.toContain("Show all");
  });

  it("offers Show all only when there are more than are shown", () => {
    const many = Array.from({ length: 7 }, (_, i) =>
      movement(i + 1, -1, "consume"),
    );
    const html = render(
      <ItemMovements
        movements={many}
        showAllHref="/i/ABC/movements"
        now={NOW}
      />,
    );
    expect(html).toContain('href="/i/ABC/movements"');
    expect(html.match(/<li/g)).toHaveLength(5);
  });
});

describe("ItemReorder", () => {
  const link = {
    id: "l1",
    supplier: "shop.example.net",
    productName: null as string | null,
    productCode: "AB012",
    packQty: 100,
    url: "https://shop.example.net/p/1",
  };

  const renderReorder = (values: typeof link) =>
    render(
      <ToastProvider>
        <ItemReorder itemId="i1" link={values} minimum={20} />
      </ToastProvider>,
    );

  it("leaves the Product row out when the link has no product name", () => {
    const html = renderReorder(link);
    expect(html).toContain("Supplier");
    expect(html).toContain(">shop.example.net<");
    expect(html).not.toContain(">Product</dt>");
    expect(html).toContain("AB012");
  });

  it("shows the Product row when there is a product name", () => {
    const html = renderReorder({ ...link, productName: "Brass insert M3" });
    expect(html).toContain(">Product</dt>");
    expect(html).toContain(">Brass insert M3</dd>");
  });

  it("puts the Find field first in the store-link form, above the five hand-typed fields", () => {
    const html = renderReorder(link);
    const find = html.indexOf("Product link, code or name");
    expect(find).toBeGreaterThan(-1);
    expect(html).toContain(
      "Type the code printed on the bag (for example AB012), or paste the product page.",
    );
    expect(html).toMatch(/<button[^>]*>Find<\/button>/);
    for (const label of [
      "Store address",
      "Product name",
      "Product code",
      "Pack size",
      "Supplier",
    ]) {
      expect(html.indexOf(`>${label}</label>`)).toBeGreaterThan(find);
    }
  });

  it("starts the form's fields from the saved link, and empty for a new one", () => {
    const edit = renderReorder({ ...link, productName: "Brass insert M3" });
    expect(edit).toContain('value="https://shop.example.net/p/1"');
    expect(edit).toContain('value="Brass insert M3"');
    expect(edit).toContain('value="100"');
    expect(edit).toContain("Edit store link");
    const add = render(
      <ToastProvider>
        <ItemReorder itemId="i1" link={null} minimum={null} />
      </ToastProvider>,
    );
    expect(add).toContain("Add store link");
    expect(add).toContain("Product link, code or name");
    expect(add).not.toContain('value="https://');
  });

  describe("low by the default minimum", () => {
    const line = "Low at or below 10, the default minimum.";
    const reorder = (
      props: Partial<React.ComponentProps<typeof ItemReorder>>,
    ) =>
      render(
        <ToastProvider>
          <ItemReorder
            itemId="i1"
            link={link}
            minimum={10}
            editHref="/i/7K2Q9X/edit"
            {...props}
          />
        </ToastProvider>,
      );

    it("begins the card with the sentence and the link, before the key-value list, when there is a store link", () => {
      const html = reorder({ lowByDefault: true, minimumByDefault: true });
      expect(html).toContain(line);
      expect(html).toMatch(
        /<a [^>]*href="\/i\/7K2Q9X\/edit"[^>]*>Set its own minimum<\/a>/,
      );
      // The card's first thing: after its eyebrow, before the Supplier row.
      expect(html.indexOf(">Reorder<")).toBeLessThan(html.indexOf(line));
      expect(html.indexOf(line)).toBeLessThan(html.indexOf("Supplier"));
      expect(html.indexOf("Set its own minimum")).toBeLessThan(
        html.indexOf("Supplier"),
      );
      expect(html).toMatch(
        /<dt[^>]*>Minimum<\/dt><dd[^>]*>10 \(default\)<\/dd>/,
      );
    });

    it("begins the no-link card with it, before 'No store link yet'", () => {
      const html = reorder({
        link: null,
        lowByDefault: true,
        minimumByDefault: true,
      });
      expect(html).toContain(line);
      expect(html).toContain("Set its own minimum");
      expect(html.indexOf(line)).toBeLessThan(
        html.indexOf("No store link yet."),
      );
      expect(html.indexOf(">Reorder<")).toBeLessThan(html.indexOf(line));
    });

    it("draws neither sentence nor link without lowByDefault, and the markup is the own-minimum card's byte for byte", () => {
      const plain = reorder({ minimum: 20, editHref: undefined });
      for (const html of [
        reorder({ minimumByDefault: true }),
        reorder({ minimum: 20 }),
        plain,
      ]) {
        expect(html).not.toContain("the default minimum.");
        expect(html).not.toContain("Set its own minimum");
      }
      expect(reorder({ minimum: 20 })).toBe(plain);
      expect(
        render(
          <ToastProvider>
            <ItemReorder itemId="i1" link={null} minimum={null} />
          </ToastProvider>,
        ),
      ).not.toContain("default");
    });

    it("draws no sentence when there is no link target or no minimum, even if told lowByDefault", () => {
      expect(
        reorder({ lowByDefault: true, editHref: undefined }),
      ).not.toContain(line);
      expect(reorder({ lowByDefault: true, minimum: null })).not.toContain(
        "the default minimum.",
      );
    });
  });
});
