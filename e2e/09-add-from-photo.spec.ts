import { randomInt } from "node:crypto";
import sharp from "sharp";
import { createBox, tag } from "./support/data";
import { expect, test } from "./support/test";
import { choosePlace } from "./support/ui";

/** A small JPEG made on the spot; its colour is random so no two runs share a file. */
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

/**
 * Flow 9: add a part from a photo of its packaging. Reading the photo needs a
 * vision model; in the test environment there is no API key, so the screen
 * says the photo is not read and the details are typed.
 */
test("add from a photo: choose a file, type the details, save", async ({
  app,
  page,
}) => {
  const id = tag();
  const name = `Bambu bag screw ${id}`;
  await app.signIn("/inventory");
  const box = await createBox(app.api, {
    name: `Photo box ${id}`,
    rows: 4,
    cols: 6,
  });
  const photo = await packagingPhoto();
  expect(photo.length).toBeLessThan(20_000);

  await app.visit("/add");
  await expect(
    page.getByRole("heading", { name: "Add item", level: 1 }),
  ).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Choose photos" }).click();
  await (await chooser).setFiles({
    name: "bag.jpg",
    mimeType: "image/jpeg",
    buffer: photo,
  });

  // A draft is made, with the photo in it; vision is off and the screen says so, without an error.
  await expect(page).toHaveURL(/\/add\/[0-9a-f-]{36}$/);
  await app.hydrated();
  await expect(
    page.getByRole("img", { name: "Packaging photo 1" }),
  ).toBeVisible();
  await expect(
    page.getByText("Photos are not read on this server. Type the details in."),
  ).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText(
    /failed|went wrong|error|try again/i,
  );

  // On a phone the Save bar is fixed to the bottom: Discard draft, at the very end of
  // the page, is still reachable by a tap (Playwright refuses a click another element covers).
  await page
    .getByRole("button", { name: "Discard draft" })
    .scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: "Discard draft" }).click();
  const discard = page.getByRole("dialog", { name: "Discard this draft?" });
  await expect(discard).toBeVisible();
  await discard.getByRole("button", { name: "Keep draft" }).click();
  await expect(discard).toBeHidden();

  // Fill in the details by hand and choose where it lives.
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Spec").fill("M2 x 6");
  await page.getByLabel("Spec").blur();
  // The spec is shown as it is saved, with its capital M.
  await expect(page.getByLabel("Spec")).toHaveValue("M2×6");

  // A link to another shop is kept as a plain reorder link, not refused.
  await page.getByRole("button", { name: "Add link" }).click();
  await page
    .getByLabel("Product link, code or name")
    .fill("https://shop.example.net/item/heat-insert-m4?ref=abc");
  await page.getByRole("button", { name: "Find", exact: true }).click();
  await expect(
    page.getByText("Not the Bambu store: kept as a plain reorder link."),
  ).toBeVisible();
  await choosePlace(page, {
    label: "Where",
    search: box.box.name,
    result: "Organiser box",
    cell: "D4",
  });
  await expect(page.getByText("Compartment D4 chosen.")).toBeVisible();
  // With a printer set up (an earlier spec may have done it) saving prints a label; this spec is not about that.
  const printAfter = page.getByRole("switch", {
    name: "Print label after saving",
  });
  if (await printAfter.isEnabled()) await printAfter.click();
  await expect(printAfter).not.toBeChecked();
  await page.getByRole("button", { name: "Save", exact: true }).click();

  // The item page opens and shows the photo.
  await expect(page).toHaveURL(/\/i\/[0-9A-Z]{6}$/);
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await expect(page.getByText("M2×6", { exact: true })).toBeVisible();
  const shown = page.getByRole("img", { name: `Photo of ${name}` });
  await expect(shown).toBeVisible();
  await expect
    .poll(() =>
      shown.evaluate(
        (img: HTMLImageElement) => img.complete && img.naturalWidth > 0,
      ),
    )
    .toBe(true);
  await expect(
    // Exact: the box's name carries a random tag, which can contain these two characters.
    page
      .getByRole("navigation", { name: "Location" })
      .getByText("D4", { exact: true }),
  ).toBeVisible();
  // The foreign link was saved on the item, cleaned of its tracking parameter.
  const saved = await app.api.get<{
    supplierLinks: { url: string; supplier: string }[];
  }>(`/api/v1/items/${new URL(page.url()).pathname.split("/").pop()}`);
  expect(saved.supplierLinks[0]).toMatchObject({
    url: "https://shop.example.net/item/heat-insert-m4",
    supplier: "shop.example.net",
  });
});

/**
 * A photo that already belongs to another draft is refused. The draft that was
 * made for it is dropped (no "Untitled draft" is left behind) and /add says so,
 * with a way to open the draft that holds the photo.
 */
test("add from a photo: a refused first photo leaves no empty draft and links to the draft that has it", async ({
  app,
  page,
}) => {
  await app.signIn("/add");
  // The server refuses the second upload of the same photo with a 409: expected.
  app.allowConsoleError(/409/);
  const photo = await packagingPhoto();
  const file = { name: "pack3.jpg", mimeType: "image/jpeg", buffer: photo };
  const choose = async () => {
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Choose photos" }).click();
    await (await chooser).setFiles(file);
  };

  await choose();
  await expect(page).toHaveURL(/\/add\/[0-9a-f-]{36}$/);
  await app.hydrated();
  await expect(
    page.getByRole("img", { name: "Packaging photo 1" }),
  ).toBeVisible();
  const holder = page.url();

  await app.visit("/add");
  const before = await page.getByText("Untitled draft").count();
  await choose();
  // Back on /add, with the reason and the way to the draft that holds the photo.
  await expect(page).toHaveURL(/\/add$/);
  await expect(
    page.getByRole("alert").filter({ hasText: "pack3.jpg was not uploaded" }),
  ).toBeVisible();
  await expect(page.getByText("Untitled draft")).toHaveCount(before);
  // The page is ready for the next photo: nothing says "Starting a draft…".
  await expect(
    page.getByRole("button", { name: "Take photo", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Choose photos" }),
  ).toBeEnabled();
  await expect(page.getByText("Starting a draft…")).toHaveCount(0);
  await page.getByRole("link", { name: "Open that draft" }).click();
  await expect(page).toHaveURL(holder);

  // Leave nothing behind for the next spec.
  await page.getByRole("button", { name: "Discard draft" }).click();
  await page
    .getByRole("dialog", { name: "Discard this draft?" })
    .getByRole("button", { name: "Discard" })
    .click();
  await expect(page).toHaveURL(/\/add$/);
});

/**
 * A photo that is on an item (its draft was saved long ago) is refused the same
 * way, but the way on is to the item, not to a draft that no longer exists.
 */
test("add from a photo: a photo that is already on an item links to that item", async ({
  app,
  page,
  baseURL,
}) => {
  const id = tag();
  const name = `Photographed insert ${id}`;
  await app.signIn("/inventory");
  app.allowConsoleError(/409/);
  const box = await createBox(app.api, {
    name: `Refusal box ${id}`,
    rows: 2,
    cols: 2,
  });
  const photo = await packagingPhoto();
  const origin = String(baseURL);

  // An item with the photo, made through the API.
  const draft = await app.api.post<{ id: string }>("/api/v1/intakes", {});
  const patched = await page.request.patch(`/api/v1/intakes/${draft.id}`, {
    data: {
      name,
      quantity: 10,
      locationId: box.compartments[0]?.id,
    },
    headers: { origin },
  });
  expect(patched.ok(), `PATCH draft: ${patched.status()}`).toBe(true);
  const uploaded = await page.request.post("/api/v1/photos", {
    multipart: {
      file: { name: "held.jpg", mimeType: "image/jpeg", buffer: photo },
      intakeId: draft.id,
      kind: "packaging",
    },
    headers: { origin },
  });
  expect(uploaded.ok(), `POST photo: ${uploaded.status()}`).toBe(true);
  const made = await app.api.post<{ id: string }>(
    `/api/v1/intakes/${draft.id}/commit`,
  );
  const itemId = made.id;

  await app.visit("/add");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Choose photos" }).click();
  await (await chooser).setFiles({
    name: "held.jpg",
    mimeType: "image/jpeg",
    buffer: photo,
  });
  await expect(page).toHaveURL(/\/add$/);
  await expect(
    page.getByRole("alert").filter({ hasText: "held.jpg was not uploaded" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Open that draft" })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("button", { name: "Take photo", exact: true }),
  ).toBeEnabled();
  const open = page.getByRole("link", { name: "Open that item" });
  await expect(open).toHaveAttribute(
    "href",
    new RegExp(`/i/${itemId}\\?from=%2Fadd`),
  );
  await open.click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
});
