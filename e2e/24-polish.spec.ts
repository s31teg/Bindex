import type { Locator } from "@playwright/test";
import { cell, createBox, createItem, createPlace, tag } from "./support/data";
import { type Api, expect, test } from "./support/test";

/**
 * Flow 24: the Location card of the item page, measured with the boxes the
 * browser lays out. The path ("Office / Shelf A / Box 01 / B2") and the Move
 * button used to be arranged by a fixed width: at 390 px the path wrapped
 * beside Move ("Office / Shelf A" on one line and "/ Box 01 / B2" on the next).
 * Now space decides: when the whole path fits on one line beside Move they
 * share the line; when it does not the path takes a line of its own at the
 * card's full width and Move goes below it, at the left.
 */

type Box = { l: number; r: number; t: number; b: number };

/** The path's steps, the Move button, the row and the card, as boxes. */
async function measure(nav: Locator) {
  return nav.evaluate((el) => {
    const rect = (e: Element): Box => {
      const r = e.getBoundingClientRect();
      return { l: r.left, r: r.right, t: r.top, b: r.bottom };
    };
    const row = el.parentElement as HTMLElement;
    const card = row.parentElement as HTMLElement;
    const move = [...row.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === "Move",
    );
    return {
      steps: [...el.querySelectorAll("li")].map((li) => ({
        text: li.textContent ?? "",
        box: rect(li),
      })),
      nav: rect(el),
      move: move ? rect(move) : null,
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
  await link.scrollIntoViewIfNeeded();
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

/** A room, a shelf, a box and a compartment, as seeded: "Office / Shelf A / Box 01 / B2". */
async function makeItem(api: Api) {
  const room = await createPlace(api, {
    kind: "room",
    name: `Off${tag().slice(-3)}`,
  });
  const shelf = await createPlace(api, {
    kind: "shelf",
    name: "Shelf A",
    parentId: room.id,
  });
  const box = await createBox(api, {
    name: "Box 01",
    rows: 2,
    cols: 2,
    parentId: shelf.id,
  });
  return createItem(api, {
    name: `Insert ${tag()}`,
    placement: { locationId: cell(box, "B2").id, quantity: 8 },
  });
}

/** What every width must hold: whole, inside the card, nothing over anything. */
async function checkWhole(nav: Locator, where: string) {
  const m = await measure(nav);
  expect(m.move, `${where}: Move`).not.toBeNull();
  const move = m.move as Box;
  for (const step of m.steps) {
    expect(step.box.l, `${where}: "${step.text}" left`).toBeGreaterThanOrEqual(
      m.card.l - 0.5,
    );
    expect(step.box.r, `${where}: "${step.text}" right`).toBeLessThanOrEqual(
      m.card.r + 0.5,
    );
    expect(overlap(step.box, move), `${where}: "${step.text}" over Move`).toBe(
      false,
    );
  }
  for (const [i, a] of m.steps.entries()) {
    for (const b of m.steps.slice(i + 1)) {
      expect(
        overlap(a.box, b.box),
        `${where}: "${a.text}" over "${b.text}"`,
      ).toBe(false);
    }
  }
  expect(move.r, `${where}: Move inside the card`).toBeLessThanOrEqual(
    m.card.r + 0.5,
  );
  expect(m.overflow, `${where}: the page scrolls sideways`).toBeLessThanOrEqual(
    0,
  );
  for (const link of await nav.locator("a").all()) {
    const hit = await targetMisses(link);
    expect(hit.height, `${where}: "${hit.name}" height`).toBeGreaterThanOrEqual(
      44,
    );
    expect(hit.misses, `${where}: "${hit.name}" target`).toEqual([]);
  }
  return m;
}

/** Every step has the same top: the whole path is one line. */
function expectOneLine(m: Awaited<ReturnType<typeof measure>>, where: string) {
  const top = (m.steps[0] as { box: Box }).box.t;
  for (const step of m.steps) {
    expect(
      Math.abs(step.box.t - top),
      `${where}: "${step.text}" is on another line`,
    ).toBeLessThanOrEqual(1);
  }
}

for (const width of [320, 390]) {
  test(`${width} px: the path takes a line of its own and Move goes below it, at the left`, async ({
    app,
    page,
  }) => {
    await app.signIn("/inventory");
    const item = await makeItem(app.api);
    await page.setViewportSize({ width, height: 800 });
    await app.visit(`/i/${item.code}`);
    const nav = page.locator('nav[aria-label^="Location"]').first();
    await expect(nav).toBeVisible();
    const m = await checkWhole(nav, `${width} px`);
    const move = m.move as Box;
    // Below the path, never beside it, flush with the path's left edge.
    expect(
      move.t,
      `${width} px: Move is below the path`,
    ).toBeGreaterThanOrEqual(m.nav.b - 0.5);
    expect(
      Math.abs(move.l - (m.steps[0] as { box: Box }).box.l),
      `${width} px: Move is left-aligned with the path`,
    ).toBeLessThanOrEqual(1);
    if (width === 390) {
      // 390 px: the whole path fits on one line; it is not wrapped beside Move.
      expectOneLine(m, "390 px");
    }
  });
}

test.describe("desktop, 1440 px", () => {
  test.use({
    isMobile: false,
    hasTouch: false,
    deviceScaleFactor: 1,
    viewport: { width: 1440, height: 900 },
  });

  test("the path is on one line and Move is beside it, at the right", async ({
    app,
    page,
  }) => {
    await app.signIn("/inventory");
    const item = await makeItem(app.api);
    await app.visit(`/i/${item.code}`);
    const nav = page.locator('nav[aria-label^="Location"]').first();
    await expect(nav).toBeVisible();
    const m = await checkWhole(nav, "1440 px");
    const move = m.move as Box;
    expectOneLine(m, "1440 px");
    const last = (m.steps.at(-1) as { box: Box }).box;
    expect(move.l, "1440 px: Move is beside the path").toBeGreaterThanOrEqual(
      last.r,
    );
    expect(
      move.t < m.nav.b && move.b > m.nav.t,
      "1440 px: Move shares the path's line",
    ).toBe(true);
    // At the right end of the card's row.
    expect(
      m.row.r - move.r,
      "1440 px: Move is at the right",
    ).toBeLessThanOrEqual(1);
  });
});
