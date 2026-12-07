import type { Page } from "@playwright/test";
import { createBox, createPlace, tag } from "./support/data";
import { visitHeld } from "./support/held-visit";
import { leave, trackRequests } from "./support/quiet-page";
import { type App, expect, test } from "./support/test";

/**
 * Flow 64 on a desktop (1440 x 900): /places with no place open is one column
 * per top-level place on a grid, with no tree column (design-spec amendment 55,
 * screens.md D16). Data is made through the API with names of its own, as the
 * database is shared with the other specs.
 */

const columns = (page: Page) => page.locator("[data-place-columns] > li");
const treeColumn = (page: Page) =>
  page.locator('aside[aria-label="Place tree"]');

type Rect = { left: number; top: number; width: number; bottom: number };

const rects = (page: Page): Promise<Rect[]> =>
  columns(page).evaluateAll((items) =>
    items.map((li) => {
      const r = li.getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, bottom: r.bottom };
    }),
  );

const edges = (list: Rect[]) => new Set(list.map((r) => Math.round(r.left)));

async function noSidewaysOverflow(page: Page) {
  const over = await page.evaluate(() => {
    const ul = document.querySelector("[data-place-columns]");
    return {
      page:
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
      list: ul ? ul.scrollWidth - ul.clientWidth : 0,
    };
  });
  expect(over.page).toBeLessThanOrEqual(0);
  expect(over.list).toBeLessThanOrEqual(0);
}

async function arrange(app: App, id: string) {
  const garage = await createPlace(app.api, {
    kind: "room",
    name: `Garage ${id}`,
  });
  const rack = await createPlace(app.api, {
    kind: "shelf",
    name: `Wall rack ${id}`,
    parentId: garage.id,
  });
  await createBox(app.api, {
    name: `Box ${id}`,
    rows: 1,
    cols: 2,
    parentId: rack.id,
  });
  await createPlace(app.api, { kind: "room", name: `Office ${id}` });
  await createBox(app.api, {
    name: `Loose box ${id}`,
    rows: 1,
    cols: 2,
  });
  const bag = await createPlace(app.api, {
    kind: "storage_box",
    name: `Bag crate ${id}`,
  });
  return { garage, bag };
}

test.describe("Places overview, 1440", () => {
  test("1440: each top-level place is a column, and there is no tree column", async ({
    app,
    page,
  }) => {
    const id = tag();
    await app.signIn("/inventory");
    await arrange(app, id);
    await app.visit("/places");
    await expect(columns(page).first()).toBeVisible();

    await expect(
      page.getByRole("complementary", { name: "Place tree" }),
    ).toHaveCount(0);
    await expect(treeColumn(page)).toBeHidden();
    await expect(page.locator("h1:visible")).toHaveText("Places");

    const heading = page.getByRole("heading", {
      level: 2,
      name: new RegExp(`^Room Garage ${id}, `),
    });
    await expect(heading).toBeVisible();
    const garage = columns(page).filter({ has: heading });
    await expect(garage).toHaveCount(1);
    for (const name of [`Wall rack ${id}`, `Box ${id}`]) {
      const link = page.getByRole("link", { name: new RegExp(`${name}, `) });
      await expect(
        garage.getByRole("link", { name: new RegExp(`${name}, `) }),
      ).toHaveCount(1);
      await expect(
        columns(page)
          .filter({ hasNot: heading })
          .getByRole("link", { name: new RegExp(`${name}, `) }),
      ).toHaveCount(0);
      await expect(link.first()).toBeVisible();
    }

    await expect(
      page.getByRole("heading", {
        level: 2,
        name: new RegExp(`Loose box ${id}`),
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: new RegExp(`Bag crate ${id}`),
      }),
    ).toBeVisible();
    // Rooms come before everything else.
    const isRoom = await columns(page).evaluateAll((items) =>
      items.map((li) =>
        /^Room /.test(
          li.querySelector("h2 a")?.getAttribute("aria-label") ?? "",
        ),
      ),
    );
    expect(isRoom.join(",")).toBe(
      [...isRoom].sort((a, b) => Number(b) - Number(a)).join(","),
    );

    const list = await rects(page);
    expect(edges(list).size).toBe(3);
    for (const r of list) {
      expect(Math.abs(r.width - list[0].width)).toBeLessThanOrEqual(1);
      expect(r.width).toBeGreaterThanOrEqual(288);
      expect(r.width).toBeLessThanOrEqual(440);
    }
    for (let i = 3; i < list.length; i++) {
      expect(list[i].top).toBeGreaterThanOrEqual(list[i - 3].bottom + 15);
    }
    await noSidewaysOverflow(page);

    await expect(
      page.locator("a.bg-accent:visible, button.bg-accent:visible"),
    ).toHaveCount(1);
    await expect(
      page.locator("a.bg-accent:visible, button.bg-accent:visible"),
    ).toHaveText("Add place");
    await expect(page.locator("main [aria-current]")).toHaveCount(0);
    await expect(page.getByText("Choose a place")).toHaveCount(0);
    const levels = await page
      .locator("main h1, main h2, main h3, main h4")
      .evaluateAll((hs) =>
        hs.filter((h) => h.getClientRects().length > 0).map((h) => h.tagName),
      );
    expect(levels[0]).toBe("H1");
    expect(levels.slice(1).every((l) => l === "H2")).toBe(true);
  });

  test("columns per row at 1024, 1440 and 1920; the phone's list at 1023", async ({
    app,
    page,
  }) => {
    const id = tag();
    await app.signIn("/inventory");
    for (let i = 0; i < 5; i++) {
      await createPlace(app.api, { kind: "room", name: `Room ${i} ${id}` });
    }
    for (const [width, height, count] of [
      [1024, 768, 2],
      [1440, 900, 3],
      [1920, 1080, 5],
    ] as const) {
      await page.setViewportSize({ width, height });
      await app.visit("/places");
      await expect(columns(page).first()).toBeVisible();
      const list = await rects(page);
      expect(edges(list).size).toBe(count);
      for (const r of list) {
        expect(r.width).toBeGreaterThanOrEqual(288);
        expect(r.width).toBeLessThanOrEqual(440);
      }
      await noSidewaysOverflow(page);
      await expect(treeColumn(page)).toBeHidden();
    }
    await page.setViewportSize({ width: 1023, height: 768 });
    await app.visit("/places");
    await expect(page.locator("[data-place-columns]")).toBeHidden();
    const nav = page.getByRole("navigation", { name: "Places" });
    await expect(nav).toHaveCount(1);
    await expect(nav.locator("div.rounded-lg")).toHaveCount(1);
  });

  test("a long name never widens its column", async ({ app, page }) => {
    const id = tag();
    await app.signIn("/inventory");
    const long = `Workbench${"W".repeat(60)}${id}`;
    const room = await createPlace(app.api, {
      kind: "room",
      name: long,
      notes: `Socket head cap screws ${id}`,
    });
    await createPlace(app.api, {
      kind: "shelf",
      name: `S${"X".repeat(59)}`,
      parentId: room.id,
    });
    await createPlace(app.api, { kind: "room", name: `Other ${id}` });
    await app.visit("/places");
    const heading = page.getByRole("heading", {
      level: 2,
      name: new RegExp(long),
    });
    await expect(heading).toBeVisible();
    const mine = columns(page).filter({ has: heading });
    const list = await rects(page);
    const own = await mine.evaluate((li) => li.getBoundingClientRect().width);
    for (const r of list)
      expect(Math.abs(r.width - own)).toBeLessThanOrEqual(1);
    const cut = await mine
      .locator("h2 .type-body-strong .truncate")
      .evaluate((el) => el.scrollWidth > el.clientWidth);
    expect(cut).toBe(true);
    await noSidewaysOverflow(page);
  });

  test("a place's page has the tree column; /places has none", async ({
    app,
    page,
  }) => {
    const id = tag();
    await app.signIn("/inventory");
    await arrange(app, id);
    await app.visit("/places");
    await app.hydrated();
    await columns(page)
      .getByRole("heading", {
        level: 2,
        name: new RegExp(`^Room Garage ${id}, `),
      })
      .getByRole("link")
      .click();
    await expect(page).toHaveURL(/\/places\/[^/]+$/);
    const tree = page.getByRole("complementary", { name: "Place tree" });
    await expect(tree).toBeVisible();
    await expect(tree.locator('[aria-current="true"]')).toHaveAttribute(
      "aria-label",
      new RegExp(`^Room Garage ${id}, `),
    );
    await page.getByRole("link", { name: "Back to Places" }).first().click();
    await expect(page).toHaveURL(/\/places$/);
    await expect(
      page.getByRole("complementary", { name: "Place tree" }),
    ).toHaveCount(0);
    await expect(columns(page).first()).toBeVisible();
    const left = await columns(page)
      .first()
      .evaluate((li) => li.getBoundingClientRect().left);
    const host = await page
      .locator("[data-places-overview]")
      .evaluate((el) => el.getBoundingClientRect().left);
    expect(Math.abs(left - host)).toBeLessThanOrEqual(1);
  });

  test("no tree column while the page streams", async ({ app, page }) => {
    const id = tag();
    await app.signIn("/inventory");
    await arrange(app, id);
    let before = 0;
    const requests = trackRequests(page);
    await visitHeld(
      app,
      page,
      "/places",
      [{ pattern: "data-place-columns", at: "start" }],
      async () => {
        const first = columns(page).first();
        await expect(first).toBeVisible();
        const left = await first.evaluate(
          (li) => li.getBoundingClientRect().left,
        );
        expect(Math.abs(left - before)).toBeLessThanOrEqual(0.5);
        await app.check();
        await leave(page, requests);
      },
      {
        beforeRelease: async () => {
          const blocks = page.locator(
            "[data-places-overview] [data-skeleton]:visible",
          );
          await expect(blocks.first()).toBeVisible();
          await expect(treeColumn(page)).toBeHidden();
          before = await blocks
            .first()
            .evaluate((el) => el.getBoundingClientRect().left);
        },
      },
    );
  });

  test("keyboard: Tab goes down a column, then to the next one", async ({
    app,
    page,
  }) => {
    const id = tag();
    await app.signIn("/inventory");
    const room = await createPlace(app.api, {
      kind: "room",
      name: `Tab room ${id}`,
    });
    for (const n of [1, 2]) {
      await createPlace(app.api, {
        kind: "shelf",
        name: `Tab shelf ${n} ${id}`,
        parentId: room.id,
      });
    }
    await createPlace(app.api, { kind: "room", name: `Tab next ${id}` });
    await app.visit("/places");
    await app.hydrated();
    const mine = columns(page).filter({ hasText: `Tab room ${id}` });
    await expect(mine).toHaveCount(1);
    const last = mine.getByRole("link").last();
    await last.focus();
    await page.keyboard.press("Tab");
    const next = await page.evaluate(() => {
      const el = document.activeElement;
      const li = el?.closest("[data-place-column]");
      return {
        inColumn: !!li,
        first: li?.querySelector("a") === el,
        text: li?.textContent ?? "",
      };
    });
    expect(next.inColumn).toBe(true);
    expect(next.first).toBe(true);
    expect(next.text).not.toContain(`Tab room ${id}`);
    await page.keyboard.press("Shift+Tab");
    await expect(last).toBeFocused();
  });

  test("a chevron folds a column", async ({ app, page }) => {
    const id = tag();
    await app.signIn("/inventory");
    await arrange(app, id);
    await app.visit("/places");
    await app.hydrated();
    const mine = columns(page).filter({
      has: page.getByRole("heading", {
        level: 2,
        name: new RegExp(`^Room Garage ${id}, `),
      }),
    });
    const rack = mine.getByRole("link", {
      name: new RegExp(`Wall rack ${id}, `),
    });
    await expect(rack).toBeVisible();
    const others = async () =>
      (await rects(page)).map((r) => Math.round(r.bottom - r.top));
    const before = await others();
    await mine
      .getByRole("button", { name: `Hide places inside Garage ${id}` })
      .click();
    await expect(rack).toHaveCount(0);
    await expect(
      mine.getByRole("button", { name: `Show places inside Garage ${id}` }),
    ).toBeVisible();
    const after = await others();
    const own = await columns(page).evaluateAll(
      (items, key) => items.findIndex((li) => li.textContent?.includes(key)),
      `Garage ${id}`,
    );
    expect(after.filter((_, i) => i !== own)).toEqual(
      before.filter((_, i) => i !== own),
    );
    await mine
      .getByRole("button", { name: `Show places inside Garage ${id}` })
      .click();
    await expect(rack).toBeVisible();
  });
});
