import type { Locator, Page } from "@playwright/test";
import {
  type BoxMade,
  cell,
  createBox,
  createItem,
  createPlace,
  tag,
} from "./support/data";
import { putLooseList } from "./support/drawn";
import {
  holdNext,
  installFlightHold,
  releaseAll,
  waitUntilHeld,
} from "./support/flight-hold";
import { type App, expect, test } from "./support/test";
import { addHere, startsWith, toast } from "./support/ui";

/**
 * Flow 59 on a phone (390 x 844): one "Add here" on a place's page, and a row
 * of three (design-spec amendment 50). "Add here" is alone in a bar above the
 * tab bar and is the page's one primary (a bag whose card leads and a storage
 * box whose empty state adds bags keep the primary themselves). It opens the
 * sheet "Add to <place>": what this place can take, one row each. A row with a
 * sheet of its own closes the Add sheet and opens that sheet, with focus on its
 * title; cancelling it returns focus to "Add here". The row of three, Print,
 * Check and Edit, ends the page. An archived place, or a place inside one, can
 * take nothing: it keeps its Add here and its Check, and both say why. Data is
 * made through the API; only the fake printer exists and no print button is
 * pressed. The desktop's twin is 59-add-here-desktop.spec.ts.
 */

type Place = { id: string; code: string | null; name: string };

/** The short code a place page is reached by. */
const codeOf = (place: Place): string => place.code ?? place.id;

const PRIMARY = /\bbg-accent\b/;

/** The buttons and links filled with Index Blue now in view (the map's legend swatch is not one). */
const primaries = (page: Page) =>
  page.locator("a.bg-accent:visible, button.bg-accent:visible");

/** The bar's one button. */
const barButton = (page: Page) =>
  page.locator("[data-bar]").getByRole("button", {
    name: "Add here",
    exact: true,
  });

/** The sheet "Add to <place>" or a sheet of its own, by its title. */
const sheetOf = (page: Page, name: string | RegExp) =>
  page.getByRole("dialog", { name });

/** A dialog's title: the heading focus moves to when it opens. */
const titleOf = (dialog: Locator) => dialog.getByRole("heading", { level: 2 });

/** The names of the rows of the sheet, in order: each row's noun, read through its aria-labelledby. */
async function rowNouns(sheet: Locator): Promise<string[]> {
  return sheet.locator("li > :is(a, button)").evaluateAll((els) =>
    els.map((el) => {
      const id = el.getAttribute("aria-labelledby") ?? "";
      return (document.getElementById(id)?.textContent ?? "").trim();
    }),
  );
}

/** The captions of the sheet ("Items", "Places"): present only when both groups are. */
async function captions(sheet: Locator): Promise<string[]> {
  return sheet.getByRole("heading", { level: 3 }).allTextContents();
}

/** The names of the row of three, as drawn and outside any dialog. */
async function rowNames(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [
      ...document.querySelectorAll<HTMLElement>(
        "[data-place-actions] > :is(a, button)",
      ),
    ]
      .filter((el) => !el.closest("dialog") && el.getClientRects().length > 0)
      .map(
        (el) => el.getAttribute("aria-label") ?? (el.textContent ?? "").trim(),
      ),
  );
}

/** What is focused now: tag, accessible-name-ish text, and whether it sits in the bar or a dialog. */
async function focused(page: Page) {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    return {
      tag: el?.tagName ?? "",
      text: (el?.getAttribute("aria-label") ?? el?.textContent ?? "").trim(),
      inBar: Boolean(el?.closest("[data-bar]")),
      inDialog: Boolean(el?.closest("dialog")),
    };
  });
}

/** Whether a locator's element lies wholly inside the viewport. */
async function inView(locator: Locator): Promise<boolean> {
  return locator.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return (
      box.top >= 0 &&
      box.left >= 0 &&
      box.bottom <= window.innerHeight &&
      box.right <= window.innerWidth
    );
  });
}

/**
 * The archived page links nothing that adds to the place or starts a check on
 * it: no address of the add pages for this place, no run, no check start (a
 * link a person can see, in the page's own content: the top bar's own "Add
 * item" is not this work's), and its response carries none either.
 */
async function offersNoWayIn(page: Page, label: (step: string) => string) {
  const addresses: [string, string][] = [
    ["add address", 'main a:visible[href^="/inventory/new?"][href*="place="]'],
    ["run address", 'main a:visible[href^="/inventory/run"]'],
    ["check address", 'main a:visible[href*="/check/start"]'],
  ];
  for (const [what, selector] of addresses) {
    await expect(page.locator(selector), label(`no ${what}`)).toHaveCount(0);
  }
  // Nor does the page's own response carry one, in a link or in the props of a component that is not drawn as a link.
  // (The top bar's own "Add item" is /inventory/new with no query: an address for this place always has one.)
  const response = await page.request.get(page.url());
  const text = await response.text();
  for (const [what, address] of [
    ["check", "/check/start"],
    ["add", "/inventory/new?"],
    ["run", "/inventory/run"],
  ] as const) {
    expect(text, label(`no ${what} address in the response`)).not.toContain(
      address,
    );
  }
}

async function signedIn(app: App): Promise<void> {
  await app.signIn("/places");
}

async function visit(app: App, place: Place, query = ""): Promise<void> {
  await app.visit(`/places/${codeOf(place)}${query}`);
  await app.hydrated();
}

async function archive(app: App, place: Place): Promise<void> {
  await app.api.post(`/api/v1/locations/${place.id}/archive`);
}

/** A drawer with a grid and one bin on it: the bin is a place of its own. */
async function gridWithBin(
  app: App,
  parent: Place,
  id: string,
): Promise<{ drawer: Place; bin: Place }> {
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: `Grid drawer ${id}`,
    parentId: parent.id,
  });
  await app.api.post(`/api/v1/locations/${drawer.id}/grid`, {
    across: 6,
    deep: 4,
  });
  const made = await app.api.post<{ bins: Place[] }>(
    `/api/v1/locations/${drawer.id}/bins`,
    {
      changes: [
        {
          op: "add",
          // No height: a new bin starts at the height of the newest bin on any grid, so a height left here would show in the next spec that adds a first bin.
          rect: { col: 0, row: 0, across: 2, deep: 2 },
        },
      ],
    },
  );
  const bin = made.bins[0];
  if (!bin) throw new Error("the bin was not made");
  return { drawer, bin };
}

test("a shelf: one primary, its sheet says what fits, and each row goes where it says", async ({
  app,
  page,
}) => {
  const id = tag();
  await signedIn(app);
  const room = await createPlace(app.api, { kind: "room", name: `Room ${id}` });
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Wall rack ${id}`,
    parentId: room.id,
  });
  await visit(app, shelf);

  // One primary on the page: Add here, in the bar.
  await expect(primaries(page)).toHaveCount(1);
  await expect(barButton(page)).toHaveClass(PRIMARY);
  await expect(barButton(page)).toHaveAttribute("aria-haspopup", "dialog");
  await expect(
    page.getByRole("group", { name: "Add to this place" }),
  ).toBeVisible();

  // Its sheet: the title takes focus, the captions and the rows are in order, each with its hint.
  const sheet = await addHere(page);
  await expect(sheet).toHaveAccessibleName(`Add to ${shelf.name}`);
  await expect(titleOf(sheet)).toBeFocused();
  expect(await captions(sheet)).toEqual(["Items", "Places"]);
  expect(await rowNouns(sheet)).toEqual([
    "Part",
    "Tool",
    "Place inside",
    "Organiser box",
    "Grid",
  ]);
  const hints: [string, "link" | "button", string][] = [
    ["Part", "link", "Screws, nuts and other parts you count"],
    ["Tool", "link", "A tool that lives here"],
    ["Place inside", "button", "A shelf, drawer or other place in this one"],
    ["Organiser box", "button", "A box with compartments"],
    ["Grid", "button", "A Gridfinity baseplate that bins stand on"],
  ];
  for (const [noun, role, hint] of hints) {
    const row = sheet.getByRole(role, { name: noun, exact: true });
    await expect(row).toBeVisible();
    await expect(row).toHaveAccessibleDescription(hint);
    // A row that opens a sheet says so; a link row does not.
    if (role === "button") {
      await expect(row).toHaveAttribute("aria-haspopup", "dialog");
    }
  }
  const place = encodeURIComponent(codeOf(shelf));
  await expect(
    sheet.getByRole("link", { name: "Part", exact: true }),
  ).toHaveAttribute("href", `/inventory/new?kind=part&place=${place}`);
  await expect(
    sheet.getByRole("link", { name: "Tool", exact: true }),
  ).toHaveAttribute("href", `/inventory/new?kind=tool&place=${place}`);

  // Escape: the sheet is gone and focus is on Add here.
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(barButton(page)).toBeFocused();

  // Place inside: the Add sheet has gone before the next one is shown; focus on its title; Cancel returns to Add here.
  await addHere(page, "Place inside");
  const inside = sheetOf(page, `Add place inside ${shelf.name}`);
  await expect(inside).toBeVisible();
  await expect(page.locator("dialog[open]")).toHaveCount(1);
  await expect(titleOf(inside)).toBeFocused();
  await inside.getByRole("button", { name: "Cancel" }).click();
  await expect(inside).toBeHidden();
  await expect(barButton(page)).toBeFocused();

  // Organiser box: its line sends a person to Add here, then Grid; Close returns to Add here.
  await addHere(page, "Organiser box");
  const boxSheet = sheetOf(page, `Add organiser box inside ${shelf.name}`);
  await expect(boxSheet).toBeVisible();
  await expect(page.locator("dialog[open]")).toHaveCount(1);
  await expect(titleOf(boxSheet)).toBeFocused();
  await expect(
    boxSheet.getByText(
      "A Gridfinity baseplate? Open its drawer, then Add here, then Grid.",
    ),
  ).toBeVisible();
  await boxSheet.getByRole("button", { name: "Close" }).click();
  await expect(boxSheet).toBeHidden();
  await expect(barButton(page)).toBeFocused();

  // Grid: add 9 x 6; the page becomes a shelf with a grid and focus is on the visible Add here.
  await addHere(page, "Grid");
  const gridSheet = sheetOf(page, `Add a grid to ${shelf.name}`);
  await expect(gridSheet).toBeVisible();
  await expect(page.locator("dialog[open]")).toHaveCount(1);
  await expect(titleOf(gridSheet)).toBeFocused();
  await gridSheet.getByLabel("Units across").fill("9");
  await gridSheet.getByLabel("Units front to back").fill("6");
  await gridSheet
    .getByRole("button", { name: "Add grid", exact: true })
    .click();
  await expect(toast(page, `grid to ${shelf.name}.`)).toBeVisible();
  await expect(gridSheet).toBeHidden();
  await expect(barButton(page)).toBeFocused();
  // It is a place with a grid now: Part, Tool and Place inside, and no Grid.
  const after = await addHere(page);
  // The page behind the sheet is drawn again after the grid is added; on a slow machine the sheet can open first, so wait for its rows.
  await expect
    .poll(() => rowNouns(after))
    .toEqual(["Part", "Tool", "Place inside"]);
  await expect(
    after.getByRole("button", { name: "Grid", exact: true }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(after).toBeHidden();
  await expect(barButton(page)).toBeFocused();
});

/**
 * A shelf whose grid has been added while the page's own redraw is still on its
 * way: the answer of the "Add grid" press has reached the page (the sheet is
 * closed and the toast is up) and the new page behind it is held back, for as
 * long as the test says and not for as long as the machine takes. It is the
 * window a slow phone opens; nothing here depends on speed. The page still
 * shows the shelf as it was (a Grid row among its rows), and the bar's button
 * in it is the one that was drawn before the grid was added.
 */
async function shelfWithRedrawHeld(app: App, page: Page) {
  const id = tag();
  await installFlightHold(page);
  await signedIn(app);
  const room = await createPlace(app.api, { kind: "room", name: `Room ${id}` });
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Wall rack ${id}`,
    parentId: room.id,
  });
  await visit(app, shelf);
  await addHere(page, "Grid");
  const gridSheet = sheetOf(page, `Add a grid to ${shelf.name}`);
  await expect(titleOf(gridSheet)).toBeFocused();
  await gridSheet.getByLabel("Units across").fill("9");
  await gridSheet.getByLabel("Units front to back").fill("6");
  // The answer's first row is the result (the toast and the closed sheet); the rest, the page's new data, is held.
  await holdNext(page, {
    request: "action",
    cuts: [{ pattern: "(^|\\n)1:", at: "end" }],
  });
  await gridSheet
    .getByRole("button", { name: "Add grid", exact: true })
    .click();
  await waitUntilHeld(page);
  await expect(toast(page, `grid to ${shelf.name}.`)).toBeVisible();
  await expect(gridSheet).toBeHidden();
  return shelf;
}

/** Lets the held redraw through; resolves when the open sheet's rows follow the page (a grid is there, so no Grid row). */
async function redrawLands(page: Page, sheet: Locator) {
  await releaseAll(page);
  await expect
    .poll(() => rowNouns(sheet))
    .toEqual(["Part", "Tool", "Place inside"]);
}

/**
 * Add here is pressed while the page behind has not changed yet. The redraw
 * then lands with the sheet open, and the page's tree changes with the grid:
 * the bar's button is drawn again, as a new element, and the one the sheet
 * remembers as its opener has left the document. Closing the sheet gives focus
 * to the Add here that is on the page now, by Escape and by Close alike.
 */
for (const closer of ["Escape", "Close"] as const) {
  test(`Add here opened before the page was redrawn: ${closer} gives focus to the Add here on the page now`, async ({
    app,
    page,
  }) => {
    await shelfWithRedrawHeld(app, page);
    try {
      await expect(barButton(page)).toBeFocused();
      const before = await barButton(page).elementHandle();
      if (!before) throw new Error("no bar button");
      const sheet = await addHere(page);
      const dialog = await sheet.elementHandle();
      if (!dialog) throw new Error("no sheet");
      // The page behind has not changed: the sheet still offers a Grid.
      expect(await rowNouns(sheet)).toContain("Grid");
      await redrawLands(page, sheet);
      const replaced = !(await before.evaluate((el) => el.isConnected));
      test.info().annotations.push({
        type: "bar button is a new element after the redraw",
        description: String(replaced),
      });
      test.info().annotations.push({
        type: "the sheet's dialog is a new element after the redraw",
        description: String(!(await dialog.evaluate((el) => el.isConnected))),
      });
      if (closer === "Escape") await page.keyboard.press("Escape");
      else await sheet.getByRole("button", { name: "Close" }).click();
      await expect(sheet).toBeHidden();
      await expect(barButton(page)).toBeFocused();
      await expect(primaries(page)).toHaveCount(1);
    } finally {
      await releaseAll(page);
    }
  });
}

test("a sheet opened from the Add sheet after the redraw gives focus back to the Add here on the page now", async ({
  app,
  page,
}) => {
  const shelf = await shelfWithRedrawHeld(app, page);
  try {
    const sheet = await addHere(page);
    await redrawLands(page, sheet);
    await sheet
      .getByRole("button", { name: "Place inside", exact: true })
      .click();
    await expect(sheet).toBeHidden();
    const inside = sheetOf(page, `Add place inside ${shelf.name}`);
    await expect(inside).toBeVisible();
    await expect(titleOf(inside)).toBeFocused();
    await inside.getByRole("button", { name: "Cancel" }).click();
    await expect(inside).toBeHidden();
    await expect(barButton(page)).toBeFocused();
  } finally {
    await releaseAll(page);
  }
});

/** One kind of place: where to find its page and what it offers. */
type Kind = {
  name: string;
  path: string;
  /** Whether the bar's Add here is the page's primary. */
  primary: boolean;
  rows: string[];
  captions: string[];
  row: string[];
};

const PLACE_ROW = ["Print place label", "Start stock check", "Edit place"];

test("every kind of place offers what it can take", async ({
  app,
  page,
  baseURL,
}) => {
  const id = tag();
  await signedIn(app);
  const room = await createPlace(app.api, { kind: "room", name: `Room ${id}` });
  const cabinet = await createPlace(app.api, {
    kind: "cabinet",
    name: `Cabinet ${id}`,
    parentId: room.id,
  });
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Shelf ${id}`,
    parentId: room.id,
  });
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: `Drawer ${id}`,
    parentId: cabinet.id,
  });
  const gridless = await createPlace(app.api, {
    kind: "box",
    name: `Plain box ${id}`,
    parentId: room.id,
  });
  const { drawer: gridded, bin } = await gridWithBin(app, room, id);
  const withBags = await createPlace(app.api, {
    kind: "storage_box",
    name: `Bag box ${id}`,
    parentId: room.id,
  });
  await app.api.post(`/api/v1/locations/${withBags.id}/bags`, {
    bags: [{ description: "USB cables" }, {}],
  });
  const noBags = await createPlace(app.api, {
    kind: "storage_box",
    name: `Empty box ${id}`,
    parentId: room.id,
  });
  const emptyBag = await createPlace(app.api, {
    kind: "bag",
    name: `Empty bag ${id}`,
    parentId: room.id,
  });
  const listedBag = await createPlace(app.api, {
    kind: "bag",
    name: `Listed bag ${id}`,
    parentId: room.id,
  });
  await putLooseList(page, String(baseURL), listedBag.id, ["Spare fuses"]);
  const organiser = await createBox(app.api, {
    name: `Organiser ${id}`,
    rows: 2,
    cols: 3,
    parentId: room.id,
  });

  const twoGroups = ["Items", "Places"];
  const kinds: Kind[] = [
    {
      name: "room",
      path: `/places/${codeOf(room)}`,
      primary: true,
      rows: ["Part", "Tool", "Place inside", "Organiser box"],
      captions: twoGroups,
      row: PLACE_ROW,
    },
    {
      name: "cabinet",
      path: `/places/${codeOf(cabinet)}`,
      primary: true,
      rows: ["Part", "Tool", "Place inside", "Organiser box"],
      captions: twoGroups,
      row: PLACE_ROW,
    },
    {
      name: "shelf with no grid",
      path: `/places/${codeOf(shelf)}`,
      primary: true,
      rows: ["Part", "Tool", "Place inside", "Organiser box", "Grid"],
      captions: twoGroups,
      row: PLACE_ROW,
    },
    {
      name: "drawer with no grid",
      path: `/places/${codeOf(drawer)}`,
      primary: true,
      rows: ["Part", "Tool", "Place inside", "Grid"],
      captions: twoGroups,
      row: PLACE_ROW,
    },
    {
      name: "box with no grid",
      path: `/places/${codeOf(gridless)}`,
      primary: true,
      rows: ["Part", "Tool", "Place inside", "Organiser box"],
      captions: twoGroups,
      row: PLACE_ROW,
    },
    {
      name: "drawer with a grid",
      path: `/places/${codeOf(gridded)}`,
      primary: true,
      rows: ["Part", "Tool", "Place inside"],
      captions: twoGroups,
      row: PLACE_ROW,
    },
    {
      name: "bin",
      path: `/places/${codeOf(bin)}`,
      primary: true,
      rows: ["Part", "Tool"],
      captions: [],
      row: ["Print bin label", "Start stock check", "Edit place"],
    },
    {
      name: "storage box with bags",
      path: `/places/${codeOf(withBags)}`,
      primary: true,
      rows: ["Part", "Tool", "Bags"],
      captions: twoGroups,
      row: ["Print labels", "Start stock check", "Edit place"],
    },
    {
      // "No bags yet" holds the primary "Add bags"; the bar's button is secondary.
      name: "storage box with no bags",
      path: `/places/${codeOf(noBags)}`,
      primary: false,
      rows: ["Part", "Tool", "Bags"],
      captions: twoGroups,
      row: ["Print labels", "Start stock check", "Edit place"],
    },
    {
      // The empty card's "Take photo" is the primary.
      name: "bag with an empty card",
      path: `/places/${codeOf(emptyBag)}`,
      primary: false,
      rows: ["Part", "Tool"],
      captions: [],
      row: ["Print bag label", "Start stock check", "Edit place"],
    },
    {
      name: "bag with a list",
      path: `/places/${codeOf(listedBag)}`,
      primary: true,
      rows: ["Part", "Tool"],
      captions: [],
      row: ["Print bag label", "Start stock check", "Edit place"],
    },
    {
      name: "organiser box with a compartment chosen",
      path: `/places/${organiser.box.code}?cell=B1`,
      primary: true,
      rows: ["Run of sizes", "Something in B1"],
      captions: [],
      row: ["Print box label", "Start stock check", "Edit box"],
    },
    {
      name: "organiser box with none chosen",
      path: `/places/${organiser.box.code}`,
      primary: true,
      rows: ["Run of sizes", "Something in one compartment"],
      captions: [],
      row: ["Print box label", "Start stock check", "Edit box"],
    },
  ];

  for (const kind of kinds) {
    await app.visit(kind.path);
    await app.hydrated();
    const bar = barButton(page);
    await expect(bar, `${kind.name}: the bar`).toBeVisible();
    if (kind.primary) {
      await expect(bar, `${kind.name}: primary`).toHaveClass(PRIMARY);
    } else {
      await expect(bar, `${kind.name}: secondary`).not.toHaveClass(PRIMARY);
    }
    expect(await rowNames(page), `${kind.name}: the row of three`).toEqual(
      kind.row,
    );
    const sheet = await addHere(page);
    expect(await rowNouns(sheet), `${kind.name}: the sheet's rows`).toEqual(
      kind.rows,
    );
    expect(await captions(sheet), `${kind.name}: the captions`).toEqual(
      kind.captions,
    );
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect(bar, `${kind.name}: focus after Escape`).toBeFocused();
  }
});

test("an organiser box: Run of sizes, Something in B1, and a blocked row that points at the map", async ({
  app,
  page,
}) => {
  const id = tag();
  await signedIn(app);
  const room = await createPlace(app.api, { kind: "room", name: `Room ${id}` });
  const made: BoxMade = await createBox(app.api, {
    name: `Organiser ${id}`,
    rows: 3,
    cols: 4,
    parentId: room.id,
  });
  const box = made.box;
  await createItem(app.api, {
    name: `Hex nut ${id}`,
    spec: "M5",
    placement: { locationId: cell(made, "B1").id, quantity: 5 },
  });
  await visit(app, box);

  // No compartment chosen: Run of sizes is a link; the second row says why it cannot act yet.
  // The page is scrolled to its foot first, so the press has to bring the map back into view.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const sheet = await addHere(page);
  expect(await rowNouns(sheet)).toEqual([
    "Run of sizes",
    "Something in one compartment",
  ]);
  expect(await captions(sheet)).toEqual([]);
  await expect(
    sheet.getByRole("link", { name: "Run of sizes", exact: true }),
  ).toHaveAttribute("href", `/inventory/run?place=${codeOf(box)}`);
  await expect(
    sheet.getByRole("link", { name: "Run of sizes", exact: true }),
  ).toHaveAccessibleDescription(
    "Several sizes of one part, one to a compartment",
  );
  const blocked = sheet.getByRole("button", {
    name: "Something in one compartment",
    exact: true,
  });
  await expect(blocked).toHaveAccessibleDescription(
    "Tap its compartment on the map first",
  );
  await expect(blocked).not.toHaveAttribute("aria-haspopup", /./);
  await blocked.click();

  // A press is never ignored: no dialog stays open and focus is on the map's cell, in view.
  await expect(sheet).toBeHidden();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  const a1 = page.getByRole("button", { name: startsWith("A1,") });
  await expect(a1).toBeFocused();
  expect(await a1.getAttribute("aria-label")).toMatch(/^A1, empty/);
  expect(await inView(a1)).toBe(true);

  // Tap B1: the row names it; its press hands over to Put something in <box> / B1.
  await page.getByRole("button", { name: startsWith("B1,") }).click();
  const chosen = await addHere(page);
  expect(await rowNouns(chosen)).toEqual(["Run of sizes", "Something in B1"]);
  const something = chosen.getByRole("button", {
    name: "Something in B1",
    exact: true,
  });
  await expect(something).toHaveAccessibleDescription(
    "Find an item, or add a new one there",
  );
  await expect(something).toHaveAttribute("aria-haspopup", "dialog");
  await something.click();
  const put = sheetOf(page, `Put something in ${box.name} / B1`);
  await expect(put).toBeVisible();
  await expect(chosen).toBeHidden();
  await expect(page.locator("dialog[open]")).toHaveCount(1);
  await expect(titleOf(put)).toBeFocused();
  await put.getByRole("button", { name: "Cancel" }).click();
  await expect(put).toBeHidden();
  await expect(barButton(page)).toBeFocused();

  // The card's Put something here opens the same dialog; Cancel returns focus to the card's button.
  const card = page.getByRole("button", { name: "Put something here" });
  await card.click();
  await expect(put).toBeVisible();
  await expect(titleOf(put)).toBeFocused();
  await put.getByRole("button", { name: "Cancel" }).click();
  await expect(put).toBeHidden();
  await expect(card).toBeFocused();

  // Run of sizes goes to step 1 of the run with the box chosen.
  await addHere(page, "Run of sizes");
  await expect(page).toHaveURL(
    new RegExp(`/inventory/run\\?place=${codeOf(box)}`),
  );
  await expect(page.getByText(`They go in ${box.name}.`)).toBeVisible();
});

test("Edit hides the bar and Done brings it back", async ({ app, page }) => {
  const id = tag();
  await signedIn(app);
  const room = await createPlace(app.api, { kind: "room", name: `Room ${id}` });
  const organiser = await createBox(app.api, {
    name: `Organiser ${id}`,
    rows: 2,
    cols: 2,
    parentId: room.id,
  });
  const { drawer } = await gridWithBin(app, room, id);
  const bag = await createPlace(app.api, {
    kind: "bag",
    name: `Bag ${id}`,
    parentId: room.id,
  });

  // A plain place, a gridded drawer and an organiser box: while Edit is open no bar and no primary.
  const pages: [string, string, "Edit place" | "Edit box"][] = [
    ["a room", `/places/${codeOf(room)}`, "Edit place"],
    ["a drawer with a grid", `/places/${codeOf(drawer)}`, "Edit place"],
    ["an organiser box", `/places/${organiser.box.code}`, "Edit box"],
  ];
  for (const [name, path, edit] of pages) {
    await app.visit(path);
    await app.hydrated();
    await expect(barButton(page), `${name}: the bar`).toBeVisible();
    await page.getByRole("button", { name: edit, exact: true }).click();
    const done = page.getByRole("button", { name: "Done editing" });
    await expect(done, `${name}: Done editing`).toBeVisible();
    await expect(page.locator("[data-bar]"), `${name}: no bar`).toHaveCount(0);
    await expect(primaries(page), `${name}: no primary`).toHaveCount(0);
    await expect(done, `${name}: focus stays on the button`).toBeFocused();
    await done.click();
    await expect(barButton(page), `${name}: the bar is back`).toBeVisible();
    await expect(
      page.getByRole("button", { name: edit, exact: true }),
    ).toBeFocused();
  }

  // A bag with an empty card: while editing, "Take photo" is still the one primary.
  await app.visit(`/places/${codeOf(bag)}`);
  await app.hydrated();
  await expect(barButton(page)).not.toHaveClass(PRIMARY);
  await expect(primaries(page)).toHaveCount(1);
  await page.getByRole("button", { name: "Edit place", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Done editing" }),
  ).toBeVisible();
  await expect(page.locator("[data-bar]")).toHaveCount(0);
  await expect(primaries(page)).toHaveCount(1);
  await expect(primaries(page).getByText("Take photo")).toBeVisible();
});

test("the keyboard reaches Add here after the row", async ({ app, page }) => {
  const id = tag();
  await signedIn(app);
  const room = await createPlace(app.api, { kind: "room", name: `Room ${id}` });
  const cabinet = await createPlace(app.api, {
    kind: "cabinet",
    name: `Cabinet ${id}`,
    parentId: room.id,
  });
  await visit(app, cabinet);

  // Print, Check, Edit, then Add here. (Print is only focused, never pressed.)
  await page.getByRole("button", { name: "Print place label" }).focus();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Start stock check" }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "Edit place", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(barButton(page)).toBeFocused();

  // Enter opens the sheet; Tab moves through the rows and Close and stays in the dialog.
  await page.keyboard.press("Enter");
  const sheet = sheetOf(page, `Add to ${cabinet.name}`);
  await expect(sheet).toBeVisible();
  await expect(titleOf(sheet)).toBeFocused();
  const seen: string[] = [];
  for (let step = 0; step < 5; step += 1) {
    await page.keyboard.press("Tab");
    const now = await focused(page);
    expect(now.inDialog, `tab stop ${step + 1} stays in the dialog`).toBe(true);
    seen.push(now.text);
  }
  // One Tab more leaves the dialog's last stop, and the page behind it is inert: focus never lands on it.
  await page.keyboard.press("Tab");
  const beyond = await focused(page);
  expect(
    beyond.inDialog || beyond.tag === "BODY",
    `a sixth Tab leaves focus in the dialog or off the page (saw ${JSON.stringify(beyond)})`,
  ).toBe(true);
  // Part, Tool, Place inside, Organiser box and Close are all reached (their text starts with the noun or is "Close").
  for (const noun of [
    "Part",
    "Tool",
    "Place inside",
    "Organiser box",
    "Close",
  ]) {
    expect(
      seen.some((text) => text.startsWith(noun)),
      `${noun} is reached by Tab (saw ${JSON.stringify(seen)})`,
    ).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(barButton(page)).toBeFocused();
});

test("Part and Tool open the add form with this place chosen", async ({
  app,
  page,
}) => {
  const id = tag();
  await signedIn(app);
  const room = await createPlace(app.api, { kind: "room", name: `Room ${id}` });
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: `Drawer ${id}`,
    parentId: room.id,
  });
  const place = encodeURIComponent(codeOf(drawer));
  for (const [row, kind] of [
    ["Part", "part"],
    ["Tool", "tool"],
  ] as const) {
    await visit(app, drawer);
    await addHere(page, row);
    await expect(page).toHaveURL(
      new RegExp(`/inventory/new\\?kind=${kind}&place=${place}$`),
    );
    await app.hydrated();
    await expect(
      page.getByRole("button", { name: startsWith("Place:") }),
    ).toHaveAccessibleName(new RegExp(drawer.name));
  }
});

test("a storage box: Bags hands over to Add bags, and the bar is secondary while the empty state adds them", async ({
  app,
  page,
}) => {
  const id = tag();
  await signedIn(app);
  const room = await createPlace(app.api, { kind: "room", name: `Room ${id}` });
  const box = await createPlace(app.api, {
    kind: "storage_box",
    name: `Box ${id}`,
    parentId: room.id,
  });
  await visit(app, box);
  await expect(page.getByText("No bags yet")).toBeVisible();

  // The empty state's "Add bags" is the page's one primary; the bar's Add here is not.
  await expect(barButton(page)).not.toHaveClass(PRIMARY);
  await expect(primaries(page)).toHaveCount(1);
  await expect(primaries(page).getByText("Add bags")).toBeVisible();

  const sheet = await addHere(page);
  expect(await rowNouns(sheet)).toEqual(["Part", "Tool", "Bags"]);
  await sheet.getByRole("button", { name: "Bags", exact: true }).click();
  const bags = sheetOf(page, `Add bags to ${box.name}`);
  await expect(bags).toBeVisible();
  await expect(sheet).toBeHidden();
  await expect(page.locator("dialog[open]")).toHaveCount(1);
  await expect(titleOf(bags)).toBeFocused();
  await bags.getByRole("button", { name: "Cancel" }).click();
  await expect(bags).toBeHidden();
  await expect(barButton(page)).toBeFocused();
});

/** The row of three at a width: words, icons, one line or three columns. */
async function rowAt(page: Page) {
  return page.evaluate(() => {
    // The page streams in: a parked copy of the row waits in a hidden element until it is swapped in.
    const row = [
      ...document.querySelectorAll<HTMLElement>("[data-place-actions]"),
    ].find((el) => el.getClientRects().length > 0);
    if (!row)
      throw new Error("no visible [data-place-actions] row on the page");
    const buttons = [
      ...row.querySelectorAll<HTMLElement>(":scope > :is(a, button)"),
    ].map((el) => {
      const box = el.getBoundingClientRect();
      return {
        visible: el.innerText.trim(),
        height: box.height,
        top: Math.round(box.top),
        width: box.width,
        hasIcon: [...el.querySelectorAll("svg")].some(
          (svg) => svg.getClientRects().length > 0,
        ),
        clipped: el.scrollWidth > el.clientWidth,
      };
    });
    return {
      display: getComputedStyle(row).display,
      width: row.getBoundingClientRect().width,
      buttons,
    };
  });
}

test("the row of three: short words and three columns below 31rem, full words in one line from it", async ({
  app,
  page,
}) => {
  const id = tag();
  await signedIn(app);
  const room = await createPlace(app.api, { kind: "room", name: `Room ${id}` });
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Shelf ${id}`,
    parentId: room.id,
  });
  await visit(app, shelf);
  await expect(page.locator("[data-place-actions]:visible")).toBeVisible();
  // The row is the page's width less 48 px (24 px gutters from 768; 16 px below, so the thresholds sit in the window): 31rem = 496 px, 17.5rem = 280 px.
  for (const width of [246, 300, 311, 312, 390, 527, 528, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator("[data-place-actions]:visible")).toBeVisible();
    const row = await rowAt(page);
    const label = `${width} px window (row ${Math.round(row.width)} px)`;
    expect(row.buttons, label).toHaveLength(3);
    if (row.width < 496) {
      expect(row.display, label).toBe("grid");
      expect(
        row.buttons.map((b) => b.visible),
        label,
      ).toEqual(["Print", "Check", "Edit"]);
      const [first, second, third] = row.buttons;
      expect(
        Math.abs((first?.width ?? 0) - (second?.width ?? 1)),
        label,
      ).toBeLessThan(0.6);
      expect(
        Math.abs((second?.width ?? 0) - (third?.width ?? 1)),
        label,
      ).toBeLessThan(0.6);
    } else {
      expect(row.display, label).toBe("flex");
      expect(
        row.buttons.map((b) => b.visible),
        label,
      ).toEqual(["Print place label", "Start stock check", "Edit"]);
    }
    for (const button of row.buttons) {
      expect(button.height, `${label}: 44 px tall`).toBeCloseTo(44, 0);
      expect(button.clipped, `${label}: ${button.visible} is clipped`).toBe(
        false,
      );
      expect(button.hasIcon, `${label}: icon of ${button.visible}`).toBe(
        row.width >= 280,
      );
    }
    expect(
      new Set(row.buttons.map((b) => b.top)).size,
      `${label}: one line`,
    ).toBe(1);
  }
  expect(await rowNames(page)).toEqual(PLACE_ROW);
});

/** The kinds of archived place the test goes through. */
type Archived = {
  name: string;
  place: Place;
  check: string;
};

test("an archived place keeps Add here and Check, and both say why", async ({
  app,
  page,
}) => {
  const id = tag();
  await signedIn(app);
  const room = await createPlace(app.api, { kind: "room", name: `Room ${id}` });
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Archived shelf ${id}`,
    parentId: room.id,
  });
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: `Archived drawer ${id}`,
    parentId: room.id,
  });
  const { drawer: gridded } = await gridWithBin(app, room, id);
  const organiser = await createBox(app.api, {
    name: `Archived organiser ${id}`,
    rows: 2,
    cols: 2,
    parentId: room.id,
  });
  const storage = await createPlace(app.api, {
    kind: "storage_box",
    name: `Archived storage ${id}`,
    parentId: room.id,
  });
  await app.api.post(`/api/v1/locations/${storage.id}/bags`, {
    bags: [{ description: "Cables" }],
  });
  const bag = await createPlace(app.api, {
    kind: "bag",
    name: `Archived bag ${id}`,
    parentId: room.id,
  });
  const archived: Archived[] = [
    { name: "a shelf", place: shelf, check: "Start stock check" },
    { name: "a drawer", place: drawer, check: "Start stock check" },
    {
      name: "a drawer with a grid",
      place: gridded,
      check: "Start stock check",
    },
    {
      name: "an organiser box",
      place: organiser.box,
      check: "Start stock check",
    },
    { name: "a storage box", place: storage, check: "Start stock check" },
    { name: "a bag", place: bag, check: "Start stock check" },
  ];
  for (const entry of archived) await archive(app, entry.place);

  const checksFor = async (place: Place) => {
    const listed = await app.api.get<{
      items: { scopeLocationId: string }[];
    }>("/api/v1/stock-checks?limit=200");
    return listed.items.filter((c) => c.scopeLocationId === place.id);
  };

  // The finder sees a check that does exist (so "none" below means none): a control on the room, abandoned at once.
  const control = await app.api.post<{ id: string }>("/api/v1/stock-checks", {
    scopeLocationId: room.id,
  });
  try {
    expect(await checksFor(room)).toHaveLength(1);
  } finally {
    await app.api.post(`/api/v1/stock-checks/${control.id}/abandon`, {});
  }

  for (const { name, place, check } of archived) {
    const label = (step: string) => `${name}: ${step}`;
    await visit(app, place);
    const url = page.url();

    // The bar stays, secondary: nothing on the page offers a way in.
    await expect(barButton(page), label("the bar")).toBeVisible();
    await expect(barButton(page), label("secondary")).not.toHaveClass(PRIMARY);

    // The page offers no address that adds or starts anything.
    await offersNoWayIn(page, label);
    await expect(
      page.getByRole("link", { name: check }),
      label("Check is no link"),
    ).toHaveCount(0);

    // Add here: the warning, no rows, no captions; Close returns focus to Add here.
    const sheet = await addHere(page);
    await expect(sheet, label("title")).toHaveAccessibleName(
      `Add to ${place.name}`,
    );
    await expect(
      sheet.getByText(
        `${place.name} is archived, so nothing can be added here. Unarchive it first.`,
      ),
      label("the warning"),
    ).toBeVisible();
    // A screen reader hears the reason with the title, not only on moving on.
    await expect(
      sheet,
      label("described by the warning"),
    ).toHaveAccessibleDescription(
      `${place.name} is archived, so nothing can be added here. Unarchive it first.`,
    );
    await expect(sheet.getByRole("listitem"), label("no rows")).toHaveCount(0);
    expect(await captions(sheet), label("no captions")).toEqual([]);
    await expect(sheet.getByRole("link"), label("no links")).toHaveCount(0);
    await expect(
      sheet.getByRole("button", { name: "Show Unarchive" }),
      label("Show Unarchive"),
    ).toBeVisible();
    await sheet.getByRole("button", { name: "Close", exact: true }).click();
    await expect(sheet).toBeHidden();
    await expect(barButton(page), label("focus after Close")).toBeFocused();

    // Check: a button, not a link; a press does not navigate; the dialog says why.
    const checkButton = page.getByRole("button", { name: check, exact: true });
    await expect(checkButton, label("Check")).toBeVisible();
    await checkButton.click();
    const dialog = sheetOf(page, "Stock check");
    await expect(dialog, label("the dialog")).toBeVisible();
    await expect(titleOf(dialog)).toBeFocused();
    await expect(
      dialog.getByText(
        `${place.name} is archived, so its stock cannot be checked. Unarchive it first.`,
      ),
      label("the Check words"),
    ).toBeVisible();
    await expect(
      dialog.getByRole("button"),
      label("the dialog's buttons"),
    ).toHaveText(["Close", "Show Unarchive"]);
    expect(page.url(), label("no navigation")).toBe(url);
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(checkButton, label("focus after Close")).toBeFocused();

    // Nothing started a check.
    expect(await checksFor(place), label("no check exists")).toEqual([]);

    // Show Unarchive from the sheet: the Edit panel is open (so no bar) and focus is on Unarchive, in view.
    const again = await addHere(page);
    await again.getByRole("button", { name: "Show Unarchive" }).click();
    await expect(again).toBeHidden();
    const unarchive = page.locator("button[data-unarchive]");
    await expect(unarchive, label("Unarchive")).toBeVisible();
    await expect(unarchive).toHaveAccessibleName("Unarchive");
    await expect(unarchive, label("focus on Unarchive")).toBeFocused();
    expect(await inView(unarchive), label("Unarchive in view")).toBe(true);
    await expect(
      page.getByRole("button", { name: "Done editing" }),
      label("Edit is open"),
    ).toBeVisible();
    await expect(
      page.locator("[data-bar]"),
      label("no bar while editing"),
    ).toHaveCount(0);
  }

  // The same from the Check dialog, on one page: Show Unarchive closes it, opens Edit and focuses Unarchive.
  await visit(app, shelf);
  await page.getByRole("button", { name: "Start stock check" }).click();
  const dialog = sheetOf(page, "Stock check");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Show Unarchive" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator("button[data-unarchive]")).toBeFocused();
  expect(await checksFor(shelf)).toEqual([]);
  // Done, then Edit again: Show Unarchive with the panel open focuses Unarchive at once.
  await page.getByRole("button", { name: "Done editing" }).click();
  await expect(barButton(page)).toBeVisible();
  await page.getByRole("button", { name: "Edit place", exact: true }).click();
  await expect(page.locator("button[data-unarchive]")).toBeVisible();
});

test("a place inside an archived place says so, and Open leads to the archived place", async ({
  app,
  page,
}) => {
  const id = tag();
  await signedIn(app);
  const room = await createPlace(app.api, { kind: "room", name: `Room ${id}` });
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Old shelf ${id}`,
    parentId: room.id,
  });
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: `Inner drawer ${id}`,
    parentId: shelf.id,
  });
  const organiser = await createBox(app.api, {
    name: `Inner organiser ${id}`,
    rows: 2,
    cols: 2,
    parentId: shelf.id,
  });
  await archive(app, shelf);

  const inside: [string, Place][] = [
    ["a drawer", drawer],
    ["an organiser box", organiser.box],
  ];
  for (const [name, place] of inside) {
    const label = (step: string) => `${name}: ${step}`;
    await visit(app, place);
    const url = page.url();
    await expect(barButton(page), label("the bar")).toBeVisible();
    await expect(barButton(page), label("secondary")).not.toHaveClass(PRIMARY);
    await offersNoWayIn(page, label);

    // The sheet names the archived place (the shelf), not this one; its button is a link to the shelf.
    const sheet = await addHere(page);
    await expect(sheet, label("title")).toHaveAccessibleName(
      `Add to ${place.name}`,
    );
    await expect(
      sheet.getByText(
        `${shelf.name} is archived, so nothing can be added here. Unarchive it first.`,
      ),
      label("the warning"),
    ).toBeVisible();
    await expect(sheet.getByRole("listitem")).toHaveCount(0);
    await expect(
      sheet.getByRole("button", { name: "Show Unarchive" }),
      label("nothing to unarchive here"),
    ).toHaveCount(0);
    const open = sheet.getByRole("link", { name: `Open ${shelf.name}` });
    await expect(open, label("Open link")).toHaveAttribute(
      "href",
      `/places/${encodeURIComponent(codeOf(shelf))}`,
    );
    await sheet.getByRole("button", { name: "Close", exact: true }).click();
    await expect(barButton(page)).toBeFocused();

    // Check: a button; its dialog carries the same link and Close.
    await page.getByRole("button", { name: "Start stock check" }).click();
    const dialog = sheetOf(page, "Stock check");
    await expect(dialog, label("the dialog")).toBeVisible();
    await expect(
      dialog.getByText(
        `${shelf.name} is archived, so its stock cannot be checked. Unarchive it first.`,
      ),
    ).toBeVisible();
    await expect(dialog.getByRole("button")).toHaveText(["Close"]);
    await expect(
      dialog.getByRole("link", { name: `Open ${shelf.name}` }),
    ).toBeVisible();
    expect(page.url(), label("no navigation")).toBe(url);
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(dialog).toBeHidden();
    const checks = await app.api.get<{ items: { scopeLocationId: string }[] }>(
      "/api/v1/stock-checks?limit=200",
    );
    expect(
      checks.items.filter((c) => c.scopeLocationId === place.id),
      label("no check exists"),
    ).toEqual([]);
  }

  // Open <shelf> lands on the archived place's own page.
  await visit(app, drawer);
  const sheet = await addHere(page);
  await sheet.getByRole("link", { name: `Open ${shelf.name}` }).click();
  await expect(page).toHaveURL(new RegExp(`/places/${codeOf(shelf)}$`));
  await expect(
    page.getByRole("heading", { name: shelf.name, level: 1 }).first(),
  ).toBeVisible();
  await app.hydrated();
  await expect(page.getByText("Archived", { exact: true })).toBeVisible();
});

/** Two animation frames: whatever the page does when it is shown again has been done. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      ),
  );
}

test("Back from a page a link of the sheet opened shows the place with no sheet open", async ({
  app,
  page,
}) => {
  const id = tag();
  await signedIn(app);
  const room = await createPlace(app.api, { kind: "room", name: `Room ${id}` });
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Back shelf ${id}`,
    parentId: room.id,
  });
  const organiser = await createBox(app.api, {
    name: `Back organiser ${id}`,
    rows: 2,
    cols: 2,
    parentId: room.id,
  });
  const old = await createPlace(app.api, {
    kind: "shelf",
    name: `Old back shelf ${id}`,
    parentId: room.id,
  });
  const inner = await createPlace(app.api, {
    kind: "drawer",
    name: `Inner back drawer ${id}`,
    parentId: old.id,
  });
  await archive(app, old);

  // Part: look at the form, go Back. The sheet does not reappear by itself, and the bar is there.
  await visit(app, shelf);
  const placeUrl = page.url();
  await addHere(page, "Part");
  await expect(page).toHaveURL(/\/inventory\/new\?/);
  await page.goBack();
  await expect(page).toHaveURL(placeUrl);
  await expect(barButton(page)).toBeVisible();
  await settle(page);
  await expect(page.locator("dialog[open]"), "after Part, Back").toHaveCount(0);
  // Forward and Back again: still closed.
  await page.goForward();
  await expect(page).toHaveURL(/\/inventory\/new\?/);
  await page.goBack();
  await expect(barButton(page)).toBeVisible();
  await settle(page);
  await expect(page.locator("dialog[open]"), "after Forward, Back").toHaveCount(
    0,
  );
  // And the sheet still opens, with focus on its title.
  const again = await addHere(page);
  await expect(titleOf(again)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(again).toBeHidden();

  // Run of sizes on an organiser box.
  await visit(app, organiser.box);
  const boxUrl = page.url();
  await addHere(page, "Run of sizes");
  await expect(page).toHaveURL(/\/inventory\/run/);
  await page.goBack();
  await expect(page).toHaveURL(boxUrl);
  await expect(barButton(page)).toBeVisible();
  await settle(page);
  await expect(page.locator("dialog[open]"), "after Run, Back").toHaveCount(0);

  // The blocked Check dialog's Open link, on a place inside an archived place.
  await visit(app, inner);
  const innerUrl = page.url();
  await page.getByRole("button", { name: "Start stock check" }).click();
  const dialog = sheetOf(page, "Stock check");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("link", { name: `Open ${old.name}` }).click();
  await expect(page).toHaveURL(new RegExp(`/places/${codeOf(old)}$`));
  await page.goBack();
  await expect(page).toHaveURL(innerUrl);
  await expect(barButton(page)).toBeVisible();
  await settle(page);
  await expect(page.locator("dialog[open]"), "after Open, Back").toHaveCount(0);

  // The blocked Add sheet's Open link, the same.
  const sheet = await addHere(page);
  await sheet.getByRole("link", { name: `Open ${old.name}` }).click();
  await expect(page).toHaveURL(new RegExp(`/places/${codeOf(old)}$`));
  await page.goBack();
  await expect(page).toHaveURL(innerUrl);
  await expect(barButton(page)).toBeVisible();
  await settle(page);
  await expect(
    page.locator("dialog[open]"),
    "after Open (Add), Back",
  ).toHaveCount(0);
});

/** The guard's window in the app (OPEN_TAP_GUARD_MS in add-here-model.ts, pinned by its unit tests). */
const OPEN_TAP_GUARD_MS = 350;

test("a double tap on Add here opens the sheet once and chooses no row", async ({
  app,
  page,
}) => {
  // A slowed page (the suite's own E2E_CPU_THROTTLE) cannot make two presses a third of a second apart: the test is
  // about a person's quick double tap, so it is left out of a slowed run.
  test.skip(
    Number(process.env.E2E_CPU_THROTTLE ?? 0) > 1,
    "a double tap cannot be made on a slowed page",
  );
  const id = tag();
  await signedIn(app);
  const room = await createPlace(app.api, { kind: "room", name: `Room ${id}` });
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Tap shelf ${id}`,
    parentId: room.id,
  });
  // The guard goes by the time between the two presses themselves. On a slowed or busy machine the second tap can
  // leave later than asked, outside the guard's window, and then it is an ordinary press: such a try proves nothing
  // and is noted, not judged. At least one gap must have been a real double tap.
  await page.addInitScript(() => {
    const w = window as unknown as { __presses?: number[] };
    w.__presses = [];
    window.addEventListener(
      "pointerdown",
      (event) => w.__presses?.push(event.timeStamp),
      true,
    );
  });
  let judged = 0;
  for (const gap of [60, 150, 300]) {
    const label = (step: string) => `a ${gap} ms double tap: ${step}`;
    await visit(app, shelf);
    const url = page.url();
    const box = await barButton(page).boundingBox();
    if (!box) throw new Error("no bar button");
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.touchscreen.tap(x, y);
    await page.waitForTimeout(gap);
    await page.touchscreen.tap(x, y);
    await page.waitForTimeout(600);
    const presses = await page.evaluate(
      () => (window as unknown as { __presses?: number[] }).__presses ?? [],
    );
    const between = (presses.at(-1) ?? 0) - (presses.at(-2) ?? 0);
    if (presses.length < 2 || between >= OPEN_TAP_GUARD_MS) {
      test.info().annotations.push({
        type: "too slow for a double tap",
        description: `asked for ${gap} ms, the presses were ${Math.round(between)} ms apart`,
      });
      if (page.url() !== url) continue;
      await page.keyboard.press("Escape");
      await expect(page.locator("dialog[open]")).toHaveCount(0);
      continue;
    }
    judged += 1;
    expect(page.url(), label("no navigation")).toBe(url);
    const open = page.locator("dialog[open]");
    await expect(open, label("one sheet")).toHaveCount(1);
    await expect(open, label("the Add sheet")).toHaveAccessibleName(
      `Add to ${shelf.name}`,
    );
    await page.keyboard.press("Escape");
    await expect(open).toHaveCount(0);
  }
  // Without the page slowed, every gap is a real double tap; slowed, at least the shortest must be.
  expect(judged, "double taps that were real ones").toBeGreaterThan(0);

  // The pair the installed WebKit produces for a finger: a pointerdown that says "touch", then a click that says
  // "mouse" (one click). Chrome's own click says "touch", so only this pair tells a guard that reads the click's
  // pointer type from one that reads the pointerdown.
  await visit(app, shelf);
  const guardedUrl = page.url();
  const guarded = await addHere(page);
  // How long after the press that opened the sheet the pair was sent: inside the guard's window it must be ignored.
  const sinceOpening = await guarded
    .getByRole("button", { name: "Place inside" })
    .evaluate((el) => {
      const presses =
        (window as unknown as { __presses?: number[] }).__presses ?? [];
      const opened = presses.at(-1) ?? 0;
      const down = new PointerEvent("pointerdown", {
        pointerType: "touch",
        bubbles: true,
      });
      el.dispatchEvent(down);
      el.dispatchEvent(
        new PointerEvent("click", {
          pointerType: "mouse",
          detail: 1,
          bubbles: true,
          cancelable: true,
        }),
      );
      return down.timeStamp - opened;
    });
  await page.waitForTimeout(300);
  if (sinceOpening < OPEN_TAP_GUARD_MS) {
    expect(page.url(), "WebKit's pair: no navigation").toBe(guardedUrl);
    const stillOpen = page.locator("dialog[open]");
    await expect(stillOpen, "WebKit's pair: one sheet").toHaveCount(1);
    await expect(
      stillOpen,
      "WebKit's pair: the Add sheet",
    ).toHaveAccessibleName(`Add to ${shelf.name}`);
    await page.keyboard.press("Escape");
    await expect(stillOpen).toHaveCount(0);
  } else {
    // The machine took longer than the guard's window to get here: the pair was an ordinary press, which proves nothing.
    test.info().annotations.push({
      type: "too slow for a double tap",
      description: `WebKit's pair was sent ${Math.round(sinceOpening)} ms after the opening press`,
    });
    expect(judged, "double taps that were real ones").toBeGreaterThan(0);
  }

  // A person who looks first and then taps a row is not held back.
  await visit(app, shelf);
  const sheet = await addHere(page);
  await page.waitForTimeout(500);
  await sheet.getByRole("button", { name: "Place inside" }).tap();
  await expect(sheetOf(page, `Add place inside ${shelf.name}`)).toBeVisible();
});

test("on an archived organiser box the card's Put something here keeps its button and says why", async ({
  app,
  page,
}) => {
  const id = tag();
  await signedIn(app);
  const room = await createPlace(app.api, { kind: "room", name: `Room ${id}` });
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Old put shelf ${id}`,
    parentId: room.id,
  });
  const retired = await createBox(app.api, {
    name: `Retired box ${id}`,
    rows: 2,
    cols: 2,
    parentId: room.id,
  });
  const inner = await createBox(app.api, {
    name: `Inner put box ${id}`,
    rows: 2,
    cols: 2,
    parentId: shelf.id,
  });
  await archive(app, retired.box);
  await archive(app, shelf);

  const cases: [string, Place, string, "button" | "link"][] = [
    ["an archived organiser box", retired.box, retired.box.name, "button"],
    [
      "an organiser box inside an archived place",
      inner.box,
      shelf.name,
      "link",
    ],
  ];
  for (const [name, box, archivedName, leads] of cases) {
    const label = (step: string) => `${name}: ${step}`;
    await visit(app, box, "?cell=A1");
    const put = page.getByRole("button", {
      name: "Put something here",
      exact: true,
    });
    await expect(put, label("the button stays")).toBeVisible();
    await expect(put, label("it opens a dialog")).toHaveAttribute(
      "aria-haspopup",
      "dialog",
    );
    // Nothing of the put-here sheet is on the page: no title, no search, no photo, no Add by hand.
    await expect(
      page.locator("dialog", { hasText: "Put something in" }),
      label("no put-here sheet"),
    ).toHaveCount(0);
    await put.click();
    const sheet = sheetOf(page, `Add to ${box.name}`);
    await expect(sheet, label("the warning sheet")).toBeVisible();
    await expect(page.locator("dialog[open]")).toHaveCount(1);
    await expect(
      sheet.getByText(
        `${archivedName} is archived, so nothing can be added here. Unarchive it first.`,
      ),
      label("the warning"),
    ).toBeVisible();
    await expect(page.getByRole("searchbox"), label("no search")).toHaveCount(
      0,
    );
    await expect(
      page.getByRole("link", { name: "Add by hand" }),
      label("no Add by hand"),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Take photo" }),
      label("no Take photo"),
    ).toHaveCount(0);
    await expect(
      sheet.getByRole(leads === "link" ? "link" : "button", {
        name: leads === "link" ? `Open ${archivedName}` : "Show Unarchive",
      }),
    ).toBeVisible();
    // Close: focus is back on the card's button.
    await sheet.getByRole("button", { name: "Close", exact: true }).click();
    await expect(sheet).toBeHidden();
    await expect(put, label("focus after Close")).toBeFocused();
    await offersNoWayIn(page, label);
  }
});

test("an empty archived place, or one inside it, invites nothing and its empty state has no Add bags", async ({
  app,
  page,
}) => {
  const id = tag();
  await signedIn(app);
  const room = await createPlace(app.api, { kind: "room", name: `Room ${id}` });
  const old = await createPlace(app.api, {
    kind: "shelf",
    name: `Old empty shelf ${id}`,
    parentId: room.id,
  });
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: `Inner empty drawer ${id}`,
    parentId: old.id,
  });
  const emptyBox = await createPlace(app.api, {
    kind: "storage_box",
    name: `Inner empty bags ${id}`,
    parentId: old.id,
  });
  const fullBox = await createPlace(app.api, {
    kind: "storage_box",
    name: `Inner full bags ${id}`,
    parentId: old.id,
  });
  await app.api.post(`/api/v1/locations/${fullBox.id}/bags`, {
    bags: [{ description: "Cables" }, { description: "Clips" }],
  });
  const retiredBox = await createPlace(app.api, {
    kind: "storage_box",
    name: `Retired empty bags ${id}`,
    parentId: room.id,
  });
  const retiredShelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Retired empty shelf ${id}`,
    parentId: room.id,
  });
  const retiredFull = await createPlace(app.api, {
    kind: "storage_box",
    name: `Retired full bags ${id}`,
    parentId: room.id,
  });
  await app.api.post(`/api/v1/locations/${retiredFull.id}/bags`, {
    bags: [{ description: "Cables" }, { description: "Clips" }],
  });
  await archive(app, old);
  await archive(app, retiredBox);
  await archive(app, retiredFull);
  await archive(app, retiredShelf);

  const pages: [string, Place][] = [
    ["an empty archived shelf", retiredShelf],
    ["an empty drawer inside an archived shelf", drawer],
    ["an empty storage box inside an archived shelf", emptyBox],
    ["a storage box with bags inside an archived shelf", fullBox],
    ["an empty archived storage box", retiredBox],
    ["an archived storage box with bags", retiredFull],
  ];
  for (const [name, place] of pages) {
    const label = (step: string) => `${name}: ${step}`;
    await visit(app, place);
    // The page streams in: its bar is there once the rest of it is, and only then is "none" a finding.
    await expect(barButton(page), label("the bar")).toBeVisible();
    const main = page.locator("main");
    await expect(
      main.getByText("Add a part or a tool to this place"),
      label("no sentence that invites a part"),
    ).toHaveCount(0);
    await expect(
      main.getByText("Add the bags this box holds"),
      label("no sentence that invites bags"),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Add bags", exact: true }),
      label("no Add bags"),
    ).toHaveCount(0);
    await expect(primaries(page), label("no primary on the page")).toHaveCount(
      0,
    );
  }
  await visit(app, drawer);
  await expect(
    page.getByRole("heading", { name: "Nothing here yet" }),
  ).toBeVisible();
  await visit(app, emptyBox);
  await expect(
    page.getByRole("heading", { name: "No bags yet" }),
  ).toBeVisible();
  // A box that holds bags lists them, archived or inside an archived place; "No bags yet" is for a box that holds none.
  for (const [name, box] of [
    ["a storage box with bags inside an archived shelf", fullBox],
    ["an archived storage box with bags", retiredFull],
  ] as const) {
    await visit(app, box);
    const main = page.locator("main");
    await expect(
      main.getByRole("heading", { name: `Bags in ${box.name}` }),
      `${name}: lists its bags`,
    ).toBeVisible();
    for (const bagName of ["Bag 1", "Bag 2"]) {
      await expect(
        main.getByRole("link", { name: new RegExp(`^${bagName}\\b`) }),
        `${name}: ${bagName}`,
      ).toBeVisible();
    }
    await expect(
      page.getByRole("heading", { name: "No bags yet" }),
      `${name}: not empty`,
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Add bags", exact: true }),
      `${name}: no Add bags`,
    ).toHaveCount(0);
  }
  // A live empty place and a live empty storage box still say what to do.
  const live = await createPlace(app.api, {
    kind: "shelf",
    name: `Live empty shelf ${id}`,
    parentId: room.id,
  });
  await visit(app, live);
  await expect(
    page.getByText(
      "Add a part or a tool to this place, or add a place inside it.",
    ),
  ).toBeVisible();
  const liveBags = await createPlace(app.api, {
    kind: "storage_box",
    name: `Live empty bags ${id}`,
    parentId: room.id,
  });
  await visit(app, liveBags);
  await expect(
    page.getByText(
      "Add the bags this box holds. Each gets a number and a label of its own.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Add bags", exact: true }),
  ).toBeVisible();
});

test("a long archived name wraps in the blocked sheet and dialog instead of pushing them sideways", async ({
  app,
  page,
}) => {
  const id = tag();
  await signedIn(app);
  const room = await createPlace(app.api, { kind: "room", name: `Room ${id}` });
  const old = await createPlace(app.api, {
    kind: "shelf",
    name: `A very long name for a shelf that goes on and on past the edge of any phone ${id}`,
    parentId: room.id,
  });
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: `Inner long drawer ${id}`,
    parentId: old.id,
  });
  await archive(app, old);
  await visit(app, drawer);
  const sheet = await addHere(page);
  const link = sheet.getByRole("link", { name: `Open ${old.name}` });
  await expect(link).toBeVisible();
  const overflow = (dialog: Locator) =>
    dialog.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(await overflow(sheet), "the Add sheet does not scroll sideways").toBe(
    0,
  );
  const box = await link.boundingBox();
  expect(
    box?.height ?? 0,
    "the link is at least 52 px tall",
  ).toBeGreaterThanOrEqual(52);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await page.getByRole("button", { name: "Start stock check" }).click();
  const dialog = sheetOf(page, "Stock check");
  await expect(dialog).toBeVisible();
  expect(
    await overflow(dialog),
    "the Check dialog does not scroll sideways",
  ).toBe(0);
  const inDialog = await dialog
    .getByRole("link", { name: `Open ${old.name}` })
    .boundingBox();
  expect(inDialog?.height ?? 0).toBeGreaterThanOrEqual(44);
});
