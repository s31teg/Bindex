import type { Page } from "@playwright/test";
import { createPlace, tag } from "./support/data";
import { putDrawnPhoto, putLooseList } from "./support/drawn";
import { type App, expect, test } from "./support/test";

/**
 * Flow 92 on a desktop: the Inventory and drawer steps of the phone's flow
 * (92-loose-contents.spec.ts) at 1440 x 900, then again at 1024 x 768. The data
 * is made through the API: a drawer with a grid, a 2 x 2 bin that has a drawn
 * photo and a list of five names, as in design/screens.md (the first is its own, "Spare relay" and a tag, so
 * that it is not found by the phone twin's "power bank").
 */

const SIZES = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
] as const;

type Place = { id: string; code: string | null; name: string };

async function arrange(app: App, base: string) {
  const id = tag();
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: `Drawer ${id}`,
    parentId: room.id,
  });
  await app.api.post(`/api/v1/locations/${drawer.id}/grid`, {
    across: 9,
    deep: 6,
  });
  const { bins } = await app.api.post<{ bins: Place[] }>(
    `/api/v1/locations/${drawer.id}/bins`,
    {
      changes: [
        // No height, so no "6U" is left behind for the next spec that adds a first bin.
        { op: "add", rect: { col: 3, row: 0, across: 2, deep: 2 } },
      ],
    },
  );
  const bin = bins[0];
  if (!bin) throw new Error("no bin was made");
  // The first name is this spec's own, with its tag: the phone twin finds "power bank" on its own bin
  // (and, later, makes a counted item of that name), so no name here may be a match for those words,
  // not even a similar one.
  const line = `Spare relay ${id}`;
  await putDrawnPhoto(app.page, base, bin.id);
  await putLooseList(app.page, base, bin.id, [
    line,
    "USB sticks",
    "SD cards",
    "Card reader",
    "Hand cream",
  ]);
  return { id, drawer, bin, line };
}

const box = async (locator: ReturnType<Page["locator"]>) => {
  const rect = await locator.boundingBox();
  if (!rect) throw new Error("not on the screen");
  return rect;
};

test("desktop: Inventory shows the place above the items, in a column of at most 56 rem", async ({
  app,
  page,
  baseURL,
}) => {
  await app.signIn("/inventory");
  const { drawer, bin, line } = await arrange(app, String(baseURL));
  for (const size of SIZES) {
    await page.setViewportSize(size);
    const query = line.toLowerCase();
    await app.visit(`/inventory?q=${encodeURIComponent(query)}`);
    const heading = page.getByRole("heading", { name: "Loose contents" });
    await expect(heading).toBeVisible();
    const places = page.getByRole("list", {
      name: "Places with loose contents",
    });
    const row = places.getByRole("link", {
      name: `${drawer.name} / ${bin.name}: ${line}, and 4 more things`,
    });
    await expect(row).toBeVisible();
    await expect(row).toContainText(line);
    await expect(row).toContainText("4 more");
    // No stock glyph, quantity or chip: the photo and the chevron are its only pictures.
    await expect(row).not.toContainText(/\b(LOW|OUT)\b|×|\bin stock\b/);
    expect(await row.locator("svg").count()).toBe(1);
    expect(await row.locator("img").count()).toBe(1);
    const rect = await box(row);
    expect(rect.height).toBeGreaterThanOrEqual(72);
    // The block is at most 56 rem wide (896 px) and sits above the empty line of the items.
    expect((await box(places)).width).toBeLessThanOrEqual(896.5);
    const none = page.getByText(`No counted items match “${query}”.`);
    await expect(none).toBeVisible();
    expect((await box(heading)).y).toBeLessThan((await box(none)).y);
    // The count counts the places with the items: one place, no item, "1 result".
    await expect(
      page.getByText("1 result", { exact: true }).locator("visible=true"),
    ).toHaveCount(1);
    // A tap opens the place at its card, with the found line marked.
    await row.click();
    await expect(page).toHaveURL(
      new RegExp(`/places/${bin.code}\\?find=spare%20relay%20`),
    );
    await app.hydrated();
    await expect(
      page
        .locator("#loose:visible")
        .getByRole("list", { name: `Loose contents of ${bin.name}` })
        .getByRole("button", { name: new RegExp(line) }),
    ).toHaveAttribute("aria-current", "true");
  }
});

test("desktop: the drawer page has the bin card beside the map from 1440 px and under it at 1024", async ({
  app,
  page,
  baseURL,
}) => {
  await app.signIn("/inventory");
  const { drawer, bin, line } = await arrange(app, String(baseURL));
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await app.visit(`/places/${drawer.code}?bin=${bin.code}`);
    const map = page.getByRole("group", {
      name: `${drawer.name} bins, back at the top`,
    });
    await expect(map).toBeVisible();
    const photo = page.getByRole("button", {
      name: `Open the photo of ${bin.name}`,
    });
    await expect(photo).toBeVisible();
    const thumb = await box(photo);
    expect(Math.round(thumb.width)).toBe(96);
    expect(Math.round(thumb.height)).toBe(96);
    await expect(
      page.getByRole("list", { name: `Loose contents of ${bin.name}` }),
    ).toContainText(line);
    await expect(page.getByText("Empty.", { exact: true })).toHaveCount(0);
    const mapBox = await box(map);
    const part = await box(photo);
    if (size.width >= 1440) {
      // Beside the map: to the right of it, at about its height.
      expect(part.x).toBeGreaterThan(mapBox.x + mapBox.width - 1);
    } else {
      // One column: under the map.
      expect(part.y).toBeGreaterThan(mapBox.y + mapBox.height - 1);
    }
    // L2: the section under "In the bins", with the bin's row and no number.
    const section = page.getByRole("region", { name: "Loose in the bins" });
    await expect(section).toBeVisible();
    const row = section.getByRole("link", {
      name: `${bin.name}: ${line}, USB sticks, SD cards and 2 more`,
    });
    await expect(row).toBeVisible();
    await expect(row).toContainText(`${bin.name} · D1-E2`);
    await expect(row).not.toContainText(/\d+ (things|items|pcs)|×/);
    expect((await box(row)).height).toBeGreaterThanOrEqual(72);
    await row.click();
    await expect(page).toHaveURL(new RegExp(`/places/${bin.code}#loose$`));
    await app.hydrated();
    await expect(page.locator("#loose:visible")).toBeVisible();
  }
});
