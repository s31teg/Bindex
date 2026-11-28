import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { emptyForm } from "./form-defaults";
import { ItemForm } from "./item-form";

const render = (values = emptyForm("part")) =>
  renderToStaticMarkup(
    <ItemForm
      action={async () => ({ status: "idle" })}
      defaults={values}
      places={[]}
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
