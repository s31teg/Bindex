import {
  historyOf,
  hydratedBack,
  manyParts,
  pressUntil,
  scrollWindowTo,
} from "./support/back";
import { createItem, tag } from "./support/data";
import { expect, test } from "./support/test";

/**
 * Flow 62 (the foundation of Back, phone): the app's Back goes back instead of
 * pushing the page above, and agrees with the browser's own back.
 *
 * A Back that goes back leaves `history.length` as it was and takes the
 * Navigation API's index one down; a Back that follows its link pushes (length
 * plus one). The specs that find Back by its name ("Back") are untouched: the
 * accessible names are named for where Back goes only once each page says so.
 * Where a navigation is expected, "traverse" below is that rule.
 */

const hydrate = (page: import("@playwright/test").Page) =>
  page.waitForFunction(() =>
    Object.keys(document).some((key) => key.startsWith("__reactContainer")),
  );

/** A list, one row opened, and the history before and after. */
async function openFirstRow(
  page: import("@playwright/test").Page,
  name: string,
) {
  await page
    .getByRole("link", { name: new RegExp(name) })
    .first()
    .click();
  await expect(page).toHaveURL(/\/i\/[A-Za-z0-9]+/);
}

test("Back from an item goes back: no entry is added, and the browser's back then goes further back", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const { id, names } = await manyParts(app.api, 3);
  await app.visit(`/inventory?q=${id}`);
  await openFirstRow(page, names[0] as string);
  const back = await hydratedBack(page, `/inventory?q=${id}`);
  const before = await historyOf(page);
  expect(before.index).not.toBeNull();

  await back.click();
  await expect(page).toHaveURL(`/inventory?q=${id}`);
  await expect(
    page.getByRole("link", { name: new RegExp(names[0] as string) }),
  ).toBeVisible();
  const after = await historyOf(page);
  expect(after.length).toBe(before.length);
  expect(after.index).toBe((before.index as number) - 1);

  // The browser's back from the list goes to the page before the list, not to the item.
  await page.goBack();
  await expect(page).toHaveURL(/\/more$/);

  // Forward shows the list, then the item once; nothing is repeated.
  await page.goForward();
  await expect(page).toHaveURL(`/inventory?q=${id}`);
  await page.goForward();
  await expect(page).toHaveURL(/\/i\/[A-Za-z0-9]+/);
  expect((await historyOf(page)).index).toBe(before.index);
  await page.goForward().catch(() => {});
  await expect(page).toHaveURL(/\/i\/[A-Za-z0-9]+/);
});

test("a reload of the item, then Back: the list, by going back", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const { id, names } = await manyParts(app.api, 2);
  await app.visit(`/inventory?q=${id}`);
  await openFirstRow(page, names[0] as string);
  // Let the item page finish streaming in before it is reloaded.
  await hydratedBack(page, `/inventory?q=${id}`);
  await page.reload();
  await hydrate(page);
  const before = await historyOf(page);
  await (await hydratedBack(page, `/inventory?q=${id}`)).click();
  await expect(page).toHaveURL(`/inventory?q=${id}`);
  const after = await historyOf(page);
  expect(after.length).toBe(before.length);
  expect(after.index).toBe((before.index as number) - 1);
});

test("after a redirect before the list, Back still goes back to it", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await manyParts(app.api, 1);
  // `/` answers with a redirect to the list: the entry is the list's, not two.
  await page.goto("/");
  await hydrate(page);
  await expect(page).toHaveURL(/\/inventory$/);
  await page.locator('a[href^="/i/"]').first().click();
  await expect(page).toHaveURL(/\/i\/[A-Za-z0-9]+/);
  const before = await historyOf(page);
  await (await hydratedBack(page, "/inventory")).click();
  await expect(page).toHaveURL(/\/inventory$/);
  const after = await historyOf(page);
  expect(after.length).toBe(before.length);
  expect(after.index).toBe((before.index as number) - 1);
});

test("a label opened cold has nothing to go back to: Back is the link, and it pushes the list", async ({
  app,
  page,
}) => {
  const item = await (async () => {
    await app.signIn("/inventory");
    return createItem(app.api, { name: `Spacer ${tag()}` });
  })();
  const cold = await page.context().newPage();
  await cold.goto(`/I/${item.code}`);
  await hydrate(cold);
  const before = await historyOf(cold);
  expect(before.index).toBe(0);
  const back = await hydratedBack(cold, "/inventory");
  await back.click();
  await expect(cold).toHaveURL(/\/inventory$/);
  const after = await historyOf(cold);
  expect(after.length).toBe(before.length + 1);
  await cold.goBack();
  await expect(cold).toHaveURL(new RegExp(`/I/${item.code}$`));
  await cold.close();
});

test("a Back that only follows its link swallows no tap: a row of the page it lands on opens at once", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const id = tag();
  const item = await createItem(app.api, {
    name: `Washer ${id}`,
    spec: "M3",
  });
  const list = `/inventory?q=${id}`;
  const cold = await page.context().newPage();
  // Opened cold, from a list: no page before it, so Back is the link and pushes.
  await cold.goto(`/i/${item.code}?from=${encodeURIComponent(list)}`);
  await hydrate(cold);
  expect((await historyOf(cold)).index).toBe(0);
  await (await hydratedBack(cold, list)).click();
  // No wait: Back followed its link, so nothing is held back and the tap is a press.
  await cold.locator(`a[href^="/i/${item.code}?from="]`).click();
  await expect(cold).toHaveURL(new RegExp(`/i/${item.code}\\?from=`));
  await cold.close();
});

test("an item opened in a second tab: Back is the link there, and the first tab is not touched", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const { id, names } = await manyParts(app.api, 2);
  await app.visit(`/inventory?q=${id}`);
  await openFirstRow(page, names[0] as string);
  const itemUrl = page.url();
  const here = await historyOf(page);

  const second = await page.context().newPage();
  await second.goto(itemUrl);
  await hydrate(second);
  expect((await historyOf(second)).index).toBe(0);
  const length = (await historyOf(second)).length;
  await (await hydratedBack(second, `/inventory?q=${id}`)).click();
  await expect(second).toHaveURL(/\/inventory(\?|$)/);
  expect((await historyOf(second)).length).toBe(length + 1);
  await second.close();

  expect(await historyOf(page)).toEqual(here);
});

test("Back keeps the list where it was left, and after a stock action on the item too", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const { id, names } = await manyParts(app.api, 36);
  await app.visit(`/inventory?q=${id}`);
  await scrollWindowTo(page, 420);
  // Let the position be written (one frame), then open a row that is in view without scrolling the page.
  await page.waitForTimeout(150);
  const row = await page.locator('a[href^="/i/"]').evaluateAll((links) => {
    const inView = links.findIndex((link) => {
      const box = link.getBoundingClientRect();
      return box.top > 120 && box.bottom < 700;
    });
    return inView;
  });
  expect(row).toBeGreaterThanOrEqual(0);
  const link = page.locator('a[href^="/i/"]').nth(row);
  const rowName =
    (await link.getAttribute("aria-label")) ?? (await link.innerText());
  expect(names.some((n) => rowName.includes(n))).toBe(true);
  await link.click();
  await expect(page).toHaveURL(/\/i\/[A-Za-z0-9]+/);

  // First, plain Back.
  await (await hydratedBack(page, `/inventory?q=${id}`)).click();
  await expect(page).toHaveURL(`/inventory?q=${id}`);
  await expect
    .poll(() => page.evaluate(() => Math.round(window.scrollY)), {
      timeout: 4000,
    })
    .toBeGreaterThanOrEqual(418);
  expect(
    await page.evaluate(() => Math.round(window.scrollY)),
  ).toBeLessThanOrEqual(422);

  // Then with a stock action: the item's quantity changes, the list is drawn again on return.
  // A tap in the half second after Back is swallowed on purpose: tap again until it takes, as a person would.
  await pressUntil(
    page,
    () => link.click({ timeout: 2000 }),
    () => expect(page).toHaveURL(/\/i\/[A-Za-z0-9]+/, { timeout: 1500 }),
  );
  await page.getByRole("button", { name: "−1", exact: true }).click();
  await expect(page.getByText("19", { exact: false }).first()).toBeVisible();
  await page.waitForTimeout(500);
  await (await hydratedBack(page, `/inventory?q=${id}`)).click();
  await expect(page).toHaveURL(`/inventory?q=${id}`);
  await expect
    .poll(() => page.evaluate(() => Math.round(window.scrollY)), {
      timeout: 4000,
    })
    .toBeGreaterThanOrEqual(418);
  expect(
    await page.evaluate(() => Math.round(window.scrollY)),
  ).toBeLessThanOrEqual(422);
  await expect(page.locator('a[href^="/i/"]').nth(row)).toContainText(/19$/);
});

test("two presses of Back within a second go back once", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  const { id, names } = await manyParts(app.api, 2);
  await app.visit(`/inventory?q=${id}`);
  await openFirstRow(page, names[0] as string);
  const before = await historyOf(page);
  await (await hydratedBack(page, `/inventory?q=${id}`)).evaluate((link) => {
    (link as HTMLElement).click();
    (link as HTMLElement).click();
  });
  await expect(page).toHaveURL(`/inventory?q=${id}`);
  await page.waitForTimeout(1200);
  await expect(page).toHaveURL(`/inventory?q=${id}`);
  expect((await historyOf(page)).index).toBe((before.index as number) - 1);
});

test("a tap right after Back does not open a row of the list it landed on; a tap later does", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const { id, names } = await manyParts(app.api, 3);
  await app.visit(`/inventory?q=${id}`);
  await openFirstRow(page, names[0] as string);
  const box = await (
    await hydratedBack(page, `/inventory?q=${id}`)
  ).boundingBox();
  expect(box).not.toBeNull();
  const tappedAt = Date.now();
  await page.touchscreen.tap(
    (box?.x ?? 0) + (box?.width ?? 0) / 2,
    (box?.y ?? 0) + (box?.height ?? 0) / 2,
  );
  await expect(page).toHaveURL(`/inventory?q=${id}`);
  const rowBox = await page.locator('a[href^="/i/"]').first().boundingBox();
  expect(rowBox).not.toBeNull();
  const rowX = (rowBox?.x ?? 0) + (rowBox?.width ?? 0) / 2;
  const rowY = (rowBox?.y ?? 0) + (rowBox?.height ?? 0) / 2;
  // Inside the half second after the press: swallowed.
  expect(Date.now() - tappedAt).toBeLessThan(450);
  await page.touchscreen.tap(rowX, rowY);
  await page.waitForTimeout(150);
  await expect(page).toHaveURL(`/inventory?q=${id}`);
  // Later, the same tap is a press.
  await page.waitForTimeout(700);
  await page.touchscreen.tap(rowX, rowY);
  await expect(page).toHaveURL(/\/i\/[A-Za-z0-9]+/);
});

test("a modified click on Back opens its address in a new tab and leaves this page alone", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const { id, names } = await manyParts(app.api, 2);
  await app.visit(`/inventory?q=${id}`);
  await openFirstRow(page, names[0] as string);
  const before = await historyOf(page);
  const [opened] = await Promise.all([
    page.context().waitForEvent("page"),
    hydratedBack(page, `/inventory?q=${id}`).then((back) =>
      back.click({ modifiers: ["ControlOrMeta"] }),
    ),
  ]);
  await opened.waitForLoadState("domcontentloaded");
  expect(new URL(opened.url()).pathname + new URL(opened.url()).search).toBe(
    `/inventory?q=${id}`,
  );
  await opened.close();
  expect(await historyOf(page)).toEqual(before);
});

test("without script Back is a link to its address", async ({
  app,
  page,
  browser,
  baseURL,
}) => {
  await app.signIn("/inventory");
  const { id, names } = await manyParts(app.api, 1);
  await app.visit(`/inventory?q=${id}`);
  await openFirstRow(page, names[0] as string);
  const itemUrl = page.url();
  const context = await browser.newContext({
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
    baseURL: baseURL as string,
  });
  const plain = await context.newPage();
  await plain.goto(itemUrl);
  const back = plain.locator("a[data-back]").first();
  await expect(back).toHaveAttribute("href", /^\/inventory/);
  await back.click();
  await expect(plain).toHaveURL(/\/inventory(\?|$)/);
  await context.close();
});

test("a sheet left open on the item is closed when the page is left, and not open when it is shown again", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const item = await createItem(app.api, { name: `Spacer ${tag()}` });
  await app.visit(`/i/${item.code}`);
  await page.getByRole("button", { name: "More actions" }).click();
  const sheet = page.locator("dialog[open]");
  await expect(sheet).toBeVisible();
  await sheet.getByRole("link", { name: "Edit" }).click();
  await expect(page).toHaveURL(new RegExp(`/i/${item.code}/edit`));
  // Cancel goes to the item page, which Next kept: no sheet is open over it.
  await page.getByRole("link", { name: "Cancel" }).click();
  await expect(page).toHaveURL(new RegExp(`/i/${item.code}`));
  await expect(
    page.getByRole("heading", { name: item.name, level: 1 }),
  ).toBeVisible();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  // Back is not under a modal: the element at its centre is Back itself.
  const back = await hydratedBack(page, /^\/inventory/);
  const centre = await back.evaluate((link) => {
    const box = link.getBoundingClientRect();
    const hit = document.elementFromPoint(
      box.left + box.width / 2,
      box.top + box.height / 2,
    );
    return link === hit || link.contains(hit);
  });
  expect(centre).toBe(true);
  // Cancel went back, and a finger's tap in the half second after that is swallowed on purpose: tap again until it takes.
  await pressUntil(
    page,
    () => back.click({ timeout: 2000 }),
    () => expect(page).toHaveURL(/\/inventory/, { timeout: 1500 }),
  );
});

test.describe("a browser without the Navigation API", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, "navigation", {
        value: undefined,
        configurable: true,
      });
    });
  });

  const WORDS =
    "This browser cannot tell Bindex where you came from, so Back opens the page above instead. On an iPhone, iOS 26.2 or later fixes this.";

  test("More and Account say so, quietly, after the script has run", async ({
    app,
    page,
  }) => {
    await app.signIn("/more");
    const line = page.locator("[data-no-navigation]");
    await expect(line).toHaveText(WORDS);
    await expect(page.getByText("Bindex 0.")).toBeVisible();
    // Under the version line, one muted line: not an alert, no button.
    expect(await line.getAttribute("role")).toBeNull();
    expect(await line.locator("button, a").count()).toBe(0);
    await app.visit("/settings/account");
    await expect(page.locator("[data-no-navigation]")).toHaveText(WORDS);
  });

  test("Back is then the plain link, and lands on the right page", async ({
    app,
    page,
  }) => {
    await app.signIn("/inventory");
    const { id, names } = await manyParts(app.api, 2);
    await app.visit(`/inventory?q=${id}`);
    await openFirstRow(page, names[0] as string);
    const before = await historyOf(page);
    expect(before.index).toBeNull();
    await (await hydratedBack(page, `/inventory?q=${id}`)).click();
    await expect(page).toHaveURL(`/inventory?q=${id}`);
    expect((await historyOf(page)).length).toBe(before.length + 1);
  });
});

test("where the browser has the Navigation API, no line says otherwise", async ({
  app,
  page,
}) => {
  await app.signIn("/more");
  await expect(page.getByText("Bindex 0.")).toBeVisible();
  expect(
    await page.evaluate(
      () => typeof (window as unknown as { navigation?: unknown }).navigation,
    ),
  ).toBe("object");
  await expect(page.locator("[data-no-navigation]")).toHaveCount(0);
  await app.visit("/settings/account");
  await expect(
    page.getByRole("heading", { name: "Account", level: 1 }).first(),
  ).toBeAttached();
  await expect(page.locator("[data-no-navigation]")).toHaveCount(0);
});
