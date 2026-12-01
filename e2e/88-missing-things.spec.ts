import type { Page } from "@playwright/test";
import { createBox, createPlace, tag } from "./support/data";
import { type DocumentCut, startDocumentHold } from "./support/document-hold";
import { e2eEnv } from "./support/env";
import { type App, expect, test } from "./support/test";

/**
 * Flow 88: opening a thing that is not there. An address that no item, place,
 * draft or stock check has shows its screen ("No item or place has this
 * code", "No place with that code", "Page not found") and nothing else: the
 * browser reports no error.
 *
 * Each page is opened twice. Plainly, and with its HTML held back where it
 * used to go wrong: these pages answer with a first part and a stream, the
 * page's own boundary is not finished when the page learns the thing is
 * missing, and when the pieces of the document arrived in a certain order,
 * React reported "Minified React error #419" as an uncaught error (a page
 * that threw `notFound()` there; see "A page that has begun to stream does not
 * throw" in docs/architecture.md). The hold (support/document-hold.ts) stands
 * in that window for as long as the spec says, on any machine, and
 * `app.check()` fails the test on the error.
 *
 * Every place made here has a tag in its name. The codes and ids that are
 * missing stay missing for every run: ZZZZZZ is not a code the app gives out
 * and the draft and check ids are made up per run.
 */

/** Where the stream is cut: just before the first row that follows the page's own rows ("<id>:C"), which is what a slow phone has not received when the page is first hydrated. */
const BEFORE_FIRST_COMPLETION_ROW: DocumentCut = {
  pattern: '<script>self\\.__next_f\\.push\\(\\[1,"[0-9a-f]+:C\\\\n',
  at: "start",
};

type Screen = { heading: string; level: number; link: string; href: string };

const ITEM: Screen = {
  heading: "No item or place has this code",
  level: 2,
  link: "Search the inventory",
  href: "/inventory",
};
const PLACE: Screen = {
  heading: "No place with that code",
  level: 2,
  link: "All places",
  href: "/places",
};
const PAGE: Screen = {
  heading: "Page not found",
  level: 1,
  link: "Go to Inventory",
  href: "/inventory",
};

type Missing = {
  name: string;
  path: (ctx: { shelf: string; box: string; draft: string }) => string;
  screen: Screen;
  cuts?: DocumentCut[];
};

const MISSING: Missing[] = [
  { name: "an unknown item code", path: () => "/I/ZZZZZZ", screen: ITEM },
  {
    name: "an item to edit",
    path: () => "/i/ZZZZZZ/edit",
    screen: ITEM,
  },
  {
    name: "the movements of an item",
    path: () => "/i/ZZZZZZ/movements",
    screen: ITEM,
  },
  {
    name: "an unknown place code",
    path: () => "/places/ZZZZZZ",
    screen: PLACE,
  },
  {
    name: "the bins of an unknown place",
    path: () => "/places/ZZZZZZ/bins",
    screen: PLACE,
  },
  {
    name: "the bins of a box, which has no bin grid",
    path: ({ box }) => `/places/${box}/bins`,
    screen: PLACE,
  },
  {
    name: "the grid of an unknown place",
    path: () => "/places/ZZZZZZ/grid",
    screen: PLACE,
  },
  {
    name: "the grid of a shelf, which is not a box",
    path: ({ shelf }) => `/places/${shelf}/grid`,
    screen: PLACE,
  },
  {
    name: "a draft that is gone",
    path: ({ draft }) => `/add/${draft}`,
    screen: PAGE,
  },
  {
    name: "a stock check that is gone",
    path: ({ draft }) => `/check/${draft}`,
    screen: PAGE,
  },
  {
    name: "a stock check whose id is no id",
    path: () => "/check/not-an-id",
    screen: PAGE,
  },
  {
    name: "the review of a stock check that is gone",
    path: ({ draft }) => `/check/${draft}/review`,
    screen: PAGE,
  },
  {
    name: "the review of a stock check whose id is no id",
    path: () => "/check/not-an-id/review",
    screen: PAGE,
  },
];

async function expectScreen(page: Page, screen: Screen): Promise<void> {
  await expect(
    page.getByRole("heading", { name: screen.heading, level: screen.level }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: screen.link })).toHaveAttribute(
    "href",
    screen.href,
  );
}

const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/**
 * Opens `path` with the document cut at `cuts`, lets the page work with the
 * first part, sends the rest, and runs `then` while the proxy is still up (a
 * page asks its own address for more after it loads, and a refused connection
 * would be an error of the spec, not of the page).
 */
async function visitHeld(
  app: App,
  page: Page,
  path: string,
  cuts: DocumentCut[],
  then: () => Promise<void>,
): Promise<void> {
  const stream = await startDocumentHold(e2eEnv("E2E_APP_URL"));
  try {
    stream.arm(new RegExp(`^${escapeRegExp(path)}$`), cuts);
    await page.goto(`${stream.url}${path}`, { waitUntil: "commit" });
    await stream.waitUntilHeld();
    await stream.settle(page);
    stream.releaseAll();
    await page.waitForLoadState("load");
    await app.hydrated();
    await then();
  } finally {
    await stream.close();
  }
}

const context = async (app: App) => {
  const id = tag();
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Missing things shelf ${id}`,
  });
  const box = await createBox(app.api, {
    name: `Missing things box ${id}`,
    rows: 2,
    cols: 2,
  });
  return {
    shelf: shelf.code as string,
    box: box.box.code as string,
    draft: crypto.randomUUID(),
  };
};

test.describe("a thing that is not there", () => {
  for (const missing of MISSING) {
    test(`${missing.name}: its screen, nothing reported`, async ({
      app,
      page,
    }) => {
      await app.signIn("/inventory");
      const ctx = await context(app);
      const path = missing.path(ctx);
      await app.visit(path);
      await expectScreen(page, missing.screen);
      await app.check();
    });

    test(`${missing.name}: its screen, with the document held back`, async ({
      app,
      page,
    }) => {
      await app.signIn("/inventory");
      const ctx = await context(app);
      const path = missing.path(ctx);
      await visitHeld(
        app,
        page,
        path,
        missing.cuts ?? [BEFORE_FIRST_COMPLETION_ROW],
        async () => {
          await expectScreen(page, missing.screen);
          // An error React reports at the end of its work comes a moment after the screen.
          await page.waitForTimeout(1500);
          await app.check();
        },
      );
    });
  }
});
