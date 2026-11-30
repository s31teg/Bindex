import { createPlace, tag } from "./support/data";
import { expect, test } from "./support/test";
import { toast } from "./support/ui";

/**
 * Flow 75 on a desktop (1440 x 900): the drawer page has its map and the way to
 * Arrange bins, Arrange bins is one 720 px column whose buttons are an inline
 * row directly under the strip with the primary last, and Add a grid is a dialog.
 */
test("desktop: Add a grid is a dialog, the drawer page has its map, and Arrange bins is one column with an inline row of buttons", async ({
  app,
  page,
}) => {
  await app.signIn("/places");
  const id = tag();
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: `Drawer ${id}`,
    parentId: room.id,
  });
  await app.visit(`/places/${drawer.code}`);
  await page.getByRole("button", { name: "Add a grid" }).click();
  const dialog = page.getByRole("dialog", {
    name: `Add a grid to ${drawer.name}`,
  });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Units across").fill("9");
  await dialog.getByLabel("Units front to back").fill("6");
  await dialog.getByRole("button", { name: "Add grid" }).click();
  await expect(
    toast(page, `Added a 9 × 6 grid to ${drawer.name}.`),
  ).toBeVisible();
  const map = page.getByRole("group", {
    name: `${drawer.name} bins, back at the top`,
  });
  await expect(map).toBeVisible();
  await page.getByRole("link", { name: "Add bins" }).click();
  await app.hydrated();

  await expect(
    page.getByRole("heading", { name: "Arrange bins", level: 1 }),
  ).toBeVisible();
  const arrange = page.getByRole("group", {
    name: /bins, choosing, back at the top$/,
  });
  const cells = arrange.getByRole("button");
  await expect(cells).toHaveCount(9 * 6);
  const first = await cells.first().boundingBox();
  expect(first?.height).toBeGreaterThanOrEqual(59.5);
  // One 720 px column at most.
  const mapBox = await arrange.locator("[data-bin-map]").boundingBox();
  expect(mapBox?.width).toBeLessThanOrEqual(721);
  // The buttons are an inline row under the strip, the primary last.
  await cells.first().click();
  const bar = page.getByRole("group", { name: "Arrange bins actions" });
  const strip = page.locator('output[class*="bg-inverse"]');
  const [s, b] = await Promise.all([strip.boundingBox(), bar.boundingBox()]);
  if (!s || !b) throw new Error("no boxes");
  expect(b.y).toBeGreaterThanOrEqual(s.y + s.height - 1);
  expect(b.height).toBeLessThan(90);
  const buttons = bar.getByRole("button");
  await expect(buttons.last()).toHaveText(/Add bin A1/);
  await buttons.last().click();
  await expect(toast(page, "Added Bin 1 at A1.")).toBeVisible();
});
