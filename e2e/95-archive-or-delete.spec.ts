import type { Page } from "@playwright/test";
import { cell, createBox, createItem, createPlace, tag } from "./support/data";
import { expect, test } from "./support/test";
import { toast } from "./support/ui";

/**
 * Flow 95: the "Archive or delete" card of a place always offers both buttons,
 * and a button that cannot do its job says why in a warning (design-spec
 * amendment 43). A warning changes nothing by itself, and closing it returns
 * focus to the button that opened it. The rules for what may be archived or
 * deleted are the service's and have not changed: only the card did.
 *
 * Every place here has a tag of its own in its name, and each test makes what
 * it needs, so the flow does not lean on any other spec's data.
 */

const PARAGRAPH =
  "Archive hides it from the list and keeps its history. Delete removes it and every place inside it, and cannot be undone.";

/** Opens the edit panel: a box's button is named "Edit box", every other place's "Edit place". */
async function openEdit(page: Page, noun: "box" | "place"): Promise<void> {
  await page.getByRole("button", { name: `Edit ${noun}` }).click();
  await expect(
    page.getByRole("heading", { name: "Archive or delete" }),
  ).toBeVisible();
}

test("a box whose compartment holds stock: Delete and Archive say why, and closing them changes nothing", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/places");
  const box = await createBox(app.api, {
    name: `Del box ${id}`,
    rows: 1,
    cols: 2,
  });
  await createItem(app.api, {
    name: `Del magnet ${id}`,
    tags: [id],
    placement: { locationId: cell(box, "A1").id, quantity: 5 },
  });

  await app.visit(`/places/${box.box.code}`);
  await openEdit(page, "box");
  // The card says what the buttons do, and gives no reasons.
  await expect(page.getByText(PARAGRAPH)).toBeVisible();
  // (A closed dialog's words are in the page, so only what is shown counts.)
  await expect(
    page.getByText(/holds stock|stock history/).filter({ visible: true }),
  ).toHaveCount(0);
  const archive = page.getByRole("button", { name: "Archive", exact: true });
  const del = page.getByRole("button", { name: "Delete", exact: true });
  await expect(archive).toBeVisible();
  await expect(del).toBeVisible();

  // Delete: the reason as a sentence of its own, then the advice. No Archive instead.
  await del.click();
  const deleteWarning = page.getByRole("dialog", {
    name: `Del box ${id} cannot be deleted`,
  });
  await expect(deleteWarning).toBeVisible();
  await expect(
    deleteWarning.getByText(
      `1 place in it holds stock and has stock history (Del box ${id} / A1). Move the stock out first, then archive it.`,
    ),
  ).toBeVisible();
  await expect(
    deleteWarning.getByRole("button", { name: "Archive instead" }),
  ).toHaveCount(0);
  await expect(deleteWarning.getByRole("button")).toHaveText(["Close"]);
  await deleteWarning.getByRole("button", { name: "Close" }).click();
  await expect(deleteWarning).toBeHidden();
  await expect(del).toBeFocused();

  // Archive: the service's own archive sentence. Escape closes it too.
  await archive.click();
  const archiveWarning = page.getByRole("dialog", {
    name: `Del box ${id} cannot be archived`,
  });
  await expect(archiveWarning).toBeVisible();
  await expect(
    archiveWarning.getByText(
      `Something inside Del box ${id} holds stock, so it cannot be archived. Move that stock out first.`,
    ),
  ).toBeVisible();
  await expect(archiveWarning.getByRole("button")).toHaveText(["Close"]);
  await page.keyboard.press("Escape");
  await expect(archiveWarning).toBeHidden();
  await expect(archive).toBeFocused();

  // Nothing changed: the box is not archived and is still there after a reload.
  const after = await app.api.get<{ archivedAt: string | null }>(
    `/api/v1/locations/${box.box.id}`,
  );
  expect(after.archivedAt).toBeNull();
  await app.visit(`/places/${box.box.code}`);
  await expect(
    page.getByRole("heading", { name: `Del box ${id}`, level: 1 }),
  ).toBeVisible();
  await expect(toast(page, /Archived|Deleted/)).toHaveCount(0);
});

test("a place that once held stock and is empty now: Delete says so and archives it instead", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/places");
  const room = await createPlace(app.api, {
    kind: "room",
    name: `Del room ${id}`,
  });
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Del shelf ${id}`,
    parentId: room.id,
  });
  const item = await createItem(app.api, {
    name: `Del washer ${id}`,
    tags: [id],
    placement: { locationId: shelf.id, quantity: 5 },
  });
  // Take all of it out and let go of the empty "lives here" row: only history is left.
  await app.api.post("/api/v1/stock/adjust", {
    itemId: item.id,
    locationId: shelf.id,
    delta: -5,
    reason: "consume",
  });
  await app.api.post("/api/v1/stock/unassign", {
    itemId: item.id,
    locationId: shelf.id,
  });

  await app.visit(`/places/${shelf.code}`);
  await openEdit(page, "place");
  const del = page.getByRole("button", { name: "Delete", exact: true });
  await del.click();
  const warning = page.getByRole("dialog", {
    name: `Del shelf ${id} cannot be deleted`,
  });
  await expect(warning).toBeVisible();
  await expect(
    warning.getByText("It has stock history. Archive it instead."),
  ).toBeVisible();
  await expect(warning.getByRole("button")).toHaveText([
    "Close",
    "Archive instead",
  ]);

  // A warning changes nothing by itself.
  await warning.getByRole("button", { name: "Close" }).click();
  await expect(warning).toBeHidden();
  await expect(del).toBeFocused();
  const before = await app.api.get<{ archivedAt: string | null }>(
    `/api/v1/locations/${shelf.id}`,
  );
  expect(before.archivedAt).toBeNull();

  // Archive instead archives, and closes the warning.
  await del.click();
  await expect(warning).toBeVisible();
  await warning.getByRole("button", { name: "Archive instead" }).click();
  await expect(toast(page, `Archived Del shelf ${id}.`)).toBeVisible();
  await expect(warning).toBeHidden();
  const archived = await app.api.get<{ archivedAt: string | null }>(
    `/api/v1/locations/${shelf.id}`,
  );
  expect(archived.archivedAt).not.toBeNull();

  // The archived place keeps its Delete button, under Unarchive, and it still says why.
  await expect(
    page.getByRole("button", { name: "Unarchive", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  const again = page.getByRole("dialog", {
    name: `Del shelf ${id} cannot be deleted`,
  });
  await expect(again).toBeVisible();
  await expect(again.getByRole("button")).toHaveText(["Close"]);
  await again.getByRole("button", { name: "Close" }).click();
  await expect(again).toBeHidden();
});

test("a place that never held anything: Delete opens the confirmation and deletes it", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/places");
  const room = await createPlace(app.api, {
    kind: "room",
    name: `Del hall ${id}`,
  });
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Del rack ${id}`,
    parentId: room.id,
  });

  await app.visit(`/places/${shelf.code}`);
  await openEdit(page, "place");
  await expect(page.getByText(PARAGRAPH)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Archive", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  // No warning: today's confirmation.
  await expect(
    page.getByRole("dialog", { name: /cannot be (deleted|archived)/ }),
  ).toHaveCount(0);
  const confirm = page.getByRole("dialog", { name: `Delete Del rack ${id}?` });
  await expect(confirm).toBeVisible();
  await expect(
    confirm.getByText(
      "This removes it and every place inside it. It cannot be undone.",
    ),
  ).toBeVisible();
  await expect(confirm.getByRole("button")).toHaveText(["Cancel", "Delete"]);
  await confirm.getByRole("button", { name: "Delete" }).click();
  await expect(toast(page, `Deleted Del rack ${id}.`)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/places/${room.code}`));
});
