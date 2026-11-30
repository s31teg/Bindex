import {
  cell,
  createBox,
  createItem,
  createPlace,
  ensurePrinter,
  tag,
} from "./support/data";
import { e2eEnv } from "./support/env";
import {
  holdNext,
  installFlightHold,
  releaseAll,
  releaseStage,
  waitUntilHeld,
} from "./support/flight-hold";
import { fakePrinter } from "./support/printer-control";
import { expect, test } from "./support/test";
import { mapCells, toast } from "./support/ui";

/**
 * Flow 14: the desktop layout (1440 x 900): the sidebar and top bar, the
 * inventory table with its detail panel, the place page with the compartment
 * map, and the printer settings page.
 */

test("desktop: inventory table with the detail panel", async ({
  app,
  page,
}) => {
  const id = tag();
  const name = `Socket cap screw ${id}`;
  await app.signIn("/inventory");
  const box = await createBox(app.api, {
    name: `Desk box ${id}`,
    rows: 3,
    cols: 4,
  });
  const item = await createItem(app.api, {
    name,
    spec: "M3 x 23",
    material: "Steel",
    minQty: 10,
    placement: { locationId: cell(box, "A1").id, quantity: 6 },
  });

  // The frame: sidebar, top bar with search and Add item, no phone tab bar.
  const sidebar = page.getByRole("navigation", { name: "Main" });
  await expect(
    sidebar.getByRole("link", { name: "Inventory" }),
  ).toHaveAttribute("aria-current", "page");
  for (const link of [
    "Places",
    "Stock check",
    "Labels",
    "Reorder",
    "Settings",
  ]) {
    await expect(sidebar.getByRole("link", { name: link })).toBeVisible();
  }
  await expect(page.getByRole("link", { name: "Add item" })).toBeVisible();

  await app.visit(`/inventory?q=${encodeURIComponent(name)}`);
  const table = page.getByRole("table", { name: "Inventory" });
  await expect(table).toBeVisible();
  const row = table.getByRole("row").filter({ hasText: name });
  await expect(row).toContainText("M3×23");
  await expect(row.getByRole("img", { name: "Low stock" })).toBeVisible();
  // The state is in the Quantity cell: the glyph, the number and the short chip
  // (the minimum is the Minimum column, not part of the chip).
  await expect(row.getByText("Low", { exact: true })).toBeVisible();
  await expect(row).not.toContainText("Low · min");
  // The Minimum cell, found by its header: a table with a picture in some row has one column more.
  const minimumColumn = await table
    .getByRole("columnheader")
    .evaluateAll((heads) =>
      heads.findIndex((head) => head.textContent?.trim() === "Minimum"),
    );
  expect(minimumColumn).toBeGreaterThanOrEqual(0);
  await expect(row.getByRole("cell").nth(minimumColumn)).toHaveText("10");

  // Select the row: the detail panel opens beside the table.
  await row.getByRole("link", { name }).click();
  await expect(page).toHaveURL(new RegExp(`item=${item.code}`));
  const panel = page.getByRole("complementary", { name });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText(`Part · ${item.code}`);
  await expect(panel).toContainText("M3×23");
  await expect(panel.getByRole("spinbutton", { name: "Count" })).toHaveValue(
    "6",
  );

  // Take out 1 from the panel: the panel and the table both follow.
  await app.hydrated();
  await panel
    .getByRole("group", { name: /^Quick amounts for/ })
    .getByRole("button", { name: "−1", exact: true })
    .click();
  await expect(toast(page, "Removed 1. 5 left.")).toBeVisible();
  await expect(panel.getByRole("spinbutton", { name: "Count" })).toHaveValue(
    "5",
  );
  await expect
    .poll(
      async () =>
        (await app.api.get<{ quantity: number }>(`/api/v1/items/${item.code}`))
          .quantity,
    )
    .toBe(5);
  // The table follows too, without a reload: the Quantity cell of the row says 5 (and LOW).
  // (The row's text also holds the random tag in the name, which can contain a 5.)
  const quantityColumn = await table
    .getByRole("columnheader")
    .evaluateAll((heads) =>
      heads.findIndex((head) => head.textContent?.trim() === "Quantity"),
    );
  expect(quantityColumn).toBeGreaterThanOrEqual(0);
  await expect(
    table
      .getByRole("row")
      .filter({ hasText: name })
      .getByRole("cell")
      .nth(quantityColumn),
    // 5 is still low (minimum 10), so the cell ends with the LOW chip.
  ).toHaveText(/^5\s*Low$/);

  // Close the panel.
  await page.getByRole("link", { name: "Close details" }).click();
  await expect(page).not.toHaveURL(/item=/);
  await expect(page.getByRole("complementary", { name })).toHaveCount(0);
});

test("desktop: place page with the compartment map", async ({ app, page }) => {
  const id = tag();
  await app.signIn("/places");
  const box = await createBox(app.api, {
    name: `Map box ${id}`,
    rows: 4,
    cols: 6,
  });
  const item = await createItem(app.api, {
    name: `Heat-set insert ${id}`,
    spec: "M3 x 5 x 4",
    placement: { locationId: cell(box, "B2").id, quantity: 12 },
  });

  // The tree is a column of its own beside the map.
  await app.visit(`/places/${box.box.code}`);
  const tree = page.getByRole("complementary", { name: "Place tree" });
  await expect(
    tree.getByRole("link", {
      name: new RegExp(`^Organiser box Map box ${id}`),
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: `Map box ${id}`, level: 1 }),
  ).toBeVisible();
  await expect(mapCells(page)).toHaveCount(24);
  await expect(page.getByText("1 part")).toBeVisible();

  // Select a cell: its item appears in the panel.
  await app.hydrated();
  await page
    .getByRole("group", { name: /compartments$/ })
    .getByRole("button", { name: /^B2,/ })
    .click();
  await expect(page).toHaveURL(new RegExp(`cell=${cell(box, "B2").code}`));
  await expect(
    page.getByRole("heading", { name: "Compartment B2" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Open", exact: true }),
  ).toHaveAttribute("href", new RegExp(`/i/${item.code}`));
  await page.getByRole("button", { name: "Take out 1" }).click();
  await expect(
    toast(page, /^Removed 1 from .* \/ B2\. 11 left\./),
  ).toBeVisible();
  await expect
    .poll(
      async () =>
        (await app.api.get<{ quantity: number }>(`/api/v1/items/${item.code}`))
          .quantity,
    )
    .toBe(11);

  // An empty cell says so.
  await page
    .getByRole("group", { name: /compartments$/ })
    .getByRole("button", { name: "C3, empty" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Compartment C3" }),
  ).toBeVisible();
  await expect(page.getByText("C3 is empty.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Put something here" }),
  ).toBeVisible();
});

test("desktop: printer settings page", async ({ app, page }) => {
  const port = Number(e2eEnv("E2E_PRINTER_PORT"));
  await app.signIn("/settings/printer");
  await fakePrinter.setMode("online");
  await ensurePrinter(app.api, port);
  await app.visit("/settings/printer");

  // The settings navigation sits beside the sections.
  const nav = page.getByRole("navigation", { name: "Settings" });
  for (const link of ["Printer", "Label settings", "API & MCP", "Account"]) {
    await expect(nav.getByRole("link", { name: link })).toBeVisible();
  }
  await expect(
    page.getByRole("heading", { name: "Printer", level: 1 }),
  ).toBeVisible();
  for (const heading of ["Connection", "Media", "Stored formats", "Test"]) {
    await expect(
      page.getByRole("heading", { name: heading, level: 2 }),
    ).toBeVisible();
  }
  // What the printer reports about itself.
  await expect(
    page.getByRole("term").filter({ hasText: "Model" }),
  ).toBeVisible();
  await expect(
    page.getByRole("term").filter({ hasText: "Status" }),
  ).toBeVisible();
  await expect(
    page.getByRole("definition").filter({ hasText: /^8 dots\/mm$/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("definition").filter({ hasText: /^OK$/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("definition").filter({ hasText: /^Closed$/ }),
  ).toBeVisible();
  await expect(page.getByLabel("Address")).toHaveValue("127.0.0.1");
  await expect(page.getByLabel("Port")).toHaveValue(String(port));

  // Test connection works from this layout too.
  await app.hydrated();
  await page.getByRole("button", { name: "Test connection" }).click();
  const connected = page
    .getByRole("status")
    .filter({ hasText: `Connected to 127.0.0.1:${port}.` });
  await expect(connected).toContainText("ZD420-203dpi");
  await expect(connected).toContainText("203 dpi (8 dots/mm)");

  // Every stored format is installed.
  const formats = page.getByRole("list").filter({ hasText: "BXP1A" });
  await expect(formats.getByRole("listitem")).toHaveCount(7);
  await expect(
    formats.getByRole("listitem").filter({ hasText: "Installed" }),
  ).toHaveCount(7);
});

test("desktop: one primary on the list screen, with or without the detail panel", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const box = await createBox(app.api, {
    name: `One primary ${id}`,
    rows: 2,
    cols: 2,
  });
  const item = await createItem(app.api, {
    name: `Primary insert ${id}`,
    spec: "M3 x 5",
    placement: { locationId: cell(box, "A1").id, quantity: 8 },
  });
  const primaries = () =>
    page.locator("a.bg-accent:visible, button.bg-accent:visible");
  await app.visit(`/inventory?q=${encodeURIComponent(item.name)}`);
  await expect(primaries()).toHaveCount(1);
  await expect(primaries()).toHaveText("Add item");
  await app.visit(
    `/inventory?q=${encodeURIComponent(item.name)}&item=${item.code}`,
  );
  await expect(
    page.getByRole("complementary", { name: item.name }),
  ).toBeVisible();
  await expect(primaries()).toHaveCount(1);
  await expect(primaries()).toHaveText("Add item");
});

test("desktop: the place tree shows the open place", async ({ app, page }) => {
  const id = tag();
  await app.signIn("/places");
  const room = await createPlace(app.api, {
    kind: "room",
    name: `Tree room ${id}`,
  });
  // Enough places that the open one may be below the tree's fold.
  let last = room;
  for (let n = 0; n < 14; n++) {
    last = await createPlace(app.api, {
      kind: "shelf",
      name: `Tree shelf ${id} ${n}`,
      parentId: room.id,
    });
  }
  await app.visit(`/places/${last.code}`);
  const tree = page.getByRole("complementary", { name: "Place tree" });
  const current = tree.locator('[aria-current="true"]');
  await expect(current).toBeVisible();
  await expect
    .poll(async () => {
      const row = await current.boundingBox();
      const column = await tree.boundingBox();
      if (!row || !column) return false;
      return (
        row.y >= column.y - 1 &&
        row.y + row.height <= column.y + column.height + 1
      );
    })
    .toBe(true);
});

test("desktop at 1024 px: the detail panel is a modal over the table", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const box = await createBox(app.api, {
    name: `Modal box ${id}`,
    rows: 2,
    cols: 2,
  });
  const item = await createItem(app.api, {
    name: `Modal bearing ${id}`,
    spec: "608",
    placement: { locationId: cell(box, "A1").id, quantity: 5 },
  });
  await page.setViewportSize({ width: 1024, height: 768 });
  await app.visit(`/inventory?q=${encodeURIComponent(item.name)}`);
  const link = page
    .getByRole("table", { name: "Inventory" })
    .getByRole("link", { name: item.name });
  await link.focus();
  await page.keyboard.press("Enter");
  const panel = page.getByRole("dialog", { name: "Details" });
  await expect(panel).toBeVisible();
  // Focus is inside the panel, and Tab and Shift+Tab stay in it.
  await expect
    .poll(() =>
      page.evaluate(() =>
        document
          .querySelector('[role="dialog"][aria-label="Details"]')
          ?.contains(document.activeElement),
      ),
    )
    .toBe(true);
  for (const key of [
    "Tab",
    "Tab",
    "Tab",
    "Shift+Tab",
    "Shift+Tab",
    "Shift+Tab",
    "Shift+Tab",
  ]) {
    await page.keyboard.press(key);
    expect(
      await page.evaluate(() =>
        document
          .querySelector('[role="dialog"][aria-label="Details"]')
          ?.contains(document.activeElement),
      ),
      `after ${key}`,
    ).toBe(true);
  }
  // Escape closes it and focus returns to the row's link.
  await page.keyboard.press("Escape");
  await expect(page).not.toHaveURL(/item=/);
  await expect(panel).toHaveCount(0);
  await expect(link).toBeFocused();
});

test("desktop at 1024 px: focus never leaves the detail panel while it fills in, whatever the speed", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const box = await createBox(app.api, {
    name: `Piece box ${id}`,
    rows: 2,
    cols: 2,
  });
  const item = await createItem(app.api, {
    name: `Piece bearing ${id}`,
    spec: "608",
    placement: { locationId: cell(box, "A1").id, quantity: 5 },
  });
  await page.setViewportSize({ width: 1024, height: 768 });
  await installFlightHold(page);
  await app.visit(`/inventory?q=${encodeURIComponent(item.name)}`);
  const link = page
    .getByRole("table", { name: "Inventory" })
    .getByRole("link", { name: item.name });
  await link.focus();
  // The panel arrives in three pieces, each held until this test lets it
  // through: a placeholder, the item's details, then the label block.
  await holdNext(page, {
    request: "navigation",
    url: "[?&]item=",
    cuts: [
      { pattern: "Open the item page", at: "start" },
      { pattern: "dpmm", at: "start" },
    ],
  });
  try {
    await page.keyboard.press("Enter");
    await waitUntilHeld(page);
    const panel = page.getByRole("dialog", { name: "Details" });
    await expect(panel.getByRole("heading", { name: "Loading" })).toBeVisible();

    const inside = () =>
      page.evaluate(() =>
        document
          .querySelector('[role="dialog"][aria-label="Details"]')
          ?.contains(document.activeElement),
      );
    // Every moment of the page, not only the ones after a key: a sample on
    // each change of the page and on each frame says where the focus was.
    await page.evaluate(() => {
      const left: string[] = [];
      (window as unknown as { __left: string[] }).__left = left;
      const sample = (when: string) => {
        const dialog = document.querySelector(
          '[role="dialog"][aria-label="Details"]',
        );
        if (dialog && !dialog.contains(document.activeElement)) {
          const now = document.activeElement;
          left.push(`${when}: ${now?.tagName ?? "nothing"}`);
        }
      };
      new MutationObserver(() => sample("a change")).observe(
        document.documentElement,
        { childList: true, subtree: true },
      );
      const frame = () => {
        sample("a frame");
        requestAnimationFrame(frame);
      };
      frame();
    });
    const everLeft = () =>
      page.evaluate(() => (window as unknown as { __left: string[] }).__left);

    // On the placeholder: Tab goes to its Close link, which the next piece replaces.
    await expect.poll(inside).toBe(true);
    await page.keyboard.press("Tab");
    expect(await inside(), "after Tab on the placeholder").toBe(true);
    await expect(
      page.getByRole("link", { name: "Close details" }),
    ).toBeFocused();

    // The details arrive: the Close link that held the focus is replaced.
    expect(await releaseStage(page)).toBe(1);
    await expect(panel.getByRole("heading", { name: item.name })).toBeVisible();
    expect(await inside(), "after the details arrived").toBe(true);
    await expect(
      page.getByRole("link", { name: "Close details" }),
    ).toBeFocused();

    // Keys with the next piece arriving among them.
    const keys = [
      "Tab",
      "Tab",
      "Shift+Tab",
      "release",
      "Tab",
      "Shift+Tab",
      "Shift+Tab",
      "Shift+Tab",
      "Shift+Tab",
    ];
    for (const key of keys) {
      if (key === "release") {
        expect(await releaseStage(page)).toBe(0);
        await expect(
          panel
            .getByText("Print in browser")
            .or(panel.getByRole("button", { name: "Print label" }))
            .first(),
        ).toBeVisible();
      } else {
        await page.keyboard.press(key);
      }
      expect(await inside(), `after ${key}`).toBe(true);
    }
    expect(
      await everLeft(),
      "samples with the focus outside the panel",
    ).toEqual([]);

    // Escape closes it and focus returns to the row's link.
    await page.keyboard.press("Escape");
    await expect(page).not.toHaveURL(/item=/);
    await expect(panel).toHaveCount(0);
    await expect(link).toBeFocused();
  } finally {
    await releaseAll(page);
  }
});
