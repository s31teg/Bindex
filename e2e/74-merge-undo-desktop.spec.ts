import { createBox, createPlace, tag } from "./support/data";
import { expect, test } from "./support/test";
import { toast } from "./support/ui";

/**
 * Flow 74 on a desktop (1440 x 900): the button sits under the map as on the
 * phone, and the grid page is one 720 px column with 64 px map rows, its
 * buttons an inline row directly under the strip with the primary last, and
 * the sheet a dialog.
 */
test("desktop: the button under the map, and the grid page as one 720 px column with an inline row of buttons", async ({
  app,
  page,
}) => {
  await app.signIn("/places");
  const id = tag();
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const made = await createBox(app.api, {
    name: `Box ${id}`,
    rows: 4,
    cols: 6,
    parentId: room.id,
  });
  await app.visit(`/places/${made.box.code}`);
  const button = page.getByRole("link", {
    name: "Merge or split compartments",
  });
  const key = page.getByRole("list", { name: "Key" });
  const [k, b] = await Promise.all([key.boundingBox(), button.boundingBox()]);
  if (!k || !b) throw new Error("no boxes");
  expect(b.y).toBeGreaterThan(k.y + k.height - 1);
  expect(b.height).toBeGreaterThanOrEqual(44);
  await button.click();
  await app.hydrated();

  const map = page.getByRole("group", { name: /compartments, choosing$/ });
  const cells = map.getByRole("button");
  await expect(cells).toHaveCount(24);
  const first = await cells.first().boundingBox();
  expect(first?.height).toBeGreaterThanOrEqual(63.5);
  expect(first?.height).toBeLessThanOrEqual(64.5);
  const column = await map.boundingBox();
  expect(column?.width).toBeLessThanOrEqual(720);

  await map.getByRole("button", { name: /^A3, / }).click();
  await map.getByRole("button", { name: /^B4, / }).click();
  const strip = page.locator('output[class*="bg-inverse"]');
  await expect(strip).toHaveText("A3-B4 chosen: 4 compartments, all empty.");
  // The buttons are an inline row under the strip, the primary last.
  const bar = page.getByRole("group", { name: "Merge or split actions" });
  const [s, r, clear, primary] = await Promise.all([
    strip.boundingBox(),
    bar.boundingBox(),
    bar.getByRole("button", { name: "Clear" }).boundingBox(),
    bar.getByRole("button", { name: "Merge A3-B4" }).boundingBox(),
  ]);
  if (!s || !r || !clear || !primary) throw new Error("no boxes");
  expect(r.y).toBeGreaterThanOrEqual(s.y + s.height - 1);
  expect(r.y).toBeLessThan(s.y + s.height + 40);
  expect(primary.x).toBeGreaterThan(clear.x);
  expect(r.width).toBeLessThanOrEqual(720);
  await bar.getByRole("button", { name: "Merge A3-B4" }).click();
  await expect(toast(page, "Merged A3-B4.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Undo: merged A3-B4" }),
  ).toBeVisible();
});

test("desktop: shrinking the grid asks in a dialog, and Cancel leaves the grid as it was", async ({
  app,
  page,
}) => {
  await app.signIn("/places");
  const id = tag();
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const made = await createBox(app.api, {
    name: `Box ${id}`,
    rows: 5,
    cols: 5,
    parentId: room.id,
  });
  await app.visit(`/places/${made.box.code}/grid`);
  await app.hydrated();
  await page.getByRole("spinbutton", { name: "Columns" }).fill("4");
  await page.getByRole("button", { name: "Resize grid" }).click();
  const dialog = page.getByRole("dialog", { name: "Remove 5 compartments?" });
  await expect(dialog).toBeVisible();
  const [box, viewport] = await Promise.all([
    dialog.boundingBox(),
    page.viewportSize(),
  ]);
  if (!box || !viewport) throw new Error("no boxes");
  // A centred dialog, not a sheet on the bottom edge.
  expect(box.width).toBeLessThanOrEqual(440);
  expect(box.y + box.height).toBeLessThan(viewport.height - 8);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Resize grid" })).toBeFocused();
  await expect(
    page
      .getByRole("group", { name: /compartments, choosing$/ })
      .getByRole("button"),
  ).toHaveCount(25);
});
