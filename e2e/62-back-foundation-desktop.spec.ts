import { historyOf, hydratedClose, manyParts } from "./support/back";
import { expect, test } from "./support/test";

/**
 * Flow 62 (the foundation of Back, desktop): Close details of the Inventory
 * panel goes back to the list when the list is the entry before, and otherwise
 * replaces the entry and leaves the list where it is. It never pushes.
 */

test("Close details goes back to the list when the list is the entry before", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const { id, names } = await manyParts(app.api, 3);
  await app.visit(`/inventory?q=${id}`);
  await page
    .getByRole("link", { name: new RegExp(names[0] as string) })
    .first()
    .click();
  await expect(page).toHaveURL(/item=/);
  await expect(
    page.getByRole("complementary", { name: names[0] }),
  ).toBeVisible();
  const before = await historyOf(page);

  await (await hydratedClose(page, `/inventory?q=${id}`)).click();
  await expect(page).toHaveURL(`/inventory?q=${id}`);
  await expect(page.getByRole("complementary", { name: names[0] })).toHaveCount(
    0,
  );
  const after = await historyOf(page);
  expect(after.length).toBe(before.length);
  expect(after.index).toBe((before.index as number) - 1);

  // The browser's back from the list goes to the page before it, not to the panel.
  await page.goBack();
  await expect(page).toHaveURL(/\/more$/);
});

test("with another row chosen, Close details closes the panel and adds no entry", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const { id, names } = await manyParts(app.api, 3);
  await app.visit(`/inventory?q=${id}`);
  await page
    .getByRole("link", { name: new RegExp(names[0] as string) })
    .first()
    .click();
  await expect(page).toHaveURL(/item=/);
  await page
    .getByRole("link", { name: new RegExp(names[1] as string) })
    .first()
    .click();
  await expect(
    page.getByRole("complementary", { name: names[1] }),
  ).toBeVisible();
  const before = await historyOf(page);

  await (await hydratedClose(page, `/inventory?q=${id}`)).click();
  await expect(page).toHaveURL(`/inventory?q=${id}`);
  await expect(page.getByRole("complementary")).toHaveCount(0);
  const after = await historyOf(page);
  expect(after.length).toBeLessThanOrEqual(before.length);
});

test("after Load more, Close details replaces the entry: the panel is gone and the list keeps its pages", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const { id, names } = await manyParts(app.api, 34);
  await app.visit(`/inventory?q=${id}`);
  await page
    .getByRole("link", { name: new RegExp(names[0] as string) })
    .first()
    .click();
  await expect(page).toHaveURL(/item=/);
  await page.getByRole("link", { name: "Load more" }).click();
  await expect(page).toHaveURL(/pages=2/);
  await expect(page).toHaveURL(/item=/);
  await expect(
    page.getByRole("complementary", { name: names[0] }),
  ).toBeVisible();
  const before = await historyOf(page);

  await (await hydratedClose(page, `/inventory?q=${id}&pages=2`)).click();
  await expect(page).toHaveURL(`/inventory?q=${id}&pages=2`);
  await expect(page.getByRole("complementary")).toHaveCount(0);
  const after = await historyOf(page);
  expect(after.length).toBe(before.length);
  expect(after.index).toBe(before.index);
});

test("Close details pressed where the list is scrolled, on a panel opened cold, keeps the list there", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const { id, names, codes } = await manyParts(app.api, 34);
  // Opened cold, in a tab of its own: no page before it, so Close is the link and replaces.
  const cold = await page.context().newPage();
  await cold.goto(`/inventory?q=${id}&pages=2&item=${codes[0]}`);
  await expect(
    cold.getByRole("complementary", { name: names[0] }),
  ).toBeVisible();
  await cold.evaluate(() => window.scrollTo(0, 600));
  await expect
    .poll(() => cold.evaluate(() => Math.round(window.scrollY)))
    .toBeGreaterThan(500);
  const before = await historyOf(cold);
  expect(before.index).toBe(0);
  const at = await cold.evaluate(() => Math.round(window.scrollY));
  // Not Playwright's click(): it would scroll the out-of-view X into view first.
  await (await hydratedClose(cold, `/inventory?q=${id}&pages=2`)).evaluate(
    (link) => (link as HTMLElement).click(),
  );
  await expect(cold).toHaveURL(`/inventory?q=${id}&pages=2`);
  await expect(cold.getByRole("complementary")).toHaveCount(0);
  const after = await historyOf(cold);
  expect(after.length).toBe(before.length);
  expect(after.index).toBe(before.index);
  await cold.waitForTimeout(500);
  expect(await cold.evaluate(() => Math.round(window.scrollY))).toBeGreaterThan(
    at - 100,
  );
  await cold.close();
});

test("at 1280 px, where the panel overlays the list, Escape closes it as Close details does", async ({
  app,
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await app.signIn("/more");
  const { id, names } = await manyParts(app.api, 3);
  await app.visit(`/inventory?q=${id}`);
  await page
    .getByRole("link", { name: new RegExp(names[0] as string) })
    .first()
    .click();
  await expect(page).toHaveURL(/item=/);
  await expect(page.getByRole("dialog", { name: "Details" })).toBeVisible();
  const before = await historyOf(page);
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(`/inventory?q=${id}`);
  const after = await historyOf(page);
  expect(after.length).toBe(before.length);
  expect(after.index).toBe((before.index as number) - 1);
});
