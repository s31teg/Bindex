import {
  addRun,
  ButtonRows,
  begin,
  boxScreen,
  itemMenu,
  itemPage,
  placeSheets,
  printerPage,
  wayForwardScreens,
} from "./support/button-rows-states";
import { expect, test } from "./support/test";

/**
 * Flow 91 on a phone (390 x 844): buttons that sit side by side share one
 * height, and a button's height follows the place it sits in (design-spec
 * amendment 40): 52 px in an action bar and in a sheet, the label block's
 * print buttons and the stepper's row; 44 px in cards, pages and dialogs; a
 * 52 px way forward only on the bar-less screens the amendment names. The
 * checker is e2e/support/button-rows.ts; the desktop's twin, at 1440 and 1024
 * px, is 91-button-rows-desktop.spec.ts. Only the fake printer is used and no
 * print button is pressed.
 */

type Group = (typeof groups)[number];
const groups = [
  ["the printer page: the Test card and the Calibrate dialog", printerPage],
  ["the item page's More actions: menu, Archive, Delete", itemMenu],
  [
    "the item page: bar, label block, Set count, Move, Add store link",
    itemPage,
  ],
  ["Add place and Add organiser box", placeSheets],
  ["a box: Put something here and the label popup", boxScreen],
  ["Add a run: Change to, a compartment that holds, another box", addRun],
] as const;

for (const [name, states] of groups as readonly Group[]) {
  test(`phone: ${name}`, async ({ app }) => {
    const scene = await begin(app);
    const rows = new ButtonRows();
    await states({ app, scene, rows });
    expect(rows.looked).toBeGreaterThan(0);
    expect(rows.problems).toEqual([]);
  });
}

test("phone: the bar-less screens end in a 52 px way forward", async ({
  app,
  browser,
  baseURL,
}) => {
  const scene = await begin(app);
  const rows = new ButtonRows();
  await wayForwardScreens({ app, scene, rows }, browser, {
    baseURL: String(baseURL),
    phone: true,
  });
  expect(rows.looked).toBeGreaterThan(0);
  expect(rows.problems).toEqual([]);
});
