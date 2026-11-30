import { cell, createBox, createItem, ensurePrinter, tag } from "./data";
import { e2eEnv } from "./env";
import { fakePrinter } from "./printer-control";
import { type App, expect, test } from "./test";

/**
 * Flow 94, shared by the phone's spec and the desktop's twin: the screens that
 * write a time or a date, opened by a browser whose clock, time zone or locale
 * is not the server's. The server renders the page and React hydrates it in
 * the browser; when the two write different text React throws "Minified React
 * error #418" (the text the server rendered is not the text the browser
 * rendered), and app.check() fails the visit on that page error.
 *
 * Four browsers: its clock 90 seconds ahead (the two renders fall on two
 * sides of a rounding boundary), 61 minutes ahead (a different unit), a
 * browser in Auckland reading German and one in Copenhagen reading Danish,
 * whose collation puts "Aa" after "Z" (the server's own zone and locale are the
 * machine's). Every screen is opened in each and a failure names the screen.
 * No screen's first render sorts text by the browser's locale today (the sorts
 * that do are named "en", and src/lib/default-locale.test.ts runs them as a
 * Danish machine would), so the Danish browser guards the next one.
 */

type Screens = {
  path: string;
  /** What the screen says about a time, that a visit must not lose. */
  says?: RegExp;
}[];

async function arrange(
  app: App,
  desktop: boolean,
  ago: RegExp,
): Promise<Screens> {
  const id = tag();
  await app.signIn("/inventory");
  await fakePrinter.setMode("online");
  await ensurePrinter(app.api, Number(e2eEnv("E2E_PRINTER_PORT")));
  // A checked printer: the status is stored when it is asked.
  const { items } = await app.api.get<{ items: { id: string }[] }>(
    "/api/v1/printers",
  );
  await app.api.post(`/api/v1/printers/${items[0].id}/status`);
  await app.api.post(`/api/v1/printers/${items[0].id}/verify-formats`);

  const box = await createBox(app.api, {
    name: `Clock box ${id}`,
    rows: 2,
    cols: 3,
  });
  const item = await createItem(app.api, {
    name: `Clock insert ${id}`,
    spec: "M3 x 5 x 4",
    placement: { locationId: cell(box, "A1").id, quantity: 40 },
  });
  await app.api.post("/api/v1/stock/adjust", {
    itemId: item.id,
    locationId: cell(box, "A1").id,
    delta: -3,
    reason: "consume",
  });
  // A label that went to the printer, for Recent prints.
  await app.api.post("/api/v1/labels/print", {
    targets: [{ itemId: item.id }],
  });
  // An open stock check, a draft to continue and an API token.
  const check = await app.api.post<{ id: string }>("/api/v1/stock-checks", {
    scopeLocationId: box.box.code,
  });
  await app.api.post("/api/v1/intakes", { name: `Clock draft ${id}` });
  await app.api.post("/api/v1/tokens", {
    name: `Clock token ${id}`,
    scopes: ["read"],
  });

  const screens: Screens = [
    {
      path: "/settings/printer",
      says: new RegExp(`Seen on the printer ${ago.source}`),
    },
    { path: "/labels", says: new RegExp(`Checked ${ago.source}`) },
    { path: `/i/${item.code}` },
    { path: `/i/${item.code}/movements` },
    { path: "/check" },
    { path: `/check/${check.id}` },
    { path: "/places" },
    { path: `/places/${box.box.code}` },
    { path: "/inventory" },
    { path: "/add", says: /Clock draft/ },
    { path: "/settings/api", says: /Clock token/ },
    { path: "/settings/account" },
    { path: "/reorder" },
  ];
  if (desktop) screens.push({ path: `/inventory?item=${item.code}` });
  return screens;
}

/** Lets React finish hydrating: an error shows when the part of the page it belongs to hydrates. */
async function settle(app: App): Promise<void> {
  await app.hydrated();
  await app.page.waitForLoadState("load");
  await app.page.waitForTimeout(700);
}

/** Opens every screen and reports the ones that threw, by name, all at once. */
async function openAll(app: App, screens: Screens): Promise<string[]> {
  const failures: string[] = [];
  for (const screen of screens) {
    try {
      await app.visit(screen.path);
      await settle(app);
      await app.check();
      if (screen.says) {
        await expect(app.page.locator("main")).toContainText(screen.says);
      }
    } catch (error) {
      failures.push(`${screen.path}: ${(error as Error).message}`);
      // The next visit starts clean.
      await app.check().catch(() => {});
    }
  }
  return failures;
}

export function clockAndZone(size: "phone" | "desktop"): void {
  const desktop = size === "desktop";

  test.describe(`${size}: a browser whose clock runs ahead`, () => {
    for (const [name, ahead, ago] of [
      ["90 seconds", 90_000, /\d+ min ago/],
      ["61 minutes", 61 * 60_000, /1 h ago/],
    ] as const) {
      test(`${name} ahead of the server's`, async ({ app, page }) => {
        // Once hydrated the browser's clock takes over: the ages say so.
        const screens = await arrange(app, desktop, ago);
        // Before the first page loads, so every script sees it.
        await page.clock.install({ time: new Date(Date.now() + ahead) });
        expect(await openAll(app, screens)).toEqual([]);
      });
    }
  });

  test.describe(`${size}: a browser in another zone and locale`, () => {
    test.use({ timezoneId: "Pacific/Auckland", locale: "de-DE" });

    test("Auckland, in German", async ({ app, page }) => {
      const screens = await arrange(
        app,
        desktop,
        /(just now|\d+ min ago|\d+ h ago)/,
      );
      const { items: drafts } = await app.api.get<{
        items: { name: string | null; updatedAt: string }[];
      }>("/api/v1/intakes");
      const draft = drafts.find((row) => row.name?.startsWith("Clock draft"));
      if (!draft) throw new Error("the draft arranged for this test is gone");
      expect(
        await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions()),
      ).toMatchObject({ timeZone: "Pacific/Auckland", locale: "de-DE" });
      expect(await openAll(app, screens)).toEqual([]);
      // The draft's time is the browser's own once the page has hydrated: the
      // server wrote it in its own zone, so this is the browser taking over.
      await app.visit("/add");
      await settle(app);
      const time = await page.evaluate((iso) => {
        const when = new Date(iso);
        const two = (n: number) => String(n).padStart(2, "0");
        return `${two(when.getHours())}:${two(when.getMinutes())}`;
      }, draft.updatedAt);
      await expect(page.locator("main")).toContainText(`today ${time}`);
    });
  });

  test.describe(`${size}: a browser in Denmark, reading Danish`, () => {
    test.use({ timezoneId: "Europe/Copenhagen", locale: "da-DK" });

    test("Copenhagen, in Danish", async ({ app, page }) => {
      const screens = await arrange(
        app,
        desktop,
        /(just now|\d+ min ago|\d+ h ago)/,
      );
      expect(
        await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions()),
      ).toMatchObject({ timeZone: "Europe/Copenhagen", locale: "da-DK" });
      // Danish collation: "Aa" sorts after "Z" here, never in the lists Bindex writes.
      expect(await page.evaluate(() => "Aa".localeCompare("Z") > 0)).toBe(true);
      expect(await openAll(app, screens)).toEqual([]);
    });
  });
}
