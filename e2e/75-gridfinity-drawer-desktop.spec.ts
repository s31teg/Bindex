import { createItem, createPlace, tag } from "./support/data";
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

test("desktop: the map of a 9 x 6 drawer fits beside the bin's card at 1440 px with no sideways scroll, and a tool in the bin shows its count with no unit", async ({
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
  await app.api.post(`/api/v1/locations/${drawer.id}/grid`, {
    across: 9,
    deep: 6,
  });
  const made = await app.api.post<{ bins: { id: string; name: string }[] }>(
    `/api/v1/locations/${drawer.id}/bins`,
    {
      changes: [
        {
          op: "add",
          rect: { col: 0, row: 0, across: 2, deep: 2 },
          heightUnits: 3,
        },
      ],
    },
  );
  const bin = made.bins[0];
  if (!bin) throw new Error("no bin");
  await createItem(app.api, {
    kind: "tool",
    name: `Calipers ${id}`,
    placement: { locationId: bin.id, quantity: 1 },
  });
  await app.visit(`/places/${drawer.code}`);
  const map = page.getByRole("group", {
    name: `${drawer.name} bins, back at the top`,
  });
  await map.getByRole("button", { name: new RegExp(`^${bin.name}, `) }).click();
  const card = page.getByRole("link", { name: `Open ${bin.name}` });
  await expect(card).toBeVisible();

  // The map's own box does not scroll: it is as wide as its content needs.
  const scroller = map.locator("[data-bin-map]");
  const [scrolls, mapBox, cardBox] = await Promise.all([
    scroller.evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    })),
    scroller.boundingBox(),
    card.boundingBox(),
  ]);
  if (!mapBox || !cardBox) throw new Error("no boxes");
  expect(scrolls.scrollWidth).toBeLessThanOrEqual(scrolls.clientWidth);
  // The card sits beside the map, to its right, not under it.
  expect(cardBox.x).toBeGreaterThanOrEqual(mapBox.x + mapBox.width - 1);

  // A tool's count has no unit: "1", not "1 pcs".
  const line = page
    .getByRole("paragraph")
    .filter({ hasText: `Calipers ${id}` });
  await expect(line).toBeVisible();
  await expect(page.getByText("pcs", { exact: true })).toHaveCount(0);
});
