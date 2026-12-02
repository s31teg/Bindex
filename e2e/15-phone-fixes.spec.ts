import {
  cell,
  createBox,
  createItem,
  createPlace,
  ensurePrinter,
  tag,
} from "./support/data";
import { e2eEnv } from "./support/env";
import { fakePrinter } from "./support/printer-control";
import { expect, test } from "./support/test";
import { addHere, toast } from "./support/ui";

/**
 * Flow 15: how the phone screens behave at the edges: the branded not-found
 * page, a toast that never covers the action bar, the Home Screen shortcuts
 * of the scanner, landscape on a phone with a sensor housing, and 320 px.
 */

test("an unknown address shows the branded not-found screen, with a way back", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  app.allowConsoleError(/404/);
  await app.visit("/nope", { status: 404 });
  await expect(page.getByRole("img", { name: "Bindex" })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Page not found", level: 1 }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Go to Inventory" }).click();
  await expect(page).toHaveURL(/\/inventory$/);
});

test("a toast sits above the item page's action bar, never over it", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const box = await createBox(app.api, {
    name: `Toast box ${id}`,
    rows: 2,
    cols: 2,
  });
  const item = await createItem(app.api, {
    name: `Toast insert ${id}`,
    spec: "M3 x 5",
    placement: { locationId: cell(box, "A1").id, quantity: 12 },
  });
  await app.visit(`/i/${item.code}`);
  const bar = page.getByRole("group", { name: "Item actions" });
  await expect(bar).toBeVisible();
  await page
    .getByRole("group", { name: /^Quick amounts for/ })
    .getByRole("button", { name: "+1", exact: true })
    .click();
  const shown = toast(page, /^Added 1\./);
  await expect(shown).toBeVisible();
  await expect
    .poll(async () => {
      const toastBox = await shown.locator("xpath=..").boundingBox();
      const barBox = await bar.boundingBox();
      if (!toastBox || !barBox) return null;
      // The toast's bottom edge is at least 8 px above the bar's top edge.
      return Math.round(barBox.y - (toastBox.y + toastBox.height));
    })
    .toBeGreaterThanOrEqual(8);
});

test("the scanner opens in the mode its address names and remembers the last one", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await app.visit("/scan?mode=take-out");
  await expect(
    page.getByRole("button", { name: "Take out", pressed: true }).first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Count" }).first().click();
  await app.visit("/scan");
  await expect(
    page.getByRole("button", { name: "Count", pressed: true }).first(),
  ).toBeVisible();
});

test("a new item's bag quantity starts from the starting quantity", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory/new");
  await page.getByRole("spinbutton", { name: "Starting quantity" }).fill("100");
  await page
    .getByRole("switch", { name: "In a bag: print quantity on label" })
    .click();
  await expect(
    page.getByRole("textbox", { name: "Quantity printed on the label" }),
  ).toHaveValue("100");
});

test("the inventory filters are one row at 320 and 390 px", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await app.visit("/inventory");
    const chips = page
      .locator("fieldset")
      .filter({ has: page.locator("legend", { hasText: "Filter inventory" }) })
      .getByRole("link");
    await expect(chips).toHaveCount(5);
    const tops = await chips.evaluateAll((links) =>
      links.map((link) => Math.round(link.getBoundingClientRect().top)),
    );
    expect(tops.length).toBeGreaterThanOrEqual(5);
    expect(new Set(tops).size, `chip tops at ${width}px: ${tops}`).toBe(1);
  }
});

test("320 px: the item's place stays whole, and no part of the printer page spills out of its box", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  await ensurePrinter(app.api, Number(e2eEnv("E2E_PRINTER_PORT")));
  await fakePrinter.setMode("online");
  const box = await createBox(app.api, {
    name: `Narrow box ${id}`,
    rows: 2,
    cols: 2,
  });
  const item = await createItem(app.api, {
    name: `Narrow insert ${id}`,
    spec: "M3 x 5",
    placement: { locationId: cell(box, "B2").id, quantity: 4 },
  });
  await page.setViewportSize({ width: 320, height: 800 });

  // The box and its compartment are one unit: "Box ... / B2" never splits across lines.
  await app.visit(`/i/${item.code}`);
  const crumbs = page.getByRole("navigation", { name: "Location" });
  const boxTop = await crumbs
    .getByRole("link", { name: box.box.name })
    .evaluate((e) => Math.round(e.getBoundingClientRect().top));
  const cellTop = await crumbs
    .getByText("B2", { exact: true })
    .evaluate((e) => Math.round(e.getBoundingClientRect().top));
  expect(Math.abs(boxTop - cellTop)).toBeLessThan(6);

  // Printer settings: nothing is wider than the box that holds it (a block that scrolls on purpose is left out).
  await app.visit("/settings/printer");
  await expect(
    page.getByRole("button", { name: "Cancel queued labels" }),
  ).toBeVisible();
  const spills = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("main *")]
      .filter((el) => {
        const style = getComputedStyle(el);
        if (style.display === "inline" || style.overflowX !== "visible")
          return false;
        return el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0;
      })
      .map(
        (el) =>
          `${el.tagName.toLowerCase()}.${el.className.toString().slice(0, 40)}`,
      ),
  );
  expect(spills).toEqual([]);
});

test("a phone in landscape keeps every control clear of the sensor housing", async ({
  app,
  page,
  context,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const box = await createBox(app.api, {
    name: `Landscape box ${id}`,
    rows: 2,
    cols: 2,
  });
  const item = await createItem(app.api, {
    name: `Landscape insert ${id}`,
    spec: "M3 x 5",
    placement: { locationId: cell(box, "A1").id, quantity: 9 },
  });
  await page.setViewportSize({ width: 844, height: 390 });
  const session = await context.newCDPSession(page);
  const inset = 47;
  await session.send("Emulation.setSafeAreaInsetsOverride", {
    insets: { top: 0, left: inset, bottom: 21, right: inset },
  });
  for (const path of [
    "/inventory",
    `/i/${item.code}`,
    `/places/${box.box.code}`,
  ]) {
    await app.visit(path);
    const inside = await page.evaluate((limit) => {
      const width = document.documentElement.clientWidth;
      return [
        ...document.querySelectorAll<HTMLElement>(
          "a, button, input, [role=button]",
        ),
      ]
        .filter((el) => {
          const rect = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          return (
            rect.width > 0 &&
            rect.height > 0 &&
            style.visibility !== "hidden" &&
            !el.closest("[hidden], [aria-hidden=true], .sr-only") &&
            // the skip link is off screen until focused
            !(el.textContent ?? "").startsWith("Skip to content") &&
            (rect.left < limit - 1 || rect.right > width - limit + 1)
          );
        })
        .map(
          (el) =>
            `${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30)}"`,
        );
    }, inset);
    expect(inside, `controls in the insets on ${path}`).toEqual([]);
  }
  await session.send("Emulation.setSafeAreaInsetsOverride", {
    insets: { top: 0, left: 0, bottom: 0, right: 0 },
  });
});

test("an empty place page offers a part and a tool", async ({ app, page }) => {
  const id = tag();
  await app.signIn("/places");
  const room = await createPlace(app.api, {
    kind: "room",
    name: `Offer room ${id}`,
  });
  await app.visit(`/places/${room.code}`);
  const sheet = await addHere(page);
  await expect(
    sheet.getByRole("link", { name: "Part", exact: true }),
  ).toHaveAttribute("href", new RegExp(`kind=part&place=${room.code}`));
  await expect(
    sheet.getByRole("link", { name: "Tool", exact: true }),
  ).toHaveAttribute("href", new RegExp(`kind=tool&place=${room.code}`));
});
