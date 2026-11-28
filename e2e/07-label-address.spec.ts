import { cell, createBox, createItem, tag } from "./support/data";
import { expect, test } from "./support/test";

/**
 * Flow 7: the address on a label. The QR code holds PUBLIC_BASE_URL in upper
 * case followed by /I/<CODE>, so the upper-case address must work.
 */
test("label addresses: an item, a place, an unknown code", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const box = await createBox(app.api, {
    name: `Address box ${id}`,
    rows: 2,
    cols: 2,
  });
  const item = await createItem(app.api, {
    name: `Disc magnet ${id}`,
    spec: "6 x 3 mm",
    placement: { locationId: cell(box, "A1").id, quantity: 38 },
  });

  // An item's code in upper case, as the QR code carries it.
  await app.visit(`/I/${item.code.toUpperCase()}`);
  await expect(
    page.getByRole("heading", { name: `Disc magnet ${id}`, level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole("spinbutton", { name: "Count" })).toHaveValue(
    "38",
  );

  // The same code in lower case.
  await app.visit(`/i/${item.code.toLowerCase()}`);
  await expect(
    page.getByRole("heading", { name: `Disc magnet ${id}`, level: 1 }),
  ).toBeVisible();

  // A place's code lands on the place.
  await app.visit(`/I/${box.box.code?.toUpperCase()}`);
  await expect(page).toHaveURL(new RegExp(`/places/${box.box.code}$`));
  await expect(
    page.getByRole("heading", { name: `Address box ${id}`, level: 1 }),
  ).toBeVisible();

  // A compartment's code lands on its box with that cell selected.
  const a1 = cell(box, "A1");
  await app.visit(`/I/${a1.code?.toUpperCase()}`);
  await expect(page).toHaveURL(
    new RegExp(`/places/${box.box.code}\\?cell=${a1.code}$`),
  );
  await expect(
    page.getByRole("heading", { name: `Address box ${id}`, level: 1 }),
  ).toBeVisible();

  // An unknown code shows the not-found screen.
  await app.visit("/I/ZZZZZZ");
  await expect(
    page.getByRole("heading", { name: "No item or place has this code" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Search the inventory" }),
  ).toHaveAttribute("href", "/inventory");
});
