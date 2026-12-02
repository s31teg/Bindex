import { randomInt } from "node:crypto";
import type { Locator, Page } from "@playwright/test";
import sharp from "sharp";
import { cell, createBox, createItem, createPlace, tag } from "./support/data";
import { type App, expect, test } from "./support/test";
import { choosePlace } from "./support/ui";

/**
 * Flow 58, phone (390 x 844, dark): choosing a part's picture, and a spec
 * Bindex offers to correct (design-spec amendment 48, recipe 7.40, M36 and M37).
 *
 * What a unit test cannot show, this shows in the browser: the Picture field
 * is drawn with the page and nothing moves when the script starts; nothing in
 * it moves while a finger is on it; focus is put somewhere on purpose after
 * the sheet closes, after a Did-you-mean tap and after Undo; a choice survives
 * Save and shows on the item page, Inventory, the box page and the scanner's
 * result; a chosen "no picture" is a part with none; the sheet and the field
 * hold at 320 px; the draft of Add item keeps the choice; a tool has no field.
 *
 * It uses only the fake printer (none is pressed): Save turns "Print label
 * after saving" off where it is on. Every place and item is made through the
 * REST helpers or the forms with the spec's own tag, and removed in `finally`.
 * No part is named with the tag: a word Bindex does not know would get no
 * picture (flow 55). The forms' Category is the tag, so search finds them.
 */

test.use({ colorScheme: "dark", viewport: { width: 390, height: 844 } });

const INSERT_NAME = "Heat-set insert";
const INSERT_DRAWN =
  "Drawn as: heat-set insert, M2, 4 mm across, 3 mm long, brass.";
const SPEC_REASON =
  "Bindex cannot read this spec as the size of a heat-set insert. It reads sizes like M3×5×4 (thread × outside diameter × length) or M3.";

/** The Picture field: a group named "Picture". */
const field = (page: Page) =>
  page.getByRole("group", { name: "Picture", exact: true });
/** Its line and caption (a polite live region that can take focus). */
const status = (page: Page) => field(page).locator("[data-picture-status]");
const didYouMean = (page: Page) =>
  field(page).getByRole("group", { name: "Did you mean:" });
/**
 * The pictures one can see inside a place. A page left behind by a navigation
 * can stay in the document, hidden, so only a visible picture counts.
 */
const pictures = (scope: Locator | Page) =>
  scope.locator("img[data-part-picture]").locator("visible=true");
const openDialog = (page: Page) => page.locator("dialog[open]");
const button = (scope: Locator | Page, name: string) =>
  scope.getByRole("button", { name, exact: true });

/** The parameters of a picture's address, as the picture route reads them. */
async function addressOf(img: Locator): Promise<Record<string, string>> {
  await expect
    .poll(() => img.evaluate((el: HTMLImageElement) => el.currentSrc))
    .not.toBe("");
  const src = await img.evaluate((el: HTMLImageElement) => el.currentSrc);
  return Object.fromEntries(new URL(src).searchParams.entries());
}

/** What an address must hold (the other parameters are not compared). */
const INSERT_M2 = {
  type: "insert",
  thread: "M2",
  length: "3",
  od: "4",
  material: "brass",
};

async function expectAddress(
  img: Locator,
  want: Record<string, string | undefined>,
): Promise<void> {
  await expect
    .poll(async () => {
      const found = await addressOf(img);
      return Object.fromEntries(
        Object.keys(want).map((key) => [key, found[key]]),
      );
    })
    .toEqual(want);
}

/** The top of an element in the page (not in the viewport): it holds still when nothing above it moves. */
const pageTop = (el: Locator) =>
  el.evaluate((node) => node.getBoundingClientRect().top + window.scrollY);

/**
 * How far the Category input stands below the Name input. A page with no
 * script keeps its loading shell above the form (nothing swaps it in), so the
 * distance between two fields of the form is what must be the same with and
 * without the script, not the distance from the top of the page.
 */
const below = async (page: Page) =>
  (await pageTop(page.getByLabel("Category"))) -
  (await pageTop(page.getByLabel("Name", { exact: true })));

/** A box's height; a 44 px control is 44 to the pixel. */
async function heightOf(el: Locator): Promise<number> {
  const box = await el.boundingBox();
  if (!box) throw new Error("the control has no box");
  return box.height;
}

/** Two animation frames: what React has to draw after an event is drawn. */
const frames = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      ),
  );

/** Waits on the page's own clock (not the test's): the late update is 0.6 s. */
const pageClock = (page: Page, ms: number) =>
  page.evaluate(
    (wait) =>
      new Promise<void>((done) => {
        const end = performance.now() + wait;
        const tick = () =>
          performance.now() >= end ? done() : requestAnimationFrame(tick);
        tick();
      }),
    ms,
  );

async function saveAndLeaveItem(page: Page): Promise<string> {
  await button(page, "Save").click();
  await page.waitForURL(/\/i\/[0-9A-Z]{6}/);
  // The address changes before the page does: wait for the item page itself.
  await expect(page.getByRole("spinbutton", { name: "Count" })).toBeVisible();
  return new URL(page.url()).pathname.split("/").pop() as string;
}

/** A small JPEG made on the spot (as flow 9 does); its colour is random so no two runs share a file. */
async function packagingPhoto(): Promise<Buffer> {
  return sharp({
    create: {
      width: 320,
      height: 240,
      channels: 3,
      background: { r: randomInt(256), g: randomInt(256), b: randomInt(256) },
    },
  })
    .jpeg({ quality: 70 })
    .toBuffer();
}

/** Leaves the Picture field's neighbours alone and lets "Print label after saving" be off. */
async function printOff(page: Page): Promise<void> {
  const printAfter = page.getByRole("switch", {
    name: "Print label after saving",
  });
  if ((await printAfter.count()) && (await printAfter.isEnabled())) {
    if (await printAfter.isChecked()) await printAfter.click();
    await expect(printAfter).not.toBeChecked();
  }
}

type Made = { id: string; code: string };

async function idOf(app: App, code: string): Promise<Made> {
  const item = await app.api.get<{ id: string }>(`/api/v1/items/${code}`);
  return { id: item.id, code };
}

test("choose a part's picture, take a corrected spec, and see it on every screen", async ({
  app,
  page,
  browser,
}) => {
  const id = tag();
  const items: Made[] = [];
  const places: string[] = [];
  let draftId: string | null = null;
  try {
    // 1. REST: a room, an organiser box in it (2 x 2), and a Hex nut in A2.
    await app.signIn("/inventory");
    const room = await createPlace(app.api, {
      kind: "room",
      name: `Room ${id}`,
    });
    places.push(room.id);
    const box = await createBox(app.api, {
      name: `Box ${id}`,
      rows: 2,
      cols: 2,
      parentId: room.id,
    });
    places.unshift(box.box.id);
    const a1 = cell(box, "A1");
    const a2 = cell(box, "A2");
    const hex = await createItem(app.api, {
      name: "Hex nut",
      spec: "M3",
      material: "Steel",
      tags: [id],
      placement: { locationId: a2.id, quantity: 0 },
    });
    items.push({ id: hex.id, code: hex.code });

    // 2. Drawn with the page: without the script the group is there, and with
    // the script the fields below it have not moved.
    const form = `/inventory/new?place=${a1.code}`;
    const quiet = await browser.newContext({
      storageState: await page.context().storageState(),
      javaScriptEnabled: false,
      viewport: { width: 390, height: 844 },
      colorScheme: "dark",
    });
    let noted: number;
    try {
      const plain = await quiet.newPage();
      await plain.goto(form);
      await expect(field(plain)).toBeVisible();
      await expect(status(plain)).toContainText("No picture yet.");
      await expect(button(field(plain), "Choose picture")).toBeVisible();
      await expect(button(field(plain), "Show no picture")).toBeVisible();
      noted = await below(plain);
    } finally {
      await quiet.close();
    }
    await app.visit(form);
    await expect(field(page)).toBeVisible();
    expect(await below(page)).toBe(noted);

    // 3. Nothing moves under the finger.
    await page.getByLabel("Name", { exact: true }).fill(INSERT_NAME);
    await page.getByLabel("Name", { exact: true }).blur();
    await expect(status(page)).toContainText("No picture yet.");
    await expect(status(page)).toContainText(
      "Add its size in Spec, like M3×5×4.",
    );
    const materialTop = await pageTop(page.getByLabel("Material"));
    await page.getByLabel("Spec").fill("M2×4.3.2");
    const choose = button(field(page), "Choose picture");
    const before = await choose.boundingBox();
    if (!before) throw new Error("Choose picture has no box");
    // The finger goes down: the blur it causes and the 0.6 s timer are both
    // held, so the field is as it was and its button has not moved.
    await page.mouse.move(
      before.x + before.width / 2,
      before.y + before.height / 2,
    );
    await page.mouse.down();
    await frames(page);
    await expect(status(page)).toContainText("No picture yet.");
    await expect(didYouMean(page)).toHaveCount(0);
    expect(await choose.boundingBox()).toEqual(before);
    await pageClock(page, 800);
    await expect(didYouMean(page)).toHaveCount(0);
    expect(await choose.boundingBox()).toEqual(before);
    await page.mouse.up();
    const dialog = openDialog(page);
    await expect(
      dialog.getByRole("heading", { name: "Choose picture", level: 2 }),
    ).toBeVisible();
    await expect(page.getByLabel("Spec")).toHaveValue("M2×4.3.2");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(choose).toBeFocused();
    await expect(didYouMean(page)).toBeVisible();

    // 4. The reason, and the two readings.
    await page.getByLabel("Material").fill("Brass");
    await page.getByLabel("Category").fill(id);
    await page.getByLabel("Material").blur();
    await expect(status(page)).toContainText("No picture.");
    await expect(status(page)).toContainText(SPEC_REASON);
    await expect(pictures(field(page))).toHaveCount(0);
    const suggestions = didYouMean(page).getByRole("button");
    await expect(suggestions).toHaveText(["M2×4×3.2", "M2×4.3×2"]);
    await expect(field(page).getByRole("button")).toHaveText([
      "M2×4×3.2",
      "M2×4.3×2",
      "Choose picture",
      "Show no picture",
    ]);
    expect(await pageTop(page.getByLabel("Material"))).toBe(materialTop);

    // 5. One tap writes it; Undo takes it back.
    await button(didYouMean(page), "M2×4×3.2").click();
    await expect(page.getByLabel("Spec")).toHaveValue("M2×4×3.2");
    await expect(status(page)).toContainText(INSERT_DRAWN);
    await expectAddress(pictures(field(page)), INSERT_M2);
    await expect(field(page)).toContainText("Spec was M2×4.3.2.");
    await expect(button(field(page), "Undo")).toBeVisible();
    await expect(status(page)).toBeFocused();
    await button(field(page), "Undo").click();
    await expect(page.getByLabel("Spec")).toHaveValue("M2×4.3.2");
    await expect(status(page)).toBeFocused();
    await expect(suggestions).toHaveText(["M2×4×3.2", "M2×4.3×2"]);
    await button(didYouMean(page), "M2×4×3.2").click();
    await expect(status(page)).toContainText(INSERT_DRAWN);
    expect(await heightOf(button(field(page), "Choose picture"))).toBe(44);
    expect(await heightOf(button(field(page), "Show no picture"))).toBe(44);
    expect(await heightOf(button(field(page), "Undo"))).toBe(44);

    // 6. Save: the item page shows the corrected spec and the insert at 120.
    await printOff(page);
    const code = await saveAndLeaveItem(page);
    items.push(await idOf(app, code));
    await expect(page.getByText("M2×4×3.2", { exact: true })).toBeVisible();
    const hero = pictures(page.locator("main"));
    await expect(hero).toHaveCount(1);
    await expectAddress(hero, { ...INSERT_M2, size: "120x120" });
    const stored = await app.api.get<{
      spec: string;
      pictureChoice: unknown;
    }>(`/api/v1/items/${code}`);
    expect(stored.spec).toBe("M2×4×3.2");
    expect(stored.pictureChoice).toBeNull();

    // 7. The box page: the strip in A1, and the list rows of both parts.
    await app.visit(`/places/${box.box.code}`);
    const a1Cell = page.getByRole("button", { name: /^A1,/ });
    await expectAddress(pictures(a1Cell), INSERT_M2);
    const list = page.getByRole("region", { name: "In the compartments" });
    await expect(
      pictures(list.getByRole("listitem").filter({ hasText: INSERT_NAME })),
    ).toHaveCount(1);
    await expect(
      pictures(list.getByRole("listitem").filter({ hasText: "Hex nut" })),
    ).toHaveCount(1);

    // 8. Show no picture: a part with none, everywhere.
    await app.visit(`/i/${code}/edit`);
    await expect(status(page)).toContainText(INSERT_DRAWN);
    await expect(button(field(page), "Choose picture")).toBeVisible();
    await expect(button(field(page), "Show no picture")).toBeVisible();
    await button(field(page), "Show no picture").click();
    await expect(status(page)).toContainText("No picture: your choice.");
    await expect(status(page)).toContainText(
      "Bindex would draw a heat-set insert, M2, 4 mm across, 3 mm long, brass.",
    );
    await expect(button(field(page), "Let Bindex decide")).toBeFocused();
    await printOff(page);
    await saveAndLeaveItem(page);
    await expect(pictures(page.locator("main"))).toHaveCount(0);
    await expect(page.getByRole("img", { name: "No photo yet" })).toBeVisible();
    await app.visit(`/places/${box.box.code}`);
    const a1None = page.getByRole("button", { name: /^A1,/ });
    await expect(pictures(a1None)).toHaveCount(0);
    await expect(a1None).toContainText("M2×4×3.2");
    await expect(a1None).toContainText(INSERT_NAME);
    const noneRow = page
      .getByRole("region", { name: "In the compartments" })
      .getByRole("listitem")
      .filter({ hasText: INSERT_NAME });
    await expect(pictures(noneRow)).toHaveCount(0);
    // Hex nut's row has a picture, so the insert's row keeps the room for one.
    await expect(noneRow.locator("[data-picture-space]")).toHaveCount(1);

    // 9. Choose picture: the nearest marked, the sizes from Bindex's drawing.
    await app.visit(`/i/${code}/edit`);
    await button(field(page), "Choose picture").click();
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole("heading", { name: "Choose picture", level: 2 }),
    ).toBeFocused();
    await expect(dialog).toContainText(
      `Pick what ${INSERT_NAME} looks like. Bindex draws it with the sizes you give. Nearest to the name: Heat-set insert.`,
    );
    await expect(dialog.getByRole("heading", { level: 3 })).toHaveText([
      "Machine screws",
      "Nuts",
      "Washers",
      "Inserts",
      "Self-tapping screws",
      "Dowel pins",
      "Magnets",
      "Spring plungers",
    ]);
    await expect(dialog.locator("[data-picture-row]")).toHaveCount(14);
    await expect(dialog.locator('[aria-current="true"]')).toHaveCount(1);
    await expect(
      dialog.getByRole("button", {
        name: "Heat-set insert, Thread, outside diameter and length, nearest to the name",
        exact: true,
      }),
    ).toHaveAttribute("aria-current", "true");
    await dialog
      .getByRole("button", { name: "Hex nut, Thread", exact: true })
      .click();
    await expect(
      dialog.getByRole("heading", { name: "Hex nut", level: 2 }),
    ).toBeFocused();
    await expect(dialog.getByLabel("Thread")).toHaveValue("M2");
    await expect(
      dialog.getByRole("button", { name: "Brass", pressed: true }),
    ).toBeVisible();
    const preview = pictures(dialog.locator("[data-picture-preview]"));
    await expectAddress(preview, {
      type: "nut",
      thread: "M2",
      material: "brass",
    });
    await dialog.getByLabel("Thread").selectOption("M3");
    await expectAddress(preview, { type: "nut", thread: "M3" });
    await button(dialog, "All pictures").click();
    await expect(
      dialog.getByRole("heading", { name: "Choose picture", level: 2 }),
    ).toBeVisible();
    await dialog
      .getByRole("button", {
        name: /^Heat-set insert, Thread, outside diameter and length/,
      })
      .click();
    await expect(dialog.getByLabel("Thread")).toHaveValue("M2");
    await expect(dialog.getByLabel("Outside diameter (mm)")).toHaveValue("4");
    const length = dialog.getByLabel("Length (mm)");
    await expect(length).toHaveValue("3");
    await expect(
      dialog.getByRole("button", { name: "Brass", pressed: true }),
    ).toBeVisible();
    await length.fill("30");
    await expect(dialog).toContainText("Enter a number from 2 to 25.");
    await expect(dialog).toContainText(
      "Fix the size above to see the picture.",
    );
    await button(dialog, "Use this picture").click();
    await expect(dialog).toBeVisible();
    await expect(length).toBeFocused();
    await length.fill("6");
    await expectAddress(preview, { type: "insert", length: "6" });
    await button(dialog, "Use this picture").click();
    await expect(dialog).toHaveCount(0);
    await expect(button(field(page), "Choose picture")).toBeFocused();
    await expect(status(page)).toContainText(
      "Chosen: heat-set insert, M2, 4 mm across, 6 mm long, brass.",
    );
    await expect(button(field(page), "Let Bindex decide")).toBeVisible();
    await printOff(page);
    await saveAndLeaveItem(page);

    // 10. The same picture on every screen.
    const CHOSEN = { type: "insert", length: "6", od: "4" };
    await expectAddress(pictures(page.locator("main")), {
      ...CHOSEN,
      size: "120x120",
    });
    await app.visit(`/inventory?q=${id}`);
    const insertRow = page
      .getByRole("list", { name: "Inventory" })
      .getByRole("listitem")
      .filter({ hasText: INSERT_NAME });
    await expectAddress(pictures(insertRow), { ...CHOSEN, size: "40x40" });
    await app.visit(`/places/${box.box.code}`);
    await expectAddress(pictures(page.getByRole("button", { name: /^A1,/ })), {
      ...CHOSEN,
    });
    await expectAddress(
      pictures(
        page
          .getByRole("region", { name: "In the compartments" })
          .getByRole("listitem")
          .filter({ hasText: INSERT_NAME }),
      ),
      { ...CHOSEN },
    );
    // The scanner in Look mode, with no camera and the code typed.
    await page.addInitScript(() => {
      const devices = navigator.mediaDevices;
      if (!devices) return;
      devices.getUserMedia = () =>
        Promise.reject(
          new DOMException("Requested device not found", "NotFoundError"),
        );
    });
    await app.visit("/scan");
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "No camera was found on this device." }),
    ).toBeVisible();
    await page.getByLabel("Or type the code").fill(code);
    await button(page, "Find").click();
    const found = page.getByRole("dialog", { name: "Found it" });
    await expect(found).toContainText(INSERT_NAME);
    await expectAddress(pictures(found), { ...CHOSEN, size: "64x64" });
    await page.keyboard.press("Escape");

    // 11. Let Bindex decide: the insert is drawn from the spec again.
    await app.visit(`/i/${code}/edit`);
    await expect(status(page)).toContainText("Chosen:");
    await button(field(page), "Let Bindex decide").click();
    await expect(status(page)).toContainText(INSERT_DRAWN);
    await expect(button(field(page), "Show no picture")).toBeFocused();
    await printOff(page);
    await saveAndLeaveItem(page);
    await expectAddress(pictures(page.locator("main")), {
      type: "insert",
      length: "3",
      od: "4",
    });
    expect(
      (await app.api.get<{ pictureChoice: unknown }>(`/api/v1/items/${code}`))
        .pictureChoice,
    ).toBeNull();

    // 12. At 320 x 568.
    await page.setViewportSize({ width: 320, height: 568 });
    await app.visit(`/inventory/new?place=${a2.code}`);
    await page.getByLabel("Name", { exact: true }).fill(INSERT_NAME);
    await page.getByLabel("Spec").fill("M2×4.3.2");
    await page.getByLabel("Material").fill("Brass");
    await page.getByLabel("Material").blur();
    await expect(didYouMean(page)).toBeVisible();
    const pair = await didYouMean(page).getByRole("button").all();
    expect(pair).toHaveLength(2);
    const boxes = [];
    for (const one of pair) {
      const at = await one.boundingBox();
      if (!at) throw new Error("a suggestion has no box");
      boxes.push(at);
      expect(at.height).toBe(44);
      expect(at.x).toBeGreaterThanOrEqual(0);
      expect(at.x + at.width).toBeLessThanOrEqual(320);
    }
    expect(Math.abs((boxes[0]?.y ?? 0) - (boxes[1]?.y ?? 1))).toBeLessThan(1);
    expect(await heightOf(button(field(page), "Choose picture"))).toBe(44);
    expect(await heightOf(button(field(page), "Show no picture"))).toBe(44);
    // Under the fixed bars a tap hits the bars: bring the button into the clear first.
    await choose.evaluate((el) =>
      el.scrollIntoView({ block: "center", behavior: "instant" }),
    );
    await choose.click();
    await expect(dialog).toBeVisible();
    const nearest = dialog.getByRole("button", {
      name: /^Heat-set insert, .*, nearest to the name$/,
    });
    await expect(nearest).toHaveAttribute("aria-current", "true");
    await nearest.click();
    await expect(dialog.getByLabel("Thread")).toHaveValue("M2");
    await expect(dialog.getByLabel("Outside diameter (mm)")).toHaveValue("4");
    await expect(dialog.getByLabel("Length (mm)")).toHaveValue("3");
    await expect(
      dialog.getByRole("button", { name: "Brass", pressed: true }),
    ).toBeVisible();
    const use = button(dialog, "Use this picture");
    const useBox = await use.boundingBox();
    expect(useBox).not.toBeNull();
    expect((useBox?.y ?? 0) + (useBox?.height ?? 0)).toBeLessThanOrEqual(568);
    await dialog.getByLabel("Length (mm)").focus();
    const lengthBox = await dialog.getByLabel("Length (mm)").boundingBox();
    const footerBox = await use.boundingBox();
    expect((lengthBox?.y ?? 0) + (lengthBox?.height ?? 0)).toBeLessThanOrEqual(
      (footerBox?.y ?? 0) + 1,
    );
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("link", { name: "Cancel" }).click();
    await expect(page).not.toHaveURL(/inventory\/new/);

    // 13. Add item from a photo: the draft keeps the choice; a tool has no field.
    await app.visit("/add");
    const chooser = page.waitForEvent("filechooser");
    await button(page, "Choose photos").click();
    await (await chooser).setFiles({
      name: "bag.jpg",
      mimeType: "image/jpeg",
      buffer: await packagingPhoto(),
    });
    await expect(page).toHaveURL(/\/add\/[0-9a-f-]{36}$/);
    draftId = new URL(page.url()).pathname.split("/").pop() as string;
    await app.hydrated();
    await page.getByLabel("Name", { exact: true }).fill("Coupling nut");
    await page.getByLabel("Spec").fill("M3");
    await page.getByLabel("Material").fill("Steel");
    await page.getByLabel("Category").fill(id);
    await choosePlace(page, {
      label: "Where",
      search: box.box.name,
      result: "Organiser box",
      cell: "A2",
    });
    await printOff(page);
    await page.getByLabel("Material").blur();
    await expect(status(page)).toContainText("No picture.");
    await expect(status(page)).toContainText(
      "Bindex does not recognise this name as a part it draws.",
    );
    // The field stands after Kind and before Category.
    const kindTop = await pageTop(button(page, "Tool"));
    const pictureTop = await pageTop(field(page));
    const categoryTop = await pageTop(page.getByLabel("Category"));
    expect(kindTop).toBeLessThan(pictureTop);
    expect(pictureTop).toBeLessThan(categoryTop);
    await button(field(page), "Choose picture").click();
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('[aria-current="true"]')).toHaveCount(0);
    await expect(dialog).not.toContainText("Nearest to the name");
    await dialog
      .getByRole("button", { name: "Hex nut, Thread", exact: true })
      .click();
    await expect(dialog.getByLabel("Thread")).toHaveValue("M3");
    await expect(
      dialog.getByRole("button", { name: "Steel", pressed: true }),
    ).toBeVisible();
    await button(dialog, "Use this picture").click();
    await expect(dialog).toHaveCount(0);
    await expect(status(page)).toContainText("Chosen: hex nut, M3, steel.");
    // The draft keeps it: read it back, then reload.
    await expect
      .poll(async () => {
        const read = await app.api.get<{
          draft: { pictureChoice: unknown };
        }>(`/api/v1/intakes/${draftId}`);
        return read.draft.pictureChoice;
      })
      .toEqual({
        source: "drawing",
        drawing: {
          type: "nut",
          thread: "M3",
          length: null,
          outerDiameter: null,
          material: "steel",
        },
      });
    await app.visit(`/add/${draftId}`);
    await expect(status(page)).toContainText("Chosen: hex nut, M3, steel.");
    // A tool has no field, and a part has it back with the choice.
    await button(page, "Tool").click();
    await expect(field(page)).toHaveCount(0);
    await button(page, "Part").click();
    await expect(status(page)).toContainText("Chosen: hex nut, M3, steel.");
    await printOff(page);
    const couplingCode = await saveAndLeaveItem(page);
    draftId = null;
    items.push(await idOf(app, couplingCode));
    await expectAddress(pictures(page.locator("main")), {
      type: "nut",
      thread: "M3",
      material: "steel",
    });
  } finally {
    if (draftId) {
      await app.api.delete(`/api/v1/intakes/${draftId}`).catch(() => {});
    }
    for (const item of items) {
      await app.api.delete(`/api/v1/items/${item.id}`).catch(() => {});
    }
    for (const place of places) {
      await app.api.delete(`/api/v1/locations/${place}`).catch(() => {});
    }
  }
});

/**
 * Add by hand with the owner's own slip typed in: "Heat-set insert", "M2×4.3.2",
 * "Brass", settled, so the Did-you-mean row is shown. Nothing is saved.
 */
async function slipTyped(app: App, page: Page) {
  await app.signIn("/inventory/new");
  await expect(field(page)).toBeVisible();
  const name = page.getByLabel("Name", { exact: true });
  const spec = page.getByLabel("Spec");
  const material = page.getByLabel("Material");
  await name.fill(INSERT_NAME);
  await spec.fill("M2×4.3.2");
  await material.fill("Brass");
  await material.blur();
  await expect(didYouMean(page).getByRole("button")).toHaveText([
    "M2×4×3.2",
    "M2×4.3×2",
  ]);
  return { name, spec, material };
}

test("a screen reader is given the new sentence once: the status takes focus after a tap or Undo only when it says the new words", async ({
  app,
  page,
}) => {
  await slipTyped(app, page);
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { __seen: string[] }).__seen = seen;
    document.addEventListener("focusin", (event) => {
      const target = event.target as HTMLElement;
      if (target.matches("[data-picture-status]")) {
        // The sentence has no-break spaces between a number and its unit.
        seen.push((target.textContent ?? "").replace(/\u00a0/g, " "));
      }
    });
  });
  const focusedWith = () =>
    page.evaluate(() => (window as unknown as { __seen: string[] }).__seen);
  await button(didYouMean(page), "M2×4×3.2").click();
  await expect(status(page)).toBeFocused();
  await expect(status(page)).toContainText(INSERT_DRAWN);
  let seen = await focusedWith();
  expect(seen).toHaveLength(1);
  expect(seen[0]).toContain(INSERT_DRAWN);
  expect(seen[0]).not.toContain("No picture");
  await button(field(page), "Undo").click();
  await expect(status(page)).toContainText("No picture.");
  await expect(status(page)).toBeFocused();
  seen = await focusedWith();
  expect(seen).toHaveLength(2);
  expect(seen[1]).toContain("No picture.");
  expect(seen[1]).not.toContain(INSERT_DRAWN);
});

test("the keyboard is not dropped on the page when the Did-you-mean row goes under it", async ({
  app,
  page,
}) => {
  const { material } = await slipTyped(app, page);
  // A change that is still waiting removes the row while Tab lands on it.
  await material.fill("Nylon");
  await page.keyboard.press("Tab");
  await expect(didYouMean(page)).toHaveCount(0);
  await expect(status(page)).toBeFocused();
  await expect(page.locator("body")).not.toBeFocused();
  // Keys do something from there: Tab reaches Choose picture.
  await page.keyboard.press("Tab");
  await expect(button(field(page), "Choose picture")).toBeFocused();
});

test("closing Choose picture returns focus to its button, also where a pressed button is not focused (Safari)", async ({
  app,
  page,
}) => {
  await slipTyped(app, page);
  // Safari does not focus a button when it is pressed. Make Chrome do the same.
  await page.evaluate(() => {
    for (const el of document.querySelectorAll("[data-picture-action]")) {
      el.addEventListener("mousedown", (event) => event.preventDefault());
    }
    (document.activeElement as HTMLElement | null)?.blur();
  });
  await expect(page.locator("body")).toBeFocused();
  const choose = button(field(page), "Choose picture");
  const dialog = openDialog(page);
  for (const close of ["Escape", "Close", "Use this picture"]) {
    await choose.click();
    await expect(dialog).toBeVisible();
    if (close === "Escape") {
      await page.keyboard.press("Escape");
    } else if (close === "Close") {
      await button(dialog, "Close").click();
    } else {
      await dialog
        .getByRole("button", { name: "Hex nut, Thread", exact: true })
        .click();
      await button(dialog, "Use this picture").click();
    }
    await expect(dialog).toHaveCount(0);
    await expect(choose).toBeFocused();
    await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  }
});

test("one long word with no spaces breaks inside the card and the sheet, at 320 px", async ({
  app,
  page,
}) => {
  const { name, material } = await slipTyped(app, page);
  await page.setViewportSize({ width: 320, height: 568 });
  await material.fill(
    "PolyoxymethyleneacetalcopolymernaturalwhitefoodgradetypeB",
  );
  await name.fill("HeatsetinsertforthermoplasticsM2brassknurledtypeAB");
  await material.blur();
  await expect(status(page)).toContainText("No picture");
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBe(true);
  await button(field(page), "Choose picture").click();
  const dialog = openDialog(page);
  await expect(dialog).toBeVisible();
  await expect
    .poll(() =>
      dialog.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return (
          box.left >= 0 &&
          box.right <= window.innerWidth + 0.5 &&
          el.scrollWidth <= el.clientWidth + 0.5
        );
      }),
    )
    .toBe(true);
});
