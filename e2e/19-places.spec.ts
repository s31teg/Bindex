import type { Page } from "@playwright/test";
import { cell, createBox, createItem, createPlace, tag } from "./support/data";
import { expect, test } from "./support/test";
import { choosePlace, toast } from "./support/ui";

/**
 * Flow 19: the actions of a place page, and removing a place.
 *
 * Every kind of place shows the same block of actions in one fixed order. Below
 * 640 px it is a two-column grid of equal-width buttons; a label that does not
 * fit one column at that width spans both ("Print box label" and "Print place
 * label" need more than a 140 px column at 320 px and a 160 px one at 360 px).
 * No label is clipped, every button is
 * at least 44 px tall. The "Archive or delete" card always offers both
 * buttons; one that cannot do its job opens a warning that says what is true,
 * and the advice it gives works.
 */

const ORDER = [
  "Add part here",
  "Add tool here",
  "Add place inside",
  "Add organiser box here",
  "Start stock check",
  "Print place label",
  "Edit",
];

type Metrics = {
  display: string;
  columns: number[];
  buttons: {
    name: string;
    clientWidth: number;
    scrollWidth: number;
    clientHeight: number;
    scrollHeight: number;
    height: number;
    hasIcon: boolean;
    visibleLabel: string;
  }[];
};

/** The block's own numbers: layout, and for each button whether its content fits. */
async function actionMetrics(page: Page): Promise<Metrics> {
  return page.evaluate(() => {
    const grid = document.querySelector<HTMLElement>("[data-place-actions]");
    if (!grid) throw new Error("no [data-place-actions] block on the page");
    const style = getComputedStyle(grid);
    const buttons = [
      ...grid.querySelectorAll<HTMLElement>(":scope > :is(a, button)"),
    ].map((el) => ({
      name: (el.textContent ?? "").trim(),
      clientWidth: el.clientWidth,
      scrollWidth: el.scrollWidth,
      clientHeight: el.clientHeight,
      scrollHeight: el.scrollHeight,
      height: el.getBoundingClientRect().height,
      hasIcon: Boolean(el.querySelector("svg")),
      visibleLabel: (el.textContent ?? "").trim(),
    }));
    return {
      display: style.display,
      columns: style.gridTemplateColumns
        .split(" ")
        .map((c) => Number.parseFloat(c))
        .filter((c) => !Number.isNaN(c)),
      buttons,
    };
  });
}

test("place pages: one block of actions in one order, never clipped, at 320, 360, 390 and 768 px", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/places");
  const room = await createPlace(app.api, {
    kind: "room",
    name: `Room ${id}`,
  });
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Shelf ${id}`,
    parentId: room.id,
  });
  const cabinet = await createPlace(app.api, {
    kind: "cabinet",
    name: `Cabinet ${id}`,
    parentId: room.id,
  });
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: `Drawer ${id}`,
    parentId: cabinet.id,
  });
  await createPlace(app.api, {
    kind: "drawer",
    name: `Spare drawer ${id}`,
    parentId: cabinet.id,
  });
  const box = await createBox(app.api, {
    name: `Box ${id}`,
    rows: 2,
    cols: 3,
    parentId: room.id,
  });
  await createItem(app.api, {
    kind: "tool",
    name: `Driver ${id}`,
    placement: { locationId: drawer.id, quantity: 1 },
  });
  await createItem(app.api, {
    name: `Insert ${id}`,
    spec: "M3 x 5",
    placement: { locationId: cell(box, "B1").id, quantity: 12 },
  });

  const noBox = ORDER.filter((l) => l !== "Add organiser box here");
  // A drawer, shelf or other place with no grid also has "Add a grid", before "Start stock check".
  const withGrid = (labels: string[]) =>
    labels.flatMap((l) =>
      l === "Start stock check" ? ["Add a grid", l] : [l],
    );
  const pages: { name: string; path: string; labels: string[] }[] = [
    { name: "room", path: `/places/${room.code}`, labels: ORDER },
    { name: "shelf", path: `/places/${shelf.code}`, labels: withGrid(ORDER) },
    { name: "cabinet", path: `/places/${cabinet.code}`, labels: ORDER },
    {
      name: "drawer",
      path: `/places/${drawer.code}`,
      labels: withGrid(noBox),
    },
    {
      name: "organiser box",
      path: `/places/${box.box.code}`,
      labels: ["Add a run", "Start stock check", "Print box label", "Edit"],
    },
  ];

  for (const width of [320, 360, 390, 768]) {
    await page.setViewportSize({ width, height: 900 });
    for (const place of pages) {
      const where = `${place.name} at ${width} px`;
      await app.visit(place.path);
      await expect(page.locator("[data-place-actions]")).toBeVisible();
      const m = await actionMetrics(page);

      // One order, on every kind of place.
      expect(
        m.buttons.map((b) => b.name),
        `${where}: order`,
      ).toEqual(place.labels);

      for (const b of m.buttons) {
        // The whole label and icon are inside the button, on one line.
        expect(
          b.scrollWidth,
          `${where}: "${b.name}" clipped`,
        ).toBeLessThanOrEqual(b.clientWidth);
        expect(
          b.scrollHeight,
          `${where}: "${b.name}" wrapped`,
        ).toBeLessThanOrEqual(b.clientHeight);
        expect(b.height, `${where}: "${b.name}" height`).toBeGreaterThanOrEqual(
          44,
        );
        // Every action has its icon.
        expect(b.hasIcon, `${where}: "${b.name}" has an icon`).toBe(true);
      }

      if (width < 640) {
        // A two-column grid of equal columns.
        expect(m.display, where).toBe("grid");
        expect(m.columns, where).toHaveLength(2);
        expect(
          Math.abs((m.columns[0] ?? 0) - (m.columns[1] ?? 1)),
          `${where}: columns ${m.columns.join(" / ")}`,
        ).toBeLessThan(0.5);
      } else {
        // From 640 px the buttons wrap at their content width.
        expect(m.display, where).toBe("flex");
      }
    }
  }

  // The selected-compartment card: "Put something here" is as wide as the pair above it.
  await page.setViewportSize({ width: 390, height: 900 });
  await app.visit(`/places/${box.box.code}?cell=B1`);
  const open = page.getByRole("link", { name: "Open", exact: true });
  const takeOut = page.getByRole("button", { name: "Take out 1" });
  const put = page.getByRole("button", { name: "Put something here" });
  await expect(put).toBeVisible();
  const [o, t, p] = await Promise.all([
    open.boundingBox(),
    takeOut.boundingBox(),
    put.boundingBox(),
  ]);
  if (!o || !t || !p) throw new Error("no boxes");
  expect(Math.abs(p.width - (t.x + t.width - o.x))).toBeLessThan(1.5);
  expect(p.height).toBeGreaterThanOrEqual(44);
  expect(Math.abs(p.x - o.x)).toBeLessThan(1.5);

  // The Edit button opens and closes the edit panel, and says so in its name.
  await app.visit(`/places/${room.code}`);
  await app.hydrated();
  await page.getByRole("button", { name: "Edit place" }).click();
  await expect(
    page.getByRole("heading", { name: "Archive or delete" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Done editing" }).click();
  await expect(
    page.getByRole("heading", { name: "Archive or delete" }),
  ).toHaveCount(0);
});

test("an expanded drawer's Open row is a link row: label, chevron, 44 px or more, the whole row", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/places");
  const cabinet = await createPlace(app.api, {
    kind: "cabinet",
    name: `Cabinet ${id}`,
  });
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: `Drawer ${id}`,
    parentId: cabinet.id,
  });
  await createItem(app.api, {
    kind: "tool",
    name: `Hex driver ${id}`,
    placement: { locationId: drawer.id, quantity: 1 },
  });
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await app.visit(`/places/${cabinet.code}`);
    const link = page.getByRole("link", { name: `Open Drawer ${id}` });
    await expect(link).toBeVisible();
    const row = await link.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const list = el.closest("ul")?.getBoundingClientRect();
      return {
        height: box.height,
        width: box.width,
        listWidth: list?.width ?? 0,
        chevron: Boolean(el.querySelector("svg.lucide-chevron-right")),
        chevronRight: (() => {
          const svg = el.querySelector("svg")?.getBoundingClientRect();
          return svg ? box.right - svg.right : -1;
        })(),
      };
    });
    expect(row.height, `${width} px`).toBeGreaterThanOrEqual(44);
    expect(row.chevron).toBe(true);
    // The link is the whole row, and its chevron sits at the right edge.
    expect(Math.abs(row.width - row.listWidth)).toBeLessThan(1.5);
    expect(row.chevronRight).toBeLessThan(20);
    await link.click();
    await expect(page).toHaveURL(new RegExp(`/places/${drawer.code}`));
  }
});

test("deleting a place: the card and the API tell the same true thing, and the advice works", async ({
  app,
  page,
  baseURL,
}) => {
  const id = tag();
  await app.signIn("/places");
  const room = await createPlace(app.api, {
    kind: "room",
    name: `Room ${id}`,
  });
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Shelf ${id}`,
    parentId: room.id,
  });
  const elsewhere = await createPlace(app.api, {
    kind: "shelf",
    name: `Elsewhere ${id}`,
    parentId: room.id,
  });
  // The item lives on the shelf but none is in stock there: an assigned item.
  const item = await createItem(app.api, {
    name: `Washer ${id}`,
    placement: { locationId: shelf.id, quantity: 0 },
  });

  // The API refuses, in the same words the screen uses, and offers archive too.
  const refused = await page.request.delete(`/api/v1/locations/${shelf.id}`, {
    headers: { origin: baseURL as string },
  });
  expect(refused.status()).toBe(409);
  const body = await refused.json();
  expect(body.error.message).toBe(
    `Cannot delete "Shelf ${id}": it has an item assigned to it. Move the item assigned to it to another place first, then it can be deleted. Or archive it instead.`,
  );
  expect(body.error.details).toMatchObject({
    archive: true,
    next: "unassign",
    stockOnHand: false,
  });

  // The screen offers both buttons; Delete opens a warning that says the same.
  await app.visit(`/places/${shelf.code}`);
  await page.getByRole("button", { name: "Edit place" }).click();
  await expect(page.getByRole("button", { name: "Archive" })).toBeVisible();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  const warning = page.getByRole("dialog", {
    name: `Shelf ${id} cannot be deleted`,
  });
  await expect(
    warning.getByText("It has an item assigned to it.", { exact: false }),
  ).toBeVisible();
  await expect(
    warning.getByText(
      "Move the item assigned to it to another place first, then it can be deleted.",
      { exact: false },
    ),
  ).toBeVisible();
  await expect(warning.getByText(/holds stock|stock history/)).toHaveCount(0);
  await expect(
    warning.getByRole("button", { name: "Archive instead" }),
  ).toBeVisible();
  await warning.getByRole("button", { name: "Close" }).click();
  await expect(warning).toBeHidden();

  // Follow the advice: move the item to another place from its own page.
  await app.visit(`/i/${item.code}`);
  await page.getByRole("button", { name: "Move", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Move" });
  await choosePlace(sheet, {
    label: "Move to",
    search: `Elsewhere ${id}`,
    result: "Shelf",
  });
  await sheet.getByRole("button", { name: "Move", exact: true }).click();
  await expect(toast(page, /Moved/)).toBeVisible();
  expect(elsewhere.id).toBeTruthy();

  // Now the card offers Delete, and it works.
  await app.visit(`/places/${shelf.code}`);
  await page.getByRole("button", { name: "Edit place" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: `Delete Shelf ${id}?` });
  await confirm.getByRole("button", { name: "Delete" }).click();
  await expect(toast(page, `Deleted Shelf ${id}.`)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/places/${room.code}`));
});
