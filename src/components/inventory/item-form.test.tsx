import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PictureChoice } from "@/lib/picture-choice/choice";
import { emptyForm } from "./form-defaults";
import { ItemForm } from "./item-form";

// The form goes back after a save through the router; a static render has none.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {} }),
}));

const render = (
  values = emptyForm("part"),
  defaultMinQty: number | null = null,
) =>
  renderToStaticMarkup(
    <ItemForm
      action={async () => ({ status: "idle" })}
      defaults={values}
      places={[]}
      defaultMinQty={defaultMinQty}
      mode="create"
      cancelHref="/inventory"
    />,
  );

describe("the store-link card of the item form", () => {
  it("is the optional card, with the five fields a person can type without a script", () => {
    const html = render();
    expect(html).toContain("Store link (optional)");
    for (const name of [
      "supplierUrl",
      "productName",
      "productCode",
      "packQty",
      "supplierName",
    ]) {
      expect(html).toContain(`name="${name}"`);
    }
  });

  it("has no Find field until a script is running, so the form still works without one", () => {
    const html = render();
    expect(html).not.toContain("Product link, code or name");
    expect(html).not.toMatch(/<button[^>]*>Find<\/button>/);
    // Nothing that is not a form field of the item is posted.
    expect(html).not.toContain('name="find"');
  });

  it("starts the five fields from the item's saved link", () => {
    const values = {
      ...emptyForm("part"),
      supplierUrl: "https://shop.example.net/p/1",
      supplierName: "shop.example.net",
      productName: "Brass insert M3",
      productCode: "AB012",
      packQty: "20",
    };
    const html = render(values);
    expect(html).toContain('value="https://shop.example.net/p/1"');
    expect(html).toContain('value="shop.example.net"');
    expect(html).toContain('value="Brass insert M3"');
    expect(html).toContain('value="AB012"');
    expect(html).toContain('value="20"');
  });
});

describe("the item form made from a line of loose contents", () => {
  const renderFrom = (fromLoose?: { placeId: string; line: string }) =>
    renderToStaticMarkup(
      <ItemForm
        action={async () => ({ status: "idle" })}
        defaults={emptyForm("part")}
        places={[]}
        defaultMinQty={null}
        mode="create"
        cancelHref="/places/B4B4B4"
        fromPlace="B4B4B4"
        fromLoose={fromLoose}
      />,
    );

  it("posts the place and the line in two hidden fields", () => {
    const html = renderFrom({ placeId: "place-id", line: "USB sticks ×6" });
    expect(html).toContain('name="fromLoosePlace" value="place-id"');
    expect(html).toContain('name="fromLooseLine" value="USB sticks ×6"');
  });

  it("posts neither when the item is not made from a line", () => {
    const html = renderFrom();
    expect(html).not.toContain("fromLoosePlace");
    expect(html).not.toContain("fromLooseLine");
    expect(html).toContain('name="fromPlace"');
  });
});

describe("the item form opened from Put away", () => {
  const renderCarried = (
    over: Partial<Parameters<typeof ItemForm>[0]> = {},
    values = { ...emptyForm("part"), barcode: "5012345678924" },
  ) =>
    renderToStaticMarkup(
      <ItemForm
        action={async () => ({ status: "idle" })}
        defaults={values}
        places={[]}
        defaultMinQty={null}
        mode="create"
        cancelHref="/scan?mode=put-away"
        back="scan"
        {...over}
      />,
    );

  it("says which barcode the new item will remember and what the quantity means, and posts both", () => {
    const html = renderCarried();
    expect(html).toContain(
      "The new item will remember the barcode 5012345678924. The quantity you save is what arrived, so do not add this packet again in Put away.",
    );
    expect(html).toContain('name="barcode" value="5012345678924"');
    expect(html).toContain('name="back" value="scan"');
    // The sentence comes before the first card.
    expect(html.indexOf("will remember the barcode")).toBeLessThan(
      html.indexOf(">Item</h2>"),
    );
    expect(html).toContain('href="/scan?mode=put-away"');
  });

  it("says nothing and posts nothing when no barcode was carried", () => {
    const html = renderCarried({ back: undefined }, emptyForm("part"));
    expect(html).not.toContain("will remember the barcode");
    expect(html).not.toContain('name="barcode"');
    expect(html).not.toContain('name="back"');
  });

  it("does not offer the barcode when editing", () => {
    const html = renderCarried({ mode: "edit", back: undefined });
    expect(html).not.toContain('name="barcode"');
  });
});

describe("the Minimum field's help", () => {
  const TODAY = "At or below this it shows as low and joins the reorder list.";
  const renderKind = (
    kind: "part" | "tool",
    defaultMinQty: number | null,
    mode: "create" | "edit" = "create",
  ) =>
    renderToStaticMarkup(
      <ItemForm
        action={async () => ({ status: "idle" })}
        defaults={emptyForm(kind)}
        places={[]}
        defaultMinQty={defaultMinQty}
        mode={mode}
        cancelHref="/inventory"
      />,
    );

  it("is today's sentence, exactly, with no default", () => {
    const html = renderKind("part", null);
    expect(html).toContain(`>${TODAY}</p>`);
    expect(html).not.toContain("Empty: the default");
  });

  it("says what empty and 0 mean while a default is set, on Add and on Edit", () => {
    for (const mode of ["create", "edit"] as const) {
      const html = renderKind("part", 10, mode);
      expect(html).toContain(
        `>${TODAY} Empty: the default, 10. 0: never low.</p>`,
      );
    }
  });

  it("leaves the field itself empty for a part with no minimum of its own", () => {
    const html = renderKind("part", 10);
    expect(html).toMatch(
      /name="minQty"[^>]*value=""|name="minQty"(?![^>]*value=)/,
    );
    expect(html).not.toContain('value="10"');
  });

  it("shows a tool no Minimum field, whatever the default", () => {
    const html = renderKind("tool", 10);
    expect(html).not.toContain('name="minQty"');
    expect(html).not.toContain("Empty: the default");
  });
});

describe("the Picture field of the item form (design-spec amendment 48)", () => {
  const hexNut: PictureChoice = {
    source: "drawing",
    drawing: {
      type: "nut",
      thread: "M4",
      length: null,
      outerDiameter: null,
      material: "steel",
    },
  };
  const renderEdit = (
    values: ReturnType<typeof emptyForm>,
    savedPicture: PictureChoice | null = null,
  ) =>
    renderToStaticMarkup(
      <ItemForm
        action={async () => ({ status: "idle" })}
        defaults={values}
        places={[]}
        defaultMinQty={null}
        mode="edit"
        savedPicture={savedPicture}
        cancelHref="/i/ABC123"
      />,
    );
  const text = (html: string) =>
    html.replace(/<[^>]*>/g, "|").replace(/\|+/g, "|");

  it("posts an empty hidden picture field until the owner changes the picture", () => {
    expect(render()).toContain('type="hidden" name="picture" value=""');
    expect(renderEdit(emptyForm("part"), hexNut)).toContain(
      'type="hidden" name="picture" value=""',
    );
  });

  it("stands between Material and Category, as the group Picture", () => {
    const html = render();
    const material = html.indexOf('name="material"');
    const group = html.indexOf('role="group"');
    const category = html.indexOf('name="category"');
    expect(group).toBeGreaterThan(material);
    expect(category).toBeGreaterThan(group);
    expect(html.slice(group, category)).toContain(">Picture</span>");
  });

  it("is drawn with the page, in the state of the values it opens with", () => {
    const html = render({
      ...emptyForm("part"),
      name: "Heat-Insert Nut",
      spec: "M2×4.3.2",
      material: "Brass",
    });
    expect(text(html)).toContain("No picture.");
    expect(text(html)).toContain("Did you mean:");
    expect(html).toContain("M2×4×3.2");
    expect(html).toContain("M2×4.3×2");
  });

  it("reads an edit form's stored choice: Chosen, with the way back", () => {
    const html = renderEdit(
      {
        ...emptyForm("part"),
        name: "Coupling nut",
        spec: "M4",
        material: "Steel",
      },
      hexNut,
    );
    expect(text(html)).toContain("Chosen: hex nut, M4, steel.");
    expect(html).toContain("Let Bindex decide");
    expect(html).not.toContain("Show no picture");
  });

  it("has no Picture field for a tool, and still posts the empty picture", () => {
    const html = render(emptyForm("tool"));
    expect(html).not.toContain(">Picture</span>");
    expect(html).toContain('name="picture"');
  });
});

describe("how the form leaves the page (Cancel and Save)", () => {
  const edit = (cancelHref: string) =>
    renderToStaticMarkup(
      <ItemForm
        action={async () => ({ status: "idle" })}
        defaults={emptyForm("part")}
        places={[]}
        defaultMinQty={null}
        mode="edit"
        cancelHref={cancelHref}
      />,
    );
  const create = (extra: { back?: "scan"; fromPlace?: string } = {}) =>
    renderToStaticMarkup(
      <ItemForm
        action={async () => ({ status: "idle" })}
        defaults={emptyForm("part")}
        places={[]}
        defaultMinQty={null}
        mode="create"
        cancelHref="/places/4BQRA3"
        {...extra}
      />,
    );

  it("Cancel is a real link to the page it names, so it works before the script runs and without it", () => {
    expect(edit("/i/ABC123?from=%2Fscan")).toMatch(
      /<a[^>]*href="\/i\/ABC123\?from=%2Fscan"[^>]*>Cancel<\/a>/,
    );
  });

  it("an edit posts the address Cancel names as `return`, and an empty `after` that the script fills", () => {
    const html = edit("/i/ABC123?from=%2Fscan");
    expect(html).toContain(
      'type="hidden" name="return" value="/i/ABC123?from=%2Fscan"',
    );
    // Empty in the server markup: a post without a script must carry no `after`.
    expect(html).toMatch(/<input[^>]*name="after"[^>]*value=""/);
  });

  it("adding by hand posts neither, except from Put away where it posts `after`", () => {
    const plain = create({ fromPlace: "4BQRA3" });
    expect(plain).not.toContain('name="after"');
    expect(plain).not.toContain('name="return"');
    expect(create({ back: "scan" })).toMatch(/<input[^>]*name="after"/);
  });
});
