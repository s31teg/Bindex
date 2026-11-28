import type { Page } from "@playwright/test";
import { cell, createBox, createItem, tag } from "./support/data";
import { expect, test } from "./support/test";

/**
 * Flow 18: the phone's action bar at its narrowest. At 320 px every button in
 * the bar shows its whole content: its icon and its label are not wider than
 * the button (a scrollWidth over the clientWidth is a label clipped by the
 * button's border, which is how "Reorder" once touched both edges).
 */

/**
 * The bar's buttons and links whose content is clipped or crowds the border,
 * with the numbers. Two ways to fail: the content is wider than the button
 * (scrollWidth over clientWidth), or it sits less than 8 px from the button's
 * left or right edge (an icon touching the border), measured on the content's
 * own box. Wrapped labels are fine: only the sides are measured.
 */
async function crowdedBarButtons(page: Page) {
  return page.evaluate(() =>
    [
      ...document.querySelectorAll<HTMLElement>(
        "[data-action-bar] :is(a, button)",
      ),
    ]
      .filter((el) => el.getBoundingClientRect().width > 0)
      .map((el) => {
        const box = el.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(el);
        const content = range.getBoundingClientRect();
        return {
          name: (el.getAttribute("aria-label") ?? el.textContent ?? "").trim(),
          clientWidth: el.clientWidth,
          scrollWidth: el.scrollWidth,
          left: Math.round(content.left - box.left),
          right: Math.round(box.right - content.right),
        };
      })
      .filter(
        (b) => b.scrollWidth > b.clientWidth || b.left < 8 || b.right < 8,
      ),
  );
}

for (const width of [320, 390]) {
  test(`${width} px: no action-bar button on an item page or a place page is clipped or crowds its border`, async ({
    app,
    page,
  }) => {
    const id = tag();
    await app.signIn("/inventory");
    const box = await createBox(app.api, {
      name: `Bar box ${id}`,
      rows: 2,
      cols: 2,
    });
    const item = await createItem(app.api, {
      name: `Bar insert ${id}`,
      spec: "M3 x 5",
      placement: { locationId: cell(box, "A1").id, quantity: 12 },
    });
    // Low, with a store link: the bar's Reorder is then the store page itself.
    const low = await createItem(app.api, {
      name: `Bar low insert ${id}`,
      spec: "M3 x 6",
      minQty: 20,
      placement: { locationId: cell(box, "A2").id, quantity: 2 },
      supplier: { url: "https://shop.example.net/p/1", productCode: "AB012" },
    });
    await page.setViewportSize({ width, height: 800 });

    for (const path of [`/i/${item.code}`, `/i/${low.code}`]) {
      await app.visit(path);
      await expect(
        page.locator("[data-action-bar]").first(),
        path,
      ).toBeVisible();
      expect(await crowdedBarButtons(page), `${path} at ${width} px`).toEqual(
        [],
      );
    }

    // A place page has no bar on a phone (its Print box label is a secondary
    // button of the actions block), but if one is ever added its buttons must
    // not be clipped, and Print box label itself is checked here too.
    await app.visit(`/places/${box.box.code}`);
    const print = page.getByRole("button", { name: /^Print box label/ });
    await expect(print).toBeVisible();
    expect(
      await print.evaluate((el) => el.scrollWidth - el.clientWidth),
      "Print box label on the place page",
    ).toBeLessThanOrEqual(0);
    expect(await crowdedBarButtons(page), `place page at ${width} px`).toEqual(
      [],
    );
  });
}
