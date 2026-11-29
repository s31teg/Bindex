import { tag } from "./support/data";
import { expect, test } from "./support/test";
import { alert, choosePlace, mapCells, toast } from "./support/ui";

/** Flow 2: a room, a shelf, an organiser box, merged cells, a cabinet with a drawer. */
test("places: room, shelf, box with merged cells, cabinet with a drawer", async ({
  app,
  page,
}) => {
  const id = tag();
  const room = `Room ${id}`;
  const shelf = `Shelf ${id}`;
  const box = `Box ${id}`;
  const cabinet = `Cabinet ${id}`;
  const drawer = `Drawer ${id}`;

  await app.signIn("/places");
  await expect(
    page.getByRole("heading", { name: "Places", level: 1 }),
  ).toBeVisible();

  // A room at the top level.
  await page.getByRole("button", { name: "Add place" }).click();
  let sheet = page.getByRole("dialog", { name: "Add place" });
  await sheet.getByLabel("Name").fill(room);
  await sheet.getByRole("button", { name: "Add place" }).click();
  await expect(toast(page, `Added ${room}.`)).toBeVisible();

  // A shelf inside it.
  await page.getByRole("button", { name: "Add place" }).click();
  sheet = page.getByRole("dialog", { name: "Add place" });
  await sheet.getByLabel("Kind").selectOption("Shelf");
  await sheet.getByLabel("Name").fill(shelf);
  await choosePlace(sheet, {
    label: "Inside",
    search: room,
    result: `Room ${room}`,
  });
  await sheet.getByRole("button", { name: "Add place" }).click();
  await expect(toast(page, `Added ${shelf}.`)).toBeVisible();

  // An organiser box, 6 columns by 4 rows, on the shelf.
  await page.getByRole("button", { name: "Add organiser box" }).click();
  sheet = page.getByRole("dialog", { name: "Add organiser box" });
  await sheet.getByLabel("Name").fill(box);
  await choosePlace(sheet, {
    label: "Inside",
    search: shelf,
    result: `Shelf ${shelf}`,
  });
  await sheet.getByRole("spinbutton", { name: "Columns" }).fill("6");
  await sheet.getByRole("spinbutton", { name: "Rows" }).fill("4");
  await expect(
    sheet.getByText("6 columns (A–F) × 4 rows · 24 compartments"),
  ).toBeVisible();
  await sheet.getByRole("button", { name: "Add box" }).click();
  await expect(toast(page, `Added ${box} with 24 compartments.`)).toBeVisible();

  // Open it: the map has 24 cells.
  await toast(page, `Added ${box}`)
    .getByRole("button", { name: "Open" })
    .click();
  await expect(
    page.getByRole("heading", { name: box, level: 1 }),
  ).toBeVisible();
  await expect(page.getByText(`${room} / ${shelf}`).first()).toBeVisible();
  await expect(mapCells(page)).toHaveCount(24);

  // Merge E3 to F4 into one compartment, from the button under the map (the grid page).
  await app.hydrated();
  await page.getByRole("link", { name: "Merge or split compartments" }).click();
  await app.hydrated();
  const choosing = page.getByRole("group", { name: /compartments, choosing/ });
  await choosing.getByRole("button", { name: /^E3, / }).click();
  await choosing.getByRole("button", { name: /^F4, / }).click();
  await page.getByRole("button", { name: "Merge E3-F4" }).click();
  await expect(toast(page, "Merged E3-F4.")).toBeVisible();
  await page
    .getByRole("link", { name: /^Back|Box/ })
    .first()
    .click();
  await expect(mapCells(page)).toHaveCount(21);
  await expect(
    page.getByRole("group", { name: /compartments$/ }).getByRole("button", {
      name: "E3-F4, empty",
    }),
  ).toBeVisible();

  // A cabinet in the room, and a drawer in the cabinet.
  await app.visit("/places");
  await page.getByRole("button", { name: "Add place" }).click();
  sheet = page.getByRole("dialog", { name: "Add place" });
  await sheet.getByLabel("Kind").selectOption("Cabinet");
  await sheet.getByLabel("Name").fill(cabinet);
  await choosePlace(sheet, {
    label: "Inside",
    search: room,
    result: `Room ${room}`,
  });
  await sheet.getByRole("button", { name: "Add place" }).click();
  await expect(toast(page, `Added ${cabinet}.`)).toBeVisible();

  await page.getByRole("button", { name: "Add place" }).click();
  sheet = page.getByRole("dialog", { name: "Add place" });
  await sheet.getByLabel("Kind").selectOption("Drawer");
  await sheet.getByLabel("Name").fill(drawer);
  await choosePlace(sheet, {
    label: "Inside",
    search: cabinet,
    result: `Cabinet ${cabinet}`,
  });
  await sheet.getByRole("button", { name: "Add place" }).click();
  await expect(toast(page, `Added ${drawer}.`)).toBeVisible();

  // The tree shows the whole chain, and the drawer opens.
  await app.visit("/places");
  const tree = page.getByRole("navigation", { name: "Places" });
  await expect(
    tree.getByRole("link", { name: new RegExp(`^Room ${room}`) }),
  ).toBeVisible();
  await expect(
    tree.getByRole("link", { name: new RegExp(`^Shelf ${shelf}`) }),
  ).toBeVisible();
  await expect(
    tree.getByRole("link", { name: new RegExp(`^Organiser box ${box}`) }),
  ).toBeVisible();
  await expect(
    tree.getByRole("link", { name: new RegExp(`^Cabinet ${cabinet}`) }),
  ).toBeVisible();
  await tree
    .getByRole("link", { name: new RegExp(`^Drawer ${drawer}`) })
    .click();
  await expect(
    page.getByRole("heading", { name: drawer, level: 1 }),
  ).toBeVisible();
  await expect(page.getByText(`${room} / ${cabinet}`).first()).toBeVisible();

  // A duplicate name in the same place is refused with a message.
  await app.visit("/places");
  await page.getByRole("button", { name: "Add place" }).click();
  sheet = page.getByRole("dialog", { name: "Add place" });
  await sheet.getByLabel("Name").fill(room);
  await sheet.getByRole("button", { name: "Add place" }).click();
  await expect(
    alert(page, `There is already a place called "${room}"`),
  ).toBeVisible();
});
