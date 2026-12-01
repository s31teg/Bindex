import type { Locator, Page } from "@playwright/test";
import { createPlace, ensurePrinter, tag } from "./support/data";
import { putLooseList } from "./support/drawn";
import { e2eEnv } from "./support/env";
import {
  holdNext,
  installFlightHold,
  releaseAll,
  waitUntilHeld,
} from "./support/flight-hold";
import { expectGutterShadow, tabThroughContent } from "./support/footer-focus";
import { fakePrinter } from "./support/printer-control";
import { setAfterPrint, setLargeLabels } from "./support/settings";
import { type App, expect, test } from "./support/test";
import { toast } from "./support/ui";

/**
 * Flow 96, the checks that came out of the review of storage boxes and bags
 * (design-spec amendment 44), on a phone (390 x 844). Each test makes its own
 * data through the API and leans on no other test, so this file can run alone
 * on an empty database. What it holds:
 *
 * - the words of the Delete confirmation come from the server's answer at the
 *   press, while the page's refresh is still on its way (the join with
 *   amendment 43's press that asks the server first);
 * - Enter in a description field of Add bags moves to the next field and only
 *   the last one sends the sheet;
 * - the footer of a long sheet stays in view;
 * - keyboard focus stays in the labels sheet after a press, a key keeps it
 *   open, and "Keep open" shows the detail lines;
 * - a roll said to be in clears the press's note;
 * - a parent's "Inside" row and a bag's row say what they hold.
 *
 * Every setting a test changes goes back in `finally`.
 */

type Place = { id: string; code: string; name: string };

async function arrange(
  app: App,
  options: { bags?: { description?: string }[]; parentKind?: "shelf" } = {},
) {
  await app.signIn("/inventory");
  await ensurePrinter(app.api, Number(e2eEnv("E2E_PRINTER_PORT")));
  await fakePrinter.setMode("online");
  const id = tag();
  const room = await createPlace(app.api, {
    kind: "room",
    name: `Shop ${id}`,
  });
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Rack ${id}`,
    parentId: room.id,
  });
  const box = (await createPlace(app.api, {
    kind: "storage_box",
    name: `Box ${id}`,
    parentId: shelf.id,
  })) as Place;
  let bags: Place[] = [];
  if (options.bags && options.bags.length > 0) {
    bags = (
      await app.api.post<{ bags: Place[] }>(
        `/api/v1/locations/${box.id}/bags`,
        {
          bags: options.bags,
        },
      )
    ).bags;
  }
  return { id, room, shelf: shelf as Place, box, bags };
}

const sheetOf = (page: Page, name: string | RegExp) =>
  page.getByRole("dialog", { name });

/** The button the page's action bar has, not the empty state's. */
const action = (page: Page, name: string) =>
  page.locator("[data-place-actions]").getByRole("button", { name }).first();

async function openLabels(app: App, box: Place): Promise<Locator> {
  const { page } = app;
  await app.visit(`/places/${box.code}`);
  await app.hydrated();
  await page.getByRole("button", { name: "Print labels" }).click();
  const sheet = sheetOf(page, `Labels for ${box.name}`);
  await expect(sheet).toBeVisible();
  await expect(
    sheet.locator("section[data-labels-size]").first(),
  ).toBeVisible();
  return sheet;
}

const printButton = (sheet: Locator) =>
  sheet.locator("[data-box-labels-print]");

test("the Delete confirmation of a bag says its printed label will open nothing, with the page's refresh still on its way", async ({
  app,
  page,
}) => {
  const m = await arrange(app, { bags: [{ description: "USB cables" }] });
  const bag = m.bags[0] as Place;
  await setAfterPrint(page, "stay");
  await installFlightHold(page);
  try {
    await app.visit(`/places/${bag.code}`);
    await app.hydrated();
    await page.getByRole("button", { name: "Print bag label" }).click();
    const label = sheetOf(page, "Bag label");
    // The answer of the print reaches the page; the page's new data (the bag
    // now has a printed label) is held back after it.
    await holdNext(page, {
      request: "action",
      cuts: [{ pattern: "(^|\\n)1:", at: "end" }],
    });
    await label
      .getByRole("button", { name: /^Print/ })
      .first()
      .click();
    await waitUntilHeld(page);
    await expect(toast(page, /Label sent to/)).toBeVisible();
    await label.getByRole("button", { name: "Close" }).first().click();
    await page.getByRole("button", { name: "Edit place" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    expect(
      await page.evaluate(() => window.__flightHold?.waiting.length),
    ).toBeGreaterThan(0);
    const confirm = sheetOf(page, `Delete ${bag.name}?`);
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText(
      "Its printed label will then open nothing.",
    );
  } finally {
    await releaseAll(page);
    await fakePrinter.clearJobs();
    await setAfterPrint(page, "close");
  }
});

test("the Delete confirmation of a box counts the bags just added, with the page's refresh still on its way", async ({
  app,
  page,
}) => {
  const m = await arrange(app, { bags: [{}] });
  await installFlightHold(page);
  try {
    await app.visit(`/places/${m.box.code}`);
    await app.hydrated();
    await action(page, "Add bags").click();
    const sheet = sheetOf(page, `Add bags to ${m.box.name}`);
    await sheet.getByRole("button", { name: "One bag more" }).click();
    await holdNext(page, {
      request: "action",
      cuts: [{ pattern: "(^|\\n)1:", at: "end" }],
    });
    await sheet.getByRole("button", { name: "Add 2 bags" }).click();
    await waitUntilHeld(page);
    await expect(toast(page, /Added Bags 2 to 3/)).toBeVisible();
    await expect(sheet).toBeHidden();
    await page.getByRole("button", { name: "Edit place" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    expect(
      await page.evaluate(() => window.__flightHold?.waiting.length),
    ).toBeGreaterThan(0);
    await expect(
      sheetOf(page, `Delete ${m.box.name} and its 3 bags?`),
    ).toBeVisible();
  } finally {
    await releaseAll(page);
  }
});

test("the delete words name a photo and a list only when the bag has them", async ({
  app,
  page,
}) => {
  const m = await arrange(app, { bags: [{}, {}] });
  const [plain, listed] = m.bags as [Place, Place];
  await putLooseList(page, e2eEnv("E2E_APP_URL"), listed.id, ["SD cards"]);
  const press = async (bag: Place) => {
    await app.visit(`/places/${bag.code}`);
    await app.hydrated();
    await page.getByRole("button", { name: "Edit place" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    const confirm = sheetOf(page, `Delete ${bag.name}?`);
    await expect(confirm).toBeVisible();
    return confirm;
  };
  await expect(await press(plain)).toContainText(
    "This removes it. It cannot be undone.",
  );
  await expect(await press(listed)).toContainText(
    "This removes it, with its list. It cannot be undone.",
  );
});

test("Enter in a description field moves to the next field; only the last one sends the sheet", async ({
  app,
  page,
}) => {
  const m = await arrange(app);
  await app.visit(`/places/${m.box.code}`);
  await app.hydrated();
  await action(page, "Add bags").click();
  const sheet = sheetOf(page, `Add bags to ${m.box.name}`);
  const more = sheet.getByRole("button", { name: "One bag more" });
  await more.click();
  await more.click();
  const one = sheet.getByLabel("Bag 1", { exact: true });
  const two = sheet.getByLabel("Bag 2", { exact: true });
  const three = sheet.getByLabel("Bag 3", { exact: true });
  await one.fill("USB cables");
  await one.press("Enter");
  await expect(two).toBeFocused();
  await expect(sheet).toBeVisible();
  await two.press("Enter");
  await expect(three).toBeFocused();
  const listed = async () =>
    (
      await app.api.get<{ children: { name: string }[] }>(
        `/api/v1/locations/${m.box.id}`,
      )
    ).children;
  expect(await listed()).toHaveLength(0);
  // The last field is "done": Enter sends the sheet.
  await three.fill("SD cards");
  await three.press("Enter");
  await expect(
    toast(page, `Added Bags 1 to 3 to ${m.box.name}.`),
  ).toBeVisible();
  const made = await app.api.get<{
    children: { name: string; notes: string | null }[];
  }>(`/api/v1/locations/${m.box.id}`);
  expect(made.children.map((c) => [c.name, c.notes])).toEqual([
    ["Bag 1", "USB cables"],
    ["Bag 2", null],
    ["Bag 3", "SD cards"],
  ]);
});

test("the footer of a long sheet stays in view: Add 30 bags, and Print 31 labels", async ({
  app,
  page,
}) => {
  const m = await arrange(app);
  await app.visit(`/places/${m.box.code}`);
  await app.hydrated();
  await action(page, "Add bags").click();
  const add = sheetOf(page, `Add bags to ${m.box.name}`);
  await add.getByRole("spinbutton", { name: "How many bags" }).fill("30");
  await expect(add.getByLabel("Bag 30", { exact: true })).toBeAttached();
  const addButton = add.getByRole("button", { name: "Add 30 bags" });
  await expect(addButton).toBeInViewport({ ratio: 1 });
  // The footer sticks to the foot of the screen; it does not cover the last field's end.
  await add.getByLabel("Bag 30", { exact: true }).scrollIntoViewIfNeeded();
  await expect(addButton).toBeInViewport({ ratio: 1 });
  await add.getByRole("button", { name: "Cancel" }).click();

  await app.api.post(`/api/v1/locations/${m.box.id}/bags`, {
    bags: Array.from({ length: 30 }, () => ({})),
  });
  const sheet = await openLabels(app, m.box);
  await expect(printButton(sheet)).toHaveText("Print 31 labels");
  await expect(printButton(sheet)).toBeInViewport({ ratio: 1 });
  await expect(
    sheet.getByRole("button", { name: "Close" }).last(),
  ).toBeInViewport({ ratio: 1 });
});

test("T1: Tab through Add bags and through Labels for a box never leaves the focused control under the footer", async ({
  app,
  page,
}) => {
  const m = await arrange(app);
  await app.visit(`/places/${m.box.code}`);
  await app.hydrated();
  await action(page, "Add bags").click();
  const add = sheetOf(page, `Add bags to ${m.box.name}`);
  const count = add.getByRole("spinbutton", { name: "How many bags" });
  await count.fill("30");
  await expect(add.getByLabel("Bag 30", { exact: true })).toBeAttached();
  await count.focus();
  const adding = await tabThroughContent(page, add, "Add bags");
  expect(
    adding.names.length,
    "it went through the bags' fields",
  ).toBeGreaterThan(25);
  expect(adding.scrolled, "the sheet scrolled on the way").toBe(true);
  // T2: nothing shows beside the footer; its shadow is the surface colour in each scheme.
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await expectGutterShadow(add, `Add bags, ${scheme}`);
  }
  await add.getByRole("button", { name: "Cancel" }).click();

  await app.api.post(`/api/v1/locations/${m.box.id}/bags`, {
    bags: Array.from({ length: 30 }, () => ({})),
  });
  const sheet = await openLabels(app, m.box);
  await sheet.getByRole("checkbox").first().focus();
  const labels = await tabThroughContent(page, sheet, "Labels for the box");
  expect(labels.names.length, "it went through the boxes").toBeGreaterThan(25);
  expect(labels.scrolled, "the sheet scrolled on the way").toBe(true);
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await expectGutterShadow(sheet, `Labels for the box, ${scheme}`);
  }
});

test("after a press that leaves nothing ticked, keyboard focus stays on the print button, a key keeps the sheet open and Keep open shows the detail line", async ({
  app,
  page,
}) => {
  const m = await arrange(app, {
    bags: [{ description: "USB cables" }, { description: "Chargers" }],
  });
  await setAfterPrint(page, "close");
  const sheet = await openLabels(app, m.box);
  const before = (await fakePrinter.snapshot()).labels.length;
  await printButton(sheet).focus();
  await page.keyboard.press("Enter");
  await expect(
    sheet.getByRole("status").filter({ hasText: "3 labels sent to" }),
  ).toBeVisible();
  expect((await fakePrinter.snapshot()).labels.length).toBe(before + 3);
  // Nothing is ticked now: the button waits, and keyboard focus is still on it.
  await expect(printButton(sheet)).toHaveText("Print labels");
  await expect(printButton(sheet)).toBeFocused();
  // A key cancels the close, as a click does.
  await page.keyboard.press("Shift");
  await page.waitForTimeout(3600);
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByText("If fewer came out, load a new roll"),
  ).toBeVisible();

  // Another press, and "Keep open": the whole note with its detail line.
  await sheet.getByRole("checkbox", { name: "Bag 1", exact: true }).check();
  await printButton(sheet).click();
  await expect(
    sheet.getByRole("status").filter({ hasText: "label sent to" }),
  ).toBeVisible();
  const keep = sheet.getByRole("button", { name: "Keep open" });
  await expect(keep).toBeVisible();
  await expect(sheet.getByText("If fewer came out")).toHaveCount(0);
  await keep.click();
  await page.waitForTimeout(3600);
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByText("The printer does not confirm a print"),
  ).toBeVisible();
});

test("a roll said to be in clears the last press's note and puts focus on the print button; Print it at 35 × 15 mm instead does too", async ({
  app,
  page,
}) => {
  const m = await arrange(app, { bags: [{ description: "USB cables" }] });
  await setAfterPrint(page, "close");
  await setLargeLabels(page, false);
  try {
    await setLargeLabels(page, true);
    const sheet = await openLabels(app, m.box);
    // The bag goes; the box's 50 x 40 mm label waits for its roll.
    await printButton(sheet).click();
    const note = sheet.getByRole("status").filter({ hasText: "label sent to" });
    await expect(note).toBeVisible();
    await sheet
      .getByRole("button", { name: "The 50 × 40 mm roll is in" })
      .click();
    // The plan has loaded before "Saved" is said, and the old note is gone.
    await expect(sheet.getByText(/^Saved: .* roll in\.$/)).toBeVisible();
    await expect(printButton(sheet)).toHaveText("Print 1 label");
    await expect(note).toHaveCount(0);
    await expect(printButton(sheet)).toBeFocused();
  } finally {
    await setLargeLabels(page, false);
  }

  // The other way out of a waiting label: print the box small instead.
  try {
    await setLargeLabels(page, true);
    const sheet = await openLabels(app, m.box);
    await sheet
      .getByRole("checkbox", { name: m.box.name, exact: true })
      .check();
    await sheet
      .getByRole("button", { name: "Print it at 35 × 15 mm instead" })
      .click();
    await expect(
      sheet.locator('section[data-labels-size="50x40"]'),
    ).toHaveCount(0);
    await expect(printButton(sheet)).toBeFocused();
  } finally {
    await setLargeLabels(page, false);
  }
});

test("a parent's Inside row says how many bags a storage box holds, and a bag's row keeps what it holds in view", async ({
  app,
  page,
}) => {
  const m = await arrange(app, {
    bags: [{ description: "USB cables" }, {}, {}],
  });
  await putLooseList(page, e2eEnv("E2E_APP_URL"), (m.bags[0] as Place).id, [
    "USB-C cable",
    "Micro-USB cable",
    "Mini-USB cable",
    "Lightning cable",
  ]);
  await app.visit(`/places/${m.shelf.code}`);
  await app.hydrated();
  await expect(
    page
      .getByText("3 bags · loose contents", { exact: true })
      .locator("visible=true")
      .first(),
  ).toBeVisible();

  await app.visit(`/places/${m.box.code}`);
  await app.hydrated();
  const row = page.getByRole("link", { name: /^Bag 1, USB cables:/ });
  await expect(row).toContainText("and 2 more");
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    // Line 2 is not cut: nothing of it is out of sight, "and 2 more" included.
    const cut = await row.evaluate((link) => {
      const spans = [
        ...link.querySelectorAll<HTMLElement>("span.type-small span"),
      ];
      return spans.some(
        (span) =>
          span.scrollHeight > span.clientHeight + 1 ||
          span.scrollWidth > span.clientWidth + 1,
      );
    });
    expect(cut, `line 2 at ${width} px`).toBe(false);
    // The bar's "3 BAGS" is one line.
    const meta = page.getByText("3 BAGS", { exact: true });
    const lineHeight = await meta.evaluate(
      (el) => Number.parseFloat(getComputedStyle(el).lineHeight) || 16,
    );
    expect((await meta.boundingBox())?.height ?? 99).toBeLessThanOrEqual(
      lineHeight + 1,
    );
  }
});

test("Add bags from the empty state: when its button goes with the refresh, focus lands on the action bar's Add bags", async ({
  app,
  page,
}) => {
  const m = await arrange(app);
  await app.visit(`/places/${m.box.code}`);
  await app.hydrated();
  await expect(page.getByText("No bags yet")).toBeVisible();
  // The page has two "Add bags": the empty state's first, the action bar's after it.
  const both = page.getByRole("button", { name: "Add bags", exact: true });
  await expect(both).toHaveCount(2);
  const emptyState = both.first();
  expect(
    await emptyState.evaluate((el) => el.closest("[data-place-actions]")),
  ).toBeNull();
  await emptyState.click();
  const sheet = sheetOf(page, `Add bags to ${m.box.name}`);
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "Add 1 bag" }).click();
  await expect(toast(page, `Added Bag 1 to ${m.box.name}.`)).toBeVisible();
  await expect(sheet).toBeHidden();
  // The page's refresh took the empty state away; focus is on the bar's button.
  const bar = page
    .locator("[data-place-actions]")
    .getByRole("button", { name: "Add bags", exact: true });
  await expect(bar).toBeFocused();
  await expect(page.getByText("No bags yet")).toHaveCount(0);
  const active = await page.evaluate(() => ({
    tag: document.activeElement?.tagName,
    inBar: Boolean(
      document.activeElement?.closest("[data-place-actions]") ?? null,
    ),
    text: document.activeElement?.textContent?.trim(),
  }));
  expect(active.tag).not.toBe("BODY");
  expect(active).toEqual({ tag: "BUTTON", inBar: true, text: "Add bags" });
});
