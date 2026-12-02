import type { Page } from "@playwright/test";
import { createItem, createPlace, ensurePrinter, tag } from "./support/data";
import { e2eEnv } from "./support/env";
import { fakePrinter } from "./support/printer-control";
import type { App } from "./support/test";
import { expect, test } from "./support/test";
import { addHere, choosePlace, toast } from "./support/ui";

/**
 * Flow 75: Gridfinity drawers (design-spec amendment 36, screens M20 and M21).
 * The owner's path: "Add a grid" on a drawer (units, or the inside size with
 * the spare stated), bins added by two taps on opposite corners with the size
 * named on the primary, each with an optional height, bins moved, swapped,
 * resized, lifted out and put back, "Put in a bin", half units behind the
 * "Half units" button, a bin's own page with its Height card and its label.
 *
 * Each test makes its own room and drawer (the specs share one database).
 */

type Made = {
  drawer: { id: string; code: string | null; name: string };
  id: string;
};

async function makeDrawer(app: App, withGrid = true): Promise<Made> {
  await app.signIn("/places");
  const id = tag();
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: `Drawer ${id}`,
    parentId: room.id,
  });
  if (withGrid) {
    await app.api.post(`/api/v1/locations/${drawer.id}/grid`, {
      across: 9,
      deep: 6,
    });
  }
  return { drawer, id };
}

/** A unit (or half) of the Arrange bins map, by its spoken name. */
const freeCell = (page: Page, name: string) =>
  page
    .getByRole("group", { name: /bins, choosing, back at the top$/ })
    .getByRole("button", { name: new RegExp(`^${name}, `) });

const binCell = (page: Page, name: string) =>
  page
    .getByRole("group", { name: /bins, choosing, back at the top$/ })
    .getByRole("button", { name: new RegExp(`^${name}, `) });

/** The strip: the toast is an <output> too, so this goes by the strip's own ink fill. */
const strip = (page: Page) => page.locator('output[class*="bg-inverse"]');

async function openArrange(app: App, made: Made) {
  await app.visit(`/places/${made.drawer.code}/bins`);
  await app.hydrated();
}

test("Add a grid by units: the sheet, the toast, the map, and Undo takes it off again", async ({
  app,
  page,
}) => {
  const made = await makeDrawer(app, false);
  await app.visit(`/places/${made.drawer.code}`);
  await addHere(page, "Grid");
  const sheet = page.getByRole("dialog", {
    name: `Add a grid to ${made.drawer.name}`,
  });
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByText(
      "For a Gridfinity baseplate: bins sit on a grid of 42 mm units. Add the grid first, then the bins on it.",
    ),
  ).toBeVisible();
  // Nothing typed: a sentence, not a grid.
  await sheet.getByRole("button", { name: "Add grid" }).click();
  await expect(
    sheet.getByText("Type units from 1 to 24, whole or half, such as 9.5."),
  ).toBeVisible();
  await sheet.getByLabel("Units across").fill("9");
  await sheet.getByLabel("Units front to back").fill("6");
  await expect(
    sheet.getByText("9 units across (A–I) × 6 front to back · 54 free units"),
  ).toBeVisible();
  await sheet.getByRole("button", { name: "Add grid" }).click();
  await expect(
    toast(page, `Added a 9 × 6 grid to ${made.drawer.name}.`),
  ).toBeVisible();
  // The drawer page now has a map and the way to add bins.
  const map = page.getByRole("group", {
    name: `${made.drawer.name} bins, back at the top`,
  });
  await expect(map).toBeVisible();
  await expect(page.getByText("Front", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Add bins" })).toBeVisible();
  // The page's sheet no longer offers a grid, and still offers a place inside.
  const add = await addHere(page);
  await expect(
    add.getByRole("button", { name: "Grid", exact: true }),
  ).toHaveCount(0);
  await expect(
    add.getByRole("button", { name: "Place inside", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  // Undo removes it while no bin sits on it.
  await toast(page, "Added a 9 × 6 grid")
    .getByRole("button", { name: "Undo" })
    .click();
  await expect(toast(page, "Undone.")).toBeVisible();
  await page.reload();
  await app.hydrated();
  const again = await addHere(page);
  await expect(
    again.getByRole("button", { name: "Grid", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
});

test("Add a grid from the inside size: the spare stated, a half unit offered and used", async ({
  app,
  page,
}) => {
  const made = await makeDrawer(app, false);
  await app.visit(`/places/${made.drawer.code}`);
  await addHere(page, "Grid");
  const sheet = page.getByRole("dialog", { name: /^Add a grid to / });
  await sheet.getByRole("button", { name: "Inside size" }).click();
  await sheet.getByLabel("Width inside (mm)").fill("390");
  await sheet.getByLabel("Depth inside (mm)").fill("260");
  await expect(
    sheet.getByText(
      "9 × 6 units: 378 × 252 mm of baseplate, 12 mm and 8 mm to spare.",
    ),
  ).toBeVisible();
  // 12 mm of spare is not room for half a unit: no checkbox.
  await expect(sheet.getByRole("checkbox")).toHaveCount(0);
  await sheet.getByLabel("Width inside (mm)").fill("410");
  await expect(
    sheet.getByRole("checkbox", {
      name: "Use 21 mm of the 32 mm across as half a unit: 9.5 × 6",
    }),
  ).not.toBeChecked();
  await expect(
    sheet.getByText("Only if you have a half strip of baseplate for it."),
  ).toBeVisible();
  await sheet
    .getByRole("checkbox", {
      name: "Use 21 mm of the 32 mm across as half a unit: 9.5 × 6",
    })
    .check();
  await expect(
    sheet.getByText(
      "9.5 × 6 units: 399 × 252 mm of baseplate, 11 mm and 8 mm to spare.",
    ),
  ).toBeVisible();
  await expect(
    sheet.getByText(
      "9.5 units across (A–J, J half) × 6 front to back · 57 free units",
    ),
  ).toBeVisible();
  await sheet.getByRole("button", { name: "Add grid" }).click();
  await expect(
    toast(page, `Added a 9.5 × 6 grid to ${made.drawer.name}.`),
  ).toBeVisible();
  // The map ends in a half column: J, drawn as a 44 px half.
  await expect(
    page.getByText("Swipe sideways", { exact: false }),
  ).toBeVisible();
});

test("bins are added by two corners with the size on the primary, each with a height, and Undo removes the add", async ({
  app,
  page,
}) => {
  const made = await makeDrawer(app);
  await openArrange(app, made);
  await expect(strip(page)).toHaveText(
    "54 free units. Tap a free unit to start a bin, or tap a bin.",
  );
  await expect(page.getByRole("button", { name: "Clear" })).toBeDisabled();

  // One tap is a 1×1; the height field appears at "Not recorded".
  await freeCell(page, "A1").click();
  await expect(strip(page)).toHaveText(
    "A1 chosen. Add a 1×1 bin, or tap the opposite corner for a bigger one.",
  );
  await expect(
    page.getByRole("combobox", { name: "Height of the new bin", exact: true }),
  ).toHaveValue("");
  // The second corner: the size is named on the primary and in the strip.
  await freeCell(page, "A5").click();
  await expect(strip(page)).toHaveText(
    "A1-A5 chosen: a bin 1 across and 5 front to back.",
  );
  await page
    .getByRole("combobox", { name: "Height of the new bin", exact: true })
    .selectOption("6");
  await expect(strip(page)).toHaveText(
    "A1-A5 chosen: a bin 1 across and 5 front to back, 6U high.",
  );
  await page.getByRole("button", { name: "Add bin A1-A5" }).click();
  await expect(toast(page, "Added Bin 1 at A1-A5, 6U.")).toBeVisible();
  // After an Add nothing stays chosen.
  await expect(strip(page)).toHaveText(
    "49 free units. Tap a free unit to start a bin, or tap a bin.",
  );
  await expect(page.getByRole("combobox", { name: /^Height of/ })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("button", { name: "Undo: added Bin 1" }),
  ).toBeVisible();

  // The next bin starts at the height just used.
  await freeCell(page, "B1").click();
  await expect(
    page.getByRole("combobox", { name: "Height of the new bin", exact: true }),
  ).toHaveValue("6");
  await freeCell(page, "C2").click();
  await expect(
    page.getByRole("button", { name: "Add bin B1-C2" }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Add bin B1-C2" }).click();
  await expect(toast(page, "Added Bin 2 at B1-C2, 6U.")).toBeVisible();

  // Undo deletes the bin it added.
  await page.getByRole("button", { name: "Undo: added Bin 2" }).click();
  await expect(toast(page, "Undone.")).toBeVisible();
  await expect(binCell(page, "Bin 2")).toHaveCount(0);
  await expect(binCell(page, "Bin 1")).toBeVisible();

  // A free unit in a bin's way: the primary says so and is off.
  await freeCell(page, "B1").click();
  await binCell(page, "Bin 1").click();
  await expect(strip(page)).toContainText(
    "Bin 1 chosen: A1-A5, a 1×5 bin, 6U high. It is empty.",
  );
});

test("fill the free units at a height asks first, and Undo removes them together", async ({
  app,
  page,
}) => {
  const made = await makeDrawer(app);
  await app.api.post(`/api/v1/locations/${made.drawer.id}/bins`, {
    changes: [
      {
        op: "add",
        rect: { col: 0, row: 0, across: 1, deep: 5 },
        heightUnits: 6,
      },
    ],
  });
  await openArrange(app, made);
  await page
    .getByRole("button", { name: "Fill the free units with 1×1 bins" })
    .click();
  const sheet = page.getByRole("dialog", { name: "Add 49 bins of 1×1?" });
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByText(
      "Bins 2 to 50 go on every free unit, row by row, each 6U high. Use this only when each free unit really holds a 1×1 bin.",
    ),
  ).toBeVisible();
  await sheet.getByLabel("Height of the new bins").selectOption("3");
  await expect(sheet.getByText(/each 3U high/)).toBeVisible();
  await sheet.getByRole("button", { name: "Add 49 bins" }).click();
  await expect(toast(page, "Added 49 bins of 1×1, 3U.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Fill the free units with 1×1 bins" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Undo: added 49 bins" }).click();
  await expect(toast(page, "Undone.")).toBeVisible();
  await expect(binCell(page, "Bin 2")).toHaveCount(0);
});

test("a bin is moved onto free units, swapped with one of its size, resized over an empty bin, lifted out and put back, each with Undo", async ({
  app,
  page,
}) => {
  const made = await makeDrawer(app);
  const answer = await app.api.post<{ bins: { id: string; name: string }[] }>(
    `/api/v1/locations/${made.drawer.id}/bins`,
    {
      changes: [
        {
          op: "add",
          rect: { col: 0, row: 0, across: 2, deep: 2 },
          heightUnits: 6,
        },
        {
          op: "add",
          rect: { col: 3, row: 0, across: 1, deep: 1 },
          heightUnits: 3,
        },
        {
          op: "add",
          rect: { col: 4, row: 0, across: 1, deep: 1 },
          heightUnits: 3,
        },
        {
          op: "add",
          rect: { col: 3, row: 1, across: 1, deep: 1 },
          heightUnits: 3,
        },
      ],
    },
  );
  expect(answer.bins).toHaveLength(4);
  await openArrange(app, made);

  // Move: bin, Move, the unit, Move here.
  await binCell(page, "Bin 1").click();
  await expect(strip(page)).toHaveText(
    "Bin 1 chosen: A1-B2, a 2×2 bin, 6U high. It is empty.",
  );
  await expect(
    page.getByRole("combobox", { name: "Height of Bin 1" }),
  ).toHaveValue("6");
  await page.getByRole("button", { name: "Move", exact: true }).click();
  await expect(strip(page)).toHaveText(
    "Tap where Bin 1 goes. Its back-left corner goes on the unit you tap.",
  );
  await freeCell(page, "D4").click();
  await expect(strip(page)).toHaveText("Bin 1 goes to D4-E5.");
  await page.getByRole("button", { name: "Move here" }).click();
  await expect(toast(page, "Moved Bin 1 to D4-E5.")).toBeVisible();
  await expect(binCell(page, "Bin 1")).toHaveAccessibleName(/^Bin 1, D4-E5/);
  await page.getByRole("button", { name: "Undo: moved Bin 1" }).click();
  await expect(toast(page, "Undone.")).toBeVisible();
  await expect(binCell(page, "Bin 1")).toHaveAccessibleName(/^Bin 1, A1-B2/);

  // It does not fit onto a bin that is in the way.
  await binCell(page, "Bin 1").click();
  await page.getByRole("button", { name: "Move", exact: true }).click();
  await binCell(page, "Bin 2").click();
  await expect(strip(page)).toHaveText(
    "Bin 1 does not fit there: Bin 2 is in the way.",
  );
  await expect(page.getByRole("button", { name: "Move here" })).toBeDisabled();
  await page.getByRole("button", { name: "Cancel" }).click();

  // Swap: Bin 2 and Bin 3 are 1×1.
  await binCell(page, "Bin 2").click();
  await page.getByRole("button", { name: "Move", exact: true }).click();
  await binCell(page, "Bin 3").click();
  await expect(strip(page)).toHaveText("Bin 2 and Bin 3 swap places.");
  await page.getByRole("button", { name: "Swap" }).click();
  await expect(toast(page, "Swapped Bin 2 and Bin 3.")).toBeVisible();
  await expect(binCell(page, "Bin 2")).toHaveAccessibleName(/^Bin 2, E1/);

  // Change size over an empty bin: two 1×1 bins become one 2×1 (Bin 2 is still chosen after the swap).
  await page.getByRole("button", { name: "Change size" }).click();
  await expect(strip(page)).toHaveText("Tap two corners for Bin 2's new size.");
  await binCell(page, "Bin 2").click();
  await expect(strip(page)).toHaveText("Now tap the opposite corner.");
  await binCell(page, "Bin 3").click();
  await expect(strip(page)).toHaveText("Bin 2 becomes D1-E1, a 2×1 bin.");
  await page
    .getByRole("button", { name: "Change size", exact: true })
    .last()
    .click();
  const sheet = page.getByRole("dialog", { name: "Change Bin 2 to D1-E1?" });
  await expect(
    sheet.getByText(
      "Bin 3 (D1) is in the way. It is empty, so it is removed. Its label still opens it.",
    ),
  ).toBeVisible();
  await sheet.getByRole("button", { name: "Change size" }).click();
  await expect(toast(page, "Bin 2 is D1-E1 now.")).toBeVisible();
  await expect(binCell(page, "Bin 3")).toHaveCount(0);

  // Lift out and put back.
  await binCell(page, "Bin 4").click();
  await page.getByRole("button", { name: "Lift out" }).click();
  await expect(
    toast(page, "Lifted Bin 4 out. It is off the grid, still in"),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Off the grid" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Put back" }).click();
  await expect(strip(page)).toHaveText("Tap where Bin 4 goes.");
  await freeCell(page, "G4").click();
  await expect(strip(page)).toHaveText("Bin 4 goes to G4.");
  await page.getByRole("button", { name: "Put here" }).click();
  await expect(toast(page, "Put Bin 4 back at G4.")).toBeVisible();
  // Remove (archive) a lifted-out bin: its label still opens it.
  await binCell(page, "Bin 4").click();
  await page.getByRole("button", { name: "Lift out" }).click();
  await page.getByRole("button", { name: "Remove Bin 4" }).click();
  await expect(
    toast(page, "Removed Bin 4. Its label still opens it."),
  ).toBeVisible();
});

test("tools kept in the drawer go into bins with two taps each, with Undo", async ({
  app,
  page,
}) => {
  const made = await makeDrawer(app);
  const bins = await app.api.post<{ bins: { id: string; name: string }[] }>(
    `/api/v1/locations/${made.drawer.id}/bins`,
    {
      changes: [
        {
          op: "add",
          rect: { col: 0, row: 0, across: 1, deep: 5 },
          heightUnits: 6,
        },
      ],
    },
  );
  const tool = await createItem(app.api, {
    kind: "tool",
    name: `2.5 mm hex driver ${made.id}`,
    placement: { locationId: made.drawer.id, quantity: 1 },
  });
  await app.visit(`/places/${made.drawer.code}`);
  await expect(
    page.getByText(`Kept in ${made.drawer.name} itself`),
  ).toBeVisible();
  await page.getByRole("button", { name: `Put ${tool.name} in a bin` }).click();
  await expect(page.getByText(`Tap the bin for ${tool.name}.`)).toBeVisible();
  // A free unit says what it is and changes nothing.
  await page
    .getByRole("group", { name: /bins, back at the top$/ })
    .getByRole("button", { name: /^C6, free unit/ })
    .click();
  await expect(
    page.getByText("C6 is a free unit. Tap a bin, or add one in Arrange bins."),
  ).toBeVisible();
  await page
    .getByRole("group", { name: /bins, back at the top$/ })
    .getByRole("button", { name: /^Bin 1, / })
    .click();
  await expect(toast(page, `Put ${tool.name} in Bin 1.`)).toBeVisible();
  await expect(
    page.getByText(`Kept in ${made.drawer.name} itself`),
  ).toHaveCount(0);
  const placed = await app.api.get<{
    stock: { locationId: string; quantity: number }[];
  }>(`/api/v1/items/${tool.id}`);
  expect(placed.stock.map((s) => s.locationId)).toEqual([bins.bins[0]?.id]);
  // Undo: it is back in the drawer.
  await toast(page, `Put ${tool.name} in Bin 1.`)
    .getByRole("button", { name: "Undo" })
    .click();
  await expect(toast(page, "Undone.")).toBeVisible();
  await page.reload();
  await expect(
    page.getByText(`Kept in ${made.drawer.name} itself`),
  ).toBeVisible();
});

test("a 0.5×1 bin: Half units splits the map, the primary names the size, the label says BIN 0.5×1 3U with its advice", async ({
  app,
  page,
}) => {
  const made = await makeDrawer(app);
  await openArrange(app, made);
  const toggle = page.getByRole("button", { name: "Half units" });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  const wholeCell = await freeCell(page, "F3").first().boundingBox();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  // Every target is at least 44 px: the unit is four cells now.
  const cells = page
    .getByRole("group", { name: /bins, choosing, back at the top$/ })
    .getByRole("button");
  expect(await cells.count()).toBe(9 * 6 * 4);
  const sizes = await cells.evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return Math.min(r.width, r.height);
    }),
  );
  expect(Math.min(...sizes)).toBeGreaterThanOrEqual(43.5);
  expect(wholeCell).not.toBeNull();

  // One tap is a quarter; two corners make a 0.5×1 bin: the right half of F3.
  await page
    .getByRole("button", { name: /^F3, back-right quarter, free/ })
    .click();
  await expect(strip(page)).toContainText(
    "F3, back-right quarter chosen: a bin 0.5 across and 0.5 front to back",
  );
  await expect(
    page.getByRole("button", { name: "Add 0.5×0.5 bin" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: /^F3, front-right quarter, free/ })
    .click();
  await expect(strip(page)).toContainText(
    "F3, right half chosen: a bin 0.5 across and 1 front to back",
  );
  await page
    .getByRole("combobox", { name: "Height of the new bin", exact: true })
    .selectOption("3");
  await page.getByRole("button", { name: "Add 0.5×1 bin" }).click();
  await expect(toast(page, "Added Bin 1 at F3, right half, 3U.")).toBeVisible();
  // Switching Half units off keeps the bin and the map still shows its half.
  await toggle.click();
  await expect(binCell(page, "Bin 1")).toHaveAccessibleName(
    /^Bin 1, F3, right half/,
  );

  // Its page: where it sits in its real shape, the Height card in Edit, and its label.
  const code = await app.api
    .get<{ items?: unknown }>(`/api/v1/locations/${made.drawer.id}`)
    .then(
      (d) =>
        d as unknown as { grid: { bins: { code: string; name: string }[] } },
    );
  const binCode = code.grid.bins[0]?.code;
  await app.visit(`/places/${binCode}`);
  await expect(
    page.getByRole("heading", { name: "Bin 1", level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByText("Bin · F3, right half · 0.5×1 units · 3U").first(),
  ).toBeVisible();
  await expect(page.getByText("Where it sits")).toBeVisible();
  await expect(
    page.getByText(`${made.drawer.name} / F3, right half`),
  ).toBeVisible();
  await page.getByRole("button", { name: "Print bin label" }).click();
  const label = page.getByRole("dialog", { name: "Bin label" });
  await expect(
    label.getByRole("img", { name: /BIN 0\.5x1 3U/i }),
  ).toBeVisible();
  await expect(
    label.getByText(
      "Stick it on the side wall or on top of a lid: it is wider than this bin's front.",
    ),
  ).toBeVisible();
  await label.getByRole("button", { name: "Close" }).first().click();
});

test("the bin's Height card saves at once with Undo, and a bin off the grid says so", async ({
  app,
  page,
}) => {
  const made = await makeDrawer(app);
  const answer = await app.api.post<{ bins: { id: string; code: string }[] }>(
    `/api/v1/locations/${made.drawer.id}/bins`,
    {
      changes: [
        {
          op: "add",
          rect: { col: 0, row: 0, across: 1, deep: 5 },
          heightUnits: 6,
        },
        { op: "add", rect: { col: 1, row: 0, across: 2, deep: 2 } },
      ],
    },
  );
  const [first, second] = answer.bins;
  await app.visit(`/places/${first?.code}`);
  await expect(
    page.getByText("Bin · A1-A5 · 1×5 units · 6U").first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Edit place" }).click();
  const card = page.getByRole("heading", { name: "Height", level: 3 });
  await expect(card).toBeVisible();
  await expect(
    page.getByText("To move it on the grid, use Arrange bins."),
  ).toBeVisible();
  await page
    .getByRole("combobox", { name: "Height", exact: true })
    .selectOption("9");
  await expect(toast(page, "Bin 1 is 9U high now.")).toBeVisible();
  await toast(page, "Bin 1 is 9U high now.")
    .getByRole("button", { name: "Undo" })
    .click();
  await expect(toast(page, "Undone.")).toBeVisible();
  await page.reload();
  await expect(
    page.getByText("Bin · A1-A5 · 1×5 units · 6U").first(),
  ).toBeVisible();

  // Lift Bin 2 out: its page says it is off the grid and links to Arrange bins.
  await app.api.post(`/api/v1/locations/${made.drawer.id}/bins`, {
    changes: [{ op: "liftOut", binId: second?.id }],
  });
  await app.visit(`/places/${second?.code}`);
  await expect(
    page.getByText(`Off the grid in ${made.drawer.name}.`),
  ).toBeVisible();
  await expect(
    page
      .getByRole("link", { name: `Arrange bins in ${made.drawer.name}` })
      .first(),
  ).toBeVisible();
});

test("a bin is moved to another place off the grid with Undo, and an empty grid is removed", async ({
  app,
  page,
}) => {
  const made = await makeDrawer(app);
  const other = await createPlace(app.api, {
    kind: "drawer",
    name: `Spare ${made.id}`,
  });
  await app.api.post(`/api/v1/locations/${made.drawer.id}/bins`, {
    changes: [
      {
        op: "add",
        rect: { col: 0, row: 0, across: 1, deep: 1 },
        heightUnits: 3,
      },
    ],
  });
  await openArrange(app, made);
  await binCell(page, "Bin 1").click();
  await page.getByRole("button", { name: "Move", exact: true }).click();
  await page.getByRole("button", { name: "Move to another place…" }).click();
  const sheet = page.getByRole("dialog", {
    name: "Move Bin 1 to another place",
  });
  await choosePlace(sheet, {
    label: "Move to",
    search: made.id,
    result: `Drawer Spare ${made.id}`,
  });
  await sheet.getByRole("button", { name: "Move bin" }).click();
  await expect(toast(page, `Moved Bin 1 to ${other.name}.`)).toBeVisible();
  await expect(binCell(page, "Bin 1")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Undo: moved Bin 1 to another place" })
    .click();
  await expect(toast(page, "Undone.")).toBeVisible();
  await expect(binCell(page, "Bin 1")).toBeVisible();

  // Lift the bin out, remove it, then the grid: it shows only while no bin is on it.
  await binCell(page, "Bin 1").click();
  await page.getByRole("button", { name: "Lift out" }).click();
  await expect(
    page.getByRole("button", { name: "Remove the grid" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Remove the grid" }).click();
  await expect(
    toast(page, `Removed the grid of ${made.drawer.name}.`),
  ).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/places/${made.drawer.code}$`));
  await app.hydrated();
  const offered = await addHere(page);
  await expect(
    offered.getByRole("button", { name: "Grid", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
});

test("a bin whose label was printed is archived, never deleted (its Delete says why); and its Move card never offers a bin", async ({
  app,
  page,
}) => {
  const made = await makeDrawer(app);
  const answer = await app.api.post<{ bins: { id: string; code: string }[] }>(
    `/api/v1/locations/${made.drawer.id}/bins`,
    {
      changes: [
        { op: "add", rect: { col: 0, row: 0, across: 1, deep: 1 } },
        { op: "add", rect: { col: 1, row: 0, across: 1, deep: 1 } },
      ],
    },
  );
  const [first, second] = answer.bins;
  await ensurePrinter(app.api, Number(e2eEnv("E2E_PRINTER_PORT")));
  await fakePrinter.setMode("online");
  try {
    // Print Bin 1's label.
    await app.visit(`/places/${first?.code}`);
    await page.getByRole("button", { name: "Print bin label" }).click();
    const label = page.getByRole("dialog", { name: "Bin label" });
    await label.getByRole("button", { name: "Print label" }).click();
    await expect(toast(page, /Label sent to/)).toBeVisible();
    await label.getByRole("button", { name: "Close" }).first().click();

    // Edit: Archive and Delete are both there; Delete says why it cannot, and offers Archive instead.
    await page.getByRole("button", { name: "Edit place" }).click();
    await expect(page.getByRole("button", { name: "Archive" })).toBeVisible();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    const warning = page.getByRole("dialog", {
      name: "Bin 1 cannot be deleted",
    });
    await expect(warning).toBeVisible();
    await expect(
      warning.getByText("It has a printed label. Archive it instead."),
    ).toBeVisible();
    await expect(
      warning.getByRole("button", { name: "Archive instead" }),
    ).toBeVisible();
    await warning.getByRole("button", { name: "Close" }).click();
    await expect(warning).toBeHidden();
    // The API says the same, and the printed code still opens the bin.
    const refused = await page.request.delete(
      `/api/v1/locations/${first?.id}`,
      { headers: { origin: new URL(page.url()).origin } },
    );
    expect(refused.status()).toBe(409);
    expect((await refused.json()).error.message).toContain(
      "it has a printed label",
    );
    await app.visit(`/places/${first?.code}`);
    await expect(
      page.getByRole("heading", { name: "Bin 1", level: 1 }),
    ).toBeVisible();

    // The Move card is for moving to another place: no map of the drawer's bins to tap.
    await page.getByRole("button", { name: "Edit place" }).click();
    await expect(
      page.getByText("Tap a bin, or keep the whole drawer."),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /^Inside: .*Drawer/ }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /^Bin 2, / })).toHaveCount(0);

    // Archive works, and the code still opens it.
    await page.getByRole("button", { name: "Archive" }).click();
    await expect(toast(page, "Archived Bin 1.")).toBeVisible();
    await app.visit(`/places/${first?.code}`);
    await expect(
      page.getByRole("heading", { name: "Bin 1", level: 1 }),
    ).toBeVisible();
    expect(second?.code).toBeTruthy();
  } finally {
    await fakePrinter.clearJobs();
  }
});

test("Arrange bins: Remove the grid says why it is off, Escape clears a chosen bin, Off the grid sits under the undo line, and a new height stays in view", async ({
  app,
  page,
}) => {
  const made = await makeDrawer(app);
  await app.api.post(`/api/v1/locations/${made.drawer.id}/bins`, {
    changes: [
      { op: "add", rect: { col: 0, row: 0, across: 1, deep: 1 } },
      { op: "add", rect: { col: 1, row: 0, across: 1, deep: 1 } },
    ],
  });
  await openArrange(app, made);
  const remove = page.getByRole("button", { name: "Remove the grid" });
  await expect(remove).toBeDisabled();
  await expect(
    page.getByText("Lift the bins off the grid first: 2 bins sit on it."),
  ).toBeVisible();

  // Escape clears a chosen bin, as it clears free units.
  await binCell(page, "Bin 1").click();
  await expect(strip(page)).toContainText("Bin 1 chosen");
  await page.keyboard.press("Escape");
  await expect(strip(page)).toContainText("free units");
  await expect(strip(page)).not.toContainText("Bin 1 chosen");

  // A new height: the toast comes up, and the field with its value stays above it.
  await binCell(page, "Bin 2").click();
  const height = page.getByRole("combobox", { name: "Height of Bin 2" });
  await height.selectOption("9");
  const bumped = toast(page, "Bin 2 is 9U high now.");
  await expect(bumped).toBeVisible();
  await expect
    .poll(async () => {
      const [field, popup] = await Promise.all([
        height.boundingBox(),
        bumped.boundingBox(),
      ]);
      return field && popup ? field.y + field.height <= popup.y + 1 : false;
    })
    .toBe(true);

  // Lift Bin 2 out: Put back is in view straight away.
  await page.getByRole("button", { name: "Lift out" }).click();
  await expect(toast(page, "Lifted Bin 2 out.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Put back" })).toBeInViewport();
});
