import type { Browser, Page } from "@playwright/test";
import { ButtonRows } from "./button-rows";
import {
  type BoxMade,
  cell,
  createBox,
  createItem,
  createPlace,
  ean13,
  ensurePrinter,
  type ItemMade,
  rememberBarcode,
  tag,
} from "./data";
import { putDrawnPhoto, putLooseList } from "./drawn";
import { e2eEnv } from "./env";
import { fakePrinter } from "./printer-control";
import { codeField, escapeSheet, withoutCamera } from "./put-away";
import { setLargeLabels } from "./settings";
import {
  escapeTake,
  takeChips,
  takeConfirm,
  takeSheet,
  takeStatus,
} from "./take-out";
import { type App, expect } from "./test";
import { addHere } from "./ui";

/**
 * The screens and states the button-height guard looks at (e2e/91-button-rows
 * specs), each as a function of the page. Data is made once per test by
 * `arrange`, with names of its own. The guard presses no print button: the fake
 * printer is only there so the screens show a printer, as they do for the
 * owner.
 */

export type Scene = {
  room: { id: string; code: string | null; name: string };
  box: BoxMade;
  /** A part with stock in B2 of the box, and no store link. */
  part: ItemMade;
  /** A part with no stock movements, so it can be deleted. */
  fresh: ItemMade;
  /** A drawer with no grid, for "Add a grid". */
  plain: Place;
  /** A drawer with a 9 x 6 grid, six bins and a tool kept in the drawer itself. */
  drawer: DrawerMade;
  /** A second drawer with a grid and no bins, where a bin can be moved to. */
  spare: Place;
  /** A box whose compartment B1-B2 is merged and holds two parts, for the split sheet. */
  merged: BoxMade;
  /** A drawer with a grid and two bins: one with a drawn photo and a list, one with nothing. */
  loosePlace: LooseMade;
};

type LooseMade = {
  drawer: Place;
  /** The bin with the drawn photo and the list. */
  bin: Place;
  /** A bin with no loose contents: the card's empty state. */
  empty: Place;
  /** The name that is on the bin's list and only there, for Inventory's search. */
  line: string;
};

type Place = { id: string; code: string | null; name: string };

type DrawerMade = {
  drawer: Place;
  /** The bins in the order they were added: Bin 1 to Bin 6. */
  bins: Place[];
  /** The tool in Bin 1, and the one kept in the drawer itself. */
  tool: ItemMade;
  loose: ItemMade;
};

async function arrange(app: App): Promise<Scene> {
  await fakePrinter.setMode("online");
  await ensurePrinter(app.api, Number(e2eEnv("E2E_PRINTER_PORT")));
  const id = tag();
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const box = await createBox(app.api, {
    name: `Box ${id}`,
    rows: 3,
    cols: 4,
    parentId: room.id,
  });
  const part = await createItem(app.api, {
    name: `Wing nut ${id}`,
    spec: "M5",
    tags: [id],
    placement: { locationId: cell(box, "B2").id, quantity: 20 },
  });
  const fresh = await createItem(app.api, {
    name: `Washer ${id}`,
    spec: "M4",
    tags: [id],
  });
  // A compartment that holds something, for step 3 of a run.
  await createItem(app.api, {
    name: `Hex nut ${id}`,
    spec: "M5",
    tags: [id],
    placement: { locationId: cell(box, "A1").id, quantity: 5 },
  });
  const plain = await createPlace(app.api, {
    kind: "drawer",
    name: `Drawer ${id}`,
    parentId: room.id,
  });
  const drawer = await arrangeDrawer(app, room.id, id);
  const spare = await createPlace(app.api, {
    kind: "drawer",
    name: `Spare ${id}`,
    parentId: room.id,
  });
  await app.api.post(`/api/v1/locations/${spare.id}/grid`, {
    across: 4,
    deep: 3,
  });
  const merged = await createBox(app.api, {
    name: `Joined ${id}`,
    rows: 3,
    cols: 4,
    parentId: room.id,
  });
  for (const [name, spec, at] of [
    ["Heat-set insert", "M2", "B1"],
    ["Heat-set insert", "M3", "B2"],
  ] as const) {
    await createItem(app.api, {
      name: `${name} ${id}`,
      spec,
      tags: [id],
      placement: { locationId: cell(merged, at).id, quantity: 20 },
    });
  }
  await app.api.post(`/api/v1/locations/${merged.box.code}/merge`, {
    rowIdx: 0,
    colIdx: 1,
    rowSpan: 2,
    colSpan: 1,
  });
  const loosePlace = await arrangeLoose(app, room.id, id);
  // A new bin starts at the height of the newest bin of any bin grid, so the
  // drawer above would leave 6U behind for every spec that runs after this one
  // in the shared database (the words of a toast, "Added Bin 1 at A1, 6U.").
  // A last bin with no height, in a drawer nothing here looks at, ends that.
  const quiet = await createPlace(app.api, {
    kind: "drawer",
    name: `Quiet ${id}`,
    parentId: room.id,
  });
  await app.api.post(`/api/v1/locations/${quiet.id}/grid`, {
    across: 2,
    deep: 2,
  });
  await app.api.post(`/api/v1/locations/${quiet.id}/bins`, {
    changes: [{ op: "add", rect: { col: 0, row: 0, across: 1, deep: 1 } }],
  });
  return { room, box, part, fresh, plain, drawer, spare, merged, loosePlace };
}

/** A drawer with two bins, one of them with a drawn photo and the list "Solder wick <id>", "USB sticks", "SD cards". */
async function arrangeLoose(
  app: App,
  parentId: string,
  id: string,
): Promise<LooseMade> {
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: `Loose ${id}`,
    parentId,
  });
  await app.api.post(`/api/v1/locations/${drawer.id}/grid`, {
    across: 9,
    deep: 6,
  });
  const made = await app.api.post<{ bins: Place[] }>(
    `/api/v1/locations/${drawer.id}/bins`,
    {
      changes: [
        {
          op: "add",
          rect: { col: 0, row: 0, across: 2, deep: 2 },
          heightUnits: 6,
        },
        {
          op: "add",
          rect: { col: 3, row: 0, across: 2, deep: 2 },
          heightUnits: 6,
        },
      ],
    },
  );
  const [bin, empty] = made.bins;
  if (!bin || !empty) throw new Error("the loose drawer's bins were not made");
  const line = `Solder wick ${id}`;
  const base = new URL(app.page.url()).origin;
  await putDrawnPhoto(app.page, base, bin.id);
  await putLooseList(app.page, base, bin.id, [line, "Spare fuses", "SD cards"]);
  return { drawer, bin, empty, line };
}

/** A drawer with a 9 x 6 grid and bins like the sample's: four tall ones, two 1 x 1. */
async function arrangeDrawer(
  app: App,
  parentId: string,
  id: string,
): Promise<DrawerMade> {
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: `Hex ${id}`,
    parentId,
  });
  await app.api.post(`/api/v1/locations/${drawer.id}/grid`, {
    across: 9,
    deep: 6,
  });
  const bins = [
    { rect: { col: 0, row: 0, across: 1, deep: 5 }, heightUnits: 6 },
    { rect: { col: 1, row: 0, across: 1, deep: 5 }, heightUnits: 6 },
    { rect: { col: 2, row: 0, across: 1, deep: 5 }, heightUnits: 6 },
    { rect: { col: 3, row: 0, across: 2, deep: 2 }, heightUnits: 6 },
    { rect: { col: 5, row: 0, across: 1, deep: 1 }, heightUnits: 3 },
    { rect: { col: 6, row: 0, across: 1, deep: 1 }, heightUnits: 3 },
  ];
  const made = await app.api.post<{ bins: Place[] }>(
    `/api/v1/locations/${drawer.id}/bins`,
    { changes: bins.map((bin) => ({ op: "add", ...bin })) },
  );
  const first = made.bins[0];
  if (!first) throw new Error("no bins were made");
  const tool = await createItem(app.api, {
    kind: "tool",
    name: `2.5 mm hex driver ${id}`,
    placement: { locationId: first.id, quantity: 1 },
  });
  const loose = await createItem(app.api, {
    kind: "tool",
    name: `Spirit level ${id}`,
    placement: { locationId: drawer.id, quantity: 1 },
  });
  return { drawer, bins: made.bins, tool, loose };
}

let made: Scene | undefined;

/** Signs in, and makes the data of the guard once; later tests reuse it. */
export async function begin(app: App): Promise<Scene> {
  await app.signIn("/inventory");
  made ??= await arrange(app);
  return made;
}

type Run = { app: App; scene: Scene; rows: ButtonRows };

/** Closes the open sheet or dialog with its Cancel (or Close, or Escape). */
async function dismiss(page: Page): Promise<void> {
  const dialog = page.locator("dialog[open]");
  const cancel = dialog.getByRole("button", { name: "Cancel" });
  if (await cancel.count()) await cancel.first().click();
  else await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
}

async function openAndLook(
  { app, rows }: Run,
  open: () => Promise<unknown>,
  where: string,
): Promise<void> {
  await open();
  await expect(app.page.locator("dialog[open]")).toBeVisible();
  await rows.look(app.page, where);
  await dismiss(app.page);
}

/** 1. Settings, Printer: the Test card (the owner's screenshot), and the Calibrate dialog. */
export async function printerPage(run: Run): Promise<void> {
  const { app, rows } = run;
  await app.visit("/settings/printer");
  await expect(
    app.page.getByRole("heading", { name: "Test", level: 2 }),
  ).toBeVisible();
  await rows.look(app.page, "at rest");
  await openAndLook(
    run,
    () =>
      app.page.getByRole("button", { name: "Calibrate", exact: true }).click(),
    "the Calibrate dialog",
  );
}

/** 2 and 3. The item page's More actions: the menu, Archive, and Delete of a part with no history. */
export async function itemMenu(run: Run): Promise<void> {
  const { app, scene, rows } = run;
  const { page } = app;
  await app.visit(`/i/${scene.part.code}`);
  await page.getByRole("button", { name: "More actions" }).click();
  await expect(page.locator("dialog[open]")).toBeVisible();
  await rows.look(page, "More actions, the menu");
  await page
    .locator("dialog[open]")
    .getByRole("button", { name: "Archive" })
    .click();
  await expect(
    page.getByRole("heading", { name: /^Archive .*\?$/ }),
  ).toBeVisible();
  await rows.look(page, "More actions, Archive");
  await dismiss(page);

  await app.visit(`/i/${scene.fresh.code}`);
  await page.getByRole("button", { name: "More actions" }).click();
  await page
    .locator("dialog[open]")
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(
    page.getByRole("heading", { name: /^Delete .*\?$/ }),
  ).toBeVisible();
  await rows.look(page, "More actions, Delete");
  await dismiss(page);
}

/** 4. The item page at rest (bar or label block, Set count beside the stepper), Move, and Add store link. */
export async function itemPage(run: Run): Promise<void> {
  const { app, scene, rows } = run;
  const { page } = app;
  await app.visit(`/i/${scene.part.code}`);
  await expect(
    page.getByRole("button", { name: "Move", exact: true }),
  ).toBeVisible();
  await rows.look(page, "the item page at rest");
  await openAndLook(
    run,
    () => page.getByRole("button", { name: "Move", exact: true }).click(),
    "Move",
  );
  await openAndLook(
    run,
    () => page.getByRole("button", { name: "Add store link" }).click(),
    "Add store link",
  );
}

/** 5. The docked panel of /inventory from 1024 px: at rest, then Move. */
export async function inventoryPanel(run: Run): Promise<void> {
  const { app, scene, rows } = run;
  const { page } = app;
  await app.visit(`/inventory?item=${scene.part.code}`);
  await expect(
    page.getByRole("button", { name: "Move", exact: true }),
  ).toBeVisible();
  await rows.look(page, "the inventory panel at rest");
  await openAndLook(
    run,
    () => page.getByRole("button", { name: "Move", exact: true }).click(),
    "the panel's Move",
  );
}

/** 6. Add place on /places, and Add here, then Organiser box on a room. */
export async function placeSheets(run: Run): Promise<void> {
  const { app, scene, rows } = run;
  const { page } = app;
  await app.visit("/places");
  await rows.look(page, "Places at rest");
  await openAndLook(
    run,
    () => page.getByRole("button", { name: "Add place" }).first().click(),
    "Add place",
  );
  await app.visit(`/places/${scene.room.code}`);
  await openAndLook(
    run,
    () => addHere(page, "Organiser box"),
    "Add here, then Organiser box",
  );
}

/** 7. A box: an empty compartment's Put something here, and the box's label popup. */
export async function boxScreen(run: Run): Promise<void> {
  const { app, scene, rows } = run;
  const { page } = app;
  await app.visit(`/places/${scene.box.box.code}?cell=A1`);
  await expect(
    page.getByRole("button", { name: "Put something here" }),
  ).toBeVisible();
  await rows.look(page, "an empty compartment at rest");
  await openAndLook(
    run,
    () => page.getByRole("button", { name: "Put something here" }).click(),
    "Put something here",
  );
  await openAndLook(
    run,
    () => page.getByRole("button", { name: "Print box label" }).click(),
    "the box label popup",
  );
}

/** From a box page to step 2 of a run of machine screws, M5. */
async function runToWhich(page: Page, scene: Scene): Promise<void> {
  await page.goto(`/places/${scene.box.box.code}`);
  // Hydrated, as `app.hydrated` waits: a press before that is lost.
  await page.waitForFunction(() =>
    Object.keys(document).some((key) => key.startsWith("__reactContainer")),
  );
  await addHere(page, "Run of sizes");
  await page.getByRole("heading", { name: "What are you adding?" }).click();
  await page.getByRole("button", { name: /^Machine screws/ }).click();
  await page
    .getByRole("group", { name: "Thread" })
    .getByRole("button", { name: "M5", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Machine screws" }),
  ).toBeVisible();
}

/** 8. Add a run: a chip change after ticking, a compartment that holds something, another box after placing one. */
export async function addRun(run: Run): Promise<void> {
  const { app, scene, rows } = run;
  const { page } = app;
  await runToWhich(page, scene);
  await rows.look(page, "run step 2");
  const tickable = page.getByRole("button", {
    name: /^SHCS M5×\d+, not ticked/,
  });
  await tickable.first().click();
  await page
    .getByRole("group", { name: "Thread" })
    .getByRole("button", { name: "M4", exact: true })
    .click();
  await expect(page.locator("dialog[open]")).toBeVisible();
  await rows.look(page, "run step 2, Change to M4?");
  await page
    .locator("dialog[open]")
    .getByRole("button", { name: /^Keep / })
    .click();
  await expect(page.locator("dialog[open]")).toBeHidden();

  await page.getByRole("button", { name: /^Next: 1 ticked/ }).click();
  const used = page.getByRole("button", { name: /^A1, Hex nut/ });
  await expect(used).toBeVisible();
  await rows.look(page, "run step 3");
  await used.click();
  await expect(page.locator("dialog[open]")).toBeVisible();
  await rows.look(page, "run step 3, a compartment that holds something");
  await page
    .locator("dialog[open]")
    .getByRole("button", { name: "Choose another" })
    .click();
  await expect(page.locator("dialog[open]")).toBeHidden();

  // Place the line in an empty compartment, then choose another box.
  await page.getByRole("button", { name: /^B1, empty/ }).click();
  await expect(page.getByText(/1 placed/)).toBeVisible();
  await page.getByLabel("Where they go").selectOption("");
  await expect(page.locator("dialog[open]")).toBeVisible();
  await rows.look(page, "run step 3, Choose another box?");
  await page
    .locator("dialog[open]")
    .getByRole("button", { name: "Keep this box" })
    .click();
  await expect(page.locator("dialog[open]")).toBeHidden();
  await rows.look(page, "run step 3 after keeping the box");
}

/** 9. The screens with no action bar that end in a 52 px way forward. */
/** A redirect would make the guard look at another screen and pass for the wrong one. */
function stayedOn(page: Page, path: string): void {
  const asked = new URL(path, "http://bindex.example.com").pathname;
  const shown = new URL(page.url()).pathname;
  if (shown !== asked) {
    throw new Error(
      `The guard asked for ${asked} and the browser shows ${shown}: it would be looking at the wrong screen.`,
    );
  }
}

export async function wayForwardScreens(
  run: Run,
  browser: Browser,
  options: { baseURL: string; phone: boolean },
): Promise<void> {
  const { app, scene, rows } = run;
  const { page } = app;
  for (const path of [
    "/check",
    "/add",
    "/scan",
    `/labels/print?item=${scene.part.code}`,
  ]) {
    await app.visit(path);
    stayedOn(page, path);
    await rows.look(page, path);
  }
  // Signed out: a fresh context with no session. Only /login can be reached:
  // the run's database has an account, so /setup sends the browser to /login.
  // "Create account" is held at 52 px by src/components/account/account.test.tsx.
  const size = page.viewportSize() ?? { width: 1440, height: 900 };
  const context = await browser.newContext({
    baseURL: options.baseURL,
    viewport: size,
    isMobile: options.phone,
    hasTouch: options.phone,
  });
  try {
    const fresh = await context.newPage();
    for (const path of ["/login"]) {
      await fresh.goto(path, { waitUntil: "load" });
      await fresh.waitForFunction(() =>
        Object.keys(document).some((key) => key.startsWith("__reactContainer")),
      );
      stayedOn(fresh, path);
      await rows.look(fresh, `signed out, ${path}`);
    }
  } finally {
    await context.close();
  }
}

/** The drawer page's map, and a bin or a free unit of it by its spoken name. */
const drawerMap = (page: Page) =>
  page.getByRole("group", { name: /bins, back at the top$/ });
/** The Arrange bins map (the group's name says it is choosing). */
const arrangeMap = (page: Page) =>
  page.getByRole("group", { name: /bins, choosing, back at the top$/ });
const unit = (page: Page, name: string) =>
  arrangeMap(page).getByRole("button", { name: new RegExp(`^${name}, `) });

/** 10. A drawer with a grid and bins: at rest, a bin chosen, "Put in a bin". */
export async function drawerPage(run: Run): Promise<void> {
  const { app, scene, rows } = run;
  const { page } = app;
  const { drawer, loose } = scene.drawer;
  await app.visit(`/places/${drawer.code}`);
  await expect(drawerMap(page)).toBeVisible();
  await app.hydrated();
  await rows.look(page, "a drawer with a grid at rest");
  await drawerMap(page)
    .getByRole("button", { name: /^Bin 1, / })
    .click();
  await expect(
    page.getByRole("button", { name: /^Print bin label/ }),
  ).toBeVisible();
  await rows.look(page, "a drawer, a bin chosen");
  await page
    .getByRole("button", { name: `Put ${loose.name} in a bin` })
    .click();
  await expect(page.getByText(`Tap the bin for ${loose.name}.`)).toBeVisible();
  await rows.look(page, "a drawer, Put in a bin");
  await openAndLook(
    run,
    async () => {
      await page.getByRole("button", { name: "Print place label" }).click();
    },
    "a drawer's place label",
  );
  await page.getByRole("button", { name: "Edit place" }).click();
  await expect(
    page.getByRole("button", { name: "Done editing" }),
  ).toBeVisible();
  await rows.look(page, "a drawer, Edit");
  // The bar is not shown while the Edit panel is open: close it, then Add here.
  await page.getByRole("button", { name: "Done editing" }).click();
  await addHere(page, "Place inside");
  await expect(page.locator("dialog[open]")).toBeVisible();
  await rows.look(page, "a drawer, Add here, then Place inside");
  await dismiss(page);
}

/**
 * 10b. A place's Add here and its row of three (design-spec amendment 50): at
 * rest, the Add sheet, a hand-off to Place inside, the Edit panel (no bar),
 * an organiser box's Add sheet with no compartment chosen, and an archived
 * place (and one inside it) with its blocked Add sheet and Check dialog.
 */
export async function addHerePage(run: Run): Promise<void> {
  const { app, scene, rows } = run;
  const { page } = app;
  await app.visit(`/places/${scene.plain.code}`);
  await app.hydrated();
  await rows.look(
    page,
    "a place at rest: the Add here bar and the row of three",
  );
  await openAndLook(run, () => addHere(page), "the Add sheet");
  await openAndLook(
    run,
    () => addHere(page, "Place inside"),
    "Place inside from the Add sheet",
  );
  await page.getByRole("button", { name: "Edit place" }).click();
  await expect(
    page.getByRole("button", { name: "Done editing" }),
  ).toBeVisible();
  await rows.look(page, "a place with its Edit panel open: no bar");
  await page.getByRole("button", { name: "Done editing" }).click();
  await app.visit(`/places/${scene.box.box.code}`);
  await app.hydrated();
  await openAndLook(
    run,
    () => addHere(page),
    "an organiser box's Add sheet, no compartment chosen",
  );

  // An archived place keeps its Add here and its Check, and both say why (amendment 43). One archived shelf with a drawer inside it.
  const id = tag();
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Old shelf ${id}`,
    parentId: scene.room.id,
  });
  const inner = await createPlace(app.api, {
    kind: "drawer",
    name: `Inner drawer ${id}`,
    parentId: shelf.id,
  });
  await app.api.post(`/api/v1/locations/${shelf.id}/archive`);
  await app.visit(`/places/${shelf.code}`);
  await app.hydrated();
  await rows.look(
    page,
    "an archived place at rest: a secondary Add here and the row of three",
  );
  await openAndLook(
    run,
    () => addHere(page),
    "an archived place's Add sheet: the warning and Show Unarchive",
  );
  await openAndLook(
    run,
    () => page.getByRole("button", { name: "Start stock check" }).click(),
    "an archived place's Check dialog: Close and Show Unarchive",
  );
  await app.visit(`/places/${inner.code}`);
  await app.hydrated();
  await openAndLook(
    run,
    () => addHere(page),
    "a place inside an archived place: the Add sheet and its Open link",
  );
  await openAndLook(
    run,
    () => page.getByRole("button", { name: "Start stock check" }).click(),
    "a place inside an archived place: the Check dialog",
  );
  await app.visit(`/places/${shelf.code}`);
  await app.hydrated();
  const sheet = await addHere(page);
  await sheet.getByRole("button", { name: "Show Unarchive" }).click();
  await expect(page.locator("button[data-unarchive]")).toBeFocused();
  await rows.look(page, "an archived place after Show Unarchive: Edit is open");
}

/** 11. Add here, then Grid on a drawer that has none: by units and by inside size. */
export async function addGrid(run: Run): Promise<void> {
  const { app, scene, rows } = run;
  const { page } = app;
  await app.visit(`/places/${scene.plain.code}`);
  await app.hydrated();
  await rows.look(page, "a drawer with no grid at rest");
  await addHere(page, "Grid");
  const sheet = page.getByRole("dialog", { name: /^Add a grid to / });
  await expect(sheet).toBeVisible();
  await rows.look(page, "Add a grid, by units");
  await sheet.getByLabel("Units across").fill("9");
  await sheet.getByLabel("Units front to back").fill("6");
  await rows.look(page, "Add a grid, by units, filled");
  await sheet.getByRole("button", { name: "Inside size" }).click();
  await sheet.getByLabel("Width inside (mm)").fill("410");
  await sheet.getByLabel("Depth inside (mm)").fill("260");
  await expect(sheet.getByRole("checkbox")).toBeVisible();
  await rows.look(
    page,
    "Add a grid, by inside size, with the half unit offered",
  );
  await dismiss(page);
}

/** 12. Arrange bins: at rest, a spot chosen with the height field, a bin chosen, every sheet, Half units. */
export async function arrangeBins(run: Run): Promise<void> {
  const { app, scene, rows } = run;
  const { page } = app;
  const { drawer } = scene.drawer;
  await app.visit(`/places/${drawer.code}/bins`);
  await expect(arrangeMap(page)).toBeVisible();
  await app.hydrated();
  await rows.look(page, "Arrange bins at rest");

  // A free unit chosen, then a second corner: the height field under the strip.
  await unit(page, "H6").click();
  await expect(
    page.getByRole("combobox", { name: "Height of the new bin", exact: true }),
  ).toBeVisible();
  await rows.look(page, "Arrange bins, a spot chosen with the height field");
  await unit(page, "I6").click();
  await rows.look(page, "Arrange bins, two corners chosen");
  await page.getByRole("button", { name: "Clear" }).click();

  // The sheet of "Fill the free units".
  await openAndLook(
    run,
    () =>
      page
        .getByRole("button", { name: "Fill the free units with 1×1 bins" })
        .click(),
    "Arrange bins, Fill the free units",
  );

  // Half units on.
  const half = page.getByRole("button", { name: "Half units" });
  await half.click();
  await expect(half).toHaveAttribute("aria-pressed", "true");
  await rows.look(page, "Arrange bins, Half units on");
  await half.click();

  // A bin chosen: Lift out, Change size, Move.
  await unit(page, "Bin 5").click();
  await expect(page.getByRole("button", { name: "Lift out" })).toBeVisible();
  await rows.look(page, "Arrange bins, a bin chosen");

  // Change size over an empty bin: the two corners, then the sheet that asks.
  await page.getByRole("button", { name: "Change size" }).click();
  await unit(page, "Bin 5").click();
  await unit(page, "Bin 6").click();
  await rows.look(page, "Arrange bins, Change size, two corners");
  await openAndLook(
    run,
    () =>
      page
        .getByRole("button", { name: "Change size", exact: true })
        .last()
        .click(),
    "Arrange bins, the sheet that asks before Change size",
  );
  // Cancel leaves the mode and keeps Bin 5 chosen.
  await page.getByRole("button", { name: "Cancel" }).click();

  // Move, then "Move to another place…" and its sheet.
  await page.getByRole("button", { name: "Move", exact: true }).click();
  await rows.look(page, "Arrange bins, Move");
  await page.getByRole("button", { name: "Move to another place…" }).click();
  await expect(page.locator("dialog[open]")).toBeVisible();
  await rows.look(page, "Arrange bins, Move to another place");
  await dismiss(page);
  await page.getByRole("button", { name: "Cancel" }).click();

  // A lifted-out bin: the "Off the grid" row (Put back, Remove), which this state makes and undoes.
  await unit(page, "Bin 6").click();
  await page.getByRole("button", { name: "Lift out" }).click();
  await expect(page.getByRole("button", { name: "Put back" })).toBeVisible();
  await rows.look(page, "Arrange bins, a bin lifted out");
  await page.getByRole("button", { name: "Put back" }).click();
  await unit(page, "G1").click();
  await page.getByRole("button", { name: "Put here" }).click();
  await expect(page.getByRole("button", { name: "Put back" })).toHaveCount(0);

  // An add: the toast with Undo, and the undo line under the map; both are undone again.
  await unit(page, "H6").click();
  await page.getByRole("button", { name: /^Add bin H6/ }).click();
  const undo = page.getByRole("button", { name: /^Undo: added Bin/ });
  await expect(undo).toBeVisible();
  await rows.look(
    page,
    "Arrange bins, after an add (the toast and the undo line)",
  );
  await undo.click();
  await expect(undo).toHaveCount(0);

  // A grid with no bin on it: "Remove the grid" is enabled (it acts at once and offers Undo, so it is looked at, not pressed).
  await app.visit(`/places/${scene.spare.code}/bins`);
  await app.hydrated();
  await expect(
    page.getByRole("button", { name: "Remove the grid" }),
  ).toBeEnabled();
  await rows.look(page, "Arrange bins, a grid with no bin");
}

/** 13. A bin's own page and its label sheet, and its Edit panel. */
export async function binPage(run: Run): Promise<void> {
  const { app, scene, rows } = run;
  const { page } = app;
  const bin = scene.drawer.bins[0];
  await app.visit(`/places/${bin?.code}`);
  await expect(page.getByText("Where it sits")).toBeVisible();
  await app.hydrated();
  await rows.look(page, "a bin's page at rest");
  await openAndLook(
    run,
    () => page.getByRole("button", { name: "Print bin label" }).click(),
    "a bin's label sheet",
  );
  await page.getByRole("button", { name: "Edit place" }).click();
  await expect(
    page.getByRole("button", { name: "Done editing" }),
  ).toBeVisible();
  await rows.look(page, "a bin's Edit panel");
}

/** 13b. The page of a bin that holds nothing: Edit, and the dialog that asks before Delete. */
export async function binDelete(run: Run): Promise<void> {
  const { app, scene } = run;
  const { page } = app;
  const bin = scene.drawer.bins[5];
  await app.visit(`/places/${bin?.code}`);
  await expect(page.getByText("Where it sits")).toBeVisible();
  await app.hydrated();
  await page.getByRole("button", { name: "Edit place" }).click();
  await expect(
    page.getByRole("button", { name: "Done editing" }),
  ).toBeVisible();
  await openAndLook(
    run,
    () => page.getByRole("button", { name: "Delete", exact: true }).click(),
    "a bin's Delete dialog",
  );
}

/**
 * 13a. The "Archive or delete" card of a place (amendment 43): its row of two
 * buttons, and the warnings they open. A box with stock in a compartment says
 * why it can be neither archived nor deleted (one closing button each); a shelf
 * that once held stock and is empty now offers "Archive instead" beside Close;
 * an archived place keeps its Delete under Unarchive.
 */
export async function archiveOrDelete(run: Run): Promise<void> {
  const { app, scene, rows } = run;
  const { page } = app;
  const card = async (noun: "box" | "place") => {
    await page.getByRole("button", { name: `Edit ${noun}` }).click();
    await expect(
      page.getByRole("heading", { name: "Archive or delete" }),
    ).toBeVisible();
  };
  const warn = async (button: "Archive" | "Delete", where: string) => {
    await openAndLook(
      run,
      () => page.getByRole("button", { name: button, exact: true }).click(),
      where,
    );
  };

  await app.visit(`/places/${scene.box.box.code}`);
  await app.hydrated();
  await card("box");
  await rows.look(page, "the card's row: Archive and Delete of a stocked box");
  await warn("Delete", "a Delete warning with one button");
  await warn("Archive", "an Archive warning with one button");

  const id = tag();
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Used shelf ${id}`,
    parentId: scene.room.id,
  });
  const item = await createItem(app.api, {
    name: `Used washer ${id}`,
    tags: [id],
    placement: { locationId: shelf.id, quantity: 3 },
  });
  await app.api.post("/api/v1/stock/adjust", {
    itemId: item.id,
    locationId: shelf.id,
    delta: -3,
    reason: "consume",
  });
  await app.api.post("/api/v1/stock/unassign", {
    itemId: item.id,
    locationId: shelf.id,
  });
  await app.visit(`/places/${shelf.code}`);
  await app.hydrated();
  await card("place");
  await rows.look(page, "the card's row: Archive and Delete of a used shelf");
  await warn("Delete", "a Delete warning with Close and Archive instead");

  await page.getByRole("button", { name: "Archive", exact: true }).click();
  await expect(page.getByRole("button", { name: "Unarchive" })).toBeVisible();
  await rows.look(page, "an archived place: Unarchive and Delete");
  await warn("Delete", "an archived place's Delete warning");
}

/** 13c. The place picker on a drawer's map, in the sheet that moves an item. */
export async function pickerDrawer(run: Run): Promise<void> {
  const { app, scene, rows } = run;
  const { page } = app;
  await app.visit(`/i/${scene.drawer.tool.code}`);
  await page.getByRole("button", { name: "Move", exact: true }).first().click();
  const sheet = page.getByRole("dialog", { name: "Move" });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: /^Move to:/ }).click();
  await sheet
    .getByRole("searchbox", { name: "Search places" })
    .fill(scene.drawer.drawer.name);
  await sheet
    .getByRole("list", { name: "Matching places" })
    .getByRole("button", {
      name: new RegExp(`^Drawer ${scene.drawer.drawer.name}`),
    })
    .click();
  const map = sheet.getByRole("group", {
    name: `${scene.drawer.drawer.name} bins, back at the top`,
  });
  await expect(map).toBeVisible();
  await rows.look(page, "Move, the picker on a drawer's map");
  await map.getByRole("button", { name: /^Bin 2, / }).click();
  await expect(
    sheet.getByRole("button", { name: "Move to Bin 2" }),
  ).toBeVisible();
  await rows.look(page, "Move, a bin chosen in the picker");
  await dismiss(page);
}

/** 13d. Add a run into a drawer's bins: step 3 with the drawer's map, a bin that holds something, another drawer. */
export async function runDrawer(run: Run): Promise<void> {
  const { app, scene, rows } = run;
  const { page } = app;
  await app.visit("/inventory/run");
  await page.getByRole("button", { name: /^Machine screws/ }).click();
  await page
    .getByRole("group", { name: "Thread" })
    .getByRole("button", { name: "M5", exact: true })
    .click();
  await page
    .getByRole("button", { name: /^SHCS M5×\d+, not ticked/ })
    .first()
    .click();
  await page.getByRole("button", { name: /^Next: 1 ticked/ }).click();
  const name = scene.drawer.drawer.name;
  await page.getByLabel("Where they go").selectOption({ index: 0 });
  const options = await page
    .getByLabel("Where they go")
    .locator("option")
    .all();
  let value = "";
  for (const option of options) {
    if ((await option.innerText()).startsWith(`${name} · `)) {
      value = (await option.getAttribute("value")) ?? "";
    }
  }
  await page.getByLabel("Where they go").selectOption(value);
  const map = page.getByRole("group", {
    name: `${name} bins, back at the top`,
  });
  await expect(map).toBeVisible();
  await rows.look(page, "run step 3 on a drawer's bins");
  await map.getByRole("button", { name: /^Bin 1, / }).click();
  await expect(page.locator("dialog[open]")).toBeVisible();
  await rows.look(page, "run step 3, a bin that holds something");
  await page
    .locator("dialog[open]")
    .getByRole("button", { name: "Choose another" })
    .click();
  await map.getByRole("button", { name: /^Bin 5, / }).click();
  await expect(page.getByText(/1 placed/)).toBeVisible();
  await page.getByLabel("Where they go").selectOption("");
  await expect(page.locator("dialog[open]")).toBeVisible();
  await rows.look(page, "run step 3, Choose another drawer?");
  await page
    .locator("dialog[open]")
    .getByRole("button", { name: "Keep this drawer" })
    .click();
  await expect(page.locator("dialog[open]")).toBeHidden();
}

/** 13e. A stock check of a drawer: the session with the drawer's map. */
export async function checkDrawer(run: Run): Promise<void> {
  const { app, scene, rows } = run;
  const { page } = app;
  await app.visit(`/places/${scene.drawer.drawer.code}`);
  await page.getByRole("link", { name: "Start stock check" }).click();
  await expect(
    page.getByRole("heading", { name: "Stock check", level: 1 }),
  ).toBeVisible();
  await app.hydrated();
  await rows.look(page, "a stock check of a drawer");
}

/** 14. An organiser box's grid page: the merge sheet for two parts, the split sheet, the shrink sheet. */
export async function gridPage(run: Run): Promise<void> {
  const { app, scene, rows } = run;
  const { page } = app;
  const gridCell = (name: string) =>
    page
      .getByRole("group", { name: /compartments, choosing$/ })
      .getByRole("button", { name: new RegExp(`^${name}, `) });

  await app.visit(`/places/${scene.box.box.code}/grid`);
  await app.hydrated();
  await rows.look(page, "the grid page at rest");
  await gridCell("A1").click();
  await gridCell("B2").click();
  await expect(page.getByRole("button", { name: "Merge A1-B2" })).toBeEnabled();
  await rows.look(page, "the grid page, two cells chosen");
  await openAndLook(
    run,
    () => page.getByRole("button", { name: "Merge A1-B2" }).click(),
    "the sheet that asks before a merge of two parts",
  );

  // The shrink sheet.
  await page.getByRole("spinbutton", { name: "Columns" }).fill("3");
  await openAndLook(
    run,
    () => page.getByRole("button", { name: "Resize grid" }).click(),
    "the sheet that asks before a shrink",
  );

  await app.visit(`/places/${scene.merged.box.code}/grid`);
  await app.hydrated();
  await gridCell("B1-B2").click();
  await rows.look(page, "the grid page, a merged compartment chosen");
  await openAndLook(
    run,
    () => page.getByRole("button", { name: "Split B1-B2" }).click(),
    "the split sheet",
  );
}

/** 15. The printer page's Remove formats and Delete printer dialogs, and the page after each. The printer is put back after. */
export async function printerRemoveAndDelete(run: Run): Promise<void> {
  const { app, rows } = run;
  const { page } = app;
  const port = Number(e2eEnv("E2E_PRINTER_PORT"));
  try {
    await app.visit("/settings/printer");
    await page.getByRole("button", { name: "Remove Bindex formats" }).click();
    const dialog = page.locator("dialog[open]");
    await expect(dialog).toBeVisible();
    await rows.look(page, "the Remove formats dialog");
    await dialog.getByRole("button", { name: "Remove formats" }).click();
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: /^Removed \d+ Bindex formats/ }),
    ).toBeVisible();
    await expect(dialog).toBeHidden();
    await rows.look(page, "after Remove formats");

    // The Advanced card is a <details>: open it by its summary.
    await page.getByText("Advanced", { exact: true }).click();
    await page.getByRole("button", { name: "Delete printer" }).click();
    await expect(dialog).toBeVisible();
    await rows.look(page, "the Delete printer dialog");
    await dialog.getByRole("button", { name: "Delete printer" }).click();
    await expect(
      page.getByText("Add a printer", { exact: true }),
    ).toBeVisible();
    await rows.look(page, "after Delete printer");
  } finally {
    await ensurePrinter(app.api, port);
  }
}

/** 16. The printer page with two printers: the segmented control, and the second printer's page. */
export async function severalPrinters(run: Run): Promise<void> {
  const { app, rows } = run;
  const { page } = app;
  const added = await app.api.post<{ id: string }>("/api/v1/printers", {
    name: "Bench printer",
    host: "127.0.0.1",
    port: Number(e2eEnv("E2E_PRINTER_PORT")),
  });
  try {
    await app.visit("/settings/printer");
    await expect(
      page.getByRole("heading", { name: "Test", level: 2 }),
    ).toBeVisible();
    await rows.look(page, "two printers, the first");
    await app.visit(`/settings/printer?printer=${added.id}`);
    await expect(
      page.getByRole("heading", { name: "Test", level: 2 }),
    ).toBeVisible();
    await rows.look(page, "two printers, the second");
  } finally {
    await app.api.delete(`/api/v1/printers/${added.id}`);
  }
}

/** 17. The scan page's sheets for a typed code: found, not a Bindex label, label not found. No camera in these projects. */
export async function scanTyped(run: Run): Promise<void> {
  const { app, scene, rows } = run;
  const { page } = app;
  // "Wing nut" is a search, and a search that finds exactly one item opens that item ("Found it"):
  // it answers "Not a Bindex label" only when it finds several. The scene has one Wing nut, and a
  // second came from another spec's data (73-add-run's "Wing Nut"), so alone this test failed on
  // a fresh database. Its own second one makes it independent of what ran before.
  await createItem(app.api, {
    name: `Wing nut spare ${tag()}`,
    spec: "M6",
    placement: { locationId: cell(scene.box, "A2").id, quantity: 3 },
  });
  await app.visit("/scan");
  const field = page.getByLabel(/^(Or t|T)ype the code$/);
  const typed = async (text: string, title: string) => {
    await field.fill(text);
    await field.press("Enter");
    await expect(page.getByRole("dialog", { name: title })).toBeVisible();
    await rows.look(page, `the scan sheet "${title}"`);
    await dismiss(page);
  };
  await typed(scene.part.code, "Found it");
  await typed("Wing nut", "Not a Bindex label");
  await typed("https://bindex.example.com/i/ZZ99ZZ", "Label not found");
}

/** 18. An organiser box's grid page after an empty merged compartment splits at once (no sheet). */
export async function emptySplit(run: Run): Promise<void> {
  const { app, rows } = run;
  const { page } = app;
  const room = await createPlace(app.api, {
    kind: "room",
    name: `Split room ${tag()}`,
  });
  const box = await createBox(app.api, {
    name: `Split box ${tag()}`,
    rows: 3,
    cols: 3,
    parentId: room.id,
  });
  await app.api.post(`/api/v1/locations/${box.box.code}/merge`, {
    rowIdx: 1,
    colIdx: 0,
    rowSpan: 2,
    colSpan: 2,
  });
  await app.visit(`/places/${box.box.code}/grid`);
  await app.hydrated();
  await page
    .getByRole("group", { name: /compartments, choosing$/ })
    .getByRole("button", { name: /^A2-B3, / })
    .click();
  await page.getByRole("button", { name: "Split A2-B3" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Split A2-B3 into 4 cells." }),
  ).toBeVisible();
  await rows.look(page, "the grid page after an empty compartment split");
}

/**
 * 15. A bin's Loose contents card (design-spec amendment 42): empty at the foot,
 * with a photo and a list, the list's sheet (M24), the photo's (M25), a line's
 * (M26) and the dialog that asks before the photo is removed. This server has
 * no key, so "Read the photo" is never drawn here (flow 93 draws it).
 */
export async function looseCard(run: Run): Promise<void> {
  const { app, scene, rows } = run;
  const { page } = app;
  const { bin, empty } = scene.loosePlace;
  const card = page.locator("#loose:visible");

  await app.visit(`/places/${empty.code}`);
  await expect(card.getByRole("button", { name: "Take photo" })).toBeVisible();
  await rows.look(page, "a bin's empty Loose contents card");
  await openAndLook(
    run,
    () => card.getByRole("button", { name: "Type a list" }).click(),
    "a bin's Type a list sheet, empty",
  );

  await app.visit(`/places/${bin.code}`);
  await expect(
    card.getByRole("button", { name: `Open the photo of ${bin.name}` }),
  ).toBeVisible();
  await rows.look(page, "a bin's card with a photo and a list");
  await openAndLook(
    run,
    () => card.getByRole("button", { name: "Edit list" }).click(),
    "a bin's Edit list sheet",
  );
  await openAndLook(
    run,
    () =>
      card
        .getByRole("button", { name: scene.loosePlace.line, exact: true })
        .click(),
    "a line's sheet",
  );
  await card
    .getByRole("button", { name: `Open the photo of ${bin.name}` })
    .click();
  const sheet = page.getByRole("dialog", { name: `Photo of ${bin.name}` });
  await expect(sheet).toBeVisible();
  await rows.look(page, "the photo sheet");
  await sheet.getByRole("button", { name: "Remove photo" }).click();
  const ask = page.getByRole("dialog", {
    name: `Remove the photo of ${bin.name}?`,
  });
  await expect(ask).toBeVisible();
  await rows.look(page, "the dialog that asks before the photo is removed");
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(ask).toBeHidden();
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toBeHidden();
}

/** 16. The drawer page with the bin's Loose contents part, and "Loose in the bins". */
export async function looseDrawer(run: Run): Promise<void> {
  const { app, scene, rows } = run;
  const { page } = app;
  const { drawer, bin, empty } = scene.loosePlace;
  await app.visit(`/places/${drawer.code}`);
  await expect(
    page.getByRole("region", { name: "Loose in the bins" }),
  ).toBeVisible();
  await rows.look(page, "a drawer whose bins hold loose contents, at rest");
  await app.visit(`/places/${drawer.code}?bin=${bin.code}`);
  await expect(
    page.getByRole("button", { name: `Open the photo of ${bin.name}` }),
  ).toBeVisible();
  await rows.look(page, "a drawer, a bin with loose contents chosen");
  await app.visit(`/places/${drawer.code}?bin=${empty.code}`);
  await expect(
    page.getByRole("button", { name: `Take photo of ${empty.name}` }),
  ).toBeVisible();
  await rows.look(page, "a drawer, a bin with nothing loose chosen");
  await openAndLook(
    run,
    () =>
      page
        .getByRole("button", { name: `Type a list for ${empty.name}` })
        .click(),
    "a drawer's bin card, Type a list",
  );
}

/**
 * 17. Inventory with a place found by a name on its list, then the place's page
 * it opens, with the found line marked. The phone's Inventory has no Button of
 * its own to measure (its rows are links), so it is looked at only where one is
 * drawn; the page the row opens always is.
 */
export async function looseInventory(run: Run): Promise<void> {
  const { app, scene, rows } = run;
  const { page } = app;
  const { bin, line } = scene.loosePlace;
  await app.visit(`/inventory?q=${encodeURIComponent(line)}`);
  const places = page.getByRole("list", { name: "Places with loose contents" });
  await expect(places).toBeVisible();
  const buttons = page.locator("[data-size]:visible, [data-stepper]:visible");
  if ((await buttons.count()) > 0) {
    await rows.look(page, "Inventory with a place found by its list");
  }
  await places.getByRole("link").first().click();
  await expect(page).toHaveURL(new RegExp(`/places/${bin.code}\\?find=`));
  await app.hydrated();
  await expect(
    page.locator("#loose:visible").getByRole("button", { name: line }),
  ).toHaveAttribute("aria-current", "true");
  await rows.look(page, "a bin's card with the found line marked");
}

type StorageMade = {
  /** A storage box with three bags: two described, one not. */
  box: Place;
  /** A storage box with no bag: its empty state has the primary "Add bags". */
  empty: Place;
  /** A bag with nothing in it: its card is empty and "Take photo" is the page's primary. */
  bag: Place;
};

let storage: StorageMade | undefined;

/** The data of the storage box and bag states, made once (the desktop's twin looks at two widths). */
async function storageScene(run: Run): Promise<StorageMade> {
  if (storage) return storage;
  const { app, scene } = run;
  const id = tag();
  const box = await createPlace(app.api, {
    kind: "storage_box",
    name: `Box ${id}`,
    notes: "Cables and cards",
    parentId: scene.room.id,
  });
  await app.api.post(`/api/v1/locations/${box.id}/bags`, {
    bags: [{ description: "USB cables" }, { description: "Chargers" }, {}],
  });
  const empty = await createPlace(app.api, {
    kind: "storage_box",
    name: `Empty box ${id}`,
    parentId: scene.room.id,
  });
  const bag = await createPlace(app.api, {
    kind: "bag",
    name: `Spare bag ${id}`,
    parentId: scene.room.id,
  });
  storage = { box, empty, bag };
  return storage;
}

/**
 * 18. A storage box (design-spec amendment 44): its page with its bags and
 * actions, the empty box with the primary "Add bags", the sheet "Add bags"
 * with three fields, and the sheet "Labels for Box" with 50 x 40 mm labels off
 * and then on (a waiting section with "Calibrate" and the roll button). Large
 * labels go back off at the end, which also puts the roll back.
 */
export async function storageBox(run: Run): Promise<void> {
  const { app, rows } = run;
  const { page } = app;
  const { box, empty } = await storageScene(run);

  await app.visit(`/places/${empty.code}`);
  await app.hydrated();
  await expect(page.getByText("No bags yet")).toBeVisible();
  await rows.look(
    page,
    "an empty storage box: the primary Add bags and a secondary Add here",
  );

  await app.visit(`/places/${box.code}`);
  await app.hydrated();
  await expect(
    page.getByRole("heading", { name: `Bags in ${box.name}` }),
  ).toBeVisible();
  await rows.look(page, "a storage box at rest: its bags and its actions");
  await openAndLook(
    run,
    async () => {
      await addHere(page, "Bags");
      const sheet = page.getByRole("dialog", {
        name: `Add bags to ${box.name}`,
      });
      await sheet.getByRole("button", { name: "One bag more" }).click();
      await sheet.getByRole("button", { name: "One bag more" }).click();
      await expect(sheet.getByLabel("Bag 6", { exact: true })).toBeVisible();
    },
    "Add bags with three fields",
  );

  const opener = () => page.getByRole("button", { name: "Print labels" });
  const loaded = () =>
    expect(
      page.locator("dialog[open] section[data-labels-size]").first(),
    ).toBeVisible();
  try {
    await setLargeLabels(page, false);
    await app.visit(`/places/${box.code}`);
    await app.hydrated();
    await openAndLook(
      run,
      async () => {
        await opener().click();
        await loaded();
      },
      "Labels for the box, 50 × 40 mm labels off",
    );
    await setLargeLabels(page, true);
    await app.visit(`/places/${box.code}`);
    await app.hydrated();
    await openAndLook(
      run,
      async () => {
        await opener().click();
        await loaded();
        await expect(
          page.getByRole("button", { name: "The 50 × 40 mm roll is in" }),
        ).toBeVisible();
      },
      "Labels for the box, 50 × 40 mm on and the 35 × 15 mm roll in: a waiting size",
    );
  } finally {
    await setLargeLabels(page, false);
  }
}

/**
 * 19. A bag's page: the empty card with "Take photo" as the page's one primary,
 * its label sheet, its Edit panel and the confirmation of its delete.
 */
export async function bagPage(run: Run): Promise<void> {
  const { app, rows } = run;
  const { page } = app;
  const { bag } = await storageScene(run);
  await app.visit(`/places/${bag.code}`);
  await app.hydrated();
  const card = page.locator("#loose:visible");
  await expect(card.getByRole("button", { name: "Take photo" })).toBeVisible();
  await rows.look(page, "a bag's page: an empty card, Take photo the primary");
  await openAndLook(
    run,
    () => page.getByRole("button", { name: "Print bag label" }).click(),
    "a bag's label sheet",
  );
  await page.getByRole("button", { name: "Edit place" }).click();
  await expect(
    page.getByRole("button", { name: "Done editing" }),
  ).toBeVisible();
  await rows.look(page, "a bag's Edit panel");
  await openAndLook(
    run,
    () => page.getByRole("button", { name: "Delete", exact: true }).click(),
    "a bag's Delete confirmation",
  );
}

// -- Put away (design-spec amendment 45): M31, M32, M33 and the Barcodes card -----------------------------

type PutMade = {
  /** A part bagged in 20 (pack 20) with 132 in a compartment of the scene's box, and the barcode it carries. */
  insert: ItemMade;
  insertCode: string;
  /** An item that lives nowhere yet, with its barcode, and an archived one (found by its label). */
  nowhere: ItemMade;
  nowhereCode: string;
  archived: ItemMade;
  /** Two items that carry one barcode, and the barcode. */
  twinA: ItemMade;
  twinB: ItemMade;
  shared: string;
  /** A compartment that holds one item (the place variant of M32) and its code. */
  holder: { code: string };
};

let putMade: PutMade | undefined;

/** The data of the Put away states, made once; every barcode is made for this guard. */
async function putScene(run: Run): Promise<PutMade> {
  if (putMade) return putMade;
  const { app, scene } = run;
  const id = tag();
  const insert = await createItem(app.api, {
    name: `Heat-set insert ${id}`,
    spec: "M3 x 5 x 4",
    tags: [id],
    labelQty: 20,
    supplier: {
      url: `https://bindex.example.com/p/${id}`,
      supplier: "Example shop",
      productCode: `HS${id}`,
      packQty: 20,
    },
    placement: { locationId: cell(scene.box, "C1").id, quantity: 132 },
  });
  const insertCode = ean13();
  await rememberBarcode(app.api, insert, insertCode);
  const nowhere = await createItem(app.api, {
    name: `Wing nut ${id}`,
    spec: "M6",
    tags: [id],
  });
  const nowhereCode = ean13();
  await rememberBarcode(app.api, nowhere, nowhereCode);
  const archived = await createItem(app.api, {
    name: `Old washer ${id}`,
    spec: "M4",
    tags: [id],
  });
  await app.api.post(`/api/v1/items/${archived.id}/archive`);
  const twinA = await createItem(app.api, {
    name: `Hex nut ${id}`,
    spec: "M3",
    tags: [id],
    placement: { locationId: cell(scene.box, "C2").id, quantity: 210 },
  });
  const twinB = await createItem(app.api, {
    name: `Hex nut ${id}`,
    spec: "M4",
    tags: [id],
    placement: { locationId: cell(scene.box, "C3").id, quantity: 95 },
  });
  const shared = ean13();
  await rememberBarcode(app.api, twinA, shared);
  await rememberBarcode(app.api, twinB, shared);
  const holder = cell(scene.box, "C2");
  putMade = {
    insert,
    insertCode,
    nowhere,
    nowhereCode,
    archived,
    twinA,
    twinB,
    shared,
    holder: { code: holder.code as string },
  };
  return putMade;
}

/** Types a code in the scanner's field and presses Enter; the sheet that answers is the page's top layer. */
async function typeInScanner(page: Page, text: string): Promise<void> {
  const field = codeField(page);
  await field.fill(text);
  await field.press("Enter");
}

/** Closes the Put away sheet that is open, and waits until the app has closed it. */
async function closePutSheet(page: Page): Promise<void> {
  await escapeSheet(page);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(codeField(page)).toBeFocused();
}

/**
 * 20. M31, the Put away sheet: before Add (its Print and its 52 px Add in the
 * footer), with Another place… open, with no place (Scan where it goes and
 * Choose a place), an archived item (Open item), and after Add with a label
 * still wanted (Done and Print side by side). No print button is pressed.
 */
export async function putAway(run: Run): Promise<void> {
  const { app, rows } = run;
  const { page } = app;
  const made = await putScene(run);
  await withoutCamera(page);
  await app.visit("/scan?mode=put-away");
  await expect(codeField(page)).toBeVisible();
  const sheet = page.getByRole("dialog", { name: "Put away" });

  await typeInScanner(page, made.insertCode);
  await expect(sheet.locator('[data-put="add"]')).toBeVisible();
  await rows.look(page, "Put away, before Add");
  await sheet.getByRole("button", { name: "Another place…" }).click();
  await expect(
    sheet.getByRole("button", { name: "Another place: no place chosen" }),
  ).toBeVisible();
  await rows.look(page, "Put away, Another place… open");
  await closePutSheet(page);

  await typeInScanner(page, made.nowhereCode);
  await expect(sheet.getByText("No place yet")).toBeVisible();
  await rows.look(page, "Put away, no place yet");
  await closePutSheet(page);

  await typeInScanner(page, made.archived.code);
  await expect(sheet.getByRole("link", { name: "Open item" })).toBeVisible();
  await rows.look(page, "Put away, an archived item");
  await closePutSheet(page);

  await typeInScanner(page, made.insertCode);
  await sheet.locator('[data-put="add"]').click();
  await expect(sheet.getByRole("button", { name: "Done" })).toBeVisible();
  await expect(
    sheet.getByRole("button", { name: /^Print 1 label$/ }),
  ).toBeVisible();
  await rows.look(page, "Put away, after Add with a label still wanted");
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
}

/**
 * 20b. The Take out sheet (design-spec amendment 54): before the take (its one 52 px "Take out 1" in the footer), with
 * two places (the chips above it), at the limit, with none there, for an archived part, and with the alert of a
 * refusal above the button. No take is pressed except the one the refusal comes from, which the server refuses.
 */
export async function takeOut(run: Run): Promise<void> {
  const { app, rows } = run;
  const { page } = app;
  const id = tag();
  const box = await createBox(app.api, {
    name: `Take box ${id}`,
    rows: 2,
    cols: 2,
  });
  const second = await createBox(app.api, {
    name: `Take box two ${id}`,
    rows: 1,
    cols: 2,
  });
  const make = (name: string, where: string, quantity: number) =>
    createItem(app.api, {
      name: `${name} ${id}`,
      spec: "M3 x 5",
      tags: [id],
      placement: { locationId: cell(box, where).id, quantity },
    });
  const single = await make("Washer", "A1", 20);
  const insert = await make("Heat-set insert", "A2", 132);
  await app.api.post("/api/v1/stock/adjust", {
    itemId: insert.id,
    locationId: cell(second, "A1").id,
    delta: 40,
    reason: "receive",
  });
  const pair = await make("Spacer", "B1", 2);
  const empty = await make("Empty", "B2", 0);
  const old = await make("Old washer", "A1", 3);
  await app.api.post(`/api/v1/items/${old.id}/archive`);
  const stale = await createItem(app.api, {
    name: `Stale ${id}`,
    spec: "M3 x 5",
    tags: [id],
    placement: { locationId: cell(second, "B1").id, quantity: 5 },
  });

  await withoutCamera(page);
  await app.visit("/scan?mode=take-out");
  await expect(codeField(page)).toBeVisible();
  const sheet = takeSheet(page);
  const closeTakeSheet = async () => {
    await escapeTake(page);
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await expect(codeField(page)).toBeFocused();
  };

  await typeInScanner(page, single.code);
  await expect(takeConfirm(sheet)).toHaveText("Take out 1");
  await rows.look(page, "Take out, before the take");
  await closeTakeSheet();

  await typeInScanner(page, insert.code);
  await expect(takeChips(sheet)).toBeVisible();
  await rows.look(page, "Take out, with two places");
  await closeTakeSheet();

  await typeInScanner(page, pair.code);
  await sheet.getByRole("button", { name: "One more" }).click();
  await expect(takeConfirm(sheet)).toHaveText("Take out 2");
  await rows.look(page, "Take out, at the limit");
  await closeTakeSheet();

  await typeInScanner(page, empty.code);
  await expect(takeStatus(sheet)).toContainText("There are none in");
  await rows.look(page, "Take out, none there");
  await closeTakeSheet();

  await typeInScanner(page, old.code);
  await expect(takeStatus(sheet)).toContainText("is archived");
  await rows.look(page, "Take out, an archived part");
  await closeTakeSheet();

  await typeInScanner(page, stale.code);
  await sheet
    .getByRole("spinbutton", { name: "How many to take out" })
    .fill("3");
  await app.api.post("/api/v1/stock/adjust", {
    itemId: stale.id,
    locationId: cell(second, "B1").id,
    delta: -4,
    reason: "consume",
  });
  await takeConfirm(sheet).click();
  await expect(
    sheet.getByRole("alert").filter({ hasText: "Only 1 in" }),
  ).toBeVisible();
  await rows.look(page, "Take out, the alert of a refusal");
  await closeTakeSheet();
}

/**
 * 21. M32, Which item is this?: for a barcode nothing carries (Scan its Bindex
 * label and Add it to Bindex at 52 px, Add by hand instead at 44), for a bare
 * six-character text (the search only), and after a place's label (the rows
 * only). M33, Which one came in?, with None of these at 52 px.
 */
export async function whichSheets(run: Run): Promise<void> {
  const { app, rows } = run;
  const { page } = app;
  const made = await putScene(run);
  await withoutCamera(page);
  await app.visit("/scan?mode=put-away");
  await expect(codeField(page)).toBeVisible();
  const which = page.getByRole("dialog", { name: "Which item is this?" });
  const one = page.getByRole("dialog", { name: "Which one came in?" });

  await typeInScanner(page, ean13());
  await expect(
    which.getByRole("button", { name: "Scan its Bindex label" }),
  ).toBeVisible();
  await rows.look(page, "Which item is this?");
  // The wait for a label: a Cancel above the typed field, and the sheet's place variant after a place's label.
  await which.getByRole("button", { name: "Scan its Bindex label" }).click();
  await expect(
    page.getByRole("button", { name: "Cancel scanning a label" }),
  ).toBeVisible();
  await rows.look(page, "waiting for an item's label");
  await typeInScanner(page, made.holder.code);
  await expect(which.getByText(/holds \d+ items?\./)).toBeVisible();
  await rows.look(page, "Which item is this? after a place's label");
  await closePutSheet(page);

  await typeInScanner(page, "123456");
  await expect(
    which.getByText(/^No Bindex label has the code 123456/),
  ).toBeVisible();
  await rows.look(
    page,
    "Which item is this? for a text that cannot be remembered",
  );
  await closePutSheet(page);

  await typeInScanner(page, made.shared);
  await expect(
    one.getByRole("button", { name: "None of these" }),
  ).toBeVisible();
  await rows.look(page, "Which one came in?");
  await closePutSheet(page);
}

/**
 * 22. The Barcodes card (design-spec amendment 45) on the item page and, from
 * 1024 px, in Inventory's docked panel: at rest, with the field open and a
 * refusal under it (Remove, Add a barcode, Cancel and Add at 44 px).
 */
export async function itemBarcodes(run: Run): Promise<void> {
  const { app, rows } = run;
  const { page } = app;
  const made = await putScene(run);
  const card = () =>
    page
      .locator("section", {
        has: page.getByRole("heading", { name: "Barcodes", level: 2 }),
      })
      .locator("visible=true");
  const exercise = async (where: string) => {
    await expect(
      card().getByText(made.insertCode, { exact: true }),
    ).toBeVisible();
    await rows.look(page, `${where}: the Barcodes card at rest`);
    await card().getByRole("button", { name: "Add a barcode" }).click();
    const field = card().getByLabel("Barcode", { exact: true });
    await expect(field).toBeFocused();
    await rows.look(page, `${where}: Add a barcode open`);
    await field.fill("7K2Q9X");
    await field.press("Enter");
    await expect(
      card()
        .getByRole("alert")
        .filter({ hasText: /^That reads as a Bindex code/ }),
    ).toBeVisible();
    await rows.look(page, `${where}: a refusal under the field`);
    await card().getByRole("button", { name: "Cancel" }).click();
  };
  await app.visit(`/i/${made.insert.code}`);
  await exercise("the item page");
  // The shared barcode's rows say "Also on": an item page with a link inside the card.
  await app.visit(`/i/${made.twinA.code}`);
  await expect(card().getByRole("link", { name: /Hex nut/ })).toBeVisible();
  await rows.look(page, "the item page: a barcode another item carries");
  if ((page.viewportSize()?.width ?? 0) >= 1024) {
    await app.visit(`/inventory?item=${made.insert.code}`);
    await exercise("the inventory panel");
  }
}

/**
 * 23. The Picture field of Add by hand with a suggestion (design-spec
 * amendment 48, recipe 7.40): "Did you mean" with its two corrected specs,
 * "Choose picture" and "Show no picture", all 44 px, one height to a row;
 * after a tap, "Undo". Nothing is saved: the form is only typed in.
 */
export async function addByHandSuggestion(run: Run): Promise<void> {
  const { app, rows } = run;
  const { page } = app;
  await app.visit("/inventory/new");
  await page.getByLabel("Name", { exact: true }).fill("Heat-set insert");
  await page.getByLabel("Spec").fill("M2×4.3.2");
  await page.getByLabel("Material").fill("Brass");
  await page.getByLabel("Material").blur();
  const field = page.getByRole("group", { name: "Picture", exact: true });
  const offer = field.getByRole("group", { name: "Did you mean:" });
  await expect(offer.getByRole("button")).toHaveText(["M2×4×3.2", "M2×4.3×2"]);
  await rows.look(page, "Add by hand with a suggestion");
  await offer.getByRole("button", { name: "M2×4×3.2", exact: true }).click();
  await expect(field.getByRole("button", { name: "Undo" })).toBeVisible();
  await rows.look(page, "Add by hand after a suggestion: Undo");
}

/**
 * 24. Choose picture at step 2 (amendment 48, M37, D12): the sheet's footer
 * button is 52 px, "All pictures" 44; the rows of step 1 are not `Button`s
 * and are not measured.
 */
export async function choosePictureStep2(run: Run): Promise<void> {
  const { app, rows } = run;
  const { page } = app;
  await app.visit("/inventory/new");
  await page.getByLabel("Name", { exact: true }).fill("Heat-set insert");
  await page.getByLabel("Spec").fill("M2×4.3.2");
  await page.getByLabel("Material").fill("Brass");
  await page.getByLabel("Material").blur();
  await page
    .getByRole("group", { name: "Picture", exact: true })
    .getByRole("button", { name: "Choose picture", exact: true })
    .click();
  const dialog = page.locator("dialog[open]");
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole("button", { name: /^Heat-set insert, Thread, outside diameter/ })
    .click();
  await expect(
    dialog.getByRole("button", { name: "All pictures" }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Use this picture" }),
  ).toBeVisible();
  await rows.look(page, "Choose picture, step 2");
  await dismiss(page);
}

export { ButtonRows };
