import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { createPlace, tag } from "./support/data";
import { drawnDrawer, putDrawnPhoto, putLooseList } from "./support/drawn";
import { type App, expect, test } from "./support/test";
import { alert, toast } from "./support/ui";

/**
 * Flow 92 on a phone (390 x 844): loose contents, the photo and the list of
 * names that a place keeps without counting (design-spec amendment 42). The
 * data is made through the API: a room, a drawer with a 9 x 6 grid and an empty
 * 2 x 2 bin, as in design/screens.md. This server has no Anthropic key, so the
 * card says photos are not read here and no "Read the photo" is ever on a page;
 * the reading itself, against a fake model, is flow 93.
 *
 * The tests run in order and share their data (the steps of one story). Every
 * picture is drawn (e2e/support/drawn.ts), never a photograph, and each one
 * differs in bytes: the server refuses one picture for two places. The desktop
 * twin, 92-loose-contents-desktop.spec.ts, repeats the Inventory and drawer
 * steps at 1440 and 1024 px.
 */

test.describe.configure({ mode: "serial" });

type Place = { id: string; code: string | null; name: string };
type Made = {
  room: Place;
  drawer: Place;
  bin: Place;
  /** A shelf with a place inside it that has a list of its own (the "bag by bag" step). */
  shelf: Place;
  bag: Place;
  scratch: string;
};

let made: Made | undefined;

test.afterAll(async () => {
  if (made) await rm(made.scratch, { recursive: true, force: true });
});

async function arrange(app: App): Promise<Made> {
  const id = tag();
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: `Drawer ${id}`,
    parentId: room.id,
  });
  await app.api.post(`/api/v1/locations/${drawer.id}/grid`, {
    across: 9,
    deep: 6,
  });
  const { bins } = await app.api.post<{ bins: Place[] }>(
    `/api/v1/locations/${drawer.id}/bins`,
    {
      changes: [
        // No height: a new bin starts at the height of the newest bin of any
        // grid, and a "6U" left behind here would change the toast of every
        // spec that adds a first bin after this one (flow 75).
        { op: "add", rect: { col: 0, row: 0, across: 2, deep: 2 } },
      ],
    },
  );
  const bin = bins[0];
  if (!bin) throw new Error("no bin was made");
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Bag shelf ${id}`,
    parentId: room.id,
  });
  const bag = await createPlace(app.api, {
    kind: "other",
    name: `Bag ${id}`,
    parentId: shelf.id,
  });
  const scratch = await mkdtemp(join(tmpdir(), "bindex-92-"));
  return { room, drawer, bin, shelf, bag, scratch };
}

/** Signs in and makes the data once; later tests reuse it. */
async function begin(app: App): Promise<Made> {
  await app.signIn("/inventory");
  made ??= await arrange(app);
  return made;
}

/**
 * The Loose contents card of a place's page (the page variant has the id). Only
 * the visible one: after a tap on a link the page left behind is kept hidden for
 * a moment, with its own card.
 */
const card = (page: Page) => page.locator("#loose:visible");

const listOf = (scope: Page | Locator, name: string) =>
  scope.getByRole("list", { name: `Loose contents of ${name}` });

/** Chooses a file with the chooser that a hidden input opens when `press` is clicked. */
async function chooseFile(
  page: Page,
  press: () => Promise<unknown>,
  file: string,
): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  await press();
  await (await chooser).setFiles(file);
}

const NOT_READ = "Photos are not read on this server. Type what is in it.";

test("1. the bin's page has an empty card at the foot and no way to read a photo", async ({
  app,
  page,
}) => {
  const { bin } = await begin(app);
  await app.visit(`/places/${bin.code}`);
  await expect(page.getByText("Where it sits")).toBeVisible();
  const loose = card(page);
  await expect(
    loose.getByRole("heading", { name: "Loose contents", level: 2 }),
  ).toBeVisible();
  await expect(loose.getByRole("button", { name: "Take photo" })).toBeVisible();
  await expect(
    loose.getByRole("button", { name: "Type a list" }),
  ).toBeVisible();
  await expect(
    loose.getByRole("button", { name: "Choose a photo instead" }),
  ).toBeVisible();
  // With nothing in it the card sits at the foot, below "Where it sits".
  const where = await page.getByText("Where it sits").boundingBox();
  const at = await loose.boundingBox();
  expect(at?.y ?? 0).toBeGreaterThan(where?.y ?? 1e9);
  // No key here: nothing offers to read a photo, and nothing says Claude would.
  await expect(page.getByText(/Read the photo/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Read/ })).toHaveCount(0);
  await expect(page.getByText(/Claude can suggest/)).toHaveCount(0);
});

test("2. a chosen photo moves the card to the top and says photos are not read here", async ({
  app,
  page,
}) => {
  const { bin, scratch } = await begin(app);
  await app.visit(`/places/${bin.code}`);
  const file = await drawnDrawer(scratch);
  await chooseFile(
    page,
    () =>
      card(page)
        .getByRole("button", { name: "Choose a photo instead" })
        .click(),
    file,
  );
  await expect(toast(page, `Photo added to ${bin.name}.`)).toBeVisible();
  const loose = card(page);
  await expect(
    loose.getByRole("button", { name: `Open the photo of ${bin.name}` }),
  ).toBeVisible();
  // The card moved from the foot to the top: the photo is in view and has the focus.
  await expect(loose).toBeInViewport();
  await expect(
    loose.getByRole("button", { name: `Open the photo of ${bin.name}` }),
  ).toBeFocused();
  await expect(loose.getByText(/^Photo from \d{1,2} \w+ \d{4}$/)).toBeVisible();
  await expect(loose.getByText(NOT_READ)).toBeVisible();
  // With a photo the card is the first thing after the title bar, above "Where it sits".
  const where = await page.getByText("Where it sits").boundingBox();
  const at = await loose.boundingBox();
  expect(at?.y ?? 1e9).toBeLessThan(where?.y ?? 0);
  await expect(page.getByText(/Read the photo/)).toHaveCount(0);
  await expect(
    loose.getByRole("button", { name: "Type a list" }),
  ).toBeVisible();
  await expect(
    loose.getByRole("button", { name: "Retake photo" }),
  ).toBeVisible();
  await expect(
    loose.getByRole("button", { name: "Choose a photo instead" }),
  ).toHaveCount(0);
});

test("3. the photo sheet shows the whole picture with its alt text and a link to the full size", async ({
  app,
  page,
}) => {
  const { bin } = await begin(app);
  await app.visit(`/places/${bin.code}`);
  await card(page)
    .getByRole("button", { name: `Open the photo of ${bin.name}` })
    .click();
  const sheet = page.getByRole("dialog", { name: `Photo of ${bin.name}` });
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByText(
      /^Added \d{1,2} \w+ \d{4}\. Only people signed in to Bindex, or holding an API token, can see it\.$/,
    ),
  ).toBeVisible();
  await expect(
    sheet.getByRole("img", {
      name: new RegExp(`^Photo of ${bin.name}, added \\d{1,2} \\w+ \\d{4}$`),
    }),
  ).toBeVisible();
  await expect(
    sheet.getByRole("link", { name: "Open full size" }),
  ).toHaveAttribute("href", /^\/media\/[0-9a-f-]{36}\/full\.jpg$/);
  await expect(
    sheet.getByRole("link", { name: "Open full size" }),
  ).toHaveAttribute("target", "_blank");
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toBeHidden();
});

test("4. Type a list: commas make several lines, a repeat ticks the row, Save list keeps two", async ({
  app,
  page,
}) => {
  const { bin } = await begin(app);
  await app.visit(`/places/${bin.code}`);
  await card(page).getByRole("button", { name: "Type a list" }).click();
  const sheet = page.getByRole("dialog", { name: `What is in ${bin.name}` });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText("Nothing on the list yet.")).toBeVisible();
  const field = sheet.getByLabel("Add a thing");
  await expect(field).toBeFocused();
  await field.fill("Power bank, USB sticks, usb sticks");
  await field.press("Enter");
  const boxes = sheet.getByRole("checkbox");
  await expect(boxes).toHaveCount(2);
  await expect(
    sheet.getByRole("checkbox", { name: /^Power bank/ }),
  ).toBeChecked();
  await expect(
    sheet.getByRole("checkbox", { name: /^USB sticks/ }),
  ).toBeChecked();
  await expect(sheet.getByText("Already on the list.")).toBeVisible();
  await sheet.getByRole("button", { name: "Save list" }).click();
  await expect(toast(page, `Saved the list of ${bin.name}.`)).toBeVisible();
  await expect(sheet).toBeHidden();
  const loose = card(page);
  const rows = listOf(loose, bin.name).getByRole("listitem");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toHaveText("Power bank");
  await expect(rows.nth(1)).toHaveText("USB sticks");
  await expect(
    loose.getByText(/^Not counted · updated \d{1,2} \w+ \d{4}$/),
  ).toBeVisible();
  // "Type a list" is gone now there is a list: the focus is on Edit list, not lost.
  await expect(loose.getByRole("button", { name: "Edit list" })).toBeFocused();
});

test("5. the Places screen does not call a drawer with loose contents empty", async ({
  app,
  page,
}) => {
  const { room, drawer } = await begin(app);
  // The drawer holds no counted item, but its bin has a list: "1 bin · loose contents".
  await app.visit("/places");
  const own = page.locator(`a[href="/places/${drawer.code}"]`);
  await expect(own.first()).toContainText("· loose contents");
  await expect(own.first()).not.toContainText(/Empty|no items/);
  // The same words in "Inside <room>" on the room's page.
  await app.visit(`/places/${room.code}`);
  await expect(
    page.locator(`a[href="/places/${drawer.code}"]`).first(),
  ).toContainText("· loose contents");
});

test("6. Inventory finds the bin by a name on its list, above the items", async ({
  app,
  page,
}) => {
  const { drawer, bin } = await begin(app);
  await app.visit("/inventory?q=power+bank");
  const heading = page.getByRole("heading", { name: "Loose contents" });
  await expect(heading).toBeVisible();
  const row = page.getByRole("link", {
    name: `${drawer.name} / ${bin.name}: Power bank, and 1 more thing`,
  });
  await expect(row).toBeVisible();
  await expect(row).toContainText("Power bank");
  await expect(row).toContainText("1 more");
  // A place row has no stock glyph, quantity or chip: its only picture is the photo, and the chevron.
  await expect(row).not.toContainText(/\b(LOW|OUT)\b|×|\bin stock\b/);
  expect(await row.locator("svg").count()).toBe(1);
  await expect(
    page.getByText("1 result", { exact: true }).first(),
  ).toBeVisible();
  await expect(
    page.getByText("No counted items match “power bank”."),
  ).toBeVisible();
  // The list's own spelling is not needed: "powerbank" finds it too.
  await app.visit("/inventory?q=powerbank");
  await expect(
    page.getByRole("link", {
      name: `${drawer.name} / ${bin.name}: Power bank, and 1 more thing`,
    }),
  ).toBeVisible();
  // A tap opens the bin's page at its card, with the found line marked.
  await page
    .getByRole("link", {
      name: `${drawer.name} / ${bin.name}: Power bank, and 1 more thing`,
    })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/places/${bin.code}\\?find=powerbank#loose$`),
  );
  await app.hydrated();
  const found = listOf(card(page), bin.name).getByRole("button", {
    name: /Power bank/,
  });
  await expect(found).toHaveAttribute("aria-current", "true");
  await expect(found).toContainText("Found: ");
  await expect(
    listOf(card(page), bin.name).getByRole("button", { name: /USB sticks/ }),
  ).not.toHaveAttribute("aria-current", "true");
});

test("7. the drawer page shows the bin's loose contents in its bin card and under Loose in the bins", async ({
  app,
  page,
}) => {
  const { drawer, bin } = await begin(app);
  await app.visit(`/places/${drawer.code}?bin=${bin.code}`);
  const part = page.getByRole("button", {
    name: `Open the photo of ${bin.name}`,
  });
  await expect(part).toBeVisible();
  const box = await part.boundingBox();
  expect(Math.round(box?.width ?? 0)).toBe(96);
  expect(Math.round(box?.height ?? 0)).toBe(96);
  await expect(listOf(page, bin.name)).toContainText("Power bank");
  await expect(listOf(page, bin.name)).toContainText("USB sticks");
  await expect(page.getByText("Empty.", { exact: true })).toHaveCount(0);
  // L2: the drawer at a glance, with no number in the row.
  const section = page.getByRole("region", { name: "Loose in the bins" });
  await expect(section).toBeVisible();
  const row = section.getByRole("link", {
    name: `${bin.name}: Power bank, USB sticks`,
  });
  await expect(row).toBeVisible();
  await expect(row).toContainText(`${bin.name} · A1-B2`);
  await expect(row).not.toContainText(/\d+ (things|items|pcs)|×/);
  await row.click();
  await expect(page).toHaveURL(new RegExp(`/places/${bin.code}#loose$`));
  await app.hydrated();
  await expect(card(page)).toBeVisible();
});

test("8. a stock check of the drawer has no line for a loose name", async ({
  app,
}) => {
  const { drawer } = await begin(app);
  const check = await app.api.post<{ id: string; lineCount: number }>(
    "/api/v1/stock-checks",
    { scopeLocationId: drawer.code },
  );
  try {
    const detail = await app.api.get<unknown>(
      `/api/v1/stock-checks/${check.id}`,
    );
    const text = JSON.stringify(detail);
    expect(check.lineCount).toBe(0);
    expect(text).not.toContain("Power bank");
    expect(text).not.toContain("USB sticks");
  } finally {
    // Abandoned, so it does not touch the steps after it.
    await app.api.post(`/api/v1/stock-checks/${check.id}/abandon`, {});
  }
});

test("9. Make it an item fills the form and takes the line off the list when it is saved", async ({
  app,
  page,
}) => {
  const { bin } = await begin(app);
  await app.visit(`/places/${bin.code}`);
  await listOf(card(page), bin.name)
    .getByRole("button", { name: "Power bank" })
    .click();
  const sheet = page.getByRole("dialog", { name: "Power bank" });
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByText(`On the list of ${bin.name}. Not counted.`),
  ).toBeVisible();
  await sheet.getByRole("link", { name: "Make it an item" }).click();
  await expect(page).toHaveURL(/\/inventory\/new\?/);
  await app.hydrated();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue(
    "Power bank",
  );
  await expect(
    page.getByRole("button", { name: "Tool", pressed: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: new RegExp(`^Place: .*${bin.name}`) }),
  ).toBeVisible();
  await expect(
    page.getByText(
      `Making “Power bank” from the list of ${bin.name} an item. The line leaves the list when you save.`,
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(
    page.getByRole("heading", { name: "Power bank", level: 1 }),
  ).toBeVisible();
  // Back on the bin: the list holds only USB sticks, and the item is kept here.
  await app.visit(`/places/${bin.code}`);
  const rows = listOf(card(page), bin.name).getByRole("listitem");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toHaveText("USB sticks");
  await expect(
    page
      .getByRole("region", { name: "Kept here" })
      .getByRole("link", { name: /^Power bank/ }),
  ).toBeVisible();
});

test("10. Remove from the list acts at once and Undo puts the line back", async ({
  app,
  page,
}) => {
  const { bin } = await begin(app);
  await app.visit(`/places/${bin.code}`);
  await listOf(card(page), bin.name)
    .getByRole("button", { name: "USB sticks" })
    .click();
  const sheet = page.getByRole("dialog", { name: "USB sticks" });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "Remove from the list" }).click();
  const removed = toast(
    page,
    `Removed USB sticks from the list of ${bin.name}.`,
  );
  await expect(removed).toBeVisible();
  await expect(sheet).toBeHidden();
  await expect(listOf(card(page), bin.name)).toHaveCount(0);
  // The last line is gone, and so is Edit list: the focus goes to the first button of the new state.
  await expect(
    card(page).getByRole("button", { name: "Type a list" }),
  ).toBeFocused();
  await removed.getByRole("button", { name: "Undo" }).click();
  await expect(toast(page, "Undone.")).toBeVisible();
  await expect(
    listOf(card(page), bin.name).getByRole("button", { name: "USB sticks" }),
  ).toBeVisible();
});

test("11. Retake photo replaces the picture and the old one is gone", async ({
  app,
  page,
}) => {
  const { bin, scratch } = await begin(app);
  await app.visit(`/places/${bin.code}`);
  const open = card(page).getByRole("button", {
    name: `Open the photo of ${bin.name}`,
  });
  await open.click();
  const sheet = page.getByRole("dialog", { name: `Photo of ${bin.name}` });
  const oldHref = await sheet
    .getByRole("link", { name: "Open full size" })
    .getAttribute("href");
  expect(oldHref).toMatch(/^\/media\/[0-9a-f-]{36}\/full\.jpg$/);
  const before = await page.request.get(oldHref as string);
  expect(before.status()).toBe(200);
  const retaken = await drawnDrawer(scratch, { variant: 2 });
  await chooseFile(
    page,
    () => sheet.getByRole("button", { name: "Retake photo" }).click(),
    retaken,
  );
  await expect(toast(page, `Photo of ${bin.name} replaced.`)).toBeVisible();
  await expect(sheet).toBeHidden();
  // The sheet's opener was the old picture's button: the focus is on the new one's.
  await expect(open).toBeFocused();
  await open.click();
  const newHref = await page
    .getByRole("dialog", { name: `Photo of ${bin.name}` })
    .getByRole("link", { name: "Open full size" })
    .getAttribute("href");
  expect(newHref).toMatch(/^\/media\/[0-9a-f-]{36}\/full\.jpg$/);
  expect(newHref).not.toBe(oldHref);
  await expect
    .poll(async () => (await page.request.get(oldHref as string)).status())
    .toBe(404);
  expect((await page.request.get(newHref as string)).status()).toBe(200);
  await page
    .getByRole("dialog", { name: `Photo of ${bin.name}` })
    .getByRole("button", { name: "Close" })
    .click();
});

test("12. Remove photo asks first, then the card has the list and no photo", async ({
  app,
  page,
}) => {
  const { bin } = await begin(app);
  await app.visit(`/places/${bin.code}`);
  await card(page)
    .getByRole("button", { name: `Open the photo of ${bin.name}` })
    .click();
  const sheet = page.getByRole("dialog", { name: `Photo of ${bin.name}` });
  await sheet.getByRole("button", { name: "Remove photo" }).click();
  const ask = page.getByRole("dialog", {
    name: `Remove the photo of ${bin.name}?`,
  });
  await expect(ask).toBeVisible();
  await expect(
    ask.getByText("The photo is deleted from this server. The list stays."),
  ).toBeVisible();
  await ask.getByRole("button", { name: "Remove photo" }).click();
  await expect(toast(page, `Removed the photo of ${bin.name}.`)).toBeVisible();
  await expect(
    card(page).getByRole("button", { name: `Open the photo of ${bin.name}` }),
  ).toHaveCount(0);
  // The first button of the new state (a list and no photo) has the focus.
  await expect(
    card(page).getByRole("button", { name: "Edit list" }),
  ).toBeFocused();
  await expect(
    listOf(card(page), bin.name).getByRole("button", { name: "USB sticks" }),
  ).toBeVisible();
});

test("13. one picture is not the photo of two places", async ({
  app,
  page,
}) => {
  const { drawer, bin, scratch } = await begin(app);
  const file = await drawnDrawer(scratch);
  await app.visit(`/places/${bin.code}`);
  await chooseFile(
    page,
    () => card(page).getByRole("button", { name: "Take photo" }).click(),
    file,
  );
  await expect(toast(page, `Photo added to ${bin.name}.`)).toBeVisible();
  // The same file for the drawer's own card: the server refuses it, in plain words.
  app.allowConsoleError(/status of 409/);
  await app.visit(`/places/${drawer.code}`);
  await chooseFile(
    page,
    () =>
      card(page)
        .getByRole("button", { name: "Choose a photo instead" })
        .click(),
    file,
  );
  await expect(
    alert(
      page,
      `That picture is already the photo of another place. Take a new photo for ${drawer.name}.`,
    ),
  ).toBeVisible();
  await expect(
    card(page).getByRole("button", { name: "Cancel" }),
  ).toBeVisible();
  await expect(
    card(page).getByRole("button", { name: "Try again" }),
  ).toHaveCount(0);
  await card(page).getByRole("button", { name: "Cancel" }).click();
  await expect(card(page).getByRole("alert")).toHaveCount(0);
});

test("14. a bag with a list of its own shows its first names on its shelf's page", async ({
  app,
  page,
}) => {
  const { shelf, bag } = await begin(app);
  // A bag on a shelf, with a list of its own: the shelf's page reads bag by bag.
  const saved = await page.request.put(
    `/api/v1/locations/${bag.id}/loose-contents`,
    {
      data: { lines: ["Cables", "Chargers", "Adapters"], rev: 0 },
      headers: { origin: new URL(page.url()).origin },
    },
  );
  expect(saved.ok()).toBe(true);
  await app.visit(`/places/${shelf.code}`);
  const inside = page.getByRole("link", { name: new RegExp(bag.name) });
  await expect(inside.first()).toContainText("Cables, Chargers and 1 more");
  await expect(inside.first()).not.toContainText("Empty");
});

test("15. the first list moves the card to the top of a long page: it is in view, focus is on Edit list, and it comes back down when the list is cleared", async ({
  app,
  page,
}) => {
  await begin(app);
  const id = tag();
  const room = await createPlace(app.api, {
    kind: "room",
    name: `Long room ${id}`,
  });
  // Ten places inside push an empty card, which sits at the foot, below the screen.
  for (let n = 1; n <= 10; n++) {
    await createPlace(app.api, {
      kind: "shelf",
      name: `Long shelf ${n} ${id}`,
      parentId: room.id,
    });
  }
  await app.visit(`/places/${room.code}`);
  await card(page).getByRole("button", { name: "Type a list" }).click();
  const sheet = page.getByRole("dialog", { name: `What is in ${room.name}` });
  const field = sheet.getByLabel("Add a thing");
  await field.fill(`Long room cable ${id}, Long room tape ${id}`);
  await field.press("Enter");
  await sheet.getByRole("button", { name: "Save list" }).click();
  await expect(toast(page, `Saved the list of ${room.name}.`)).toBeVisible();
  // The card is now near the top; the page did not follow it by itself.
  await expect(
    card(page).getByRole("button", { name: "Edit list" }),
  ).toBeFocused();
  await expect(card(page)).toBeInViewport();
  // Clearing the list sends the card back to the foot: in view again, first button focused.
  await card(page).getByRole("button", { name: "Edit list" }).click();
  const again = page.getByRole("dialog", { name: `What is in ${room.name}` });
  for (const box of await again.getByRole("checkbox").all())
    await box.uncheck();
  await again.getByRole("button", { name: "Save empty list" }).click();
  await expect(toast(page, `Cleared the list of ${room.name}.`)).toBeVisible();
  await expect(
    card(page).getByRole("button", { name: "Take photo" }),
  ).toBeFocused();
  await expect(card(page)).toBeInViewport();
});

test("16. a place inside an archived place says to unarchive the archived one", async ({
  app,
  page,
  baseURL,
}) => {
  await begin(app);
  const id = tag();
  const crate = await createPlace(app.api, {
    kind: "box",
    name: `Spare crate ${id}`,
  });
  const bag = await createPlace(app.api, {
    kind: "box",
    name: `Spare bag ${id}`,
    parentId: crate.id,
  });
  await putLooseList(page, String(baseURL), bag.id, [`Spare cable ${id}`]);
  await app.api.post(`/api/v1/locations/${crate.id}/archive`, {});
  await app.visit(`/places/${bag.code}`);
  await expect(
    card(page).getByText(
      `Unarchive ${crate.name} to change its photo or list.`,
    ),
  ).toBeVisible();
  await expect(card(page).getByText(`Unarchive ${bag.name}`)).toHaveCount(0);
  // Its rows are plain text, and there is no button to change anything.
  await expect(card(page).getByRole("button")).toHaveCount(0);
});

test("17. a pasted list longer than 400 characters is taken whole, up to 50, and the sheet says what did not fit", async ({
  app,
  page,
}) => {
  await begin(app);
  const id = tag();
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Paste shelf ${id}`,
  });
  await app.visit(`/places/${shelf.code}`);
  await card(page).getByRole("button", { name: "Type a list" }).click();
  const sheet = page.getByRole("dialog", { name: `What is in ${shelf.name}` });
  const pasted = Array.from({ length: 60 }, (_, n) => `Bit ${n + 1}`).join(
    ", ",
  );
  expect(pasted.length).toBeGreaterThan(400);
  const field = sheet.getByLabel("Add a thing");
  await field.fill(pasted);
  await field.press("Enter");
  await expect(sheet.getByRole("checkbox")).toHaveCount(50);
  await expect(
    sheet.getByRole("checkbox", { name: /^Bit 50\b/ }),
  ).toBeChecked();
  await expect(sheet.getByRole("checkbox", { name: /^Bit 51\b/ })).toHaveCount(
    0,
  );
  await expect(
    sheet.getByText(
      "A list holds at most 50 things. Untick one to add another.",
    ),
  ).toBeVisible();
  await sheet.getByRole("button", { name: "Cancel" }).click();
});

test("18. in Loose in the bins the count 'and 2 more' stays on the row at a phone's width", async ({
  app,
  page,
  baseURL,
}) => {
  await begin(app);
  const id = tag();
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: `Tail drawer ${id}`,
  });
  await app.api.post(`/api/v1/locations/${drawer.id}/grid`, {
    across: 9,
    deep: 6,
  });
  const { bins } = await app.api.post<{ bins: Place[] }>(
    `/api/v1/locations/${drawer.id}/bins`,
    { changes: [{ op: "add", rect: { col: 0, row: 0, across: 2, deep: 2 } }] },
  );
  const bin = bins[0];
  if (!bin) throw new Error("no bin was made");
  await putDrawnPhoto(page, String(baseURL), bin.id);
  await putLooseList(page, String(baseURL), bin.id, [
    `Wide spare ${id}`,
    "Universal cable organiser",
    "Rechargeable batteries",
    "Card reader",
    "Hand cream",
  ]);
  await app.visit(`/places/${drawer.code}`);
  const row = page
    .getByRole("region", { name: "Loose in the bins" })
    .getByRole("link", { name: new RegExp(`^${bin.name}: `) });
  await expect(row).toBeVisible();
  const tail = row.getByText("and 2 more", { exact: true });
  await expect(tail).toBeVisible();
  const inside = await row.boundingBox();
  const at = await tail.boundingBox();
  expect(at?.x ?? 0).toBeGreaterThanOrEqual(inside?.x ?? 1e9);
  expect((at?.x ?? 1e9) + (at?.width ?? 0)).toBeLessThanOrEqual(
    (inside?.x ?? 0) + (inside?.width ?? 0),
  );
});
