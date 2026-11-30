import type { Page } from "@playwright/test";

/**
 * The button-height checker of e2e/91-button-rows*.spec.ts. It reads heights
 * from layout (never from `data-size`) and reports three kinds of fault,
 * the rule being amendment 40 of design/design-spec.md:
 *
 *  1. A mixed row: two buttons (or a button and the stepper's frame) that sit
 *     side by side with heights more than 0.5 px apart.
 *  2. A wrong height in a bar, a sheet or a dialog: a button in an action bar
 *     or in a sheet's footer that is not 52 px, a full-width button in a
 *     sheet's content that is not 52 px, a button in a dialog that is not 44.
 *  3. A button of a height the place does not allow: 52 px outside a bar, a
 *     sheet, the label block and a stepper's row, unless it is one of the
 *     bar-less screens' way forward named below; any height but 44 or 52,
 *     except the 80 px "Take photo" on /add.
 *
 * The page carries the hooks: Button `data-size`, ActionBar `data-bar`,
 * ModalShell `data-modal="sheet|dialog"` and `data-modal-footer`,
 * QuantityStepper `data-stepper`, LabelControls `data-label-block`.
 */

/**
 * The way forward of a screen with no action bar (amendment 40): 52 px, by
 * pathname and accessible name. A new 52 px button outside a bar and a sheet
 * fails until it is named here and in the amendment.
 */
export const WAY_FORWARD: readonly { path: string; names: string }[] = [
  { path: "^/login$", names: "^Sign in$" },
  { path: "^/setup$", names: "^Create account$" },
  { path: "^/check$", names: "^Start check$" },
  { path: "^/check/[^/]+$", names: "^(Back to stock checks|Open .+)$" },
  { path: "^/inventory/run/done$", names: "^(Open .+|Open Inventory)$" },
  { path: "^/labels/print$", names: "^(Print label|Back to labels)$" },
  { path: "^/scan$", names: "^(Take a photo of the label|Find)$" },
  { path: "^/add$", names: "^Choose photos$" },
];

/** The one other height: the 80 px primary of Add item (design-spec section 8). */
const TAKE_PHOTO = { path: "^/add$", names: "^Take photo$", height: 80 };

/** The height of a control, from layout, and where it sits. Built in the page. */
type Measured = {
  kind: "button" | "stepper";
  name: string;
  height: number;
};

type Input = {
  allowed: readonly { path: string; names: string }[];
  takePhoto: { path: string; names: string; height: number };
  tolerance: number;
};

/**
 * Every fault on the page as it is now, as sentences. The page can have an
 * open sheet or dialog: its controls are one layer, the page behind another.
 */
export async function buttonProblems(
  page: Page,
  where: string,
): Promise<string[]> {
  const { problems: found, seen } = await page.evaluate(
    (input: Input) => {
      const problems: string[] = [];
      const path = location.pathname;

      const visible = (el: Element): DOMRect | null => {
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 1) return null;
        if (getComputedStyle(el).visibility === "hidden") return null;
        return rect;
      };
      const nameOf = (el: Element): string =>
        (
          el.getAttribute("aria-label") ??
          (el.textContent ?? "").replace(/\s+/g, " ")
        ).trim();
      const chain = (el: Element): Element[] => {
        const up: Element[] = [];
        for (let at: Element | null = el; at; at = at.parentElement)
          up.push(at);
        return up;
      };

      type Control = {
        el: Element;
        m: Measured;
        rect: DOMRect;
        layer: Element | null;
      };
      const controls: Control[] = [];
      for (const el of document.querySelectorAll(
        "[data-size], [data-stepper]",
      )) {
        const rect = visible(el);
        if (!rect) continue;
        const stepper = el.hasAttribute("data-stepper");
        controls.push({
          el,
          rect,
          m: {
            kind: stepper ? "stepper" : "button",
            name: stepper ? "the stepper" : nameOf(el),
            height: rect.height,
          },
          layer: el.closest("dialog") ?? el.closest("[data-bar]"),
        });
      }
      const label = (c: Control) =>
        `"${c.m.name}" (${Math.round(c.m.height * 10) / 10} px)`;

      // 1. Mixed rows.
      const near = (a: Control, b: Control): boolean => {
        if (a.layer !== b.layer) return false;
        const ca = chain(a.el);
        const cb = chain(b.el);
        const common = ca.find((node) => cb.includes(node));
        if (!common) return false;
        if (ca.indexOf(common) > 4 || cb.indexOf(common) > 4) return false;
        const shorter = Math.min(a.rect.height, b.rect.height);
        const overlap =
          Math.min(a.rect.bottom, b.rect.bottom) -
          Math.max(a.rect.top, b.rect.top);
        if (overlap < shorter / 2) return false;
        const gap = Math.max(
          a.rect.left - b.rect.right,
          b.rect.left - a.rect.right,
        );
        if (gap < -0.5) return false; // overlapping horizontally: not side by side
        return gap < 40 || a.el.parentElement === b.el.parentElement;
      };
      const rows = new Set<Control>();
      for (let i = 0; i < controls.length; i += 1) {
        for (let j = i + 1; j < controls.length; j += 1) {
          const a = controls[i] as Control;
          const b = controls[j] as Control;
          if (!near(a, b)) continue;
          rows.add(a);
          rows.add(b);
          if (Math.abs(a.m.height - b.m.height) > input.tolerance) {
            problems.push(`mixed row: ${label(a)} beside ${label(b)}`);
          }
        }
      }

      // 2. Heights the bar, the sheet and the dialog fix; 3. heights the place does not allow.
      const matches = (pattern: string, text: string) =>
        new RegExp(pattern).test(text);
      for (const c of controls) {
        if (c.m.kind !== "button") continue;
        const h = c.m.height;
        const is = (value: number) => Math.abs(h - value) <= input.tolerance;
        const bar = c.el.closest("[data-bar]");
        const sheet = c.el.closest('dialog[data-modal="sheet"]');
        const dialog = c.el.closest('dialog[data-modal="dialog"]');
        const block = c.el.closest("[data-label-block]");
        const footer = c.el.closest("[data-modal-footer]");

        if (bar && !is(52)) {
          problems.push(`an action bar button must be 52 px: ${label(c)}`);
        }
        if (sheet && footer && !is(52)) {
          problems.push(`a sheet's footer button must be 52 px: ${label(c)}`);
        }
        if (sheet && !footer && !block) {
          const inner = sheet.firstElementChild;
          if (inner) {
            const style = getComputedStyle(inner);
            const room =
              inner.clientWidth -
              Number.parseFloat(style.paddingLeft) -
              Number.parseFloat(style.paddingRight);
            if (c.rect.width >= room * 0.95 && !is(52)) {
              problems.push(
                `a full-width button in a sheet must be 52 px: ${label(c)}`,
              );
            }
          }
        }
        if (
          block &&
          c.rect.width >= block.getBoundingClientRect().width * 0.95
        ) {
          if (!is(52)) {
            problems.push(
              `the label block's full-width button must be 52 px: ${label(c)}`,
            );
          }
        }
        if (dialog && !is(44)) {
          problems.push(`a dialog button must be 44 px: ${label(c)}`);
        }

        if (is(44)) continue;
        if (
          matches(input.takePhoto.path, path) &&
          matches(input.takePhoto.names, c.m.name) &&
          is(input.takePhoto.height)
        ) {
          continue;
        }
        if (!is(52)) {
          problems.push(`a button must be 44 or 52 px: ${label(c)}`);
          continue;
        }
        if (bar || sheet || block) continue;
        const withStepper = controls.some(
          (other) =>
            other.m.kind === "stepper" &&
            other.layer === c.layer &&
            near(c, other),
        );
        if (withStepper) continue;
        const named = input.allowed.some(
          (entry) =>
            matches(entry.path, path) && matches(entry.names, c.m.name),
        );
        if (!named) {
          problems.push(
            `a 52 px button outside a bar, a sheet, the label block and the stepper's row, and not a way forward named in amendment 40: ${label(c)}`,
          );
        }
      }
      if (controls.length === 0) {
        problems.push("no button was found to look at");
      }
      // Buttons that are not the Button component (a link-style action, an icon button): only listed, for a person reading the log.
      const others: string[] = [];
      for (const el of document.querySelectorAll(
        "button:not([data-size]):not([data-stepper])",
      )) {
        if (el.closest("[role=group], [role=img]")) continue;
        const rect = visible(el);
        if (!rect) continue;
        others.push(
          `${nameOf(el)} (${Math.round(rect.width)} x ${Math.round(rect.height)} px, not Button)`,
        );
      }
      return {
        problems,
        seen: [...controls.map((c) => `${label(c)}`), ...others],
      };
    },
    { allowed: WAY_FORWARD, takePhoto: TAKE_PHOTO, tolerance: 0.5 },
  );

  const path = new URL(page.url()).pathname;
  const width = page.viewportSize()?.width ?? 0;
  // BUTTON_ROWS_LOG=1 prints what each state showed, for a person checking the guard looks where it should.
  if (process.env.BUTTON_ROWS_LOG) {
    console.log(`${path} at ${width} px, ${where}: ${seen.join(", ")}`);
  }
  return [...new Set(found)].map(
    (problem) => `${path} at ${width} px, ${where}: ${problem}`,
  );
}

/** Collects the faults of many states, so one run names every one of them. */
export class ButtonRows {
  readonly problems: string[] = [];
  /** How many states were looked at, so a test can tell it looked. */
  looked = 0;

  async look(page: Page, where: string): Promise<void> {
    this.looked += 1;
    // A page streams its content in: wait for the first button, then look.
    await page
      .locator("[data-size]:visible, [data-stepper]:visible")
      .first()
      .waitFor({ timeout: 10_000 })
      .catch(() => {});
    this.problems.push(...(await buttonProblems(page, where)));
  }
}
