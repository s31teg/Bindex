import type { Locator, Page } from "@playwright/test";
import { createPlace, tag } from "./support/data";
import type { App } from "./support/test";
import { expect, test } from "./support/test";
import { toast } from "./support/ui";

/**
 * Flow 77 on a phone (390 x 844): the toast never covers the height field of
 * Arrange bins (design-spec amendment 36 (l)). The toast sits at the bottom of
 * the screen for ten seconds (an Undo keeps it there); the field sits under the
 * strip, so on a phone it is down where the toast is. The page scrolls the field
 * above the toast whenever the field appears or a toast appears while it is
 * shown, not only after a change of height. Four ways in: a toast carried over
 * from the drawer page, a move, an Undo, and an add followed by a new choice.
 *
 * Each test makes its own room and drawer (the specs share one database).
 */

type Made = { id: string; drawer: { id: string; code: string; name: string } };

async function makeDrawer(app: App): Promise<Made> {
  await app.signIn("/places");
  const id = tag();
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: `Drawer ${id}`,
    parentId: room.id,
  });
  return { id, drawer: drawer as Made["drawer"] };
}

const map = (page: Page) =>
  page.getByRole("group", { name: /bins, choosing, back at the top$/ });
const cell = (page: Page, name: string) =>
  map(page).getByRole("button", { name: new RegExp(`^${name}, `) });
const heightField = (page: Page) =>
  page.getByRole("combobox", { name: /^Height of / });

/** The field and the toast do not share a pixel (the field may be anywhere else, in view or not). */
async function clearOfToast(field: Locator, popup: Locator) {
  await expect(popup).toBeVisible();
  await expect(field).toBeVisible();
  await expect
    .poll(
      async () => {
        const [f, t] = await Promise.all([
          field.boundingBox(),
          popup.boundingBox(),
        ]);
        if (!f || !t) return "no box";
        const overlap =
          f.y < t.y + t.height && f.y + f.height > t.y && f.x < t.x + t.width;
        return overlap
          ? `the field (${f.y}-${f.y + f.height}) is under the toast (${t.y}-${t.y + t.height})`
          : "clear";
      },
      { timeout: 4000 },
    )
    .toBe("clear");
  // And it is the field in view, not scrolled out of sight.
  await expect(field).toBeInViewport();
}

test("a toast carried over from the drawer page does not cover the field", async ({
  app,
  page,
}) => {
  const made = await makeDrawer(app);
  await app.visit(`/places/${made.drawer.code}`);
  await page.getByRole("button", { name: "Add a grid" }).click();
  const sheet = page.getByRole("dialog", { name: /^Add a grid to / });
  await sheet.getByLabel("Units across").fill("9");
  await sheet.getByLabel("Units front to back").fill("6");
  await sheet.getByRole("button", { name: "Add grid" }).click();
  const carried = toast(page, `Added a 9 × 6 grid to ${made.drawer.name}.`);
  await expect(carried).toBeVisible();
  await page.getByRole("link", { name: "Add bins" }).click();
  await expect(map(page)).toBeVisible();
  await app.hydrated();
  // The toast is still up on the new page; a free unit near the top chosen.
  await expect(carried).toBeVisible();
  await cell(page, "A1").click();
  await clearOfToast(heightField(page), carried);
});

test("a move does not leave the field under its toast", async ({
  app,
  page,
}) => {
  const made = await makeDrawer(app);
  await app.api.post(`/api/v1/locations/${made.drawer.id}/grid`, {
    across: 9,
    deep: 6,
  });
  await app.api.post(`/api/v1/locations/${made.drawer.id}/bins`, {
    changes: [
      { op: "add", rect: { col: 0, row: 0, across: 1, deep: 1 } },
      { op: "add", rect: { col: 1, row: 0, across: 1, deep: 1 } },
    ],
  });
  await app.visit(`/places/${made.drawer.code}/bins`);
  await expect(map(page)).toBeVisible();
  await app.hydrated();
  await cell(page, "Bin 1").click();
  await page.getByRole("button", { name: "Move", exact: true }).click();
  await cell(page, "D3").click();
  await page.getByRole("button", { name: "Move here" }).click();
  const moved = toast(page, "Moved Bin 1 to D3.");
  await expect(moved).toBeVisible();
  // A new choice while the toast is up: the field appears.
  await cell(page, "Bin 2").click();
  await clearOfToast(heightField(page), moved);
});

test("an Undo does not leave the field under its toast", async ({
  app,
  page,
}) => {
  const made = await makeDrawer(app);
  await app.api.post(`/api/v1/locations/${made.drawer.id}/grid`, {
    across: 9,
    deep: 6,
  });
  await app.visit(`/places/${made.drawer.code}/bins`);
  await expect(map(page)).toBeVisible();
  await app.hydrated();
  await cell(page, "A1").click();
  await page.getByRole("button", { name: "Add bin A1" }).click();
  await expect(toast(page, /^Added Bin 1 at A1/)).toBeVisible();
  await page.getByRole("button", { name: "Undo: added Bin 1" }).click();
  const undone = toast(page, "Undone.");
  await expect(undone).toBeVisible();
  await cell(page, "B1").click();
  await clearOfToast(heightField(page), undone);
});

test("an add followed by a new choice does not leave the field under the toast", async ({
  app,
  page,
}) => {
  const made = await makeDrawer(app);
  await app.api.post(`/api/v1/locations/${made.drawer.id}/grid`, {
    across: 9,
    deep: 6,
  });
  await app.visit(`/places/${made.drawer.code}/bins`);
  await expect(map(page)).toBeVisible();
  await app.hydrated();
  await cell(page, "A1").click();
  await page.getByRole("button", { name: "Add bin A1" }).click();
  const added = toast(page, /^Added Bin 1 at A1/);
  await expect(added).toBeVisible();
  // The field is gone after the add; a new choice brings it back while the toast is still up.
  await cell(page, "C1").click();
  await clearOfToast(heightField(page), added);
  // And a toast that comes up while the field is shown: Undo from the line.
  await page.getByRole("button", { name: "Undo: added Bin 1" }).click();
  const undone = toast(page, "Undone.");
  await expect(undone).toBeVisible();
  await cell(page, "C1").click();
  await clearOfToast(heightField(page), undone);
});
