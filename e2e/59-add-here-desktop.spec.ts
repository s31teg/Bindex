import type { Locator, Page } from "@playwright/test";
import { createBox, createPlace, tag } from "./support/data";
import { type App, expect, test } from "./support/test";
import { addHere } from "./support/ui";

/**
 * Flow 59 on a desktop (1440 x 900, and 1024 and 1280 px where a test says):
 * the twin of 59-add-here.spec.ts for design-spec amendment 50. From 1024 px
 * "Add here" is a secondary button in the page's header, beside the title, and
 * the place tree column's "Add place" stays the screen's one primary; no bar is
 * drawn. The sheet "Add to <place>" is a centred dialog. The row of three,
 * Print, Check and Edit, measures its own width: short words in three equal
 * columns below 31rem, full words in one line from it. An archived place keeps
 * its Add here and its Check, and both say why. Data is made through the API;
 * only the fake printer exists and no print button is pressed.
 */

type Place = { id: string; code: string | null; name: string };

const codeOf = (place: Place): string => place.code ?? place.id;

const PRIMARY = /\bbg-accent\b/;

/** The buttons and links filled with Index Blue now in view. */
const primaries = (page: Page) =>
  page.locator("a.bg-accent:visible, button.bg-accent:visible");

/** The header's one Add here (the phone's bar is not drawn from 1024 px). */
const headerButton = (page: Page) =>
  page.getByRole("button", { name: "Add here", exact: true });

const sheetOf = (page: Page, name: string | RegExp) =>
  page.getByRole("dialog", { name });

const titleOf = (dialog: Locator) => dialog.getByRole("heading", { level: 2 });

async function box(locator: Locator) {
  const rect = await locator.boundingBox();
  if (!rect) throw new Error("no box");
  return rect;
}

/** Whether a locator's element lies wholly inside the viewport. */
async function inView(locator: Locator): Promise<boolean> {
  return locator.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return (
      rect.top >= 0 &&
      rect.left >= 0 &&
      rect.bottom <= window.innerHeight &&
      rect.right <= window.innerWidth
    );
  });
}

type Made = {
  room: Place;
  shelf: Place;
  organiser: Place;
  emptyBag: Place;
  emptyStorage: Place;
};

async function arrange(app: App): Promise<Made> {
  await app.signIn("/places");
  const id = tag();
  const room = await createPlace(app.api, {
    kind: "room",
    name: `Garage ${id}`,
  });
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Wall rack ${id}`,
    parentId: room.id,
  });
  const made = await createBox(app.api, {
    name: `Organiser ${id}`,
    rows: 2,
    cols: 3,
    parentId: room.id,
  });
  const emptyBag = await createPlace(app.api, {
    kind: "bag",
    name: `Empty bag ${id}`,
    parentId: room.id,
  });
  const emptyStorage = await createPlace(app.api, {
    kind: "storage_box",
    name: `Empty box ${id}`,
    parentId: room.id,
  });
  return { room, shelf, organiser: made.box, emptyBag, emptyStorage };
}

async function visit(app: App, place: Place): Promise<void> {
  await app.visit(`/places/${codeOf(place)}`);
  await app.hydrated();
}

/** The row of three: layout, words and where each button stands. */
async function rowAt(page: Page) {
  return page.evaluate(() => {
    // The page streams in: a parked copy of the row waits in a hidden element until it is swapped in.
    const row = [
      ...document.querySelectorAll<HTMLElement>("[data-place-actions]"),
    ].find((el) => el.getClientRects().length > 0);
    if (!row)
      throw new Error("no visible [data-place-actions] row on the page");
    const buttons = [
      ...row.querySelectorAll<HTMLElement>(":scope > :is(a, button)"),
    ].map((el) => {
      const rect = el.getBoundingClientRect();
      return {
        visible: el.innerText.trim(),
        width: rect.width,
        height: rect.height,
        top: Math.round(rect.top),
      };
    });
    return {
      display: getComputedStyle(row).display,
      width: row.getBoundingClientRect().width,
      buttons,
    };
  });
}

const SHORT = ["Print", "Check", "Edit"];

/** Asserts the row is three equal columns of short words. */
async function expectShortRow(page: Page, label: string) {
  const row = await rowAt(page);
  expect(row.display, `${label}: three columns`).toBe("grid");
  expect(
    row.buttons.map((b) => b.visible),
    label,
  ).toEqual(SHORT);
  const widths = row.buttons.map((b) => b.width);
  expect(
    Math.max(...widths) - Math.min(...widths),
    `${label}: equal`,
  ).toBeLessThan(0.6);
  expect(row.width, `${label}: narrower than 31rem`).toBeLessThan(496);
}

/** Asserts the row is one line of full words at content width. */
async function expectFullRow(page: Page, label: string, print: string) {
  const row = await rowAt(page);
  expect(row.display, `${label}: one flex line`).toBe("flex");
  expect(
    row.buttons.map((b) => b.visible),
    label,
  ).toEqual([print, "Start stock check", "Edit"]);
  expect(
    new Set(row.buttons.map((b) => b.top)).size,
    `${label}: one line`,
  ).toBe(1);
  expect(row.width, `${label}: 31rem or wider`).toBeGreaterThanOrEqual(496);
  for (const button of row.buttons) {
    expect(button.height, `${label}: 44 px`).toBeCloseTo(44, 0);
  }
}

test("the header's Add here is secondary and the tree's Add place the one primary", async ({
  app,
  page,
}) => {
  const made = await arrange(app);
  const pages: [string, Place][] = [
    ["a shelf", made.shelf],
    ["an organiser box", made.organiser],
  ];
  for (const size of [
    { width: 1440, height: 900 },
    { width: 1024, height: 768 },
  ]) {
    await page.setViewportSize(size);
    for (const [name, place] of pages) {
      const label = `${name} at ${size.width} px`;
      await visit(app, place);
      const add = headerButton(page);
      await expect(add, `${label}: Add here`).toBeVisible();
      await expect(add, `${label}: secondary`).not.toHaveClass(PRIMARY);

      // The one primary is the tree column's Add place.
      await expect(primaries(page), `${label}: one primary`).toHaveCount(1);
      await expect(primaries(page)).toHaveAccessibleName("Add place");

      // 44 px tall, in the page header beside the title, centred on its block.
      const rect = await box(add);
      expect(rect.height, `${label}: 44 px`).toBeCloseTo(44, 0);
      const title = page.getByRole("heading", { level: 1, name: place.name });
      const titleRect = await box(title);
      const block = await box(title.locator(".."));
      expect(rect.x, `${label}: right of the title`).toBeGreaterThan(
        titleRect.x + titleRect.width - 1,
      );
      const centre = rect.y + rect.height / 2;
      expect(centre, `${label}: level with the title`).toBeGreaterThanOrEqual(
        block.y,
      );
      expect(centre).toBeLessThanOrEqual(block.y + block.height);

      // No bar from 1024 px.
      await expect(
        page.locator("[data-bar]:visible"),
        `${label}: no bar`,
      ).toHaveCount(0);
    }
  }
});

test("two pages keep today's two primaries and the header's Add here is neither", async ({
  app,
  page,
}) => {
  const made = await arrange(app);
  // A bag whose card is empty and editable ("Take photo" leads) and a storage box with no bags ("Add bags").
  for (const place of [made.emptyBag, made.emptyStorage]) {
    await visit(app, place);
    await expect(headerButton(page), place.name).toBeVisible();
    await expect(headerButton(page), place.name).not.toHaveClass(PRIMARY);
    await expect(page.locator("[data-bar]:visible")).toHaveCount(0);
  }
});

test("the Add sheet is a centred dialog, and Place inside hands over as on a phone", async ({
  app,
  page,
}) => {
  const made = await arrange(app);
  await visit(app, made.shelf);
  const sheet = await addHere(page);
  await expect(sheet).toHaveAccessibleName(`Add to ${made.shelf.name}`);
  await expect(titleOf(sheet)).toBeFocused();
  const rect = await box(sheet);
  const viewport = page.viewportSize();
  if (!viewport) throw new Error("no viewport");
  expect(rect.width, "at most 440 px wide").toBeLessThanOrEqual(440);
  expect(
    Math.abs(rect.x + rect.width / 2 - viewport.width / 2),
    "centred across",
  ).toBeLessThanOrEqual(1);
  expect(
    Math.abs(rect.y + rect.height / 2 - viewport.height / 2),
    "centred down",
  ).toBeLessThanOrEqual(1);

  // Escape returns focus to the header's Add here.
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(headerButton(page)).toBeFocused();

  // Place inside: the Add sheet has gone, the next one has focus on its title; Cancel returns to the header's button.
  await addHere(page, "Place inside");
  const inside = sheetOf(page, `Add place inside ${made.shelf.name}`);
  await expect(inside).toBeVisible();
  await expect(page.locator("dialog[open]")).toHaveCount(1);
  await expect(titleOf(inside)).toBeFocused();
  await inside.getByRole("button", { name: "Cancel" }).click();
  await expect(inside).toBeHidden();
  await expect(headerButton(page)).toBeFocused();
});

test("the row reads in full words where it has room", async ({ app, page }) => {
  const made = await arrange(app);

  await visit(app, made.shelf);
  await expect(page.locator("[data-place-actions]:visible")).toBeVisible();
  await expectFullRow(page, "shelf at 1440 px", "Print place label");

  // The organiser box's row is in its 384 px right column: short words, three equal columns.
  await visit(app, made.organiser);
  await expect(page.locator("[data-place-actions]:visible")).toBeVisible();
  await expectShortRow(page, "organiser box at 1440 px");

  await visit(app, made.shelf);
  for (const [width, height, full] of [
    [1024, 768, false],
    [1280, 800, true],
    [1440, 900, true],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(page.locator("[data-place-actions]:visible")).toBeVisible();
    const label = `shelf at ${width} px`;
    if (full) await expectFullRow(page, label, "Print place label");
    else await expectShortRow(page, label);
  }

  // The names do not change with the words.
  await expect(
    page.getByRole("button", { name: "Print place label" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Start stock check" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Edit place", exact: true }),
  ).toBeVisible();
});

test("Edit keeps the header's Add here", async ({ app, page }) => {
  const made = await arrange(app);
  await visit(app, made.shelf);
  await page.getByRole("button", { name: "Edit place", exact: true }).click();
  const done = page.getByRole("button", { name: "Done editing" });
  await expect(done).toBeVisible();
  await expect(done).toBeFocused();
  await expect(headerButton(page)).toBeVisible();
  await expect(page.locator("[data-bar]:visible")).toHaveCount(0);
  await done.click();
  await expect(headerButton(page)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Edit place", exact: true }),
  ).toBeFocused();
});

test("an archived place keeps the header's Add here and Check, and both say why", async ({
  app,
  page,
}) => {
  const made = await arrange(app);
  const archived = await createPlace(app.api, {
    kind: "shelf",
    name: `Old shelf ${tag()}`,
    parentId: made.room.id,
  });
  await app.api.post(`/api/v1/locations/${archived.id}/archive`);
  await visit(app, archived);

  // Add here stays, secondary; its sheet is a centred dialog with the warning and no rows.
  await expect(headerButton(page)).toBeVisible();
  await expect(headerButton(page)).not.toHaveClass(PRIMARY);
  const sheet = await addHere(page);
  await expect(
    sheet.getByText(
      `${archived.name} is archived, so nothing can be added here. Unarchive it first.`,
    ),
  ).toBeVisible();
  await expect(sheet.getByRole("listitem")).toHaveCount(0);
  const rect = await box(sheet);
  const viewport = page.viewportSize();
  if (!viewport) throw new Error("no viewport");
  expect(
    Math.abs(rect.x + rect.width / 2 - viewport.width / 2),
    "centred across",
  ).toBeLessThanOrEqual(1);
  await sheet.getByRole("button", { name: "Close", exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(headerButton(page)).toBeFocused();

  // Check keeps its button and its name; the dialog says why.
  const url = page.url();
  const check = page.getByRole("button", {
    name: "Start stock check",
    exact: true,
  });
  await check.click();
  const dialog = sheetOf(page, "Stock check");
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByText(
      `${archived.name} is archived, so its stock cannot be checked. Unarchive it first.`,
    ),
  ).toBeVisible();
  await expect(dialog.getByRole("button")).toHaveText([
    "Close",
    "Show Unarchive",
  ]);
  expect(page.url()).toBe(url);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(check).toBeFocused();

  // Show Unarchive: Edit opens (the header's Add here stays) and focus is on Unarchive, in view.
  await check.click();
  await dialog.getByRole("button", { name: "Show Unarchive" }).click();
  await expect(dialog).toBeHidden();
  const unarchive = page.locator("button[data-unarchive]");
  await expect(unarchive).toBeFocused();
  expect(await inView(unarchive)).toBe(true);
  await expect(
    page.getByRole("button", { name: "Done editing" }),
  ).toBeVisible();
  await expect(headerButton(page)).toBeVisible();

  // Nothing started a check on the archived place.
  const listed = await app.api.get<{ items: { scopeLocationId: string }[] }>(
    "/api/v1/stock-checks?limit=200",
  );
  expect(listed.items.filter((c) => c.scopeLocationId === archived.id)).toEqual(
    [],
  );
});
