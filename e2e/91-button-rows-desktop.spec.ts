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
  inventoryPanel,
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
