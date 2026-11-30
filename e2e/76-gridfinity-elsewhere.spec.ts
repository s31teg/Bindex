import { createItem, createPlace, tag } from "./support/data";
import type { App } from "./support/test";
import { expect, test } from "./support/test";
import { toast } from "./support/ui";

/**
 * Flow 76: Gridfinity in the rest of Bindex (design-spec amendment 36 (o),
 * screens M7, M12, M20 and M21): a drawer's bins in the place picker, in
 * Add a run, in a stock check, behind a scanned label and in the place tree.
 * The owner has recorded no height and placed no half bin on the drawers of
 * most tests here, so every word is the plain one; one test has both.
 *
 * Each test makes its own room and drawer (the specs share one database).
 */

type Bin = { id: string; code: string; name: string };
type Made = {
  id: string;
  room: { id: string; name: string };
  drawer: { id: string; code: string; name: string };
  bins: Bin[];
};

/** A drawer of 9 x 6 units with Bin 1 (A1-A5), Bin 2 (B1-B5), Bin 3 (C1-C5) and Bin 4 (D1-E2), as design/screens.md has them. */
async function makeDrawer(
  app: App,
  options: { heights?: boolean; half?: boolean } = {},
): Promise<Made> {
  await app.signIn("/places");
  const id = tag();
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: `Drawer ${id}`,
    parentId: room.id,
    notes: "Hex & Torx",
  });
  await app.api.post(`/api/v1/locations/${drawer.id}/grid`, {
    across: 9,
    deep: 6,
  });
  const height = options.heights ? { heightUnits: 6 } : {};
  const changes: unknown[] = [
    { op: "add", rect: { col: 0, row: 0, across: 1, deep: 5 }, ...height },
    { op: "add", rect: { col: 1, row: 0, across: 1, deep: 5 }, ...height },
    { op: "add", rect: { col: 2, row: 0, across: 1, deep: 5 }, ...height },
    { op: "add", rect: { col: 3, row: 0, across: 2, deep: 2 }, ...height },
  ];
  if (options.half) {
    changes.push({
      op: "add",
      rect: { col: 5.5, row: 2, across: 0.5, deep: 1 },
      heightUnits: 3,
    });
  }
  const answer = await app.api.post<{ bins: Bin[] }>(
    `/api/v1/locations/${drawer.id}/bins`,
    { changes },
  );
  return {
    id,
    room: { id: room.id, name: room.name },
    drawer: { id: drawer.id, code: drawer.code as string, name: drawer.name },
    bins: answer.bins,
  };
}

const bin = (made: Made, name: string): Bin => {
  const found = made.bins.find((b) => b.name === name);
  if (!found) throw new Error(`no ${name}`);
  return found;
};

const tool = (app: App, made: Made, name: string, inBin?: string) =>
  createItem(app.api, {
    kind: "tool",
    name: `${name} ${made.id}`,
    placement: {
      locationId: inBin ? bin(made, inBin).id : made.drawer.id,
      quantity: 1,
    },
  });

/** The stock of an item: where it is, from the API. */
async function placesOf(app: App, code: string): Promise<string[]> {
  const item = await app.api.get<{ stock: { path: string }[] }>(
    `/api/v1/items/${code}`,
  );
  return item.stock.map((row) => row.path);
}

test("the place picker: a drawer opens its map, a tap chooses a bin, a bin is not listed one by one", async ({
  app,
  page,
}) => {
  const made = await makeDrawer(app);
  const driver = await tool(app, made, "T10 Torx driver", "Bin 3");
  await app.visit(`/i/${driver.code}`);
  await page.getByRole("button", { name: "Move", exact: true }).first().click();
  const sheet = page.getByRole("dialog", { name: "Move" });
  await sheet.getByRole("button", { name: /^Move to:/ }).click();
  const search = sheet.getByRole("searchbox", { name: "Search places" });

  // A bin is grouped under its drawer: a search for it, by its drawer's name too, finds nothing.
  // (Other specs left bins in the shared database, so the words name this drawer.)
  await search.fill(`${made.drawer.name} Bin 2`);
  await expect(
    sheet.getByText(`No place matches "${made.drawer.name} Bin 2".`),
  ).toBeVisible();

  // The drawer is found, and its map opens.
  await search.fill(made.drawer.name);
  await sheet
    .getByRole("list", { name: "Matching places" })
    .getByRole("button", { name: new RegExp(`^Drawer ${made.drawer.name}`) })
    .click();
  await expect(
    sheet.getByText("Tap a bin, or keep the whole drawer."),
  ).toBeVisible();
  const map = sheet.getByRole("group", {
    name: `${made.drawer.name} bins, back at the top`,
  });
  await expect(map).toBeVisible();
  await expect(sheet.getByText("Front", { exact: true })).toBeVisible();
  // Free units are drawn and inert; only the bins are buttons.
  await expect(map.getByRole("button")).toHaveCount(4);
  await expect(map.getByRole("img", { name: "F3, free unit" })).toBeVisible();
  // Every bin is a target of 44 px or more.
  for (const box of await map.getByRole("button").all()) {
    const size = await box.boundingBox();
    expect(size?.width).toBeGreaterThanOrEqual(43.5);
    expect(size?.height).toBeGreaterThanOrEqual(43.5);
  }

  // A tap on a bin chooses it, and the primary says where it goes.
  await map.getByRole("button", { name: /^Bin 2, / }).click();
  await expect(sheet.getByText("Bin 2 chosen.")).toBeVisible();
  await expect(
    sheet.getByRole("button", { name: "Move to Bin 2" }),
  ).toBeVisible();
  // The whole drawer can be chosen back.
  await sheet.getByRole("button", { name: "Use the whole drawer" }).click();
  await expect(
    sheet.getByText("Tap a bin, or keep the whole drawer."),
  ).toBeVisible();
  await expect(
    sheet.getByRole("button", { name: "Move", exact: true }),
  ).toBeVisible();
  await map.getByRole("button", { name: /^Bin 2, / }).click();
  await sheet.getByRole("button", { name: "Move to Bin 2" }).click();
  await expect(
    toast(page, new RegExp(`Moved 1 to .* / ${made.drawer.name} / Bin 2\\.`)),
  ).toBeVisible();
  expect(await placesOf(app, driver.code)).toEqual([
    `${made.room.name} / ${made.drawer.name} / Bin 2`,
  ]);
});

test("Add a run puts lines in a drawer's bins by name, and the server treats a bin like a compartment", async ({
  app,
  page,
}) => {
  const made = await makeDrawer(app);
  await tool(app, made, "3 mm hex driver", "Bin 2");
  await app.visit("/inventory/run");
  await page.getByRole("button", { name: /^Machine screws/ }).click();
  await page
    .getByRole("group", { name: "Thread" })
    .getByRole("button", { name: "M5", exact: true })
    .click();
  await page
    .getByRole("group", { name: "Finish" })
    .getByRole("button", { name: "Black" })
    .click();
  // Lengths no other spec uses.
  for (const length of [51, 53]) {
    await page
      .getByRole("textbox", { name: "Add a length" })
      .fill(String(length));
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await page
      .getByRole("button", { name: `SHCS M5×${length}, not ticked` })
      .click();
  }
  await page.getByRole("button", { name: "Next: 2 ticked" }).click();

  // The place list offers the drawer, not each bin.
  const where = page.getByLabel("Where they go");
  await expect(where).toBeVisible();
  const options = await where.locator("option").allInnerTexts();
  expect(options).toContain(`${made.drawer.name} · ${made.room.name}`);
  // No bin of this drawer is a choice of its own (bins other specs lifted out are plain places).
  expect(
    options.some(
      (option) =>
        option.startsWith("Bin ") && option.includes(made.drawer.name),
    ),
  ).toBe(false);
  await where.selectOption({
    label: `${made.drawer.name} · ${made.room.name}`,
  });
  await expect(page.getByText("Tap the bins in order.")).toBeVisible();
  const map = page.getByRole("group", {
    name: `${made.drawer.name} bins, back at the top`,
  });
  await expect(map).toBeVisible();
  // Four bins and one holds a tool.
  await expect(page.getByText("3 empty bins")).toBeVisible();
  await expect(
    page.getByText(/^Tap a bin for .* M5×51 \(1 of 2\)\.$/),
  ).toBeVisible();

  await map.getByRole("button", { name: /^Bin 4, / }).click();
  await expect(
    map.getByRole("button", { name: /^Bin 4, D1-E2, 1 in this run/ }),
  ).toBeVisible();
  await expect(page.getByText("2 empty bins · 1 placed")).toBeVisible();
  // A bin that holds something asks before sharing.
  await map.getByRole("button", { name: /^Bin 2, / }).click();
  const ask = page.getByRole("dialog", { name: /holds 3 mm hex driver/ });
  await expect(ask).toBeVisible();
  await ask.getByRole("button", { name: "Choose another" }).click();
  await map.getByRole("button", { name: /^Bin 1, / }).click();
  await expect(page.getByText("1 empty bin · 2 placed")).toBeVisible();
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(page.getByText("M5×51 · Bin 4")).toBeVisible();
  await expect(page.getByText("M5×53 · Bin 1")).toBeVisible();
  await page.getByRole("button", { name: "Add 2 items" }).click();
  await expect(page).toHaveURL(/\/inventory\/run\/done\?/);
  await expect(
    page.getByText("2 items now live in", { exact: false }),
  ).toBeVisible();
  const listed = await app.api.get<{
    items: { spec: string | null; locationPath: string | null }[];
  }>(`/api/v1/items?locationId=${made.drawer.id}&limit=50`);
  const paths = Object.fromEntries(
    listed.items.map((i) => [i.spec, i.locationPath]),
  );
  expect(paths["M5×51"]).toBe(
    `${made.room.name} / ${made.drawer.name} / Bin 4`,
  );
  expect(paths["M5×53"]).toBe(
    `${made.room.name} / ${made.drawer.name} / Bin 1`,
  );
});

test("a stock check of the drawer counts its bins on the drawer's map, with 'Drawer / Bin' in the bar", async ({
  app,
  page,
}) => {
  const made = await makeDrawer(app, { half: true });
  const one = await tool(app, made, "2.5 mm hex driver", "Bin 1");
  const two = await tool(app, made, "3 mm hex driver", "Bin 2");
  await app.visit(`/places/${made.drawer.code}`);
  await page.getByRole("link", { name: "Start stock check" }).click();
  await expect(
    page.getByRole("heading", { name: "Stock check", level: 1 }),
  ).toBeVisible();
  await app.hydrated();
  await expect(page.getByText("0 of 2 counted")).toBeVisible();

  // The small map is the drawer's: bins with their names, free units dashed and inert, Front under it.
  const map = page.getByRole("group", {
    name: `${made.drawer.name} bins, back at the top`,
  });
  await expect(map).toBeVisible();
  await expect(map.getByText("Front", { exact: true })).toBeVisible();
  await expect(
    map.getByRole("img", { name: "F4, left half, free" }),
  ).toBeVisible();
  // The half bin has no stock: quiet and inert, and its unit is split so it is a 44 px target.
  const half = map.getByRole("img", { name: "Bin 5, nothing to count" });
  await expect(half).toBeVisible();
  const halfBox = await half.boundingBox();
  expect(halfBox?.width).toBeGreaterThanOrEqual(43.5);
  expect(halfBox?.height).toBeGreaterThanOrEqual(43.5);
  // Every bin with something to count is a button of 44 px or more.
  for (const button of await map.getByRole("button").all()) {
    const size = await button.boundingBox();
    expect(size?.width).toBeGreaterThanOrEqual(43.5);
    expect(size?.height).toBeGreaterThanOrEqual(43.5);
  }

  // The line is in a bin: the bar says Drawer / Bin, and the map marks it.
  const current = page
    .getByRole("main")
    .getByText(new RegExp(`${made.drawer.name} / Bin \\d`, "i"))
    .first();
  await expect(current).toBeVisible();
  await expect(map.getByRole("button", { name: /current/ })).toHaveCount(1);
  await expect(page.getByText("now", { exact: true })).toBeVisible();

  // Count the first line, then jump to another bin by tapping the map.
  await page.getByRole("button", { name: "Matches" }).click();
  await expect(page.getByText("1 of 2 counted")).toBeVisible();
  await map.getByRole("button", { name: /^Bin 2, / }).click();
  await expect(
    page.getByRole("heading", {
      name: new RegExp(`3 mm hex driver ${made.id}`),
    }),
  ).toBeVisible();
  void one;
  void two;
});

test("a scanned bin label opens the bin's page, and the place tree says how many bins a drawer has", async ({
  app,
  page,
}) => {
  const made = await makeDrawer(app, { heights: true, half: true });
  await tool(app, made, "T10 Torx driver", "Bin 3");
  await page.addInitScript(() => {
    const devices = navigator.mediaDevices;
    if (!devices) return;
    devices.getUserMedia = () =>
      Promise.reject(
        new DOMException("Requested device not found", "NotFoundError"),
      );
  });
  await app.visit("/scan");
  await page
    .getByLabel("Or type the code")
    .fill(bin(made, "Bin 3").code.toLowerCase());
  await page.getByRole("button", { name: "Find" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/places/${bin(made, "Bin 3").code}`),
  );
  await expect(
    page.getByRole("heading", { name: "Bin 3", level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByText("Bin · C1-C5 · 1×5 units · 6U").first(),
  ).toBeVisible();
  await expect(page.getByText("Where it sits")).toBeVisible();
  await expect(page.getByText(`${made.drawer.name} / C1-C5`)).toBeVisible();

  // A half bin is found the same way.
  const half = made.bins.find((b) => b.name === "Bin 5");
  expect(half).toBeTruthy();
  await app.visit(`/places/${half?.code}`);
  await expect(
    page.getByText("Bin · F3, right half · 0.5×1 units · 3U").first(),
  ).toBeVisible();

  // The place tree: the drawer says "5 bins", and no bin is a row of it.
  await app.visit("/places");
  const row = page
    .getByRole("link", { name: new RegExp(`Drawer ${made.drawer.name}`) })
    .last();
  await expect(row).toContainText("5 bins · 1 item");
  await expect(page.getByRole("link", { name: /^Bin \d/ })).toHaveCount(0);
  await expect(
    page.getByRole("button", {
      name: `Show places inside ${made.drawer.name}`,
    }),
  ).toHaveCount(0);
});

test("moving a bin to another drawer: the picker's map takes a tap on a free unit, and Undo brings it back", async ({
  app,
  page,
}) => {
  const made = await makeDrawer(app);
  const other = await createPlace(app.api, {
    kind: "drawer",
    name: `Second drawer ${made.id}`,
    parentId: made.room.id,
  });
  await app.api.post(`/api/v1/locations/${other.id}/grid`, {
    across: 6,
    deep: 4,
  });
  await app.visit(`/places/${made.drawer.code}/bins`);
  const arrange = page.getByRole("group", {
    name: /bins, choosing, back at the top$/,
  });
  await arrange.getByRole("button", { name: /^Bin 4, / }).click();
  await page.getByRole("button", { name: "Move", exact: true }).click();
  await page.getByRole("button", { name: "Move to another place…" }).click();
  const sheet = page.getByRole("dialog", {
    name: "Move Bin 4 to another place",
  });
  await sheet.getByRole("button", { name: /^Move to:/ }).click();
  await sheet
    .getByRole("searchbox", { name: "Search places" })
    .fill(other.name);
  await sheet
    .getByRole("list", { name: "Matching places" })
    .getByRole("button", { name: new RegExp(`^Drawer ${other.name}`) })
    .click();
  await expect(
    sheet.getByText("Tap where Bin 4 goes, or leave it off the grid."),
  ).toBeVisible();
  // The target drawer is empty: its free units are the buttons.
  const map = sheet.getByRole("group", {
    name: `${other.name} bins, back at the top`,
  });
  await map.getByRole("button", { name: /^C3, free unit/ }).click();
  await expect(sheet.getByText("Bin 4 goes to C3-D4.")).toBeVisible();
  // A spot past the edge is refused in words, and nothing is chosen.
  await map.getByRole("button", { name: /^F4, free unit/ }).click();
  await expect(
    sheet.getByText(
      "Bin 4 does not fit there: it would go past the edge of the grid.",
    ),
  ).toBeVisible();
  await map.getByRole("button", { name: /^C3, free unit/ }).click();
  await sheet.getByRole("button", { name: "Move bin" }).click();
  await expect(
    toast(page, `Moved Bin 4 to C3-D4 in ${other.name}.`),
  ).toBeVisible();

  // It is on the other drawer's grid now, with its code.
  const there = await app.api.get<{
    grid: { bins: { name: string; code: string; col: number; row: number }[] };
  }>(`/api/v1/locations/${other.id}`);
  expect(there.grid.bins).toMatchObject([
    { name: "Bin 4", code: bin(made, "Bin 4").code, col: 2, row: 2 },
  ]);
  await page
    .getByRole("button", { name: "Undo: moved Bin 4 to another place" })
    .click();
  await expect(toast(page, "Undone.")).toBeVisible();
  const back = await app.api.get<{ grid: { bins: { name: string }[] } }>(
    `/api/v1/locations/${made.drawer.id}`,
  );
  expect(back.grid.bins.map((b) => b.name)).toContain("Bin 4");
});
