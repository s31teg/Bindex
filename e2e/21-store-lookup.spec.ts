import type { Page } from "@playwright/test";
import { createItem, tag } from "./support/data";
import { expect, test } from "./support/test";

/**
 * Flow 21: finding the store product from typed text, on the add-from-photo
 * draft and in the item page's store-link form.
 *
 * No case here reaches the real store. Before anything is typed the store host
 * is set to a name under the reserved `.invalid` top level, which can never
 * resolve (RFC 6761), so every look-up that would go to the network fails
 * inside Bindex, at once, with "store unreachable". The cases that need no
 * request at all (a code with no name to search by) say so below. The host is
 * put back at the end of each case.
 *
 * That also means this stand-in store never matches, so the cases here can show
 * that a look-up which finds nothing fills no name or size and never replaces
 * the ones typed. That a match fills an EMPTY name and size is held by the
 * service and handler tests (src/app/(app)/add/handlers.test.ts, the REST
 * route's test, src/lib/product-code.test.ts) against a stand-in store page.
 */

const NEVER = "store.never.invalid";

const NAME_NEEDED =
  "Type the product's name as well, or fill in the Name above, so Bindex knows where to look.";
const UNREACHABLE =
  "The store could not be reached. Check the connection and try again, or paste the product link.";

/** Points the store at a host that can never resolve; returns the way back. */
async function storeNowhere(
  page: Page,
  origin: string,
): Promise<() => Promise<void>> {
  const settings = async (storeHost: string | null) => {
    const response = await page.request.put("/api/v1/settings", {
      data: { storeHost },
      headers: { origin },
    });
    expect(response.ok(), `PUT settings: ${response.status()}`).toBe(true);
    return (await response.json()) as { storeHost: string };
  };
  const before = await page.request.get("/api/v1/settings");
  const previous = ((await before.json()) as { storeHost: string }).storeHost;
  expect((await settings(NEVER)).storeHost).toBe(NEVER);
  return async () => {
    await settings(previous === "store.bambulab.com" ? null : previous);
  };
}

/** Fails the case when the page itself talks to anything but this app. */
function onlyThisApp(page: Page, baseURL: string | undefined) {
  const strangers: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      url.protocol.startsWith("http") &&
      baseURL &&
      url.origin !== new URL(baseURL).origin
    ) {
      strangers.push(request.url());
    }
  });
  return () => expect(strangers).toEqual([]);
}

async function newDraft(
  app: { api: { post<T>(path: string, body?: unknown): Promise<T> } },
  fields: Record<string, unknown> = {},
) {
  return (await app.api.post<{ id: string }>("/api/v1/intakes", fields)).id;
}

test("add draft: a code with no name says a name is needed, and keeps the text", async ({
  app,
  page,
  baseURL,
}) => {
  const strangers = onlyThisApp(page, baseURL);
  await app.signIn("/add");
  const restore = await storeNowhere(page, String(baseURL));
  try {
    const id = await newDraft(app);
    await app.visit(`/add/${id}`);
    await page.getByRole("button", { name: "Add link" }).click();

    const field = page.getByLabel("Product link, code or name");
    await expect(field).toBeVisible();
    await expect(
      page.getByText(
        "Type the code printed on the bag (for example AB012), or paste the product page.",
      ),
    ).toBeVisible();
    // Find waits for something to look up.
    const find = page.getByRole("button", { name: "Find", exact: true });
    await expect(find).toBeDisabled();

    await field.fill("AB012");
    await field.press("Enter");
    // Said in words, in the card's status region, and the field keeps the text.
    const said = page.getByRole("status").filter({ hasText: NAME_NEEDED });
    await expect(said).toBeVisible();
    await expect(field).toHaveValue("AB012");
    await expect(find).toBeEnabled();
    // Nothing was linked, and a look-up that found nothing filled no name or size.
    await expect(
      page.getByRole("heading", { name: "Supplier", level: 3 }),
    ).toBeVisible();
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue("");
    await expect(page.getByLabel("Spec")).toHaveValue("");

    // Correcting the text and pressing the button asks again; the sentence is replaced, not stacked.
    await field.fill("B-AB012");
    await find.click();
    await expect(said).toBeVisible();
    await expect(page.getByText(NAME_NEEDED)).toHaveCount(1);
    strangers();
  } finally {
    await restore();
  }
});

test("add draft: the Name typed a moment ago is saved before the look-up reads it", async ({
  app,
  page,
  baseURL,
}) => {
  await app.signIn("/add");
  const restore = await storeNowhere(page, String(baseURL));
  try {
    const id = await newDraft(app);
    await app.visit(`/add/${id}`);
    // Type the name and look up at once, before the editor's own save would have run.
    await page.getByLabel("Name", { exact: true }).fill("Heat-set insert");
    await page.getByLabel("Spec").fill("M3x5x4");
    await page.getByRole("button", { name: "Add link" }).click();
    const field = page.getByLabel("Product link, code or name");
    await field.fill("AB012");
    await field.press("Enter");
    // With the name read, the look-up goes on to the store, which cannot be reached.
    await expect(
      page.getByRole("status").filter({ hasText: UNREACHABLE }),
    ).toBeVisible();
    await expect(page.getByText(NAME_NEEDED)).toHaveCount(0);
    await expect(field).toHaveValue("AB012");
    // The draft holds the name now, as typed: a look-up never replaces it.
    const draft = await app.api.get<{ draft: { name: string; spec: string } }>(
      `/api/v1/intakes/${id}`,
    );
    expect(draft.draft).toMatchObject({
      name: "Heat-set insert",
      spec: "M3×5×4",
    });
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue(
      "Heat-set insert",
    );
  } finally {
    await restore();
  }
});

test("add draft: a matched product can be opened from the Supplier card, whichever shop it is on", async ({
  app,
  page,
  baseURL,
}) => {
  const strangers = onlyThisApp(page, baseURL);
  await app.signIn("/add");
  const id = await newDraft(app);
  const store = {
    supplier: "Bambu Lab",
    productName: "Round Threaded Brass Heat-Insert Nut",
    productCode: "AB012",
    packQty: 20,
    url: "https://store.example.com/products/heat-insert-nut",
  };
  const patch = async (supplier: Record<string, unknown>) => {
    const response = await page.request.patch(`/api/v1/intakes/${id}`, {
      data: { supplier },
      headers: { origin: String(baseURL) },
    });
    expect(response.ok(), `PATCH draft: ${response.status()}`).toBe(true);
  };
  await patch(store);
  await app.visit(`/add/${id}`);
  await expect(page.getByText("AB012 · Pack of 20")).toBeVisible();
  const open = page.getByRole("link", { name: "Open store page" });
  await expect(open).toHaveCount(1);
  await expect(open).toHaveAttribute("href", store.url);
  await expect(open).toHaveAttribute("target", "_blank");
  await expect(open).toHaveAttribute("rel", /noopener/);
  const box = await open.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  // It sits under the code line, inside the Supplier card.
  const line = await page.getByText("AB012 · Pack of 20").boundingBox();
  expect((box?.y ?? 0) >= (line?.y ?? 0) + (line?.height ?? 0) - 1).toBe(true);
  await expect(
    page.getByRole("heading", { name: "Matched on Bambu Lab", level: 3 }),
  ).toBeVisible();

  // Another shop's address opens the same way.
  await patch({
    supplier: "shop.example.net",
    productName: null,
    productCode: null,
    packQty: null,
    url: "https://shop.example.net/item/heat-insert-m4",
  });
  await app.visit(`/add/${id}`);
  await expect(
    page.getByRole("link", { name: "Open store page" }),
  ).toHaveAttribute("href", "https://shop.example.net/item/heat-insert-m4");
  strangers();
});

test("add draft: a link to another shop is kept as a plain link, not looked up", async ({
  app,
  page,
  baseURL,
}) => {
  await app.signIn("/add");
  const restore = await storeNowhere(page, String(baseURL));
  try {
    const id = await newDraft(app);
    await app.visit(`/add/${id}`);
    await page.getByRole("button", { name: "Add link" }).click();
    await page
      .getByLabel("Product link, code or name")
      .fill("https://shop.example.net/item/insert?ref=abc");
    await page.getByRole("button", { name: "Find", exact: true }).click();
    await expect(
      page.getByText("Not the Bambu store: kept as a plain reorder link."),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Matched on shop.example.net" }),
    ).toBeVisible();
  } finally {
    await restore();
  }
});

test("item page: the store-link form finds from the item's own name, and fills nothing it cannot find", async ({
  app,
  page,
  baseURL,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const restore = await storeNowhere(page, String(baseURL));
  try {
    const item = await createItem(app.api, {
      name: `Heat-set insert ${id}`,
      spec: "M3 x 5 x 4",
    });
    await app.visit(`/i/${item.code}`);
    await page.getByRole("button", { name: "Add store link" }).click();
    const sheet = page.getByRole("dialog", { name: "Add store link" });
    await expect(sheet).toBeVisible();

    // The Find field is the first field of the form.
    const field = sheet.getByLabel("Product link, code or name");
    await expect(field).toBeVisible();
    await expect(
      sheet.getByText(
        "Type the code printed on the bag (for example AB012), or paste the product page.",
      ),
    ).toBeVisible();
    const labels = await sheet.locator("label").allTextContents();
    expect(labels[0]).toBe("Product link, code or name");
    expect(labels.slice(1)).toEqual([
      "Store address",
      "Product name",
      "Product code",
      "Pack size",
      "Supplier",
    ]);

    // The item has a name, so the code is looked for; the store cannot be reached.
    await field.fill("AB012");
    await field.press("Enter");
    await expect(
      sheet.getByRole("status").filter({ hasText: UNREACHABLE }),
    ).toBeVisible();
    await expect(field).toHaveValue("AB012");
    await expect(sheet.getByLabel("Store address")).toHaveValue("");
    // Enter pressed Find; it did not save the form.
    await expect(sheet).toBeVisible();

    // An address on another site goes into the address field as it is, for the owner to check.
    await field.fill("https://shop.example.net/item/insert?ref=abc");
    await sheet.getByRole("button", { name: "Find", exact: true }).click();
    await expect(sheet.getByLabel("Store address")).toHaveValue(
      "https://shop.example.net/item/insert",
    );
    await expect(sheet.getByLabel("Supplier")).toHaveValue("shop.example.net");
    await expect(sheet.getByRole("status")).toContainText(
      "Not the Bambu store",
    );
    // Nothing is saved until Save.
    const before = await app.api.get<{ supplierLinks: unknown[] }>(
      `/api/v1/items/${item.code}`,
    );
    expect(before.supplierLinks).toEqual([]);

    await sheet.getByLabel("Pack size").fill("20");
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect(sheet).toBeHidden();
    const saved = await app.api.get<{
      supplierLinks: { url: string; supplier: string; packQty: number }[];
    }>(`/api/v1/items/${item.code}`);
    expect(saved.supplierLinks).toHaveLength(1);
    expect(saved.supplierLinks[0]).toMatchObject({
      url: "https://shop.example.net/item/insert",
      supplier: "shop.example.net",
      packQty: 20,
    });
  } finally {
    await restore();
  }
});

test("by-hand form: the Find field reads the Name and Spec as typed, fills the store fields, and saves nothing", async ({
  app,
  page,
  baseURL,
}) => {
  const id = tag();
  const strangers = onlyThisApp(page, baseURL);
  await app.signIn("/inventory");
  const restore = await storeNowhere(page, String(baseURL));
  try {
    await app.visit("/inventory/new");
    await app.hydrated();
    await expect(
      page.getByRole("heading", { name: "Store link (optional)" }),
    ).toBeVisible();
    const field = page.getByLabel("Product link, code or name");
    await expect(field).toBeVisible();
    // The Find field is first in the card, above the five fields it fills.
    const labels = await page
      .locator("form label")
      .filter({
        hasText:
          /Product link, code or name|Store address|Product name|Product code|Pack size|Supplier/,
      })
      .allTextContents();
    expect(labels).toEqual([
      "Product link, code or name",
      "Store address",
      "Product name",
      "Product code",
      "Pack size",
      "Supplier",
    ]);

    // No Name yet: a code on its own needs one. Enter presses Find; it does not save the form.
    await field.fill("AB012");
    await field.press("Enter");
    await expect(
      page.getByRole("status").filter({ hasText: NAME_NEEDED }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/inventory\/new$/);
    // A look-up that found nothing fills no Name or Spec.
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue("");
    await expect(page.getByLabel("Spec")).toHaveValue("");

    // The Name typed now, not saved, is what the look-up reads: the store is asked, and cannot be reached.
    await page
      .getByLabel("Name", { exact: true })
      .fill(`Heat-set insert ${id}`);
    await page.getByLabel("Spec").fill("M3 x 5 x 4");
    await field.press("Enter");
    await expect(
      page.getByRole("status").filter({ hasText: UNREACHABLE }),
    ).toBeVisible();
    await expect(page.getByText(NAME_NEEDED)).toHaveCount(0);
    await expect(page.getByLabel("Store address")).toHaveValue("");
    await expect(page).toHaveURL(/\/inventory\/new$/);

    // Another shop's address fills the address and the supplier as it is.
    await field.fill("https://shop.example.net/item/insert?ref=abc");
    await page.getByRole("button", { name: "Find", exact: true }).click();
    await expect(page.getByLabel("Store address")).toHaveValue(
      "https://shop.example.net/item/insert",
    );
    await expect(page.getByLabel("Supplier")).toHaveValue("shop.example.net");
    await expect(page).toHaveURL(/\/inventory\/new$/);
    // What was typed in Name and Spec is not touched by any of it.
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue(
      `Heat-set insert ${id}`,
    );
    await expect(page.getByLabel("Spec")).toHaveValue(
      /^M3\s?[x×]\s?5\s?[x×]\s?4$/,
    );

    // Nothing was saved by any of it.
    const found = await app.api.get<{ items: { name: string }[] }>(
      `/api/v1/items?q=${encodeURIComponent(`Heat-set insert ${id}`)}`,
    );
    // (The search also lists look-alikes; none is this name.)
    expect(
      found.items.filter((item) => item.name === `Heat-set insert ${id}`),
    ).toEqual([]);

    // The form's own Save keeps what the owner checked.
    await page.getByLabel("Pack size").fill("20");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page).toHaveURL(/\/i\/[0-9A-Z]{6}$/);
    const saved = await app.api.get<{
      supplierLinks: { url: string; supplier: string; packQty: number }[];
    }>(`/api/v1/items/${new URL(page.url()).pathname.split("/").pop()}`);
    expect(saved.supplierLinks[0]).toMatchObject({
      url: "https://shop.example.net/item/insert",
      supplier: "shop.example.net",
      packQty: 20,
    });
    strangers();
  } finally {
    await restore();
  }
});
