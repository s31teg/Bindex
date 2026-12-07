import type { Locator, Page } from "@playwright/test";
import { cell, createItem, type ItemMade } from "./data";
import { OK_FILL, ON_OK_FILL, type PutWorld } from "./put-away";
import { type App, expect } from "./test";

/**
 * Shared by the Take out flows (63 and the specs that took one without a sheet):
 * the sheet that asks how many, its status line and its one button, the green
 * pop-up that says what was taken, and a person's press on a button that says it
 * cannot act. Nothing here prints.
 */

/** The Take out sheet. `exact`: the mode's own button is also called "Take out". */
export const takeSheet = (page: Page): Locator =>
  page.getByRole("dialog", { name: "Take out", exact: true });

/** The sheet's one status line: a reason, an alert or a reader's notice. */
export const takeStatus = (sheet: Locator): Locator =>
  sheet.locator('[data-take="status"]');

/** The sheet's one primary button: "Take out 3". */
export const takeConfirm = (sheet: Locator): Locator =>
  sheet.locator('[data-take="confirm"]');

/** The chips "Where it comes from", drawn when two or more places hold some. */
export const takeChips = (sheet: Locator): Locator =>
  sheet.locator('[data-take="chips"]');

/** The scan screen in Take out, ready for a typed code. */
export async function openTakeOut(app: App): Promise<void> {
  await app.visit("/scan?mode=take-out");
  await expect(
    app.page.getByRole("button", { name: "Take out", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
}

/** Any Take out sheet, open or being closed: a dialog the app still has. */
const takeSheetsStillThere = (page: Page): Locator =>
  page
    .locator("dialog")
    .filter({ has: page.locator("h2", { hasText: /^Take out$/ }) });

/**
 * Presses Escape and waits until the app has closed the sheet. A dialog that Escape closes is hidden at once, but
 * the app hears of it a moment later, and a code typed in that moment is held back by the sheet that still counts as
 * open.
 */
export async function escapeTake(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await expect(takeSheetsStillThere(page)).toHaveCount(0);
}

/**
 * A person's press at a button's box. Playwright's `click()` waits for an `aria-disabled` button to be enabled, which
 * a button that says why it cannot act never is; a press with the mouse at its box is what a person does, and it
 * also leaves the field that had focus first.
 */
export async function pressAt(locator: Locator): Promise<void> {
  const box = await locator.boundingBox();
  if (!box) throw new Error("the button has no box to press");
  await locator
    .page()
    .mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

/** The pop-up's polite live region (the page's search field has an `output` of its own). */
export const popupRegion = (page: Page): Locator =>
  page.locator("[data-toast-box] output");

/**
 * The green pop-up (amendment 54): the polite live region holds a bar with the green fill, the Check icon and the
 * words, and Undo inside it, 44 px high, when `undo` is 44; `undo: false` is a bar without a button.
 */
export async function expectGreenToast(
  page: Page,
  text: string | RegExp,
  options: { undo: 44 | false },
): Promise<void> {
  const region = popupRegion(page);
  await expect(region).toContainText(text);
  const bar = region.locator("> div");
  await expect(bar).toHaveCount(1);
  await expect(bar).toHaveCSS("background-color", OK_FILL);
  await expect(bar).toHaveCSS("color", ON_OK_FILL);
  await expect(
    bar.locator("svg.lucide-check"),
    "the Check icon says it as well as the colour",
  ).toHaveCount(1);
  const buttons = bar.getByRole("button");
  if (options.undo === false) {
    await expect(buttons).toHaveCount(0);
    return;
  }
  const undo = bar.getByRole("button", { name: "Undo" });
  await expect(buttons).toHaveCount(1);
  await expect(undo).toHaveCount(1);
  // One measurement of both boxes in the same frame: a pop-up that is still sliding in moves them together.
  const facts = await bar.evaluate((el) => {
    const outer = el.getBoundingClientRect();
    const inner = el.querySelector("button")?.getBoundingClientRect();
    return {
      barTop: outer.top,
      barBottom: outer.bottom,
      undoTop: inner?.top ?? 0,
      undoBottom: inner?.bottom ?? 0,
      undoLeft: inner?.left ?? 0,
      undoRight: inner?.right ?? 0,
      width: window.innerWidth,
      height: window.innerHeight,
    };
  });
  expect(facts.undoBottom - facts.undoTop, "the Undo's height").toBeCloseTo(
    options.undo,
    0,
  );
  expect(facts.undoTop, "the Undo is inside the bar").toBeGreaterThanOrEqual(
    facts.barTop - 0.5,
  );
  expect(facts.undoBottom).toBeLessThanOrEqual(facts.barBottom + 0.5);
  expect(facts.undoLeft, "the Undo is on the screen").toBeGreaterThanOrEqual(0);
  expect(facts.undoRight).toBeLessThanOrEqual(facts.width + 0.5);
  expect(facts.undoBottom).toBeLessThanOrEqual(facts.height + 0.5);
  await expect(undo).toHaveCSS("border-top-color", ON_OK_FILL);
}

/** The server actions the page posts, counted as they go out. */
export function countActions(page: Page): {
  at: number;
  body: string;
}[] {
  const posts: { at: number; body: string }[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.headers()["next-action"]) {
      posts.push({ at: Date.now(), body: request.postData() ?? "" });
    }
  });
  return posts;
}

/** The posts of a press of Take out (they carry the key; the lookup and the redraw do not). */
export const presses = (posts: { body: string }[]) =>
  posts.filter((post) => /"key":"/.test(post.body));

/** The key a press sent. */
export const keyOf = (body: string): string | undefined =>
  /"key":"([^"]+)"/.exec(body)?.[1];

/** The ledger's consume movements of an item, oldest first, through the API. */
export async function consumed(
  app: App,
  item: { id: string },
): Promise<{ delta: number; locationPath: string }[]> {
  const { items } = await app.api.get<{
    items: { delta: number; reason: string; locationPath: string }[];
  }>(`/api/v1/items/${item.id}/movements?limit=50`);
  return items.filter((m) => m.reason === "consume").reverse();
}

/** The quantity of an item at one place, through the API. */
export async function quantityAt(
  app: App,
  item: { id: string },
  locationId: string,
): Promise<number> {
  const detail = await app.api.get<{
    stock: { locationId: string; quantity: number }[];
  }>(`/api/v1/items/${item.id}`);
  return (
    detail.stock.find((row) => row.locationId === locationId)?.quantity ?? 0
  );
}

/** The total quantity of an item, through the API. */
export async function totalOf(app: App, item: { id: string }): Promise<number> {
  const detail = await app.api.get<{ stock: { quantity: number }[] }>(
    `/api/v1/items/${item.id}`,
  );
  return detail.stock.reduce((sum, row) => sum + row.quantity, 0);
}

/** A second part of the same world: a bolt with `quantity` in C1 of the box. */
export async function makeBolt(
  app: App,
  world: PutWorld,
  quantity = 10,
): Promise<{ item: ItemMade; name: string }> {
  const name = `Hex bolt ${world.id}`;
  const item = await createItem(app.api, {
    name,
    spec: "M4 x 12",
    tags: [world.id],
    placement: { locationId: cell(world.box, "C1").id, quantity },
  });
  return { item, name: `${name} M4×12` };
}
