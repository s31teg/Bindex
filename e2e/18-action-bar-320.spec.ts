import type { Page } from "@playwright/test";
import {
  cell,
  createBox,
  createItem,
  ensurePrinter,
  tag,
} from "./support/data";
import { e2eEnv } from "./support/env";
import { setLargeLabels } from "./support/settings";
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

    // A place page has the Add here bar (design-spec amendment 50): its button
    // must not be clipped, and Print box label, in the row of three, is checked here too.
    await app.visit(`/places/${box.box.code}`);
    await expect(page.locator("[data-action-bar]")).toBeVisible();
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

for (const width of [320, 390]) {
  test(`${width} px: with 50 × 40 mm labels on, both bar buttons are whole and at least 44 × 44`, async ({
    app,
    page,
  }) => {
    const id = tag();
    await app.signIn("/inventory");
    await ensurePrinter(app.api, Number(e2eEnv("E2E_PRINTER_PORT")));
    const box = await createBox(app.api, {
      name: `Bar two sizes ${id}`,
      rows: 2,
      cols: 2,
    });
    const item = await createItem(app.api, {
      name: `Bar two insert ${id}`,
      spec: "M3 x 5",
      placement: { locationId: cell(box, "A1").id, quantity: 12 },
    });
    await setLargeLabels(page, true);
    try {
      await page.setViewportSize({ width, height: 800 });
      await app.visit(`/i/${item.code}`);
      const bar = page.locator("[data-action-bar]").first();
      await expect(bar).toBeVisible();
      expect(await crowdedBarButtons(page), `bar at ${width} px`).toEqual([]);
      const buttons = bar.locator(":is(a, button)");
      expect(await buttons.count()).toBe(2);
      for (const button of await buttons.all()) {
        const box = await button.boundingBox();
        expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      }
      // The bar carries the primary size, written short and named in full.
      await expect(
        bar.getByRole("button", { name: "Print 35 × 15 mm", exact: true }),
      ).toHaveText("Print 35 × 15");
      // The card shows the other size on a phone.
      await expect(
        page.getByRole("button", { name: "Print 50 × 40 mm", exact: true }),
      ).toBeVisible();
    } finally {
      await setLargeLabels(page, false);
    }
  });
}
