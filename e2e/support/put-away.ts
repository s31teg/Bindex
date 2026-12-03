import type { Locator, Page } from "@playwright/test";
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
 * Shared by the Put away flows (97 and 98): the scan screen without a camera,
 * the typed code, and a small world of data with names of its own. Nothing here
 * prints: a printer is only made so that the sheet offers its Print button.
 */

/** Tells the page there is no camera, so the scan screen is the typed one (as e2e/10-scan.spec.ts does). */
export async function withoutCamera(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const devices = navigator.mediaDevices;
    if (!devices) return;
    devices.getUserMedia = () =>
      Promise.reject(
        new DOMException("Requested device not found", "NotFoundError"),
      );
  });
}

/** The scan screen in Put away, ready for a typed code. */
export async function openPutAway(app: App): Promise<void> {
  await app.visit("/scan?mode=put-away");
  await expect(
    app.page.getByRole("button", { name: "Put away", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
}

/** The typed code field of the scan screen without a camera. */
export const codeField = (page: Page): Locator =>
  page.getByLabel(/^(Or t|T)ype the code$/);

/** Types a code in the field and presses Find, the way a person on a phone does. */
export async function typeCode(page: Page, text: string): Promise<void> {
  const field = codeField(page);
  await field.fill(text);
  await page.getByRole("button", { name: "Find", exact: true }).click();
}

/** Types a code and ends it with Enter, the way a hand-held reader in the field does. */
export async function typeCodeEnter(page: Page, text: string): Promise<void> {
  const field = codeField(page);
  await field.fill(text);
  await field.press("Enter");
}

/** M31, the Put away sheet. */
export const putSheet = (page: Page): Locator =>
  page.getByRole("dialog", { name: "Put away" });

/** M32 or M33. */
export const whichItemSheet = (page: Page): Locator =>
  page.getByRole("dialog", { name: "Which item is this?" });
export const whichOneSheet = (page: Page): Locator =>
  page.getByRole("dialog", { name: "Which one came in?" });

/** The sheet's one status line. */
export const putStatus = (sheet: Locator): Locator =>
  sheet.locator('[data-put="status"]');

/** okFill, the green of the note (the same in both themes). */
export const OK_FILL = "rgb(61, 190, 110)";
/** onOkFill, the colour of the words and the icon on it. */
export const ON_OK_FILL = "rgb(14, 15, 18)";

/**
 * A scanner sheet's success line, drawn as the green note (amendment 52): one live region with the green fill, the
 * Check icon and the words, and the Undo inside it when the change can be taken back. `undo` is its height (52 px in
 * a sheet's footer, 44 px on a line of the content), or false for a note without one.
 */
export async function expectGreenNote(
  region: Locator,
  text: string | RegExp,
  options: { undo: number | false },
): Promise<void> {
  await expect(region).toContainText(text);
  await expect(region).toHaveAttribute("role", "status");
  await expect(region).toHaveAttribute("aria-atomic", "true");
  await expect(region).toHaveCSS("background-color", OK_FILL);
  await expect(region).toHaveCSS("color", ON_OK_FILL);
  await expect(
    region.locator("svg.lucide-check"),
    "the Check icon says it as well as the colour",
  ).toHaveCount(1);
  const buttons = region.getByRole("button", { name: "Undo" });
  if (options.undo === false) {
    await expect(region.getByRole("button")).toHaveCount(0);
    return;
  }
  await expect(buttons).toHaveCount(1);
  // One measurement of both boxes in the same frame: a sheet that is still sliding in moves them together.
  const facts = await region.evaluate((el) => {
    const note = el.getBoundingClientRect();
    const undo = el.querySelector("button")?.getBoundingClientRect();
    return {
      noteTop: note.top,
      noteBottom: note.bottom,
      undoTop: undo?.top ?? 0,
      undoBottom: undo?.bottom ?? 0,
    };
  });
  expect(facts.undoBottom - facts.undoTop, "the Undo's height").toBeCloseTo(
    options.undo,
    0,
  );
  expect(facts.undoTop, "the Undo is inside the note").toBeGreaterThanOrEqual(
    facts.noteTop,
  );
  expect(facts.undoBottom).toBeLessThanOrEqual(facts.noteBottom + 0.5);
  await expect(buttons).toHaveCSS("border-top-color", ON_OK_FILL);
}

/** A sentence that is a refusal, or plain: ink, no green and no Check icon. */
export async function expectNotGreen(region: Locator): Promise<void> {
  await expect(region).not.toHaveCSS("background-color", OK_FILL);
  await expect(region.locator("svg.lucide-check")).toHaveCount(0);
}

export type PutWorld = {
  id: string;
  room: { id: string; code: string | null; name: string };
  /** 2 rows by 4 columns: A1 to B4. */
  box: BoxMade;
  /** A part bagged in 20 with a pack of 20, 132 in B2 of the box. */
  insert: ItemMade;
  /** The name the sheet shows for the insert. */
  insertName: string;
};

/** A box, and a heat-set insert bagged in 20 (pack 20) with 132 in B2. No label was ever printed for it. */
export async function makeWorld(app: App): Promise<PutWorld> {
  const id = tag();
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const box = await createBox(app.api, {
    name: `Box ${id}`,
    rows: 2,
    cols: 4,
    parentId: room.id,
  });
  const insert = await createItem(app.api, {
    name: `Heat-set insert ${id}`,
    spec: "M3 x 5 x 4",
    tags: [id],
    labelQty: 20,
    supplier: {
      url: `https://bindex.example.com/p/${id}`,
      supplier: "Example shop",
      productCode: `HS${id}`,
      packQty: 20,
    },
    placement: { locationId: cell(box, "B2").id, quantity: 132 },
  });
  return {
    id,
    room,
    box,
    insert,
    insertName: `Heat-set insert ${id} M3×5×4`,
  };
}

/** The printer, pointed at the fake and online. */
export async function printerOnline(app: App): Promise<void> {
  await fakePrinter.setMode("online");
  await ensurePrinter(app.api, Number(e2eEnv("E2E_PRINTER_PORT")));
}

/** Waits until a sheet's slide-in is over, so what is measured is where it stays. */
export async function settled(sheet: Locator): Promise<void> {
  await sheet.evaluate((el) =>
    Promise.all(el.getAnimations().map((animation) => animation.finished)),
  );
}

/** The copies the fake printer was asked for: the sum of every label's ^PQ. */
export async function copiesSent(): Promise<number> {
  const { labels } = await fakePrinter.snapshot();
  let total = 0;
  for (const label of labels) {
    total += Number(/\^PQ(\d+)/.exec(label)?.[1] ?? 1);
  }
  return total;
}

/** The newest print jobs, newest first. */
export async function newestJobs(
  app: App,
  limit = 5,
): Promise<
  { id: number; status: string; copies: number; itemId: string | null }[]
> {
  const { items } = await app.api.get<{
    items: {
      id: number;
      status: string;
      copies: number;
      itemId: string | null;
    }[];
  }>(`/api/v1/print-jobs?limit=${limit}`);
  return items;
}

/** The ledger of an item, newest first: delta, reason and place. */
export async function ledgerOf(
  app: App,
  item: { id: string },
  limit = 10,
): Promise<{ delta: number; reason: string; locationPath: string }[]> {
  const { items } = await app.api.get<{
    items: { delta: number; reason: string; locationPath: string }[];
  }>(`/api/v1/items/${item.id}/movements?limit=${limit}`);
  return items;
}

/** What the sheet's ending row and its scroll look like, measured in the page. */
export type FooterFacts = {
  /** The footer row's own box and the viewport's height. */
  footer: { top: number; bottom: number; height: number } | null;
  /** The footer's CSS position: the shell's stickyFooter makes it "sticky". */
  footerPosition: string | null;
  viewportHeight: number;
  dialogTop: number;
  dialogBottom: number;
  /** The dialog scrolls (its content is taller than the dialog). */
  scrolls: boolean;
  /** The bottom of the last thing above the footer, after the dialog is scrolled to its end. */
  lastContentBottomAtEnd: number | null;
  footerTopAtEnd: number | null;
  /** The ending row's buttons: name and box. */
  buttons: { name: string; top: number; bottom: number }[];
};

/**
 * Measures where the sheet's ending row is: right after the slide-in (as the
 * sheet opens) and again with the dialog scrolled to its very end, where the
 * last thing of the content must clear the footer that sticks over it.
 */
export async function footerFacts(sheet: Locator): Promise<FooterFacts> {
  await settled(sheet);
  return sheet.evaluate((dialog) => {
    const viewportHeight = window.innerHeight;
    const footerEl = dialog.querySelector<HTMLElement>("[data-modal-footer]");
    const box = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, height: r.height };
    };
    const buttons = footerEl
      ? [...footerEl.querySelectorAll<HTMLElement>("button, a")].map((el) => ({
          name: (el.getAttribute("aria-label") ?? el.textContent ?? "").trim(),
          top: el.getBoundingClientRect().top,
          bottom: el.getBoundingClientRect().bottom,
        }))
      : [];
    const atOpen = footerEl ? box(footerEl) : null;
    const footerPosition = footerEl
      ? getComputedStyle(footerEl).position
      : null;
    const dialogBox = dialog.getBoundingClientRect();
    const scrolls = dialog.scrollHeight > dialog.clientHeight + 1;
    // Scroll to the end, then look at what is last above the footer.
    const savedTop = dialog.scrollTop;
    dialog.scrollTop = dialog.scrollHeight;
    let lastBottom: number | null = null;
    let footerTop: number | null = null;
    if (footerEl) {
      footerTop = footerEl.getBoundingClientRect().top;
      const content = footerEl.parentElement;
      const before: Element[] = [];
      for (const child of content?.children ?? []) {
        if (child === footerEl) break;
        before.push(child);
      }
      // The last visible element in the content, however deep.
      for (const child of before) {
        for (const el of [child, ...child.querySelectorAll("*")]) {
          const r = el.getBoundingClientRect();
          // A visually hidden element (1 px, clipped) is not content.
          if (r.height > 2 && r.width > 2) {
            lastBottom = Math.max(
              lastBottom ?? Number.NEGATIVE_INFINITY,
              r.bottom,
            );
          }
        }
      }
    }
    dialog.scrollTop = savedTop;
    return {
      footer: atOpen,
      footerPosition,
      viewportHeight,
      dialogTop: dialogBox.top,
      dialogBottom: dialogBox.bottom,
      scrolls,
      lastContentBottomAtEnd: lastBottom,
      footerTopAtEnd: footerTop,
      buttons,
    };
  });
}

/** Any of the three Put away sheets, open or being closed (M31, M32, M33): a dialog the app still has. */
const putSheetsStillThere = (page: Page): Locator =>
  page.locator("dialog").filter({
    has: page.locator("h2", {
      hasText: /^(Put away|Which item is this\?|Which one came in\?)$/,
    }),
  });

/**
 * Presses Escape and waits until the app has closed the sheet: the dialog is
 * gone from the page. A dialog that Escape closes is hidden at once, but the
 * app hears of it a moment later (the `close` event is a task of its own), and
 * a code typed in that moment is held back by the sheet that still counts as
 * open. Waiting for the sheet to go is waiting for what the owner can also see:
 * the page is quiet again.
 */
export async function escapeSheet(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await expect(putSheetsStillThere(page)).toHaveCount(0);
}

/** An alert inside a sheet: an error or a refusal (the route announcer is also an alert, so filter by text). */
export const alertIn = (scope: Locator, text: string | RegExp): Locator =>
  scope.getByRole("alert").filter({ hasText: text });

/** Where the sheet's status line, its Undo and its ending row are, measured in the page (L11). */
export type StatusFacts = {
  viewportWidth: number;
  viewportHeight: number;
  /** The status line's own box (it has no height while it says nothing). */
  status: { top: number; bottom: number; height: number } | null;
  /** The sentence, and the Undo beside it when there is one. */
  words: string;
  wordsBox: { top: number; bottom: number; left: number; right: number } | null;
  undo: { top: number; bottom: number; left: number; right: number } | null;
  /** The lines the sentence takes. */
  lines: number;
  /** The first control of the ending row: Add, or Done after Add. */
  ending: { name: string; top: number; bottom: number } | null;
};

export async function statusFacts(sheet: Locator): Promise<StatusFacts> {
  await settled(sheet);
  return sheet.evaluate((dialog) => {
    const box = (el: Element | null | undefined) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
    };
    const status = dialog.querySelector<HTMLElement>('[data-put="status"]');
    // The sentence is a span in a plain line and a paragraph in the green note.
    const words = status?.querySelector("span, p") ?? null;
    const undo = status?.querySelector("button") ?? null;
    const ending = dialog.querySelector<HTMLElement>(
      '[data-put="add"], [data-put="done"]',
    );
    const statusBox = box(status);
    const lineHeight = words
      ? Number.parseFloat(getComputedStyle(words).lineHeight)
      : 0;
    return {
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      status: statusBox && {
        top: statusBox.top,
        bottom: statusBox.bottom,
        height: statusBox.bottom - statusBox.top,
      },
      words: (words?.textContent ?? "").trim(),
      wordsBox: box(words),
      undo: box(undo),
      lines:
        words && lineHeight > 0
          ? Math.round(words.getBoundingClientRect().height / lineHeight)
          : 0,
      ending: ending
        ? {
            name: (ending.textContent ?? "").trim(),
            top: ending.getBoundingClientRect().top,
            bottom: ending.getBoundingClientRect().bottom,
          }
        : null,
    };
  });
}

/**
 * The status line says something, and all of it is inside the screen, above the
 * ending row: the sentence, its Undo when there is one, and the row itself.
 */
export async function expectStatusInView(
  sheet: Locator,
  state: string,
  options: { undo?: boolean } = {},
): Promise<StatusFacts> {
  const facts = await statusFacts(sheet);
  expect(facts.words, `${state}: the status line says something`).not.toBe("");
  const status = facts.status as NonNullable<StatusFacts["status"]>;
  const words = facts.wordsBox as NonNullable<StatusFacts["wordsBox"]>;
  const ending = facts.ending as NonNullable<StatusFacts["ending"]>;
  expect(ending, `${state}: the ending row has Add or Done`).not.toBeNull();
  expect(
    status.top,
    `${state}: the status line starts inside the screen`,
  ).toBeGreaterThanOrEqual(0);
  expect(
    words.left,
    `${state}: the sentence starts inside the screen`,
  ).toBeGreaterThanOrEqual(0);
  expect(
    words.right,
    `${state}: the sentence ends inside the screen`,
  ).toBeLessThanOrEqual(facts.viewportWidth + 0.5);
  expect(
    words.bottom,
    `${state}: the sentence is whole above the ending row`,
  ).toBeLessThanOrEqual(ending.top + 0.5);
  expect(
    status.bottom,
    `${state}: the status line ends above the ending row`,
  ).toBeLessThanOrEqual(ending.top + 0.5);
  expect(
    ending.bottom,
    `${state}: the ending row is whole inside the screen`,
  ).toBeLessThanOrEqual(facts.viewportHeight + 0.5);
  if (options.undo) {
    const undo = facts.undo;
    expect(undo, `${state}: the status line has its Undo`).not.toBeNull();
    if (undo) {
      expect(
        undo.bottom - undo.top,
        `${state}: Undo is 52 px, like every button in a sheet's footer`,
      ).toBeCloseTo(52, 0);
      expect(
        undo.top,
        `${state}: Undo starts inside the screen`,
      ).toBeGreaterThanOrEqual(0);
      expect(
        undo.right,
        `${state}: Undo ends inside the screen`,
      ).toBeLessThanOrEqual(facts.viewportWidth + 0.5);
      expect(
        undo.bottom,
        `${state}: Undo is above the ending row`,
      ).toBeLessThanOrEqual(ending.top + 0.5);
    }
  }
  return facts;
}

/** A reader's scan: each character as its own key (a Shift before a capital), then Enter. */
export async function readerScan(page: Page, text: string): Promise<void> {
  for (const character of text) {
    if (/[A-Z]/.test(character))
      await page.keyboard.press(`Shift+${character}`);
    else await page.keyboard.press(character);
  }
  await page.keyboard.press("Enter");
}

/** Nothing is focused: where a reader's keys land when the page has no field in use. */
export async function blurEverything(page: Page): Promise<void> {
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  expect(
    await page.evaluate(() => document.activeElement === document.body),
  ).toBe(true);
}
