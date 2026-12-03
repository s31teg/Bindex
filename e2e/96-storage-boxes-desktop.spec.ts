import type { Locator, Page } from "@playwright/test";
import { createPlace, ensurePrinter, tag } from "./support/data";
import { e2eEnv } from "./support/env";
import { fakePrinter } from "./support/printer-control";
import { setAfterPrint, setLargeLabels } from "./support/settings";
import { type App, expect, test } from "./support/test";
import { addHere } from "./support/ui";

/**
 * Flow 96 on a desktop (1440 x 900): the twin of 96-storage-boxes.spec.ts, for
 * D8 (design-spec amendment 44). The place tree is drawn on every place page,
 * with the storage box current and its bags under it; "Add bags" (M28) and
 * "Labels for Box" (M29) open as centred dialogs, not as sheets at the foot of
 * the screen, and the two buttons of each footer sit side by side at one
 * height (52 px, amendment 40). The data is made through the API, on its own,
 * so this file does not lean on the phone's. Nothing is sent to a printer: the
 * sheet is opened and closed.
 */

async function arrange(app: App) {
  await app.signIn("/inventory");
  await ensurePrinter(app.api, Number(e2eEnv("E2E_PRINTER_PORT")));
  await fakePrinter.setMode("online");
  await setAfterPrint(app.page, "close");
  await setLargeLabels(app.page, false);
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
  const box = await createPlace(app.api, {
    kind: "storage_box",
    name: `Box ${id}`,
    notes: "Cables and cards",
    parentId: shelf.id,
  });
  await app.api.post(`/api/v1/locations/${box.id}/bags`, {
    bags: [
      // The tree column lists every storage box of the database: each description carries the tag.
      { description: `USB cables ${id}` },
      { description: `Chargers ${id}` },
      { description: `Audio leads ${id}` },
      {},
    ],
  });
  return { id, room, shelf, box };
}

/** The dialog's box and the page's, in CSS pixels. */
async function boxOf(locator: Locator) {
  const rect = await locator.boundingBox();
  if (!rect) throw new Error("no box");
  return rect;
}

/** A dialog is centred in the viewport, floats clear of every edge and is not full width. */
async function expectCentred(page: Page, dialog: Locator, what: string) {
  const view = page.viewportSize();
  if (!view) throw new Error("no viewport");
  const rect = await boxOf(dialog);
  expect(rect.width, `${what}: narrower than the screen`).toBeLessThan(
    view.width - 200,
  );
  const left = rect.x;
  const right = view.width - (rect.x + rect.width);
  expect(Math.abs(left - right), `${what}: centred across`).toBeLessThan(2);
  expect(rect.y, `${what}: clear of the top`).toBeGreaterThan(0);
  expect(
    view.height - (rect.y + rect.height),
    `${what}: clear of the foot`,
  ).toBeGreaterThan(0);
}

/** The footer's buttons share one row, one height, and are 52 px. */
async function expectFooter(dialog: Locator, what: string) {
  const buttons = dialog.locator("[data-modal-footer]").getByRole("button");
  const count = await buttons.count();
  expect(count, `${what}: footer buttons`).toBeGreaterThanOrEqual(2);
  const boxes = await Promise.all(
    Array.from({ length: count }, (_, i) => boxOf(buttons.nth(i))),
  );
  for (const rect of boxes) {
    expect(Math.round(rect.height), `${what}: a footer button's height`).toBe(
      52,
    );
  }
  const first = boxes[0];
  for (const rect of boxes) {
    expect(Math.abs(rect.y - (first?.y ?? 0)), `${what}: one row`).toBeLessThan(
      1,
    );
  }
}

test("D8: the tree column shows the box current with its bags under it, and the page is M27's order", async ({
  app,
  page,
}) => {
  const { box, shelf, id } = await arrange(app);
  await app.visit(`/places/${box.code}`);
  await app.hydrated();
  const tree = page.getByRole("navigation", { name: "Places" });
  await expect(tree).toBeVisible();
  // The tree opens every place: the shelf, the box (current) and its bags under it.
  const current = tree.locator('[aria-current="true"]');
  await expect(current).toHaveCount(1);
  await expect(current).toContainText(box.name);
  // The box's line counts its bags first, and says the kind to a screen reader.
  await expect(current).toContainText("4 bags");
  await expect(
    tree.getByRole("link", { name: new RegExp(`${shelf.name}`) }).first(),
  ).toBeVisible();
  for (const text of ["USB cables", "Chargers", "Audio leads"]) {
    await expect(
      tree.getByRole("link", { name: new RegExp(`^Bag \\d, .*${text} ${id}`) }),
    ).toBeVisible();
  }

  // M27's page on the right.
  await expect(
    page.getByRole("heading", { name: box.name, level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: `Bags in ${box.name}` }),
  ).toBeVisible();
  await expect(page.getByText("4 BAGS", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("region", { name: `Bags in ${box.name}` }).getByRole("link"),
  ).toHaveCount(4);
  // At this width the whole second line of a bag's row shows.
  await expect(
    page.getByRole("link", { name: `Bag 1, USB cables ${id}: Empty` }),
  ).toContainText(`USB cables ${id} · Empty`);
  expect(await page.locator("body").innerText()).not.toMatch(/bagged/i);
  // Every action is secondary: a box that holds a bag has no primary.
  await expect(
    page.locator("[data-place-actions] .bg-accent:visible"),
  ).toHaveCount(0);
  // The header's Add here is beside the title, and secondary too.
  const add = page.getByRole("button", { name: "Add here", exact: true });
  await expect(add).toBeVisible();
  await expect(add).not.toHaveClass(/bg-accent/);
});

test("D8: Add bags and Labels for the box are centred dialogs with one footer row", async ({
  app,
  page,
}) => {
  const { box } = await arrange(app);
  await app.visit(`/places/${box.code}`);
  await app.hydrated();

  // M28: Add bags. The fields are numbered from the next bag.
  await addHere(page, "Bags");
  const add = page.getByRole("dialog", { name: `Add bags to ${box.name}` });
  await expect(add).toBeVisible();
  await expect(add.getByLabel("Bag 5", { exact: true })).toBeVisible();
  await add.getByRole("button", { name: "One bag more" }).click();
  await expect(add.getByLabel("Bag 6", { exact: true })).toBeVisible();
  await add
    .getByLabel("Bag 6", { exact: true })
    .fill("USB cables and adapters");
  await expect(
    add.getByText("Its 35 × 15 mm label prints “USB CABLES AND A..”."),
  ).toBeVisible();
  await expectCentred(page, add, "Add bags");
  await expectFooter(add, "Add bags");
  await add.getByRole("button", { name: "Cancel" }).click();
  await expect(add).toBeHidden();

  // M29: Labels for the box. Opening it sends nothing.
  const before = await fakePrinter.snapshot();
  await page.getByRole("button", { name: "Print labels" }).click();
  const labels = page.getByRole("dialog", { name: `Labels for ${box.name}` });
  await expect(labels).toBeVisible();
  await expect(
    labels.getByRole("heading", { name: "35 × 15 mm · 5 labels", level: 3 }),
  ).toBeVisible();
  await expect(labels.getByRole("checkbox", { checked: true })).toHaveCount(5);
  await expectCentred(page, labels, "Labels for the box");
  await expectFooter(labels, "Labels for the box");
  await labels
    .locator("[data-modal-footer]")
    .getByRole("button", { name: "Close" })
    .click();
  await expect(labels).toBeHidden();
  const after = await fakePrinter.snapshot();
  expect(after.labels).toEqual(before.labels);
  expect(after.connections).toBe(before.connections);
});
