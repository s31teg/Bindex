import type { Page } from "@playwright/test";
import { createBox, tag } from "./support/data";
import { expect, test } from "./support/test";
import { choosePlace } from "./support/ui";

/** Flow 3: add a part by hand into a compartment; its spec is normalised; search finds it. */
test("add a part by hand and find it by spec and by name", async ({
  app,
  page,
}) => {
  const id = tag();
  const name = `Heat-set insert ${id}`;
  await app.signIn("/inventory");
  const made = await createBox(app.api, {
    name: `Parts box ${id}`,
    rows: 4,
    cols: 6,
  });

  await app.visit("/inventory/new");
  await page.getByLabel("Name", { exact: true }).fill(name);
  // Typed with spaces and a letter x: shown and stored as M3×5×4.
  await page.getByLabel("Spec").fill("M3 x 5 x 4");
  await page.getByLabel("Spec").blur();
  await expect(page.getByLabel("Spec")).toHaveValue("M3×5×4");
  await page.getByLabel("Material").fill("Brass");
  await page.getByLabel("Minimum").fill("20");
  await choosePlace(page, {
    label: "Place",
    search: made.box.name,
    result: "Organiser box",
    cell: "B2",
  });
  await page.getByRole("spinbutton", { name: "Starting quantity" }).fill("132");
  await page.getByRole("button", { name: "Save" }).click();

  // The item page opens, with the spec in its display form and the quantity.
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await expect(page.getByText("M3×5×4", { exact: true })).toBeVisible();
  await expect(page.getByRole("spinbutton", { name: "Count" })).toHaveValue(
    "132",
  );
  await expect(
    page.getByRole("navigation", { name: "Location" }),
  ).toContainText(`${made.box.name}`);
  await expect(
    // Exact: the box's name carries a random tag, which can contain these two characters.
    page
      .getByRole("navigation", { name: "Location" })
      .getByText("B2", { exact: true }),
  ).toBeVisible();
  await app.check();

  // Stored in its display form, whatever way it was typed.
  const code = new URL(page.url()).pathname.split("/").pop() as string;
  const stored = await app.api.get<{ spec: string; minQty: number }>(
    `/api/v1/items/${code}`,
  );
  expect(stored.spec).toBe("M3×5×4");
  expect(stored.minQty).toBe(20);

  const inList = (list: Page) =>
    list
      .getByRole("list", { name: "Inventory" })
      .getByRole("link", { name: new RegExp(name) });

  // Search by the spec typed without spaces and in lower case.
  await app.visit("/inventory");
  const search = page.getByRole("searchbox", { name: "Search inventory" });
  await search.fill("m3x5x4");
  await search.press("Enter");
  await expect(page).toHaveURL(/q=m3x5x4/);
  await expect(inList(page)).toBeVisible();
  await expect(inList(page)).toContainText("M3×5×4");

  // Search by part of the name.
  await search.fill("heat-set ins");
  await search.press("Enter");
  await expect(page).toHaveURL(/q=heat-set\+ins|q=heat-set%20ins/);
  await expect(inList(page)).toBeVisible();

  // A search that matches nothing says so.
  await search.fill("qjxqjxwvqjx");
  await search.press("Enter");
  await expect(inList(page)).toHaveCount(0);
  await expect(
    page.getByRole("status").filter({ hasText: "0 results" }),
  ).toBeVisible();
});
