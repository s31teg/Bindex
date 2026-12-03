import { cell, createBox, createItem, tag } from "./support/data";
import { expect, test } from "./support/test";

/** Flow 12: an item below its minimum, with a store link, is on the reorder list. */
test("reorder: a low item with a store link shows Open store page", async ({
  app,
  page,
}) => {
  const id = tag();
  const name = `Heat-set insert ${id}`;
  await app.signIn("/inventory");
  const box = await createBox(app.api, {
    name: `Reorder box ${id}`,
    rows: 2,
    cols: 2,
  });
  await createItem(app.api, {
    name,
    spec: "M3 x 5 x 4",
    minQty: 20,
    placement: { locationId: cell(box, "A1").id, quantity: 6 },
    supplier: {
      supplier: "Bambu Lab",
      productName: "Round Threaded Brass Heat-Insert Nut",
      productCode: "AB012",
      packQty: 20,
      // Tracking parameters are removed from the stored address.
      url: `https://store.example.com/products/round-threaded-brass-heat-insert-nut?variant=${id}&utm_source=newsletter`,
    },
  });
  // Above its minimum: must not be listed.
  const plenty = await createItem(app.api, {
    name: `Plenty ${id}`,
    minQty: 5,
    placement: { locationId: cell(box, "B1").id, quantity: 50 },
    supplier: { url: "https://store.example.com/products/plenty" },
  });

  await page.getByRole("link", { name: "More" }).click();
  await app.hydrated();
  // More lists the queue ("Reorder") and its settings ("Reorder settings"): the queue is the one asked for.
  await page.getByRole("link", { name: /^Reorder(?! settings)/ }).click();
  await expect(page).toHaveURL(/\/reorder$/);
  await app.check();
  await expect(
    page.getByRole("heading", { name: "Reorder", level: 1 }),
  ).toBeVisible();

  const row = page
    .getByRole("list", { name: "Items to buy" })
    .getByRole("listitem")
    // The row's link says the size for a screen reader, so two rows of one name are told apart.
    .filter({
      has: page.getByRole("link", { name: `${name} M3×5×4`, exact: true }),
    });
  await expect(row).toContainText("6 pcs left, minimum 20");
  await expect(row).toContainText("Bambu Lab");
  await expect(row).toContainText("Buy 1 pack of 20 (20 pcs)");
  const store = row.getByRole("link", { name: "Open store page" });
  await expect(store).toHaveAttribute(
    "href",
    `https://store.example.com/products/round-threaded-brass-heat-insert-nut?variant=${id}`,
  );
  await expect(store).toHaveAttribute("target", "_blank");
  await expect(store).toHaveAttribute("rel", /noopener/);

  await expect(
    page.getByRole("link", { name: `Plenty ${id}`, exact: true }),
  ).toHaveCount(0);
  expect(plenty.code).toBeTruthy();

  // Take it above the minimum: it leaves the list.
  await app.api.post("/api/v1/stock/adjust", {
    itemId: (
      await app.api.get<{ items: { id: string }[] }>(
        `/api/v1/items?q=${encodeURIComponent(name)}`,
      )
    ).items[0]?.id,
    delta: 20,
    reason: "receive",
  });
  await app.visit("/reorder");
  await expect(
    page.getByRole("link", { name: `${name} M3×5×4`, exact: true }),
  ).toHaveCount(0);
});
