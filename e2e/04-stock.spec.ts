import { cell, createBox, createItem, tag } from "./support/data";
import { expect, test } from "./support/test";
import { alert, choosePlace, toast } from "./support/ui";

/**
 * Flow 4: quick amount, Undo, exact count, move part of the stock, history,
 * and an overdraw that is refused.
 */
test("stock: take out, undo, count, move, history, overdraw refused", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const box = await createBox(app.api, {
    name: `Stock box ${id}`,
    rows: 4,
    cols: 6,
  });
  const item = await createItem(app.api, {
    name: `Hex nut ${id}`,
    spec: "M3",
    placement: { locationId: cell(box, "B2").id, quantity: 12 },
  });

  await app.visit(`/i/${item.code}`);
  const count = page.getByRole("spinbutton", { name: "Count" });
  await expect(count).toHaveValue("12");

  // Take out 5 with the quick amount: the number changes and a toast offers Undo.
  await page
    .getByRole("group", { name: /^Quick amounts for/ })
    .getByRole("button", { name: "−5" })
    .click();
  await expect(toast(page, "Removed 5. 7 left.")).toBeVisible();
  await expect(count).toHaveValue("7");
  await expect(
    toast(page, "Removed 5").getByRole("button", { name: "Undo" }),
  ).toBeVisible();

  // Undo puts it back.
  await toast(page, "Removed 5").getByRole("button", { name: "Undo" }).click();
  await expect(toast(page, /^Undone\. 12 in stock\./)).toBeVisible();
  await expect(count).toHaveValue("12");

  // Set an exact count.
  await count.fill("8");
  await page.getByRole("button", { name: "Set count" }).click();
  await expect(toast(page, "Counted 8. Was 12.")).toBeVisible();
  await expect(count).toHaveValue("8");

  // Move part of the stock to another compartment of the box.
  await page.getByRole("button", { name: "Move", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Move" });
  await choosePlace(sheet, {
    label: "Move to",
    search: box.box.name,
    result: "Organiser box",
    cell: "C3",
  });
  await sheet.getByRole("spinbutton", { name: "How many to move" }).fill("3");
  await sheet.getByRole("button", { name: "Move", exact: true }).click();
  await expect(toast(page, /^Moved 3 to .* \/ C3\./)).toBeVisible();

  // Two places now hold it, with 5 and 3.
  const inB2 = page.getByRole("spinbutton", { name: /^Count in .* \/ B2$/ });
  const inC3 = page.getByRole("spinbutton", { name: /^Count in .* \/ C3$/ });
  await expect(inB2).toHaveValue("5");
  await expect(inC3).toHaveValue("3");

  // Taking out more than there is: refused with a message, and nothing changes.
  await page
    .getByRole("group", { name: /^Quick amounts for .* \/ B2$/ })
    .getByRole("button", { name: "−10" })
    .click();
  await expect(alert(page, "Only 5 in")).toBeVisible();
  await expect(inB2).toHaveValue("5");
  await expect(inC3).toHaveValue("3");

  // The history lists each step, and survives a reload.
  await app.visit(`/i/${item.code}/movements`);
  const history = page.getByRole("list", { name: "Movements" });
  await expect(history.getByRole("listitem")).toHaveCount(6);
  await expect(
    history.getByRole("listitem").filter({ hasText: "Starting stock" }),
  ).toHaveCount(1);
  await expect(
    history.getByRole("listitem").filter({ hasText: "Removed 5" }),
  ).toHaveCount(1);
  await expect(
    history.getByRole("listitem").filter({ hasText: "Undo of movement" }),
  ).toHaveCount(1);
  await expect(
    history.getByRole("listitem").filter({ hasText: "Counted" }),
  ).toHaveCount(1);
  await expect(
    history.getByRole("listitem").filter({ hasText: "Removed 3" }),
  ).toHaveCount(1);
  await expect(
    history.getByRole("listitem").filter({ hasText: "Added 3" }),
  ).toHaveCount(1);

  await app.visit(`/i/${item.code}`);
  await expect(
    page.getByRole("spinbutton", { name: /^Count in .* \/ B2$/ }),
  ).toHaveValue("5");
  await expect(
    page.getByRole("spinbutton", { name: /^Count in .* \/ C3$/ }),
  ).toHaveValue("3");
});
