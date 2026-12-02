import type { Locator, Page } from "@playwright/test";
import { cell, createBox, createItem, createPlace, tag } from "./support/data";
import { expect, test } from "./support/test";

/**
 * Flow 58, desktop (1440 x 900): a chosen picture on the desktop screens, the
 * REST refusals, and Choose picture as a centred dialog (design-spec
 * amendment 48, D12). The phone's twin, 58-picture-choice.spec.ts, drives the
 * forms; this one starts from parts that carry a choice. Only REST is used to
 * arrange; no printer is touched.
 */

/**
 * The pictures one can see inside a place. A page left behind by a navigation
 * can stay in the document, hidden, so only a visible picture counts.
 */
const pictures = (scope: Locator | Page) =>
  scope.locator("img[data-part-picture]").locator("visible=true");

async function addressOf(img: Locator): Promise<Record<string, string>> {
  await expect
    .poll(() => img.evaluate((el: HTMLImageElement) => el.currentSrc))
    .not.toBe("");
  const src = await img.evaluate((el: HTMLImageElement) => el.currentSrc);
  return Object.fromEntries(new URL(src).searchParams.entries());
}

async function expectAddress(
  img: Locator,
  want: Record<string, string>,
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

const HEX_M4 = {
  source: "drawing",
  drawing: {
    type: "nut",
    thread: "M4",
    length: null,
    outerDiameter: null,
    material: "steel",
  },
} as const;

test("a chosen picture on the desktop's Inventory and shelf page, REST refusals, and the dialog", async ({
  app,
  page,
  baseURL,
}) => {
  const id = tag();
  const items: string[] = [];
  const places: string[] = [];
  try {
    // 1. REST: a room, a shelf, a Coupling nut with a chosen Hex nut, a Socket cap screw with none chosen.
    await app.signIn("/inventory");
    const room = await createPlace(app.api, {
      kind: "room",
      name: `Room ${id}`,
    });
    places.push(room.id);
    const shelf = await createPlace(app.api, {
      kind: "shelf",
      name: `Shelf ${id}`,
      parentId: room.id,
    });
    places.unshift(shelf.id);
    const coupling = await createItem(app.api, {
      name: "Coupling nut",
      spec: "M4",
      material: "Steel",
      tags: [id],
      pictureChoice: HEX_M4,
      placement: { locationId: shelf.id, quantity: 0 },
    });
    items.push(coupling.id);
    const screw = await createItem(app.api, {
      name: "Socket cap screw",
      spec: "M3×23",
      material: "Steel",
      tags: [id],
      pictureChoice: { source: "none" },
      placement: { locationId: shelf.id, quantity: 0 },
    });
    items.push(screw.id);

    // 2. REST: the choice is in the answer; a drawing that cannot be drawn and a tool's choice are refused.
    const read = await app.api.get<{ pictureChoice: unknown }>(
      `/api/v1/items/${coupling.code}`,
    );
    expect(read.pictureChoice).toEqual(HEX_M4);
    const origin = String(baseURL);
    const refused = await page.request.patch(`/api/v1/items/${coupling.code}`, {
      data: {
        pictureChoice: {
          source: "drawing",
          drawing: {
            type: "dowel",
            thread: null,
            length: 16,
            outerDiameter: 7,
            material: "steel",
          },
        },
      },
      headers: { origin },
    });
    expect(refused.status()).toBe(400);
    const refusal = (await refused.json()) as {
      error: {
        code: string;
        details?: { issues?: { path: string; message: string }[] };
      };
    };
    expect(refusal.error.code).toBe("validation_error");
    expect(
      (refusal.error.details?.issues ?? []).map((issue) => issue.path),
    ).toContain("pictureChoice.drawing.outerDiameter");
    const toolRefused = await page.request.patch(
      `/api/v1/items/${screw.code}`,
      {
        data: { kind: "tool", pictureChoice: { source: "none" } },
        headers: { origin },
      },
    );
    expect(toolRefused.status()).toBe(400);
    expect(await toolRefused.text()).toContain(
      "Only parts have a chosen picture",
    );
    // Neither refusal changed anything.
    const after = await app.api.get<{
      kind: string;
      pictureChoice: unknown;
    }>(`/api/v1/items/${coupling.code}`);
    expect(after.pictureChoice).toEqual(HEX_M4);
    const afterScrew = await app.api.get<{
      kind: string;
      pictureChoice: unknown;
    }>(`/api/v1/items/${screw.code}`);
    expect(afterScrew.kind).toBe("part");
    expect(afterScrew.pictureChoice).toEqual({ source: "none" });

    // 3. Inventory's table and its docked panel.
    await app.visit(`/inventory?q=${id}`);
    const table = page.getByRole("table");
    const rowOf = (name: string) =>
      table.locator("tbody tr").filter({ hasText: name });
    await expectAddress(pictures(rowOf("Coupling nut")), {
      type: "nut",
      thread: "M4",
    });
    await expect(pictures(rowOf("Socket cap screw"))).toHaveCount(0);
    await rowOf("Coupling nut").click();
    const panel = page.getByRole("complementary");
    await expectAddress(pictures(panel), {
      type: "nut",
      thread: "M4",
      size: "96x96",
    });

    // 4. The shelf's page: the nut's row has the picture, the screw's keeps the room.
    await app.visit(`/places/${shelf.code}`);
    const shelfRow = (name: string) =>
      page.getByRole("listitem").filter({ hasText: name });
    await expectAddress(pictures(shelfRow("Coupling nut")), {
      type: "nut",
      thread: "M4",
    });
    await expect(pictures(shelfRow("Socket cap screw"))).toHaveCount(0);
    await expect(
      shelfRow("Socket cap screw").locator("[data-picture-space]"),
    ).toHaveCount(1);

    // 5. The edit page: the field reads the choice; the dialog is at most 440 px, centred, and Escape puts focus back.
    await app.visit(`/i/${coupling.code}/edit`);
    const field = page.getByRole("group", { name: "Picture", exact: true });
    await expect(field.locator("[data-picture-status]")).toContainText(
      "Chosen: hex nut, M4, steel.",
    );
    const choose = field.getByRole("button", {
      name: "Choose picture",
      exact: true,
    });
    await choose.click();
    const dialog = page.locator("dialog[open]");
    await expect(dialog).toBeVisible();
    const box = await dialog.boundingBox();
    expect(box).not.toBeNull();
    expect(box?.width ?? 0).toBeLessThanOrEqual(440);
    expect(box?.width ?? 0).toBeGreaterThan(300);
    const centre = (box?.x ?? 0) + (box?.width ?? 0) / 2;
    expect(Math.abs(centre - 720)).toBeLessThanOrEqual(2);
    const row = dialog.getByRole("button", {
      name: "Hex nut, Thread, shown now",
      exact: true,
    });
    await expect(row).toHaveAttribute("aria-current", "true");
    await expect(dialog.locator('[aria-current="true"]')).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(choose).toBeFocused();
    await expect(field.locator("[data-picture-status]")).toContainText(
      "Chosen: hex nut, M4, steel.",
    );
    await app.check();
  } finally {
    for (const item of items) {
      await app.api.delete(`/api/v1/items/${item}`).catch(() => {});
    }
    for (const place of places) {
      await app.api.delete(`/api/v1/locations/${place}`).catch(() => {});
    }
  }
});

// A second, shorter test: nothing here leans on the first.
test("the desktop's edit page keeps a chosen picture through Save", async ({
  app,
  page,
}) => {
  const id = tag();
  const items: string[] = [];
  const places: string[] = [];
  try {
    await app.signIn("/inventory");
    const room = await createPlace(app.api, {
      kind: "room",
      name: `Room ${id}`,
    });
    places.push(room.id);
    const box = await createBox(app.api, {
      name: `Box ${id}`,
      rows: 1,
      cols: 2,
      parentId: room.id,
    });
    places.unshift(box.box.id);
    const coupling = await createItem(app.api, {
      name: "Coupling nut",
      spec: "M4",
      material: "Steel",
      tags: [id],
      pictureChoice: HEX_M4,
      placement: { locationId: cell(box, "A1").id, quantity: 0 },
    });
    items.push(coupling.id);
    // Save an edit that does not touch the picture: the choice stays.
    await app.visit(`/i/${coupling.code}/edit`);
    await page.getByLabel("Notes").fill("Kept as it was.");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.waitForURL(/\/i\/[0-9A-Z]{6}/);
    // The address changes before the page does: wait for the item page itself.
    await expect(page.getByRole("spinbutton", { name: "Count" })).toBeVisible();
    const kept = await app.api.get<{ pictureChoice: unknown }>(
      `/api/v1/items/${coupling.code}`,
    );
    expect(kept.pictureChoice).toEqual(HEX_M4);
    await expectAddress(pictures(page.locator("main")), {
      type: "nut",
      thread: "M4",
      size: "120x120",
    });
  } finally {
    for (const item of items) {
      await app.api.delete(`/api/v1/items/${item}`).catch(() => {});
    }
    for (const place of places) {
      await app.api.delete(`/api/v1/locations/${place}`).catch(() => {});
    }
  }
});
