import {
  addByHandSuggestion,
  addGrid,
  addHerePage,
  addRun,
  archiveOrDelete,
  arrangeBins,
  ButtonRows,
  bagPage,
  begin,
  binDelete,
  binPage,
  boxScreen,
  checkDrawer,
  choosePictureStep2,
  drawerPage,
  emptySplit,
  gridPage,
  itemBarcodes,
  itemMenu,
  itemPage,
  looseCard,
  looseDrawer,
  looseInventory,
  pickerDrawer,
  placeSheets,
  printerPage,
  printerRemoveAndDelete,
  putAway,
  runDrawer,
  scanTyped,
  severalPrinters,
  storageBox,
  takeOut,
  wayForwardScreens,
  whichSheets,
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
  [
    "Add here: the bar, its sheet, a hand-off, Edit, and an archived place's blocked sheet and dialog",
    addHerePage,
  ],
  ["a box: Put something here and the label popup", boxScreen],
  ["Add a run: Change to, a compartment that holds, another box", addRun],
  [
    "a drawer with a grid: at rest, a bin chosen, Put in a bin, its label",
    drawerPage,
  ],
  ["Add a grid: by units and by inside size", addGrid],
  [
    "Arrange bins: at rest, a spot, a bin, every sheet, Half units",
    arrangeBins,
  ],
  ["a bin's page, its label sheet and its Edit panel", binPage],
  ["a bin that holds nothing: Edit and Delete", binDelete],
  [
    "the Archive or delete card: its two buttons and both warnings",
    archiveOrDelete,
  ],
  ["the place picker on a drawer's map, in Move", pickerDrawer],
  ["Add a run into a drawer's bins", runDrawer],
  ["a stock check of a drawer", checkDrawer],
  ["an organiser box's grid page: merge, split and shrink sheets", gridPage],
  [
    "the printer page: Remove formats and Delete printer, and after",
    printerRemoveAndDelete,
  ],
  ["the printer page with two printers", severalPrinters],
  ["the scan sheets of a typed code", scanTyped],
  ["the grid page after an empty compartment splits at once", emptySplit],
  [
    "a bin's Loose contents card: empty, photo and list, its sheets and dialog",
    looseCard,
  ],
  [
    "a drawer's Loose contents: the bin card's part and Loose in the bins",
    looseDrawer,
  ],
  ["Inventory with a place found by its Loose contents", looseInventory],
  [
    "a storage box: its page, Add bags, and Labels for the box with large labels off and on",
    storageBox,
  ],
  ["a bag's page: Take photo, its label sheet, Edit and Delete", bagPage],
  [
    "Put away: the sheet before Add, Another place, no place, archived and after Add",
    putAway,
  ],
  [
    "Take out: the sheet before Take out, with places, none there and archived",
    takeOut,
  ],
  ["Put away: Which item is this? and Which one came in?", whichSheets],
  ["the Barcodes card: at rest, the field open and a refusal", itemBarcodes],
  [
    "Add by hand with a suggestion: Did you mean, Undo, Choose picture, Show no picture",
    addByHandSuggestion,
  ],
  [
    "Choose picture, step 2: All pictures and the 52 px footer",
    choosePictureStep2,
  ],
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
