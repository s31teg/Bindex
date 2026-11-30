import type { Page } from "@playwright/test";
import {
  type BoxMade,
  cell,
  createBox,
  createItem,
  createPlace,
  tag,
} from "./support/data";
import type { App } from "./support/test";
import { expect, test } from "./support/test";
import { alert, toast } from "./support/ui";

/**
 * Flow 74: merging compartments and undoing it (design-spec amendment 36, the
 * grid page of an organiser box). The owner's path: the button under the box's
 * map, two taps on opposite corners, the primary that says what will happen,
 * Undo in the toast and in a line that stays on the page, a sheet when two
 * compartments hold parts, a later split that asks where each part goes, and a
 * scanned label of a hidden cell.
 *
 * Each test makes its own room and box (the specs share one database).
 */

type Made = { box: BoxMade; room: string; id: string };

async function makeBox(app: App, rows = 4, cols = 6): Promise<Made> {
  // The REST helpers use the owner's session: sign in first.
  await app.signIn("/places");
  const id = tag();
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const box = await createBox(app.api, {
    name: `Box ${id}`,
    rows,
    cols,
    parentId: room.id,
  });
  return { box, room: room.id, id };
}

/** A cell of the grid page's map, by its name. */
const gridCell = (page: Page, name: string) =>
  page
    .getByRole("group", { name: /compartments, choosing$/ })
    .getByRole("button", { name: new RegExp(`^${name}, `) });

/** The strip under the map (the toast is an <output> too, so this goes by the strip's own ink fill). */
const strip = (page: Page) => page.locator('output[class*="bg-inverse"]');

async function openGrid(app: App, made: Made, query = "") {
  await app.visit(`/places/${made.box.box.code}/grid${query}`);
}

test("the way in is a button under the map, in view, and the grid page has no tab bar", async ({
  app,
  page,
}) => {
  const made = await makeBox(app);
  await app.signIn(`/places/${made.box.box.code}`);
  const button = page.getByRole("link", {
    name: "Merge or split compartments",
  });
  await expect(button).toBeVisible();
  // Directly under the map's key, above "In the compartments" (or the card), and in view without a scroll.
  const [key, where, viewport] = await Promise.all([
    page.getByRole("list", { name: "Key" }).boundingBox(),
    button.boundingBox(),
    page.viewportSize(),
  ]);
  if (!key || !where || !viewport) throw new Error("no boxes");
  expect(where.y).toBeGreaterThan(key.y + key.height - 1);
  expect(where.y + where.height).toBeLessThan(viewport.height);
  expect(where.height).toBeGreaterThanOrEqual(44);
  await button.click();
  await expect(
    page.getByRole("heading", { name: "Merge or split", level: 1 }),
  ).toBeVisible();
  await app.hydrated();
  // No tab bar: the flow carries its own action bar.
  await expect(page.getByRole("navigation", { name: /main|tab/i })).toHaveCount(
    0,
  );
  await expect(strip(page)).toHaveText("Nothing chosen.");
  await expect(
    page.getByRole("button", { name: "Merge", exact: true }),
  ).toBeDisabled();
  await expect(page.getByRole("button", { name: "Clear" })).toBeDisabled();
  // Back leaves the page for the box.
  await page
    .getByRole("link", { name: /Back|Box/ })
    .first()
    .click();
  await expect(page).toHaveURL(new RegExp(`/places/${made.box.box.code}$`));
});

test("merge four empty cells with two corner taps, then Undo in the toast and in the line", async ({
  app,
  page,
}) => {
  const made = await makeBox(app);
  await app.signIn(`/places/${made.box.box.code}/grid`);
  await app.hydrated();

  await gridCell(page, "A3").click();
  await expect(strip(page)).toHaveText(
    "A3 chosen. Tap the opposite corner to choose more.",
  );
  await gridCell(page, "B4").click();
  await expect(strip(page)).toHaveText(
    "A3-B4 chosen: 4 compartments, all empty.",
  );
  const primary = page.getByRole("button", { name: "Merge A3-B4" });
  await expect(primary).toBeEnabled();
  await primary.click();

  // The toast has Undo, the strip says what is chosen now, and the line stays.
  await expect(toast(page, "Merged A3-B4.")).toBeVisible();
  await expect(strip(page)).toHaveText("A3-B4 chosen: merged from 4 cells.");
  await expect(
    page.getByRole("button", { name: "Undo: merged A3-B4" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Split A3-B4" })).toBeVisible();
  await expect(gridCell(page, "A3-B4")).toBeVisible();
  await expect(gridCell(page, "B3")).toHaveCount(0);

  // Undo in the toast: the four cells are back, the line goes.
  await toast(page, "Merged A3-B4.")
    .getByRole("button", { name: "Undo" })
    .click();
  await expect(
    toast(page, "Undone: A3, B3, A4 and B4 are back as they were."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /^Undo: / })).toHaveCount(0);
  for (const name of ["A3", "B3", "A4", "B4"]) {
    await expect(gridCell(page, name)).toBeVisible();
  }

  // Again, and Undo in the line.
  await gridCell(page, "A3").click();
  await gridCell(page, "B4").click();
  await page.getByRole("button", { name: "Merge A3-B4" }).click();
  await expect(
    page.getByRole("button", { name: "Undo: merged A3-B4" }),
  ).toBeVisible();
  // With the keyboard: the button goes away, and focus must not fall to the page body.
  await page.getByRole("button", { name: "Undo: merged A3-B4" }).focus();
  await page.keyboard.press("Enter");
  await expect(
    toast(page, "Undone: A3, B3, A4 and B4 are back as they were."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /^Undo: / })).toHaveCount(0);
  await expect(gridCell(page, "B4")).toBeVisible();
  await expect(strip(page)).toBeFocused();

  // The same for the toast's Undo.
  await gridCell(page, "A3").click();
  await gridCell(page, "B4").click();
  await page.getByRole("button", { name: "Merge A3-B4" }).click();
  await expect(toast(page, "Merged A3-B4.")).toBeVisible();
  await toast(page, "Merged A3-B4.")
    .getByRole("button", { name: "Undo" })
    .focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: /^Undo: / })).toHaveCount(0);
  await expect(gridCell(page, "B4")).toBeVisible();
  await expect(strip(page)).toBeFocused();
});

test("a tap on a chosen cell starts again from it, and Clear and Escape clear the choice", async ({
  app,
  page,
}) => {
  const made = await makeBox(app);
  await app.signIn(`/places/${made.box.box.code}/grid`);
  await app.hydrated();
  await gridCell(page, "A1").click();
  await gridCell(page, "C2").click();
  await expect(strip(page)).toHaveText(
    "A1-C2 chosen: 6 compartments, all empty.",
  );
  await gridCell(page, "B1").click();
  await expect(strip(page)).toHaveText(
    "B1 chosen. Tap the opposite corner to choose more.",
  );
  await gridCell(page, "B1").click();
  await expect(strip(page)).toHaveText("Nothing chosen.");
  await gridCell(page, "A1").click();
  await gridCell(page, "B2").click();
  await page.getByRole("button", { name: "Clear" }).click();
  await expect(strip(page)).toHaveText("Nothing chosen.");
  // Keyboard: Enter chooses, Shift with an arrow grows, Escape clears.
  await gridCell(page, "A1").focus();
  await page.keyboard.press("Enter");
  await expect(strip(page)).toHaveText(
    "A1 chosen. Tap the opposite corner to choose more.",
  );
  await page.keyboard.press("Shift+ArrowRight");
  await expect(strip(page)).toHaveText(
    "A1-B1 chosen: 2 compartments, all empty.",
  );
  await page.keyboard.press("Escape");
  await expect(strip(page)).toHaveText("Nothing chosen.");
});

test("cells that both hold parts are merged after a sheet that lists them, undone exactly, and split later with a choice per part", async ({
  app,
  page,
}) => {
  const made = await makeBox(app);
  const first = await createItem(app.api, {
    name: "Heat-set insert",
    spec: "M2×3.5×4",
    tags: [made.id],
    placement: { locationId: cell(made.box, "B1").id, quantity: 20 },
  });
  const second = await createItem(app.api, {
    name: "Heat-set insert",
    spec: "M3×5×4",
    tags: [made.id],
    placement: { locationId: cell(made.box, "B2").id, quantity: 132 },
  });
  await app.signIn(`/places/${made.box.box.code}/grid`);
  await app.hydrated();

  await gridCell(page, "B1").click();
  await gridCell(page, "B2").click();
  await expect(strip(page)).toHaveText(
    "B1-B2 chosen: 2 compartments, both hold parts.",
  );
  await page.getByRole("button", { name: "Merge B1-B2" }).click();
  const sheet = page.getByRole("dialog", { name: "Merge B1-B2?" });
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByText(
      "B1 and B2 both hold parts. After the merge they share one compartment:",
    ),
  ).toBeVisible();
  await expect(sheet.getByText("M2×3.5×4")).toBeVisible();
  await expect(sheet.getByText("M3×5×4")).toBeVisible();
  await expect(
    sheet.getByText(
      "Undo right after puts everything back as it was. If you split B1-B2 later, you choose where each part goes.",
    ),
  ).toBeVisible();
  // Cancel changes nothing.
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await expect(gridCell(page, "B1")).toBeVisible();
  await page.getByRole("button", { name: "Merge B1-B2" }).click();
  await sheet.getByRole("button", { name: "Merge B1-B2" }).click();
  await expect(
    toast(page, "Merged B1-B2. 2 parts share it now."),
  ).toBeVisible();
  const merged = gridCell(page, "B1-B2");
  await expect(merged).toBeVisible();
  await expect(merged).toHaveAccessibleName(/2 items/);

  // Undo right after is exact: each part is back in its own cell, in its quantity.
  await page.getByRole("button", { name: "Undo: merged B1-B2" }).click();
  await expect(
    toast(page, "Undone: B1 and B2 are back as they were."),
  ).toBeVisible();
  await expect(gridCell(page, "B1")).toHaveAccessibleName(/M2×3.5×4, 20 left/);
  await expect(gridCell(page, "B2")).toHaveAccessibleName(/M3×5×4, 132 left/);

  // Merge again, then (a later visit) split: the sheet asks where each part goes.
  await gridCell(page, "B1").click();
  await gridCell(page, "B2").click();
  await page.getByRole("button", { name: "Merge B1-B2" }).click();
  await sheet.getByRole("button", { name: "Merge B1-B2" }).click();
  await expect(
    page.getByRole("button", { name: "Undo: merged B1-B2" }),
  ).toBeVisible();
  await openGrid(app, made);
  await app.hydrated();
  // The undo line is gone with the page; a later split asks.
  await expect(page.getByRole("button", { name: /^Undo: / })).toHaveCount(0);
  await gridCell(page, "B1-B2").click();
  await expect(strip(page)).toHaveText("B1-B2 chosen: merged from 2 cells.");
  await page.getByRole("button", { name: "Split B1-B2" }).click();
  const split = page.getByRole("dialog", { name: "Split B1-B2?" });
  await expect(split).toBeVisible();
  await expect(
    split.getByText(
      "Each part goes to one cell. Bindex has chosen where it was before the merge.",
    ),
  ).toBeVisible();
  const goesTo = split.getByLabel("Goes to");
  await expect(goesTo).toHaveCount(2);
  // The suggestion is chosen: the part from B1 goes to B1 and the part from B2 to B2.
  await expect(goesTo.nth(0)).toHaveValue(/./);
  await expect(goesTo.nth(0).locator("option:checked")).toHaveText("B1");
  await expect(goesTo.nth(1).locator("option:checked")).toHaveText("B2");
  await split.getByRole("button", { name: "Split B1-B2" }).click();
  await expect(
    toast(
      page,
      "Split B1-B2. Heat-set insert M3×5×4 is in B2 now: put it on that side.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Undo: split B1-B2" }),
  ).toBeVisible();
  await expect(gridCell(page, "B2")).toHaveAccessibleName(/M3×5×4, 132 left/);
  await expect(gridCell(page, "B1")).toHaveAccessibleName(/M2×3.5×4, 20 left/);
  // Undo of a split is the merge of the same rectangle.
  await page.getByRole("button", { name: "Undo: split B1-B2" }).click();
  await expect(
    toast(page, "Undone: B1-B2 is one compartment again."),
  ).toBeVisible();
  await expect(gridCell(page, "B1-B2")).toBeVisible();
  expect(first.id).not.toBe(second.id);
});

test("an Undo is refused with a sentence when a part changed since the merge", async ({
  app,
  page,
}) => {
  const made = await makeBox(app);
  const item = await createItem(app.api, {
    name: "Heat-set insert",
    spec: "M3×5×4",
    tags: [made.id],
    placement: { locationId: cell(made.box, "B1").id, quantity: 20 },
  });
  await createItem(app.api, {
    name: "Washer",
    spec: "M3",
    tags: [made.id],
    placement: { locationId: cell(made.box, "B2").id, quantity: 9 },
  });
  await app.signIn(`/places/${made.box.box.code}/grid`);
  await app.hydrated();
  await gridCell(page, "B1").click();
  await gridCell(page, "B2").click();
  await page.getByRole("button", { name: "Merge B1-B2" }).click();
  await page
    .getByRole("dialog", { name: "Merge B1-B2?" })
    .getByRole("button", { name: "Merge B1-B2" })
    .click();
  await expect(
    page.getByRole("button", { name: "Undo: merged B1-B2" }),
  ).toBeVisible();
  // One of the parts is taken out meanwhile.
  await app.api.post("/api/v1/stock/adjust", {
    itemId: item.id,
    locationId: (await findMerged(app, made, "B1-B2")).id,
    delta: -1,
    reason: "consume",
  });
  await page.getByRole("button", { name: "Undo: merged B1-B2" }).click();
  await expect(
    alert(
      page,
      "Cannot undo: Heat-set insert M3×5×4 changed in B1-B2 since the merge. Split B1-B2 to choose where each part goes.",
    ),
  ).toBeVisible();
  // Nothing half-happened: still one compartment, and Split is under the thumb.
  await expect(gridCell(page, "B1-B2")).toBeVisible();
  await expect(page.getByRole("button", { name: "Split B1-B2" })).toBeEnabled();
});

async function findMerged(app: App, made: Made, name: string) {
  const answer = await app.api.get<{
    children: { id: string; name: string }[];
  }>(`/api/v1/locations/${made.box.box.code}`);
  const found = answer.children.find((c) => c.name === name);
  if (!found) throw new Error(`no ${name}`);
  return found;
}

test("a scanned label of a hidden cell opens the box at the compartment that covers it, with the line that says why", async ({
  app,
  page,
}) => {
  const made = await makeBox(app);
  await app.signIn(`/places/${made.box.box.code}/grid`);
  await app.hydrated();
  await gridCell(page, "A3").click();
  await gridCell(page, "B4").click();
  await page.getByRole("button", { name: "Merge A3-B4" }).click();
  await expect(toast(page, "Merged A3-B4.")).toBeVisible();
  // B3 is hidden, not deleted: its code still resolves.
  const b3 = cell(made.box, "B3");
  await app.visit(`/places/${b3.code}`);
  await expect(page).toHaveURL(
    new RegExp(`/places/${made.box.box.code}\\?cell=`),
  );
  await expect(
    page.getByText("B3 is part of A3-B4 now. Split A3-B4 to bring B3 back."),
  ).toBeVisible();
  // On arrival, without a scroll: not under the tab bar or below the fold.
  await expect(
    page.getByText("B3 is part of A3-B4 now. Split A3-B4 to bring B3 back."),
  ).toBeInViewport({ ratio: 1 });
  // (the card's heading keeps the range's hyphen unbreakable)
  await expect(
    page.getByRole("heading", { name: /^Compartment A3.B4$/ }),
  ).toBeVisible();
  // The card's link opens the grid page with the compartment chosen, ready to split.
  await page.getByRole("link", { name: "Split A3-B4" }).click();
  await expect(strip(page)).toHaveText("A3-B4 chosen: merged from 4 cells.");
  await app.hydrated();
  await page.getByRole("button", { name: "Split A3-B4" }).click();
  await expect(toast(page, "Split A3-B4 into 4 cells.")).toBeVisible();
  // Splitting brought B3 back with the code that was printed on its label.
  const after = await app.api.get<{
    code: string;
    name: string;
    archivedAt: string | null;
  }>(`/api/v1/locations/${b3.code}`);
  expect(after).toMatchObject({ name: "B3", code: b3.code, archivedAt: null });
});

test("a merge is refused while a stock check covers the box, naming the check and linking to it", async ({
  app,
  page,
}) => {
  const made = await makeBox(app);
  const check = await app.api.post<{ id: string }>("/api/v1/stock-checks", {
    scopeLocationId: made.room,
  });
  await app.signIn(`/places/${made.box.box.code}/grid`);
  await app.hydrated();
  await gridCell(page, "A1").click();
  await gridCell(page, "B1").click();
  await page.getByRole("button", { name: "Merge A1-B1" }).click();
  await expect(
    alert(
      page,
      `A stock check of Shop ${made.id} is open and covers Box ${made.id}. Finish or abandon it, then merge.`,
    ),
  ).toBeVisible();
  await page.getByRole("link", { name: "Open the check" }).click();
  await expect(page).toHaveURL(new RegExp(`/check/${check.id}`));
  await app.api.post(`/api/v1/stock-checks/${check.id}/abandon`, {});
});

test("the grid size card lives on the page, and growing the grid can be undone", async ({
  app,
  page,
}) => {
  const made = await makeBox(app, 2, 3);
  await app.signIn(`/places/${made.box.box.code}/grid`);
  await app.hydrated();
  await expect(page.getByRole("heading", { name: "Grid size" })).toBeVisible();
  await page.getByRole("spinbutton", { name: "Rows" }).fill("3");
  await page.getByRole("button", { name: "Resize grid" }).click();
  await expect(
    toast(page, "Resized to 3 × 3. Added 3, removed 0."),
  ).toBeVisible();
  await expect(gridCell(page, "C3")).toBeVisible();
  await page.getByRole("button", { name: "Undo: resized to 3 × 3" }).click();
  await expect(toast(page, "Undone.")).toBeVisible();
  await expect(gridCell(page, "C3")).toHaveCount(0);
});

test("a box page keeps its map when Edit is pressed: Edit opens only the place panel, with a link to the grid page", async ({
  app,
  page,
}) => {
  const made = await makeBox(app);
  await app.signIn(`/places/${made.box.box.code}`);
  await app.hydrated();
  const map = page.getByRole("group", { name: `Box ${made.id} compartments` });
  await expect(map).toBeVisible();
  // Where the map is on the page, whatever the window is scrolled to.
  const place = () =>
    map.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  const before = await place();
  await page.getByRole("button", { name: "Edit box" }).click();
  await expect(
    page.getByRole("heading", { name: "Name and notes" }),
  ).toBeVisible();
  // The map is where it was: no swap, no jump.
  await expect(map).toBeVisible();
  expect(await place()).toBe(before);
  await page
    .getByRole("link", {
      name: "Merge or split compartments, and the grid size",
    })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/places/${made.box.box.code}/grid$`),
  );
});

test("a part sent back as before into two cells is not told to move to one side", async ({
  app,
  page,
}) => {
  const made = await makeBox(app);
  const nut = await createItem(app.api, {
    name: "Hex nut",
    spec: "M4",
    tags: [made.id],
    placement: { locationId: cell(made.box, "A3").id, quantity: 12 },
  });
  await app.api.post("/api/v1/stock/adjust", {
    itemId: nut.id,
    locationId: cell(made.box, "B3").id,
    delta: 8,
    reason: "receive",
  });
  await app.signIn(`/places/${made.box.box.code}/grid`);
  await app.hydrated();
  await gridCell(page, "A3").click();
  await gridCell(page, "B4").click();
  await page.getByRole("button", { name: "Merge A3-B4" }).click();
  // Two cells hold parts: the sheet asks first.
  await page
    .getByRole("dialog", { name: "Merge A3-B4?" })
    .getByRole("button", { name: "Merge A3-B4" })
    .click();
  await expect(
    toast(page, "Merged A3-B4. Hex nut M4 is in one compartment now."),
  ).toBeVisible();
  // A later visit: no Undo, the sheet suggests "as before".
  await openGrid(app, made);
  await app.hydrated();
  await gridCell(page, "A3-B4").click();
  await page.getByRole("button", { name: "Split A3-B4" }).click();
  const split = page.getByRole("dialog", { name: "Split A3-B4?" });
  await expect(
    split.getByLabel("Goes to").locator("option:checked"),
  ).toHaveText(/A3 and B3, as before \(12 and 8\)/);
  await split.getByRole("button", { name: "Split A3-B4" }).click();
  await expect(
    toast(
      page,
      "Split A3-B4. Hex nut M4 is back in A3 and B3: put it on their sides.",
    ),
  ).toBeVisible();
  await expect(gridCell(page, "A3")).toHaveAccessibleName(/12 left/);
  await expect(gridCell(page, "B3")).toHaveAccessibleName(/8 left/);
});

test("the grid page of an archived box says so on arrival, with a link to where it can be unarchived", async ({
  app,
  page,
}) => {
  const made = await makeBox(app);
  await app.api.post(`/api/v1/locations/${made.box.box.id}/archive`, {});
  await app.signIn(`/places/${made.box.box.code}/grid`);
  await app.hydrated();
  await expect(
    alert(
      page,
      `Box ${made.id} is archived. Unarchive it before changing its compartments.`,
    ),
  ).toBeVisible();
  await gridCell(page, "A1").click();
  await gridCell(page, "B1").click();
  await expect(
    page.getByRole("button", { name: "Merge A1-B1" }),
  ).toBeDisabled();
  await page.getByRole("link", { name: `Open Box ${made.id}` }).click();
  await expect(page).toHaveURL(new RegExp(`/places/${made.box.box.code}$`));
});

/** Types a size into the Grid size card and presses Resize grid. */
async function resizeTo(page: Page, cols: number, rows: number) {
  await page.getByRole("spinbutton", { name: "Columns" }).fill(String(cols));
  await page.getByRole("spinbutton", { name: "Rows" }).fill(String(rows));
  await page.getByRole("button", { name: "Resize grid" }).click();
}

test("shrinking the grid asks first: Cancel, Escape and a tap outside change nothing, the danger button removes, and growing back does not ask", async ({
  app,
  page,
}) => {
  const made = await makeBox(app, 5, 5);
  await app.signIn(`/places/${made.box.box.code}/grid`);
  await app.hydrated();
  const map = page.getByRole("group", { name: /compartments, choosing$/ });
  await expect(map.getByRole("button")).toHaveCount(25);
  await expect(
    page.getByText(
      "Growing adds empty compartments. Shrinking removes the compartments past the new edge, only when they never held stock, and asks first.",
    ),
  ).toBeVisible();

  const sheet = page.getByRole("dialog", { name: "Remove 5 compartments?" });
  const resize = page.getByRole("button", { name: "Resize grid" });
  await resizeTo(page, 4, 5);
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByText(
      `Shrinking Box ${made.id} to 4×5 removes E1, E2, E3, E4 and E5.`,
    ),
  ).toBeVisible();
  await expect(
    sheet.getByText(
      "They never held stock. Their short codes go with them, so a label printed for one of them stops working. This cannot be undone.",
    ),
  ).toBeVisible();
  await expect(sheet.getByText("The cells merged into")).toHaveCount(0);
  // Nothing has changed yet, and every button is at least 44 px tall.
  await expect(map.getByRole("button")).toHaveCount(25);
  for (const name of ["Cancel", "Remove 5 compartments"]) {
    const box = await sheet.getByRole("button", { name }).boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(43.5);
  }

  // Cancel, Escape and a tap outside close it, change nothing, and give focus back.
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await expect(sheet).toBeHidden();
  await expect(resize).toBeFocused();
  await expect(map.getByRole("button")).toHaveCount(25);
  await resize.click();
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(resize).toBeFocused();
  await resize.click();
  await expect(sheet).toBeVisible();
  await page.mouse.click(8, 8);
  await expect(sheet).toBeHidden();
  await expect(resize).toBeFocused();
  await expect(map.getByRole("button")).toHaveCount(25);

  // The danger button removes them; the toast is the one it always was, with no Undo.
  await resize.click();
  await sheet.getByRole("button", { name: "Remove 5 compartments" }).click();
  await expect(
    toast(page, "Resized to 4 × 5. Added 0, removed 5."),
  ).toBeVisible();
  await expect(
    toast(page, "Resized to 4 × 5.").getByRole("button"),
  ).toHaveCount(0);
  await expect(sheet).toBeHidden();
  await expect(map.getByRole("button")).toHaveCount(20);
  await expect(gridCell(page, "D5")).toBeVisible();
  await expect(gridCell(page, "E1")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Undo: / })).toHaveCount(0);
  await expect(strip(page)).toHaveText("Nothing chosen.");
  await expect(page.getByRole("spinbutton", { name: "Columns" })).toHaveValue(
    "4",
  );

  // Growing back does not ask.
  await resizeTo(page, 5, 5);
  await expect(
    toast(page, "Resized to 5 × 5. Added 5, removed 0."),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(map.getByRole("button")).toHaveCount(25);
});

test("a shrink over a part shows the refusal in the card and opens no sheet", async ({
  app,
  page,
}) => {
  const made = await makeBox(app, 5, 5);
  await createItem(app.api, {
    name: "Hex nut",
    spec: "M4",
    tags: [made.id],
    placement: { locationId: cell(made.box, "E3").id, quantity: 12 },
  });
  await app.signIn(`/places/${made.box.box.code}/grid`);
  await app.hydrated();
  await resizeTo(page, 4, 5);
  await expect(
    alert(
      page,
      "E3 has been used, so it cannot be removed. Keep the grid big enough to hold it.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const map = page.getByRole("group", { name: /compartments, choosing$/ });
  await expect(map.getByRole("button")).toHaveCount(25);
  // The card's own line sits in the Grid size card, not in the page's refusal line.
  await expect(page.getByRole("heading", { name: "Grid size" })).toBeVisible();
});

test("a merged compartment that goes says its cells go with it, and a sheet that went stale says so and changes nothing", async ({
  app,
  page,
  baseURL,
}) => {
  const made = await makeBox(app, 5, 5);
  await app.api.post(`/api/v1/locations/${made.box.box.code}/merge`, {
    rowIdx: 3,
    colIdx: 4,
    rowSpan: 2,
    colSpan: 1,
  });
  await app.signIn(`/places/${made.box.box.code}/grid`);
  await app.hydrated();
  const map = page.getByRole("group", { name: /compartments, choosing$/ });
  await expect(gridCell(page, "E4-E5")).toBeVisible();
  await expect(map.getByRole("button")).toHaveCount(24);

  await resizeTo(page, 4, 5);
  const sheet = page.getByRole("dialog", { name: "Remove 4 compartments?" });
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByText(
      `Shrinking Box ${made.id} to 4×5 removes E1, E2, E3 and E4-E5. The cells merged into E4-E5 go with it.`,
    ),
  ).toBeVisible();

  // E3 is deleted through the API while the sheet is open: what goes is no longer what was shown.
  const gone = await page.request.delete(
    `/api/v1/locations/${cell(made.box, "E3").id}`,
    { headers: { origin: baseURL as string } },
  );
  expect(gone.ok()).toBe(true);
  await sheet.getByRole("button", { name: "Remove 4 compartments" }).click();
  await expect(
    sheet.getByRole("alert").filter({
      hasText: `Box ${made.id} changed since this was shown. Close this and press Resize grid again.`,
    }),
  ).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Cancel" })).toBeEnabled();
  const stored = await app.api.get<{
    grid: { cols: number; compartments: unknown[] };
  }>(`/api/v1/locations/${made.box.box.code}`);
  expect(stored.grid.cols).toBe(5);
  expect(stored.grid.compartments).toHaveLength(23);

  // Close it and press Resize grid again: the sheet now names what goes.
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Resize grid" }).click();
  const again = page.getByRole("dialog", { name: "Remove 3 compartments?" });
  await expect(
    again.getByText(
      `Shrinking Box ${made.id} to 4×5 removes E1, E2 and E4-E5. The cells merged into E4-E5 go with it.`,
    ),
  ).toBeVisible();
  await again.getByRole("button", { name: "Remove 3 compartments" }).click();
  await expect(
    toast(page, "Resized to 4 × 5. Added 0, removed 3."),
  ).toBeVisible();
  await expect(gridCell(page, "D5")).toBeVisible();
});

/** The box as the API has it: its size and the names of its compartments. */
async function stored(app: App, made: Made) {
  const got = await app.api.get<{
    grid: {
      rows: number;
      cols: number;
      compartments: { name: string }[];
    };
  }>(`/api/v1/locations/${made.box.box.code}`);
  return {
    rows: got.grid.rows,
    cols: got.grid.cols,
    names: got.grid.compartments.map((c) => c.name),
  };
}

test("a page that is out of date asks nothing and changes nothing: the box was made bigger elsewhere, so the shrink is refused, said in the card, and the page reads the box again", async ({
  app,
  page,
}) => {
  const made = await makeBox(app, 5, 5);
  await app.signIn(`/places/${made.box.box.code}/grid`);
  await app.hydrated();
  const map = page.getByRole("group", { name: /compartments, choosing$/ });
  await expect(map.getByRole("button")).toHaveCount(25);

  // Another tab, a script or Claude makes the box six columns wide.
  await app.api.post(`/api/v1/locations/${made.box.box.code}/resize`, {
    rows: 5,
    cols: 6,
  });
  // This page still shows 5 by 5, so Columns 5 and Rows 6 looks like a grow to it.
  await resizeTo(page, 5, 6);
  await expect(
    alert(
      page,
      `Box ${made.id} changed since this page was opened. It is shown as it is now: set the size again.`,
    ),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // Nothing was removed: F1 to F5 are still there.
  const now = await stored(app, made);
  expect([now.rows, now.cols]).toEqual([5, 6]);
  expect(now.names).toHaveLength(30);
  for (const name of ["F1", "F2", "F3", "F4", "F5"]) {
    expect(now.names).toContain(name);
  }
  // The page read the box again: the map has six columns, the fields say so,
  // and the sentence is still there.
  await expect(map.getByRole("button")).toHaveCount(30);
  await expect(gridCell(page, "F5")).toBeVisible();
  await expect(page.getByRole("spinbutton", { name: "Columns" })).toHaveValue(
    "6",
  );
  await expect(page.getByRole("spinbutton", { name: "Rows" })).toHaveValue("5");
  await expect(
    alert(page, `Box ${made.id} changed since this page was opened.`),
  ).toBeVisible();
});

test("an Undo of a grow that is out of date is refused: the box grew again elsewhere, the sentence is said, the Undo line goes, and nothing is removed", async ({
  app,
  page,
}) => {
  const made = await makeBox(app, 5, 5);
  await app.signIn(`/places/${made.box.box.code}/grid`);
  await app.hydrated();
  const map = page.getByRole("group", { name: /compartments, choosing$/ });
  await resizeTo(page, 6, 5);
  await expect(
    toast(page, "Resized to 6 × 5. Added 5, removed 0."),
  ).toBeVisible();
  const undo = page.getByRole("button", { name: "Undo: resized to 6 × 5" });
  await expect(undo).toBeVisible();
  await expect(map.getByRole("button")).toHaveCount(30);

  // The box grows again somewhere else: undoing now would remove more than the grow added.
  await app.api.post(`/api/v1/locations/${made.box.box.code}/resize`, {
    rows: 5,
    cols: 7,
  });
  // The keyboard presses the line's Undo, as a keyboard user does.
  await undo.focus();
  await page.keyboard.press("Enter");
  await expect(
    alert(
      page,
      `Box ${made.id} changed since this page was opened, so the resize was not undone. It is shown as it is now.`,
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Undo: resized to 6 × 5" }),
  ).toHaveCount(0);
  // The grow's toast and its Undo go too: the page has just said it is impossible.
  await expect(toast(page, "Resized to 6 × 5.")).toHaveCount(0);
  await expect(
    page.getByRole("status").getByRole("button", { name: "Undo" }),
  ).toHaveCount(0);
  // The line the keyboard was on is gone: focus is on the strip, as after an Undo that worked.
  await expect(strip(page)).toBeFocused();
  const now = await stored(app, made);
  expect([now.rows, now.cols]).toEqual([5, 7]);
  expect(now.names).toHaveLength(35);
  // The page shows the box as it is now.
  await expect(map.getByRole("button")).toHaveCount(35);
  await expect(page.getByRole("spinbutton", { name: "Columns" })).toHaveValue(
    "7",
  );
});

test("a resize that the plan said removes nothing is refused when a compartment appeared past the edge in the meantime, and nothing is removed", async ({
  app,
  page,
  baseURL,
}) => {
  const made = await makeBox(app, 5, 5);
  // The fifth column is deleted through the API: shrinking to four columns removes nothing.
  for (const name of ["E1", "E2", "E3", "E4", "E5"]) {
    const gone = await page.request.delete(
      `/api/v1/locations/${cell(made.box, name).id}`,
      { headers: { origin: baseURL as string } },
    );
    expect(gone.ok()).toBe(true);
  }
  await app.signIn(`/places/${made.box.box.code}/grid`);
  await app.hydrated();

  // Between the plan (the first action) and the resize (the second) a new E1 is made.
  let actions = 0;
  await page.route(`**/places/${made.box.box.code}/grid`, async (route) => {
    const request = route.request();
    if (request.method() === "POST" && request.headers()["next-action"]) {
      actions += 1;
      if (actions === 2) {
        await app.api.post(
          `/api/v1/locations/${made.box.box.code}/compartments`,
          { rowIdx: 0, colIdx: 4 },
        );
      }
    }
    await route.continue();
  });
  await resizeTo(page, 4, 5);

  await expect(
    alert(
      page,
      `Box ${made.id} changed since this page was opened. It is shown as it is now: set the size again.`,
    ),
  ).toBeVisible();
  expect(actions).toBe(2);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // The new E1 was not removed, and the page shows it.
  const now = await stored(app, made);
  expect(now.cols).toBe(5);
  expect(now.names).toContain("E1");
  await expect(gridCell(page, "E1")).toBeVisible();
});

test("the Undo of a grow that nothing changed takes it back", async ({
  app,
  page,
}) => {
  const made = await makeBox(app, 5, 5);
  await app.signIn(`/places/${made.box.box.code}/grid`);
  await app.hydrated();
  await resizeTo(page, 6, 5);
  await expect(
    toast(page, "Resized to 6 × 5. Added 5, removed 0."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Undo: resized to 6 × 5" }).click();
  await expect(toast(page, "Undone.")).toBeVisible();
  await expect(
    page.getByRole("alert").filter({ hasText: "changed" }),
  ).toHaveCount(0);
  const now = await stored(app, made);
  expect([now.rows, now.cols]).toEqual([5, 5]);
  expect(now.names).toHaveLength(25);
});

test("one compartment goes: the sheet is in the singular", async ({
  app,
  page,
}) => {
  const made = await makeBox(app, 1, 3);
  await app.signIn(`/places/${made.box.box.code}/grid`);
  await app.hydrated();
  await resizeTo(page, 2, 1);
  const sheet = page.getByRole("dialog", { name: "Remove 1 compartment?" });
  await expect(
    sheet.getByText(`Shrinking Box ${made.id} to 2×1 removes C1.`),
  ).toBeVisible();
  await expect(
    sheet.getByText(
      "It never held stock. Its short code goes with it, so a label printed for it stops working. This cannot be undone.",
    ),
  ).toBeVisible();
  await sheet.getByRole("button", { name: "Remove 1 compartment" }).click();
  await expect(
    toast(page, "Resized to 2 × 1. Added 0, removed 1."),
  ).toBeVisible();
});

test("the sheet's refusal reads as the card's does, and Enter in a field still gives focus back to Resize grid", async ({
  app,
  page,
}) => {
  const made = await makeBox(app, 5, 5);
  await app.signIn(`/places/${made.box.box.code}/grid`);
  await app.hydrated();
  const map = page.getByRole("group", { name: /compartments, choosing$/ });
  const sheet = page.getByRole("dialog", { name: "Remove 5 compartments?" });
  const resize = page.getByRole("button", { name: "Resize grid" });

  // Enter in a field opens the sheet; Cancel, Escape and a tap outside give focus to the button.
  const columns = page.getByRole("spinbutton", { name: "Columns" });
  await columns.fill("4");
  await columns.press("Enter");
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await expect(sheet).toBeHidden();
  await expect(resize).toBeFocused();
  await columns.press("Enter");
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(resize).toBeFocused();
  await columns.press("Enter");
  await expect(sheet).toBeVisible();
  await page.mouse.click(8, 8);
  await expect(sheet).toBeHidden();
  await expect(resize).toBeFocused();

  // A part is put into E2 while the sheet is open: the danger button's refusal
  // is worded as the card words it.
  await resize.click();
  await expect(sheet).toBeVisible();
  await createItem(app.api, {
    name: "Hex nut",
    spec: "M4",
    tags: [made.id],
    placement: { locationId: cell(made.box, "E2").id, quantity: 6 },
  });
  await sheet.getByRole("button", { name: "Remove 5 compartments" }).click();
  await expect(
    sheet.getByRole("alert").filter({
      hasText:
        "E2 has been used, so it cannot be removed. Keep the grid big enough to hold it.",
    }),
  ).toBeVisible();
  await expect(sheet.getByRole("alert")).not.toContainText("Cannot shrink");
  await expect(map.getByRole("button")).toHaveCount(25);
});

test("a size typed into the Grid size card before the page is interactive is kept", async ({
  app,
  page,
}) => {
  // The page streams its Grid size card, which becomes interactive after the
  // page's root has hydrated: a field filled in between (a script, a fast
  // thumb) was overwritten with the size the page was drawn with. The scripts
  // are held back here so the field is filled in that gap every time.
  const made = await makeBox(app, 5, 5);
  const path = `/places/${made.box.box.code}/grid`;
  await app.signIn(path);
  await app.hydrated();

  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/_next\/static\/.*\.js/, async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto(path, { waitUntil: "commit" });
  const columns = page.getByRole("spinbutton", { name: "Columns" });
  await columns.fill("4");
  await expect(columns).toHaveValue("4");
  release();

  // Interactive once a tap on the map is answered.
  await expect(async () => {
    await gridCell(page, "A1").click();
    await expect(strip(page)).toHaveText(
      "A1 chosen. Tap the opposite corner to choose more.",
      { timeout: 1000 },
    );
  }).toPass();

  // Nothing overwrote the field, and the resize the card sends is to 4 columns.
  await expect(columns).toHaveValue("4");
  await page.getByRole("button", { name: "Resize grid" }).click();
  await expect(
    page.getByRole("dialog", { name: "Remove 5 compartments?" }),
  ).toBeVisible();
});

test("a refusal that names compartments shows them: the page reads the box again, and the map has the compartment the sentence names", async ({
  app,
  page,
}) => {
  // A box of 3 columns and 2 rows; the page is opened and shows exactly that.
  const made = await makeBox(app, 2, 3);
  await app.signIn(`/places/${made.box.box.code}/grid`);
  await app.hydrated();
  const map = page.getByRole("group", { name: /compartments, choosing$/ });
  await expect(map.getByRole("button")).toHaveCount(6);

  // Elsewhere the box grows to 4 rows, and a part is put in C4 and taken out
  // again: C4 has held stock. This page does not show C4.
  const grown = await app.api.post<{
    added: { id: string; name: string }[];
  }>(`/api/v1/locations/${made.box.box.code}/resize`, { rows: 4, cols: 3 });
  const c4 = grown.added.find((c) => c.name === "C4");
  if (!c4) throw new Error("no C4");
  const item = await createItem(app.api, {
    name: "Hex nut",
    spec: "M4",
    tags: [made.id],
    placement: { locationId: c4.id, quantity: 3 },
  });
  await app.api.post("/api/v1/stock/adjust", {
    itemId: item.id,
    locationId: c4.id,
    delta: -3,
    reason: "consume",
  });
  await expect(gridCell(page, "C4")).toHaveCount(0);

  // Rows 1 looks like a shrink of one row to this page; the server's plan
  // refuses and names C4, which the map did not show.
  await page.getByRole("spinbutton", { name: "Rows" }).fill("1");
  await page.getByRole("button", { name: "Resize grid" }).click();
  await expect(
    alert(
      page,
      "C4 has been used, so it cannot be removed. Keep the grid big enough to hold it.",
    ),
  ).toBeVisible();
  // The page read the box again: the map shows C4 (3 columns, 4 rows now) and
  // the sentence is still there.
  await expect(gridCell(page, "C4")).toBeVisible();
  await expect(map.getByRole("button")).toHaveCount(12);
  await expect(
    alert(page, "C4 has been used, so it cannot be removed."),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("the Undo of a grow made on an out-of-date page goes back to the size the box really had", async ({
  app,
  page,
}) => {
  const made = await makeBox(app, 4, 4);
  await app.signIn(`/places/${made.box.box.code}/grid`);
  await app.hydrated();
  const map = page.getByRole("group", { name: /compartments, choosing$/ });
  await expect(map.getByRole("button")).toHaveCount(16);

  // Elsewhere the box is made smaller, 3 by 3. This page still shows 4 by 4.
  await app.api.post(`/api/v1/locations/${made.box.box.code}/resize`, {
    rows: 3,
    cols: 3,
  });
  await resizeTo(page, 5, 5);
  await expect(
    toast(page, "Resized to 5 × 5. Added 16, removed 0."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Undo: resized to 5 × 5" }).click();

  // Undone to 3 by 3, the size the box had, not refused and not 4 by 4.
  await expect(toast(page, "Undone.")).toBeVisible();
  const now = await stored(app, made);
  expect([now.rows, now.cols]).toEqual([3, 3]);
  expect(now.names).toHaveLength(9);
  await expect(map.getByRole("button")).toHaveCount(9);
  await expect(page.getByRole("spinbutton", { name: "Columns" })).toHaveValue(
    "3",
  );
});
