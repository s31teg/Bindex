import type { Locator } from "@playwright/test";
import { cell, createBox, createItem, createPlace, tag } from "./support/data";
import { type Api, expect, test } from "./support/test";

/**
 * Flow 25: the item page of a part kept in several places, measured with the
 * boxes the browser lays out. Each place has a card with the path and that
 * place's quantity. They used to sit in a row with a shrinking path, so at
 * 320 to 375 px the path wrapped inside itself beside the quantity
 * ("Garage / Wall rack" on one line, "/ Box V1 / B1" on the next) although the
 * whole path would fit on a line of its own. Now space decides, as it does for
 * the single-place Location card (flow 24): when the whole path fits beside the
 * quantity they share the line; when it does not the path takes a line of its
 * own and the quantity goes below it, at the right end of the card. The path
 * wraps inside itself only when it is longer than the card.
 */

type Box = { l: number; r: number; t: number; b: number };

/** The path's steps and the quantity of one place's card, the row and the card, as boxes. */
async function measure(nav: Locator) {
  return nav.evaluate((el) => {
    const rect = (e: Element): Box => {
      const r = e.getBoundingClientRect();
      return { l: r.left, r: r.right, t: r.top, b: r.bottom };
    };
    const row = el.parentElement as HTMLElement;
    const card = row.parentElement as HTMLElement;
    const qty = el.nextElementSibling as HTMLElement;
    return {
      steps: [...el.querySelectorAll("li")].map((li) => ({
        text: li.textContent ?? "",
        box: rect(li),
      })),
      nav: rect(el),
      qty: rect(qty),
      qtyText: qty.textContent ?? "",
      row: rect(row),
      card: rect(card),
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
}

/**
 * Whether each link's 44 x 44 px target is its own: the element under the
 * pointer at the target's edges, 1 px inside, is the link or inside it.
 */
async function targetMisses(link: Locator) {
  // Centred, so a card low on the page is clear of the fixed action bar.
  await link.evaluate((a) => a.scrollIntoView({ block: "center" }));
  return link.evaluate((a) => {
    const text = document.createRange();
    text.selectNodeContents(a);
    const t = text.getBoundingClientRect();
    const box = a.getBoundingClientRect();
    const width = Math.max(44, t.width);
    const cx = (t.left + t.right) / 2;
    const cy = (box.top + box.bottom) / 2;
    const left = cx - width / 2 + 1;
    const right = cx + width / 2 - 1;
    const top = cy - 22 + 1;
    const bottom = cy + 22 - 1;
    const points: [string, number, number][] = [
      ["left", left, cy],
      ["right", right, cy],
      ["top", cx, top],
      ["bottom", cx, bottom],
      ["middle", cx, cy],
      ["top-left", left, top],
      ["top-right", right, top],
      ["bottom-left", left, bottom],
      ["bottom-right", right, bottom],
    ];
    return {
      name: a.textContent ?? "",
      height: box.height,
      misses: points
        .filter(([, x, y]) => {
          const at = document.elementFromPoint(x, y);
          return !(at && a.contains(at));
        })
        .map(([name]) => name),
    };
  });
}

const overlap = (a: Box, b: Box) =>
  a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;

/** A part kept in two compartments of one box: "Garage / Wall rack / Box V1 / B1" and "... / A2". */
async function makeItem(api: Api) {
  const room = await createPlace(api, {
    kind: "room",
    name: `Gar${tag().slice(-3)}`,
  });
  const rack = await createPlace(api, {
    kind: "shelf",
    name: "Wall rack",
    parentId: room.id,
  });
  const box = await createBox(api, {
    name: "Box V1",
    rows: 2,
    cols: 2,
    parentId: rack.id,
  });
  const item = await createItem(api, {
    name: `Insert ${tag()}`,
    placement: { locationId: cell(box, "B1").id, quantity: 12 },
  });
  await api.post("/api/v1/stock/adjust", {
    itemId: item.id,
    locationId: cell(box, "A2").id,
    delta: 5,
    reason: "receive",
  });
  return item;
}

/** One place's card at one width. `fits` is whether the whole path is narrower than the card. */
async function checkCard(nav: Locator, where: string) {
  const m = await measure(nav);
  for (const step of m.steps) {
    expect(step.box.l, `${where}: "${step.text}" left`).toBeGreaterThanOrEqual(
      m.card.l - 0.5,
    );
    expect(step.box.r, `${where}: "${step.text}" right`).toBeLessThanOrEqual(
      m.card.r + 0.5,
    );
    expect(
      overlap(step.box, m.qty),
      `${where}: "${step.text}" over the quantity`,
    ).toBe(false);
  }
  for (const [i, a] of m.steps.entries()) {
    for (const b of m.steps.slice(i + 1)) {
      expect(
        overlap(a.box, b.box),
        `${where}: "${a.text}" over "${b.text}"`,
      ).toBe(false);
    }
  }
  expect(
    m.qty.l,
    `${where}: the quantity inside the card`,
  ).toBeGreaterThanOrEqual(m.card.l - 0.5);
  expect(m.qty.r, `${where}: the quantity inside the card`).toBeLessThanOrEqual(
    m.card.r + 0.5,
  );
  expect(m.overflow, `${where}: the page scrolls sideways`).toBeLessThanOrEqual(
    0,
  );
  // The quantity is always at the right end of the card's row, beside the path or below it.
  expect(
    m.row.r - m.qty.r,
    `${where}: the quantity is at the right`,
  ).toBeLessThanOrEqual(1);
  // The path is as wide as its content, at most the row: narrower than the row
  // means the whole path fits on one line, so it must be on one line.
  const top = (m.steps[0] as { box: Box }).box.t;
  const lines = m.steps.filter((s) => Math.abs(s.box.t - top) > 1).length;
  const fits = m.nav.r - m.nav.l < m.row.r - m.row.l - 1;
  if (fits) {
    expect(lines, `${where}: a path that fits wrapped inside itself`).toBe(0);
  }
  for (const link of await nav.locator("a").all()) {
    const hit = await targetMisses(link);
    expect(hit.height, `${where}: "${hit.name}" height`).toBeGreaterThanOrEqual(
      44,
    );
    expect(hit.misses, `${where}: "${hit.name}" target`).toEqual([]);
  }
  return { ...m, fits, lines };
}

for (const width of [320, 375, 390]) {
  test(`${width} px: every place's path is whole whenever it fits, and the quantity never lies over it`, async ({
    app,
    page,
  }) => {
    await app.signIn("/inventory");
    const item = await makeItem(app.api);
    await page.setViewportSize({ width, height: 800 });
    await app.visit(`/i/${item.code}`);
    const navs = page.locator('nav[aria-label^="Location of"]');
    await expect(navs).toHaveCount(2);
    await expect(navs.first()).toBeVisible();
    await expect(navs.last()).toBeVisible();
    for (const [i, nav] of (await navs.all()).entries()) {
      const where = `${width} px, place ${i + 1}`;
      const m = await checkCard(nav, where);
      if (width === 320) {
        // The path is longer than the card here: it fills the row and wraps
        // inside itself, and the quantity goes below it.
        expect(m.fits, `${where}: the path is wider than the card`).toBe(false);
        expect(
          m.qty.t,
          `${where}: the quantity is below the path`,
        ).toBeGreaterThanOrEqual(m.nav.b - 0.5);
      } else {
        // 375 and 390 px: the whole path fits on a line, so it is one line
        // ("Garage / Wall rack / Box V1 / B1" is never split beside the quantity).
        expect(m.fits, `${where}: the path fits`).toBe(true);
        expect(m.lines, `${where}: the path is one line`).toBe(0);
        if (m.qty.t < m.nav.b - 0.5) {
          // Sharing the line: the quantity is beside the path.
          const last = (m.steps.at(-1) as { box: Box }).box;
          expect(m.qty.l, `${where}: beside the path`).toBeGreaterThanOrEqual(
            last.r,
          );
        }
      }
    }
  });
}

test("375 px: a path that fits alone but not beside the quantity puts the quantity below it, at the right", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const item = await makeItem(app.api);
  await page.setViewportSize({ width: 375, height: 800 });
  await app.visit(`/i/${item.code}`);
  const nav = page.locator('nav[aria-label^="Location of"]').first();
  await expect(nav).toBeVisible();
  const m = await measure(nav);
  // The first place holds 12, the wider number: the path does not fit beside it.
  expect(m.qtyText).toContain("12");
  expect(m.qty.t, "the quantity is below the path").toBeGreaterThanOrEqual(
    m.nav.b - 0.5,
  );
  const top = (m.steps[0] as { box: Box }).box.t;
  for (const step of m.steps) {
    expect(
      Math.abs(step.box.t - top),
      `"${step.text}" is on another line`,
    ).toBeLessThanOrEqual(1);
  }
});

test.describe("desktop, 1440 px", () => {
  test.use({
    isMobile: false,
    hasTouch: false,
    deviceScaleFactor: 1,
    viewport: { width: 1440, height: 900 },
  });

  test("the path is on one line and the quantity is beside it, at the right", async ({
    app,
    page,
  }) => {
    await app.signIn("/inventory");
    const item = await makeItem(app.api);
    await app.visit(`/i/${item.code}`);
    const navs = page.locator('nav[aria-label^="Location of"]');
    await expect(navs).toHaveCount(2);
    await expect(navs.first()).toBeVisible();
    await expect(navs.last()).toBeVisible();
    for (const [i, nav] of (await navs.all()).entries()) {
      const where = `1440 px, place ${i + 1}`;
      const m = await checkCard(nav, where);
      expect(m.lines, `${where}: the path is one line`).toBe(0);
      const last = (m.steps.at(-1) as { box: Box }).box;
      expect(m.qty.l, `${where}: beside the path`).toBeGreaterThanOrEqual(
        last.r,
      );
      expect(
        m.qty.t < m.nav.b && m.qty.b > m.nav.t,
        `${where}: shares the path's line`,
      ).toBe(true);
    }
  });
});
