import type { Locator, Page } from "@playwright/test";
import { cell, createBox, createItem, tag } from "./support/data";
import { escapeSheet, withoutCamera } from "./support/put-away";
import { setDefaultMinimum } from "./support/settings";
import { expectGreenToast, takeConfirm, takeSheet } from "./support/take-out";
import { expect, test } from "./support/test";

/**
 * Flow 84: the default minimum (design-spec amendment 47, recipe 7.39, screens
 * M35). One number in Settings, Reorder settings; a part with no minimum of its
 * own is low at or below it. On a phone (390 x 844, dark):
 *
 * - with the setting unset every screen is as before;
 * - typing: the preview changes as the number is typed and sends nothing; a
 *   number that is not valid shows its error and Save does not send;
 * - saving: the note, its link, and Inventory's Low count equal to the
 *   preview's number, after a client navigation and after a reload;
 * - a part low by the default on every screen that shows it (Inventory, the
 *   item page with its chip and its Reorder card, the Reorder page, the
 *   scanner's Look up, Take out and Put away, a box's page), beside a part with
 *   its own minimum that reads as before;
 * - "Set its own minimum" opens the edit form; 0 there ends it everywhere;
 * - at 390 and 320 px the chip fits the way the decision says;
 * - emptying the setting and saving puts everything back.
 *
 * Everything is arranged here with a tag of its own. The suite shares one
 * database, so no count of the whole database is pinned: the preview's number is
 * compared with Inventory's Low count read in the same state. The setting is
 * cleared first and in a `finally`, so no later spec ever runs with a default.
 */

test.use({ colorScheme: "dark" });

const ERROR =
  "Enter a whole number from 1 to 1,000,000,000, or leave the field empty.";
const HELP_NONE =
  "At or below this it shows as low and joins the reorder list.";

const tabGroup = (page: Page) =>
  page.getByRole("group", { name: "Filter inventory" });

/** The number on Inventory's Low tab ("Low 7"). */
async function lowTab(page: Page): Promise<number> {
  const tab = tabGroup(page).getByRole("link", { name: /^Low \d+$/ });
  await expect(tab).toBeVisible();
  const match = /(\d+)/.exec(await tab.innerText());
  if (!match?.[1]) throw new Error("no Low count");
  return Number(match[1]);
}

/** Waits until Inventory's Low tab says `count`. */
async function lowTabIs(page: Page, count: number): Promise<void> {
  await expect(
    tabGroup(page).getByRole("link", { name: `Low ${count}`, exact: true }),
  ).toBeVisible();
}

const results = (page: Page, text: string) =>
  page.getByText(text, { exact: true }).filter({ visible: true });

/**
 * The preview line of the Reorder settings card: the visible one. The same
 * sentence is also in the visually hidden live region (`[data-preview-announcement]`).
 */
const preview = (page: Page, text: RegExp) =>
  page.getByText(text).and(page.locator(":not([data-preview-announcement])"));

async function box(locator: Locator) {
  const rect = await locator.boundingBox();
  if (!rect) throw new Error("no box");
  return rect;
}

type Rect = { x: number; y: number; width: number; height: number };
const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

/** Every control of the Quantity block (the card around the big number) is at least 44 x 44 px. */
async function quantityControlsAre44(page: Page, where: string) {
  const card = page
    .locator("section")
    .filter({ has: page.locator(".type-qty-xl") })
    .last();
  const controls = card.locator("button, input, a");
  const count = await controls.count();
  expect(count, `${where}: controls in the Quantity block`).toBeGreaterThan(5);
  for (let i = 0; i < count; i += 1) {
    const control = controls.nth(i);
    if (!(await control.isVisible())) continue;
    const rect = await box(control);
    const name = await control.evaluate(
      (el) => el.getAttribute("aria-label") ?? el.textContent ?? el.tagName,
    );
    expect(rect.width, `${where}: width of ${name}`).toBeGreaterThanOrEqual(
      43.5,
    );
    expect(rect.height, `${where}: height of ${name}`).toBeGreaterThanOrEqual(
      43.5,
    );
  }
}

test("a default minimum: set in Settings, said in words on every screen, and put away again", async ({
  app,
  page,
}) => {
  test.setTimeout(360_000);
  await withoutCamera(page);
  await app.signIn("/inventory");
  await setDefaultMinimum(page, null);
  try {
    // --- the data: a part low by the default, one with a minimum of its own, and the rest ---
    const id = tag();
    const made = await createBox(app.api, {
      name: `Default box ${id}`,
      rows: 2,
      cols: 4,
    });
    const at = (name: string) => cell(made, name).id;
    const glue = await createItem(app.api, {
      name: `Glue ${id}`,
      placement: { locationId: at("A1"), quantity: 2 },
    });
    const spacer = await createItem(app.api, {
      name: `Spacer ${id}`,
      placement: { locationId: at("A2"), quantity: 4 },
      supplier: {
        url: `https://bindex.example.com/p/${id}`,
        supplier: "Example shop",
        productCode: `SP${id}`,
        packQty: 10,
      },
    });
    const rod = await createItem(app.api, {
      name: `Rod ${id}`,
      placement: { locationId: at("B1"), quantity: 10 },
    });
    await createItem(app.api, {
      name: `Washer ${id}`,
      minQty: 5,
      placement: { locationId: at("B2"), quantity: 8 },
    });
    await createItem(app.api, {
      name: `Tape ${id}`,
      minQty: 0,
      placement: { locationId: at("C1"), quantity: 3 },
    });
    await createItem(app.api, {
      name: `Bolt ${id}`,
      placement: { locationId: at("C2"), quantity: 12 },
    });
    await createItem(app.api, {
      name: `Rivet ${id}`,
      placement: { locationId: at("D1"), quantity: 0 },
    });
    await createItem(app.api, {
      kind: "tool",
      name: `Driver ${id}`,
      placement: { locationId: at("D2"), quantity: 1 },
    });
    const names = {
      glue: `Glue ${id}`,
      spacer: `Spacer ${id}`,
      rod: `Rod ${id}`,
    };

    // --- 1. unset: every screen is as before ---
    await app.visit(`/inventory?filter=low&q=${id}`);
    await expect(results(page, "0 results")).toBeVisible();
    await expect(page.getByRole("link", { name: /Spacer/ })).toHaveCount(0);

    await app.visit(`/i/${spacer.code}`);
    await expect(page.getByRole("spinbutton", { name: "Count" })).toHaveValue(
      "4",
    );
    await expect(page.getByText(/^Low · /)).toHaveCount(0);
    await expect(page.getByText(/default minimum/)).toHaveCount(0);

    await app.visit("/reorder");
    await expect(
      page.getByRole("link", { name: names.spacer, exact: true }),
    ).toHaveCount(0);

    await app.visit(`/i/${spacer.code}/edit`);
    await expect(page.getByText(HELP_NONE, { exact: true })).toBeVisible();

    // Inventory's Low count before the setting, then (by client navigations) More and Reorder settings.
    await app.visit("/inventory");
    const lowBefore = await lowTab(page);
    await page.getByRole("link", { name: "More", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "More", level: 1 }),
    ).toBeVisible();
    const settingsRows = page
      .getByRole("list", { name: "Settings sections" })
      .getByRole("link");
    await expect(settingsRows).toHaveCount(5);
    expect(
      (await settingsRows.allInnerTexts()).map((text) => text.trim()),
    ).toEqual([
      "Printer",
      "Label settings",
      "Reorder settings",
      "API & MCP",
      "Account",
    ]);
    await settingsRows.filter({ hasText: "Reorder settings" }).click();
    await expect(page).toHaveURL(/\/settings\/reorder$/);
    await app.hydrated();
    await expect(
      page.getByRole("heading", { name: "Reorder settings", level: 1 }),
    ).toBeVisible();

    const field = page.getByLabel("Parts are low at or below");
    const save = page.getByRole("button", { name: "Save", exact: true });
    await expect(field).toHaveValue("");
    const atRest = preview(page, /^(\d+) items? low now\.$/);
    await expect(atRest).toBeVisible();
    expect(Number(/^(\d+)/.exec(await atRest.innerText())?.[1])).toBe(
      lowBefore,
    );
    await expect(save).toHaveAttribute("aria-disabled", "true");
    // The one polite live region is in the page from the start, and says the same sentence as the preview.
    const live = page.locator("[data-preview-announcement]");
    await expect(live).toHaveAttribute("aria-live", "polite");
    await expect(live).toHaveText(/^(\d+) items? low now\.$/);
    const liveRegion = await live.elementHandle();

    // --- 2. typing: the error, then the preview, and nothing is sent ---
    // Anything that could write (a server action is a POST) is noted from here on.
    const sent: string[] = [];
    page.on("request", (request) => {
      if (request.method() !== "GET") {
        sent.push(`${request.method()} ${request.url()}`);
      }
    });
    await field.fill("0");
    await expect(page.getByText(ERROR, { exact: true })).toBeVisible();
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByText(/low now|would be low/)).toHaveCount(0);
    // The live region stays mounted while the entry is not valid (empty, as the preview is), so the count
    // that comes back with the next valid entry is a change of its text, which a screen reader announces.
    await expect(live).toHaveCount(1);
    await expect(live).toHaveText("");
    await expect(save).toHaveAttribute("aria-disabled", "true");
    // A held Save is not clickable for Playwright; the press is forced, and sends nothing.
    await save.click({ force: true });
    await field.fill("10");
    const typed = preview(
      page,
      /^With 10, (\d+) items? would be low, against (\d+) now\.$/,
    );
    await expect(typed).toBeVisible();
    await expect(live).toHaveText(await typed.innerText());
    expect(
      await liveRegion?.evaluate((el) => el.isConnected),
      "the live region was never taken out of the page",
    ).toBe(true);
    const typedNumbers = /(\d+) items? would be low, against (\d+) now/.exec(
      await typed.innerText(),
    );
    const wouldBe = Number(typedNumbers?.[1]);
    expect(Number(typedNumbers?.[2])).toBe(lowBefore);
    // Glue, Spacer and Rod are low with a default of 10 and not without it.
    expect(wouldBe).toBeGreaterThanOrEqual(lowBefore + 3);
    await expect(page.getByText(ERROR, { exact: true })).toHaveCount(0);
    await expect(save).not.toHaveAttribute("aria-disabled", "true");
    expect(sent, "typing and a held Save send nothing").toEqual([]);

    // --- 3. saving: Saving..., the note and its link, the sentence at rest ---
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const onReorderPage = (url: URL) => url.pathname === "/settings/reorder";
    await page.route(onReorderPage, async (route) => {
      if (route.request().method() === "POST") await gate;
      await route.continue();
    });
    await save.click();
    await expect(page.getByRole("button", { name: "Saving…" })).toBeVisible();
    release();
    const note = page.getByRole("status").filter({
      hasText:
        /^Saved\. Parts with no minimum of their own are low at or below 10\./,
    });
    await expect(note).toBeVisible();
    await page.unroute(onReorderPage);
    expect(sent, "exactly one write: the Save").toHaveLength(1);
    const link = note.getByRole("link", { name: "Show what is low" });
    await expect(link).toHaveAttribute("href", "/inventory?filter=low");
    const nowSet = preview(
      page,
      /^(\d+) items? low now, (\d+) by the default\.$/,
    );
    await expect(nowSet).toBeVisible();
    const nowNumbers = /^(\d+) items? low now, (\d+) by the default\./.exec(
      await nowSet.innerText(),
    );
    const lowNow = Number(nowNumbers?.[1]);
    expect(lowNow).toBe(wouldBe);
    expect(Number(nowNumbers?.[2])).toBeGreaterThanOrEqual(3);
    await expect(save).toHaveAttribute("aria-disabled", "true");

    // --- 3b. the field stays editable while a save runs: an answer beside another number goes at once ---
    await field.fill("12");
    let releaseSecond: () => void = () => {};
    const secondGate = new Promise<void>((resolve) => {
      releaseSecond = resolve;
    });
    await page.route(onReorderPage, async (route) => {
      if (route.request().method() === "POST") await secondGate;
      await route.continue();
    });
    await save.click();
    await expect(page.getByRole("button", { name: "Saving…" })).toBeVisible();
    await field.fill("13");
    releaseSecond();
    await expect(
      page.getByRole("button", { name: "Save", exact: true }),
    ).toBeVisible();
    await page.unroute(onReorderPage);
    // The 12 was saved, but the field shows 13: no "Saved ... 12." beside it, and the preview speaks of 13.
    await expect(
      page.getByRole("status").filter({ hasText: /Saved\./ }),
    ).toHaveCount(0);
    await expect(field).toHaveValue("13");
    await expect(
      preview(
        page,
        /^With 13, (\d+) items? would be low, against (\d+) now\.$/,
      ),
    ).toBeVisible();
    await expect(save).not.toHaveAttribute("aria-disabled", "true");
    await page.reload();
    await app.hydrated();
    await expect(field).toHaveValue("12");
    // And a save whose number is still in the field keeps its note: back to 10.
    await field.fill("10");
    await save.click();
    await expect(note).toBeVisible();
    await expect(field).toHaveValue("10");

    // --- 4. Inventory agrees with the preview, after a client navigation and after a reload ---
    await link.click();
    await expect(page).toHaveURL(/\/inventory\?filter=low$/);
    await lowTabIs(page, lowNow);
    await page.reload();
    await app.hydrated();
    await lowTabIs(page, lowNow);

    // The search for this spec's parts.
    await page.getByRole("searchbox", { name: "Search inventory" }).fill(id);
    await expect(page).toHaveURL(new RegExp(`q=${id}&filter=low$`));
    await expect(results(page, "3 results")).toBeVisible();
    const rows = page.locator('a[href^="/i/"]').filter({ visible: true });
    for (const name of [names.glue, names.spacer, names.rod]) {
      const row = page
        .locator('a[href^="/i/"]')
        .filter({ hasText: name })
        .filter({ visible: true })
        .first();
      await expect(row).toBeVisible();
      await expect(row.getByText("Low · default 10")).toBeVisible();
      await expect(row.getByRole("img", { name: "Low stock" })).toBeVisible();
    }
    for (const gone of ["Washer", "Tape", "Bolt", "Driver"]) {
      await expect(
        page.locator('a[href^="/i/"]').filter({ hasText: `${gone} ${id}` }),
      ).toHaveCount(0);
    }
    expect(await rows.count()).toBe(3);
    await tabGroup(page)
      .getByRole("link", { name: /^Out \d+$/ })
      .click();
    await expect(results(page, "1 result")).toBeVisible();
    await expect(
      page
        .locator('a[href^="/i/"]')
        .filter({ hasText: `Rivet ${id}` })
        .filter({ visible: true }),
    ).toHaveCount(1);

    // --- 5. a box's page: the list and the compartment card say "default" ---
    await app.visit(`/places/${made.box.code}?cell=A2`);
    await expect(
      page
        .getByRole("listitem")
        .filter({ hasText: names.spacer })
        .getByText("Low · default 10")
        .first(),
    ).toBeVisible();

    // --- 6. the scanner: Look up, Take out with its toast (and Undo), Put away ---
    await app.visit("/scan?mode=look");
    await page
      .getByLabel(/^(Or t|T)ype the code$/)
      .fill(spacer.code.toLowerCase());
    await page.getByRole("button", { name: "Find", exact: true }).click();
    const found = page.getByRole("dialog", { name: "Found it" });
    await expect(found).toContainText(names.spacer);
    await expect(found.getByText("Low · default 10")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(found).toHaveCount(0);

    await app.visit("/scan?mode=take-out");
    await page.getByLabel(/^(Or t|T)ype the code$/).fill(spacer.code);
    await page.getByRole("button", { name: "Find", exact: true }).click();
    // A typed code opens the sheet; the green pop-up that says what was removed comes with its button.
    const take = takeSheet(page);
    await expect(take).toContainText(names.spacer);
    await expect(take.getByText("Low · default 10")).toBeVisible();
    await takeConfirm(take).click();
    await expectGreenToast(
      page,
      `Removed 1 ${names.spacer}. 3 left. Low, default minimum 10.`,
      { undo: 44 },
    );
    await page.getByRole("button", { name: "Undo" }).click();
    await expectGreenToast(page, `Put back 1 ${names.spacer}. 4 left.`, {
      undo: false,
    });

    await app.visit("/scan?mode=put-away");
    await page.getByLabel(/^(Or t|T)ype the code$/).fill(spacer.code);
    await page.getByRole("button", { name: "Find", exact: true }).click();
    const put = page.getByRole("dialog", { name: "Put away" });
    await expect(put).toBeVisible();
    await expect(put.getByText("Low · default 10")).toBeVisible();
    await escapeSheet(page);

    // --- 7. the item page, the Reorder page and the copied list ---
    await app.visit(`/i/${spacer.code}`);
    await expect(page.getByText("Low · default 10").first()).toBeVisible();
    await app.visit("/reorder");
    const line = page
      .getByRole("list", { name: "Items to buy" })
      .getByRole("listitem")
      .filter({
        has: page.getByRole("link", { name: names.spacer, exact: true }),
      });
    await expect(line).toContainText("4 pcs left, default minimum 10");
    await expect(line).toContainText("Low · default 10");
    await expect(line).toContainText("Buy 1 pack of 10 (10 pcs)");
    await expect(
      page.getByRole("link", { name: names.glue, exact: true }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("list", { name: "Items to buy" })
        .getByRole("listitem")
        .filter({
          has: page.getByRole("link", { name: names.rod, exact: true }),
        }),
    ).toContainText("10 pcs left, default minimum 10");

    // --- 8. Glue: the chip, the Reorder card under the Quantity block, then its own minimum ---
    await app.visit(`/i/${glue.code}`);
    const count = page.getByRole("spinbutton", { name: "Count" });
    await expect(count).toHaveValue("2");
    await expect(page.getByText("Low · default 10").first()).toBeVisible();
    const sentence = page.getByText("Low at or below 10, the default minimum.");
    await expect(sentence).toBeVisible();
    const reorderCard = page
      .locator("section")
      .filter({ has: sentence })
      .last();
    await expect(reorderCard).toHaveText(
      /^reorder\s*Low at or below 10, the default minimum\./i,
    );
    expect((await box(reorderCard)).y).toBeGreaterThan(
      (await box(count)).y + (await box(count)).height,
    );
    const own = page.getByRole("link", { name: "Set its own minimum" });
    expect((await box(own)).height).toBeGreaterThanOrEqual(43.5);
    await own.click();
    await expect(page).toHaveURL(new RegExp(`/i/${glue.code}/edit$`));
    await app.hydrated();
    const minimum = page.getByLabel("Minimum");
    await expect(minimum).toHaveValue("");
    await expect(
      page.getByText(/Empty: the default, 10\. 0: never low\.$/),
    ).toBeVisible();
    await minimum.fill("0");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/i/${glue.code}$`));
    await expect(page.getByRole("spinbutton", { name: "Count" })).toHaveValue(
      "2",
    );
    await expect(page.getByText(/^Low · /)).toHaveCount(0);
    await expect(page.getByText(/default minimum/)).toHaveCount(0);
    await app.visit("/reorder");
    await expect(
      page.getByRole("link", { name: names.spacer, exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: names.glue, exact: true }),
    ).toHaveCount(0);
    await app.visit(`/inventory?filter=low&q=${id}`);
    await expect(results(page, "2 results")).toBeVisible();

    // --- 9. the chip at 390 px sits on the quantity's line, and at 320 px it is whole ---
    await app.visit(`/i/${rod.code}`);
    await expect(page.getByRole("spinbutton", { name: "Count" })).toHaveValue(
      "10",
    );
    const chip = page.getByText("Low · default 10").first();
    await expect(chip).toBeVisible();
    const quantity = page.locator(".type-qty-xl").first();
    {
      const c = await box(chip);
      const q = await box(quantity);
      expect(
        c.y,
        "390 px: the chip starts on the quantity's line",
      ).toBeGreaterThanOrEqual(q.y - 4);
      expect(c.y + c.height, "390 px: and ends on it").toBeLessThanOrEqual(
        q.y + q.height + 4,
      );
      expect(overlaps(c, q)).toBe(false);
    }
    await quantityControlsAre44(page, "390 px");

    await page.setViewportSize({ width: 320, height: 568 });
    await app.visit(`/inventory?filter=low&q=${id}`);
    {
      const row = page
        .locator('a[href^="/i/"]')
        .filter({ hasText: names.spacer })
        .filter({ visible: true })
        .first();
      await expect(row).toBeVisible();
      const rowChip = row.getByText("Low · default 10");
      await expect(rowChip).toBeVisible();
      const c = await box(rowChip);
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(
        c.x + c.width,
        "320 px: the row's chip is inside the screen",
      ).toBeLessThanOrEqual(320);
      expect(
        await rowChip.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        "320 px: the row's chip is not cut",
      ).toBe(true);
      const name = await box(row.getByText(names.spacer, { exact: true }));
      expect(
        overlaps(c, name),
        "320 px: the name and the chip do not overlap",
      ).toBe(false);
    }
    await app.visit(`/i/${rod.code}`);
    await expect(page.getByRole("spinbutton", { name: "Count" })).toHaveValue(
      "10",
    );
    {
      // Two digits and "LOW · DEFAULT 10" do not fit on one line at 320 px: the chip takes its own line
      // under the quantity. It is whole, inside the screen, over nothing, and no control is lost.
      const c = await box(chip);
      const q = await box(quantity);
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(
        c.x + c.width,
        "320 px: the chip is inside the screen",
      ).toBeLessThanOrEqual(320);
      expect(
        await chip.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        "320 px: the chip is not cut",
      ).toBe(true);
      expect(overlaps(c, q), "320 px: the chip is over nothing").toBe(false);
    }
    await quantityControlsAre44(page, "320 px");
    await app.visit("/settings/reorder");
    await expect(page.getByLabel("Parts are low at or below")).toHaveValue(
      "10",
    );
    expect(
      Math.round(
        (await box(page.getByRole("button", { name: "Save", exact: true })))
          .height,
      ),
    ).toBe(44);
    await page.setViewportSize({ width: 390, height: 844 });

    // --- 10. emptying the setting and saving puts everything back ---
    await app.visit("/settings/reorder");
    const clear = page.getByLabel("Parts are low at or below");
    await expect(clear).toHaveValue("10");
    await clear.fill("");
    const without = preview(
      page,
      /^With no default, (\d+) items? would be low, against (\d+) now\.$/,
    );
    await expect(without).toBeVisible();
    const withoutNumbers = /(\d+) items? would be low, against (\d+) now/.exec(
      await without.innerText(),
    );
    const lowWithout = Number(withoutNumbers?.[1]);
    // Glue was given its own minimum of 0 since, so one fewer is low now than at the save.
    expect(Number(withoutNumbers?.[2])).toBe(lowNow - 1);
    expect(lowWithout).toBeLessThan(lowNow - 1);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(
      page.getByRole("status").filter({
        hasText:
          "Saved. No default minimum: a part with no minimum of its own is never low.",
      }),
    ).toBeVisible();
    const savedEmpty = page.getByRole("status").filter({
      hasText:
        "Saved. No default minimum: a part with no minimum of its own is never low.",
    });
    await expect(
      preview(page, new RegExp(`^${lowWithout} items? low now\\.$`)),
    ).toBeVisible();
    // The note states what is stored: it goes as soon as the field is changed.
    await clear.fill("11");
    await expect(savedEmpty).toHaveCount(0);
    await clear.fill("");
    await app.visit("/inventory");
    await lowTabIs(page, lowWithout);
    await app.visit(`/inventory?filter=low&q=${id}`);
    await expect(results(page, "0 results")).toBeVisible();
    await app.visit(`/i/${rod.code}`);
    await expect(page.getByRole("spinbutton", { name: "Count" })).toHaveValue(
      "10",
    );
    await expect(page.getByText(/^Low · /)).toHaveCount(0);
    await app.visit("/reorder");
    await expect(
      page.getByRole("link", { name: names.spacer, exact: true }),
    ).toHaveCount(0);
  } finally {
    await setDefaultMinimum(page, null);
  }
});
