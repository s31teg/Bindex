import type { Browser, Page } from "@playwright/test";
import { ButtonRows } from "./button-rows";
import {
  type BoxMade,
  cell,
  createBox,
  createItem,
  createPlace,
  ensurePrinter,
  type ItemMade,
  tag,
} from "./data";
import { e2eEnv } from "./env";
import { fakePrinter } from "./printer-control";
import { type App, expect } from "./test";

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
  return { room, box, part, fresh };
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

/** 6. Add place on /places, and Add organiser box here on a room. */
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
    () => page.getByRole("button", { name: "Add organiser box here" }).click(),
    "Add organiser box here",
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
  await page.getByRole("link", { name: "Add a run" }).click();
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

export { ButtonRows };
