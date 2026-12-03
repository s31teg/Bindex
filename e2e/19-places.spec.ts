import type { Page } from "@playwright/test";
import { cell, createBox, createItem, createPlace, tag } from "./support/data";
import { expect, test } from "./support/test";
import { choosePlace, toast } from "./support/ui";

/**
 * Flow 19: a place page's Add here and its row of three, and removing a place.
 *
 * Every kind of place ends in one row of three equal buttons, Print, Check and
 * Edit, and has one "Add here" (a bar above the tab bar on a phone, beside the
 * title from 1024 px; design-spec amendment 50). The row measures its own width:
 * narrower than 31rem (496 px) it is three equal columns with the short words
 * and the icons, from 31rem one line of full words, and under 17.5rem (280 px)
 * the icons go and the words stay. A button's padding is 6 px below 31rem and
 * 16 px from it. No label is clipped, wrapped or spilling into its padding, and
 * every button is 44 px tall. The "Archive or delete" card always offers both
 * buttons; one that cannot do its job opens a warning that says what is true,
 * and the advice it gives works.
 */

type Metrics = {
  display: string;
  columns: number[];
  width: number;
  buttons: {
    name: string;
    visible: string;
    clientWidth: number;
    scrollWidth: number;
    clientHeight: number;
    scrollHeight: number;
    height: number;
    top: number;
    hasIcon: boolean;
    paddingLeft: string;
    /** The content's room inside the button's border: left and right, rounded. */
    left: number;
    right: number;
  }[];
};

/** The row's own numbers: layout, and for each button whether its content fits inside its padding. */
async function actionMetrics(page: Page): Promise<Metrics> {
  return page.evaluate(() => {
    const row = document.querySelector<HTMLElement>("[data-place-actions]");
    if (!row) throw new Error("no [data-place-actions] row on the page");
    const style = getComputedStyle(row);
    const buttons = [
      ...row.querySelectorAll<HTMLElement>(":scope > :is(a, button)"),
    ].map((el) => {
      const box = el.getBoundingClientRect();
      // Content centred in an inline-flex button can spill into both paddings
      // without growing scrollWidth: measure where the contents really are.
      const range = document.createRange();
      range.selectNodeContents(el);
      const inner = range.getBoundingClientRect();
      return {
        name: el.getAttribute("aria-label") ?? (el.textContent ?? "").trim(),
        visible: el.innerText.trim(),
        clientWidth: el.clientWidth,
        scrollWidth: el.scrollWidth,
        clientHeight: el.clientHeight,
        scrollHeight: el.scrollHeight,
        height: box.height,
        top: Math.round(box.top),
        hasIcon: [...el.querySelectorAll("svg")].some(
          (svg) => svg.getClientRects().length > 0,
        ),
        paddingLeft: getComputedStyle(el).paddingLeft,
        left: Math.round(inner.left - box.left),
        right: Math.round(box.right - inner.right),
      };
    });
    return {
      display: style.display,
      columns: style.gridTemplateColumns
        .split(" ")
        .map((c) => Number.parseFloat(c))
        .filter((c) => !Number.isNaN(c)),
      width: row.getBoundingClientRect().width,
      buttons,
    };
  });
}

test("place pages: Add here and one row of three, never clipped, from 246 to 768 px", async ({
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

  const place = ["Print place label", "Start stock check", "Edit place"];
  const pages: { name: string; path: string; names: string[] }[] = [
    { name: "room", path: `/places/${room.code}`, names: place },
    { name: "shelf", path: `/places/${shelf.code}`, names: place },
    { name: "cabinet", path: `/places/${cabinet.code}`, names: place },
    { name: "drawer", path: `/places/${drawer.code}`, names: place },
    {
      name: "organiser box",
      path: `/places/${box.box.code}`,
      names: ["Print box label", "Start stock check", "Edit box"],
    },
  ];

  // 246 and 300 px are a 320 and a 390 px phone with the page at 130 %.
  for (const width of [246, 300, 311, 312, 320, 360, 390, 527, 528, 768]) {
    await page.setViewportSize({ width, height: 900 });
    for (const kind of pages) {
      const where = `${kind.name} at ${width} px`;
      await app.visit(kind.path);
      await expect(page.locator("[data-place-actions]")).toBeVisible();
      const m = await actionMetrics(page);

      // The same three buttons on every kind of place, with today's names.
      expect(
        m.buttons.map((b) => b.name),
        `${where}: names`,
      ).toEqual(kind.names);

      // The row measures its own width: three equal columns below 496 px, one line from it.
      if (m.width < 496) {
        expect(m.display, where).toBe("grid");
        expect(m.columns, where).toHaveLength(3);
        expect(
          Math.max(...m.columns) - Math.min(...m.columns),
          `${where}: columns ${m.columns.join(" / ")}`,
        ).toBeLessThan(0.5);
        expect(
          m.buttons.map((b) => b.visible),
          `${where}: short words`,
        ).toEqual(["Print", "Check", "Edit"]);
      } else {
        expect(m.display, where).toBe("flex");
        expect(
          m.buttons.map((b) => b.visible),
          `${where}: full words`,
        ).toEqual([kind.names[0], "Start stock check", "Edit"]);
        expect(
          new Set(m.buttons.map((b) => b.top)).size,
          `${where}: on one line`,
        ).toBe(1);
      }
      for (const b of m.buttons) {
        const label = `${where}: "${b.name}"`;
        // Under 280 px the icons go and the words stay; from it every button has one.
        expect(b.hasIcon, `${label} icon`).toBe(m.width >= 280);
        // The padding is 6 px below 496 px and the button's own 16 px from it: the container variants took effect.
        expect(b.paddingLeft, `${label} padding`).toBe(
          m.width < 496 ? "6px" : "16px",
        );
        // The content stands inside the padding, not over it, and fits the button.
        expect(b.left, `${label} content inset left`).toBeGreaterThanOrEqual(4);
        expect(b.right, `${label} content inset right`).toBeGreaterThanOrEqual(
          4,
        );
        expect(b.scrollWidth, `${label} clipped`).toBeLessThanOrEqual(
          b.clientWidth,
        );
        expect(b.scrollHeight, `${label} wrapped`).toBeLessThanOrEqual(
          b.clientHeight,
        );
        expect(Math.abs(b.height - 44), `${label} height`).toBeLessThan(0.5);
      }

      // The bar: Add here alone, 52 px, the page's one primary.
      const bar = page.locator("[data-bar]:visible");
      await expect(bar, `${where}: one bar`).toHaveCount(1);
      await expect(bar.getByRole("button")).toHaveCount(1);
      const add = bar.getByRole("button", { name: "Add here", exact: true });
      await expect(add, `${where}: Add here is primary`).toHaveClass(
        /\bbg-accent\b/,
      );
      const addBox = await add.boundingBox();
      if (!addBox) throw new Error(`${where}: no Add here box`);
      expect(Math.abs(addBox.height - 52), `${where}: bar height`).toBeLessThan(
        0.5,
      );
      expect(
        Math.abs(addBox.width - (width - 32)),
        `${where}: Add here fills the bar`,
      ).toBeLessThan(0.5);

      // At the very bottom the row stands clear of the bar.
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      const rowBottom = await page
        .locator("[data-place-actions]")
        .evaluate((el) => el.getBoundingClientRect().bottom);
      const barTop = await bar.evaluate((el) => el.getBoundingClientRect().top);
      expect(
        barTop - rowBottom,
        `${where}: the row is clear of the bar`,
      ).toBeGreaterThanOrEqual(15);
    }
  }

  // The selected-compartment card: "Put something here" is as wide as the pair above it.
  await page.setViewportSize({ width: 390, height: 900 });
  await app.visit(`/places/${box.box.code}?cell=B1`);
  const open = page.getByRole("link", { name: /^Open / });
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

  // The Edit button opens and closes the edit panel, says so in its name, and the bar is away while it is open.
  await app.visit(`/places/${room.code}`);
  await app.hydrated();
  await expect(page.locator("[data-bar]")).toHaveCount(1);
  await page.getByRole("button", { name: "Edit place" }).click();
  await expect(
    page.getByRole("heading", { name: "Archive or delete" }),
  ).toBeVisible();
  await expect(page.locator("[data-bar]")).toHaveCount(0);
  await page.getByRole("button", { name: "Done editing" }).click();
  await expect(
    page.getByRole("heading", { name: "Archive or delete" }),
  ).toHaveCount(0);
  await expect(page.locator("[data-bar]")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Edit place" })).toBeFocused();
});

test("a place row in the tree is heard as one phrase: the kind said once, a comma straight after the name and before the counts, no space before a comma", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/places");
  const room = await createPlace(app.api, {
    kind: "room",
    name: `Garage ${id}`,
  });
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: "Drawer 1",
    parentId: room.id,
    notes: `Drivers ${id}`,
  });
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Shelf ${id}`,
    parentId: room.id,
  });
  await createItem(app.api, {
    name: `Tape ${id}`,
    placement: { locationId: shelf.id, quantity: 2 },
  });
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    await app.visit("/places");
    const named = (code: string | null) =>
      page.locator(`a[href="/places/${code}"]`).filter({ visible: true });
    const at = `${viewport.width} px`;
    // "Drawer Drawer 1 , Drivers Empty" before: the kind twice and a space before each comma.
    await expect(named(drawer.code), at).toHaveAccessibleName(
      `Drawer 1, Drivers ${id}, Empty`,
    );
    await expect(named(room.code), at).toHaveAccessibleName(
      new RegExp(`^Room Garage ${id}, 1 item$`),
    );
    await expect(named(shelf.code), at).toHaveAccessibleName(
      `Shelf ${id}, 1 item`,
    );
  }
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
