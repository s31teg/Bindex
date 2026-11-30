import {
  addRun,
  ButtonRows,
  begin,
  boxScreen,
  inventoryPanel,
  itemMenu,
  itemPage,
  placeSheets,
  printerPage,
  wayForwardScreens,
} from "./support/button-rows-states";
import { expect, test } from "./support/test";

/**
 * Flow 91 on a desktop: 1440 x 900, then the same states again at 1024 x 768,
 * where the action bar is static in the page and the docked panel is drawn.
 * The twin of 91-button-rows.spec.ts (the phone's, 390 px); the rule is
 * design-spec amendment 40 and the checker e2e/support/button-rows.ts. Only the
 * fake printer is used and no print button is pressed.
 */

const WIDTHS = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
] as const;

type Group = (typeof groups)[number];
const groups = [
  ["the printer page: the Test card and the Calibrate dialog", printerPage],
  ["the item page's More actions: menu, Archive, Delete", itemMenu],
  [
    "the item page: bar, label block, Set count, Move, Add store link",
    itemPage,
  ],
  ["the inventory panel at rest, then Move", inventoryPanel],
  ["Add place and Add organiser box", placeSheets],
  ["a box: Put something here and the label popup", boxScreen],
  ["Add a run: Change to, a compartment that holds, another box", addRun],
] as const;

for (const [name, states] of groups as readonly Group[]) {
  test(`desktop: ${name}`, async ({ app, page }) => {
    const scene = await begin(app);
    const rows = new ButtonRows();
    for (const size of WIDTHS) {
      await page.setViewportSize(size);
      await states({ app, scene, rows });
    }
    expect(rows.looked).toBeGreaterThan(0);
    expect(rows.problems).toEqual([]);
  });
}

test("desktop: the bar-less screens end in a 52 px way forward", async ({
  app,
  page,
  browser,
  baseURL,
}) => {
  const scene = await begin(app);
  const rows = new ButtonRows();
  for (const size of WIDTHS) {
    await page.setViewportSize(size);
    await wayForwardScreens({ app, scene, rows }, browser, {
      baseURL: String(baseURL),
      phone: false,
    });
  }
  expect(rows.looked).toBeGreaterThan(0);
  expect(rows.problems).toEqual([]);
});
