import type { Locator, Page } from "@playwright/test";
import { settled } from "./put-away";
import { expect } from "./test";

/**
 * Where keyboard focus is in a sheet with a sticky footer, measured in the
 * page (the shell's room under a scrolled-to control follows the footer's real
 * height). Used by flows 96 and 97.
 */

export type FocusFacts = {
  /** The focused element's name (its aria-label, or its text) and its box. */
  name: string;
  top: number;
  bottom: number;
  /** The footer's top edge, or null when the sheet has none. */
  footerTop: number | null;
  inFooter: boolean;
  inDialog: boolean;
  /** The dialog itself has focus (the focus ring has gone round). */
  isDialog: boolean;
  scrollTop: number;
};

export async function focusFacts(sheet: Locator): Promise<FocusFacts> {
  return sheet.evaluate((dialog) => {
    const active = document.activeElement as HTMLElement | null;
    const footer = dialog.querySelector<HTMLElement>("[data-modal-footer]");
    const box = active?.getBoundingClientRect();
    return {
      name: active
        ? (active.getAttribute("aria-label") ?? active.textContent ?? "")
            .trim()
            .slice(0, 60)
        : "",
      top: box?.top ?? 0,
      bottom: box?.bottom ?? 0,
      footerTop: footer ? footer.getBoundingClientRect().top : null,
      inFooter: Boolean(active && footer?.contains(active)),
      inDialog: Boolean(active && dialog.contains(active)),
      isDialog: active === dialog,
      scrollTop: dialog.scrollTop,
    };
  });
}

/** The focused control is whole above the footer's top edge (a pixel of rounding allowed). */
export function expectAboveFooter(facts: FocusFacts, state: string): void {
  expect(facts.footerTop, `${state}: the sheet has a footer`).not.toBeNull();
  expect(
    facts.bottom,
    `${state}: "${facts.name}" ends at or above the footer's top edge (${facts.footerTop})`,
  ).toBeLessThanOrEqual((facts.footerTop ?? 0) + 0.5);
}

/**
 * Presses Tab from the control that has focus, until focus reaches the
 * footer (or leaves the sheet), and after every press checks that the focused
 * control of the content is whole above the footer. Returns the names it
 * visited and whether the sheet scrolled on the way, so a test can say it
 * really went through what it means to.
 */
export async function tabThroughContent(
  page: Page,
  sheet: Locator,
  state: string,
  options: { max?: number } = {},
): Promise<{ names: string[]; scrolled: boolean }> {
  await settled(sheet);
  const names: string[] = [];
  const first = await focusFacts(sheet);
  expectAboveFooter(first, `${state}, the start`);
  names.push(first.name);
  let scrolled = false;
  let lastScroll = first.scrollTop;
  for (let i = 0; i < (options.max ?? 80); i++) {
    await page.keyboard.press("Tab");
    const facts = await focusFacts(sheet);
    if (!facts.inDialog || facts.inFooter || facts.isDialog) break;
    expectAboveFooter(facts, `${state}, Tab ${i + 1}`);
    if (facts.scrollTop !== lastScroll) scrolled = true;
    lastScroll = facts.scrollTop;
    names.push(facts.name);
  }
  return { names, scrolled };
}

/**
 * T2: the footer paints the sheet's surface colour into the gutter on each
 * side of it, for its own height and not above it, with flat shadows (no blur).
 * The colour read from each shadow is the dialog's own background, so a literal
 * that drifted from the theme's token would not match in one of the schemes.
 * Every point of both gutters beside the footer is covered by one of them, but
 * the square in the bottom corner of a rounded dialog (`corner` px), which is
 * left alone so the dialog's anti-aliased border arc is not painted over.
 */
export async function expectGutterShadow(
  sheet: Locator,
  state: string,
  options: { corner?: number } = {},
): Promise<void> {
  const corner = options.corner ?? 0;
  const facts = await sheet.evaluate((dialog, cornerPx) => {
    const footer = dialog.querySelector<HTMLElement>("[data-modal-footer]");
    if (!footer) return null;
    const f = footer.getBoundingClientRect();
    const d = dialog.getBoundingClientRect();
    const edgeLeft = d.left + dialog.clientLeft;
    const edgeRight = edgeLeft + dialog.clientWidth;
    const width = f.width;
    const height = Math.min(f.height, d.bottom - f.top);
    const gutterLeft = f.left - edgeLeft;
    const gutterRight = edgeRight - f.right;
    const shadow = getComputedStyle(footer).boxShadow;
    const surface = getComputedStyle(dialog).backgroundColor;
    const parts = shadow.match(
      /rgba?\([^)]*\) -?[\d.]+px -?[\d.]+px [\d.]+px -?[\d.]+px/g,
    );
    const rects = (parts ?? []).map((part) => {
      const m =
        /^(rgba?\([^)]*\)) (-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px (-?[\d.]+)px$/.exec(
          part,
        );
      const [, colour, ox, oy, blur, spread] = m ?? [];
      const x = Number(ox);
      const y = Number(oy);
      const s = Number(spread);
      return {
        colour,
        blur: Number(blur),
        x0: x - s,
        x1: width + x + s,
        y0: y - s,
        y1: height + y + s,
      };
    });
    let uncovered = 0;
    let first = "";
    const covered = (px: number, py: number) =>
      rects.some((r) => px >= r.x0 && px <= r.x1 && py >= r.y0 && py <= r.y1);
    for (let py = 0.5; py < height; py += 1) {
      for (const [from, to, outerLeft] of [
        [-gutterLeft + 0.5, -0.5, true],
        [width + 0.5, width + gutterRight - 0.5, false],
      ] as const) {
        for (let px = from; px <= to; px += 1) {
          const outer = outerLeft ? px + gutterLeft : width + gutterRight - px;
          if (outer < cornerPx && py > height - cornerPx) continue;
          if (!covered(px, py)) {
            uncovered += 1;
            if (!first) first = `x ${px}, y ${py}`;
          }
        }
      }
    }
    return {
      surface,
      shadow,
      rects,
      uncovered,
      first,
      gutterLeft,
      gutterRight,
    };
  }, corner);
  expect(facts, `${state}: the sheet has a footer`).not.toBeNull();
  const f = facts as NonNullable<typeof facts>;
  expect(
    f.rects.length,
    `${state}: the footer has shadows (${f.shadow})`,
  ).toBeGreaterThan(0);
  expect(f.gutterLeft, `${state}: a gutter on the left`).toBeGreaterThan(8);
  expect(f.gutterRight, `${state}: a gutter on the right`).toBeGreaterThan(8);
  for (const rect of f.rects) {
    expect(rect.colour, `${state}: every shadow is the sheet's surface`).toBe(
      f.surface,
    );
    expect(rect.blur, `${state}: no shadow is blurred`).toBe(0);
    expect(
      rect.y0,
      `${state}: no shadow rises above the footer`,
    ).toBeGreaterThanOrEqual(0);
  }
  expect(
    f.uncovered,
    `${state}: every point of both gutters beside the footer is painted (first bare point: ${f.first}; shadows: ${f.shadow})`,
  ).toBe(0);
}
