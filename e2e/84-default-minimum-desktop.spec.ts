import type { Locator, Page } from "@playwright/test";
import { cell, createBox, createItem, tag } from "./support/data";
import { setDefaultMinimum } from "./support/settings";
import { expect, test } from "./support/test";

/**
 * Flow 84 on a desktop (1440 x 900, light): the twin of 84-default-minimum.spec.ts,
 * for D1 and D11 (design-spec amendment 47). The Settings sub-navigation has five
 * sections; the Reorder settings card has its 240 px field; the inventory table's
 * Minimum cell says "default" under a default's number and nothing under a
 * part's own; the docked panel's Reorder card says "Low at or below 10, the
 * default minimum." with a 44 px link to the edit form. At 1024 x 768 the
 * Minimum cell's two lines stay inside the row. The data is arranged here, with
 * a tag of its own, and the setting is cleared first and in a `finally`.
 */

test.use({ colorScheme: "light" });

const table = (page: Page) => page.getByRole("table", { name: "Inventory" });

/** The cell of a row under the column with this header. */
async function cellOf(
  page: Page,
  row: Locator,
  header: string,
): Promise<Locator> {
  const index = await table(page)
    .getByRole("columnheader")
    .evaluateAll(
      (heads, wanted) =>
        heads.findIndex((head) => head.textContent?.trim() === wanted),
      header,
    );
  expect(index, `the ${header} column`).toBeGreaterThanOrEqual(0);
  return row.getByRole("cell").nth(index);
}

async function box(locator: Locator) {
  const rect = await locator.boundingBox();
  if (!rect) throw new Error("no box");
  return rect;
}

test("desktop: the default minimum in Settings, the table's Minimum cell and the panel's Reorder card", async ({
  app,
  page,
}) => {
  test.setTimeout(240_000);
  await app.signIn("/inventory");
  await setDefaultMinimum(page, null);
  try {
    const id = tag();
    const made = await createBox(app.api, {
      name: `Desk default box ${id}`,
      rows: 2,
      cols: 3,
    });
    const spacer = await createItem(app.api, {
      name: `Spacer ${id}`,
      placement: { locationId: cell(made, "A1").id, quantity: 4 },
      supplier: {
        url: `https://bindex.example.com/p/${id}`,
        supplier: "Example shop",
        productCode: `SP${id}`,
        packQty: 10,
      },
    });
    const washer = await createItem(app.api, {
      name: `Washer ${id}`,
      minQty: 5,
      placement: { locationId: cell(made, "B1").id, quantity: 4 },
    });
    const names = { spacer: `Spacer ${id}`, washer: `Washer ${id}` };

    // The Settings sub-navigation lists five sections, the third being Reorder settings.
    await app.visit("/settings/printer");
    const nav = page.getByRole("navigation", { name: "Settings" });
    expect(
      (await nav.getByRole("link").allInnerTexts()).map((text) => text.trim()),
    ).toEqual([
      "Printer",
      "Label settings",
      "Reorder settings",
      "API & MCP",
      "Account",
    ]);
    await nav.getByRole("link", { name: "Reorder settings" }).click();
    await expect(page).toHaveURL(/\/settings\/reorder$/);
    await app.hydrated();
    await expect(
      nav.getByRole("link", { name: "Reorder settings" }),
    ).toHaveAttribute("aria-current", "page");
    await expect(
      page.getByRole("heading", { name: "Reorder settings", level: 1 }),
    ).toBeVisible();
    // D11: the field is 240 px wide, and its help is under it.
    const field = page.getByLabel("Parts are low at or below");
    expect(Math.round((await box(field)).width)).toBe(240);
    await expect(
      page.getByText(
        "Applies to every part with no minimum of its own. A part's own minimum wins; set it to 0 to make that part never low. Tools are not affected. Empty: no default.",
      ),
    ).toBeVisible();

    // Unset: the Minimum cell of a part with none is an en dash, and the own minimum is as it was.
    await app.visit(`/inventory?q=${id}`);
    await expect(table(page)).toBeVisible();
    const spacerRow = table(page)
      .getByRole("row")
      .filter({ hasText: names.spacer });
    const washerRow = table(page)
      .getByRole("row")
      .filter({ hasText: names.washer });
    await expect(await cellOf(page, spacerRow, "Minimum")).toHaveText("–");
    await expect(await cellOf(page, washerRow, "Minimum")).toHaveText("5");
    await expect(spacerRow.getByText("Low", { exact: true })).toHaveCount(0);

    // Set 10 through the page.
    await setDefaultMinimum(page, 10);

    await app.visit(`/inventory?filter=low&q=${id}`);
    await expect(table(page)).toBeVisible();
    await expect(
      page.getByText("2 results", { exact: true }).filter({ visible: true }),
    ).toBeVisible();
    // Spacer: the short chip in the Quantity cell, and "10" over "default" in the Minimum cell.
    await expect(
      spacerRow.getByRole("img", { name: "Low stock" }),
    ).toBeVisible();
    await expect(spacerRow.getByText("Low", { exact: true })).toBeVisible();
    await expect(spacerRow).not.toContainText("Low · default");
    const spacerMinimum = await cellOf(page, spacerRow, "Minimum");
    await expect(spacerMinimum).toHaveText(/^10\s*default$/);
    await expect(
      spacerMinimum.getByText("default", { exact: true }),
    ).toBeVisible();
    // Washer keeps its own minimum: "5", and no "default" anywhere in the cell.
    const washerMinimum = await cellOf(page, washerRow, "Minimum");
    await expect(washerMinimum).toHaveText("5");
    await expect(washerRow.getByText("Low", { exact: true })).toBeVisible();

    // The docked panel: Spacer's Reorder card begins with the default's sentence and a 44 px link.
    await spacerRow.getByRole("link", { name: names.spacer }).click();
    await expect(page).toHaveURL(new RegExp(`item=${spacer.code}`));
    const panel = page.getByRole("complementary", { name: names.spacer });
    await expect(panel).toBeVisible();
    await expect(panel.getByText("Low · default 10")).toBeVisible();
    const sentence = panel.getByText(
      "Low at or below 10, the default minimum.",
    );
    await expect(sentence).toBeVisible();
    await expect(
      panel
        .locator("section")
        .filter({
          has: page.getByText("Low at or below 10, the default minimum."),
        })
        .last(),
    ).toHaveText(/^reorder\s*Low at or below 10, the default minimum\./i);
    const own = panel.getByRole("link", { name: "Set its own minimum" });
    await expect(own).toHaveAttribute(
      "href",
      new RegExp(`/i/${spacer.code}/edit\\?from=%2Finventory`),
    );
    const ownBox = await box(own);
    expect(ownBox.height).toBeGreaterThanOrEqual(43.5);
    expect(ownBox.width).toBeGreaterThanOrEqual(43.5);
    await expect(panel.getByText(/^10 \(default\)$/)).toBeVisible();

    // Washer's panel has its own minimum: the card as before, no sentence, no link.
    await table(page)
      .getByRole("row")
      .filter({ hasText: names.washer })
      .getByRole("link", { name: names.washer })
      .click();
    await expect(page).toHaveURL(new RegExp(`item=${washer.code}`));
    const washerPanel = page.getByRole("complementary", { name: names.washer });
    await expect(washerPanel).toBeVisible();
    await expect(washerPanel.getByText("Low · min 5")).toBeVisible();
    await expect(washerPanel.getByText(/the default minimum\./)).toHaveCount(0);
    await expect(
      washerPanel.getByRole("link", { name: "Set its own minimum" }),
    ).toHaveCount(0);

    // At 1024 x 768 the Minimum column keeps its two lines inside the row.
    await page.setViewportSize({ width: 1024, height: 768 });
    await app.visit(`/inventory?filter=low&q=${id}`);
    await expect(table(page)).toBeVisible();
    const row1024 = table(page)
      .getByRole("row")
      .filter({ hasText: names.spacer });
    const cell1024 = await cellOf(page, row1024, "Minimum");
    await expect(cell1024).toHaveText(/^10\s*default$/);
    const inner = cell1024.locator("span").first();
    const rowBox = await box(row1024);
    const cellBox = await box(cell1024);
    const innerBox = await box(inner);
    expect(
      innerBox.y,
      "the two lines start inside the row",
    ).toBeGreaterThanOrEqual(rowBox.y);
    expect(
      innerBox.y + innerBox.height,
      "and end inside it",
    ).toBeLessThanOrEqual(rowBox.y + rowBox.height);
    expect(
      innerBox.x + innerBox.width,
      "and the word is whole",
    ).toBeLessThanOrEqual(cellBox.x + cellBox.width + 0.5);
    expect(
      await cell1024.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
    await page.setViewportSize({ width: 1440, height: 900 });

    // Emptied and saved: the cell is the en dash again.
    await setDefaultMinimum(page, null);
    await app.visit(`/inventory?q=${id}`);
    await expect(table(page)).toBeVisible();
    await expect(await cellOf(page, spacerRow, "Minimum")).toHaveText("–");
    await expect(spacerRow.getByText("Low", { exact: true })).toHaveCount(0);
  } finally {
    await setDefaultMinimum(page, null);
  }
});
