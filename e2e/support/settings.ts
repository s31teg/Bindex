import { expect, type Page } from "@playwright/test";

/**
 * The two label settings of Settings, Labels, and the default minimum of
 * Settings, Reorder settings, set the way the owner sets them: through the
 * page. All three are instance-wide and survive from one spec to the next, so a
 * spec that changes one puts it back. Sign in first.
 */

async function openLabelSettings(page: Page): Promise<void> {
  await page.goto("/settings/labels");
  await page.waitForFunction(() =>
    Object.keys(document).some((key) => key.startsWith("__reactContainer")),
  );
  await expect(
    page.getByRole("heading", { name: "Label settings" }),
  ).toBeVisible();
}

/** "After printing": what a label popup does once a label is sent. */
export async function setAfterPrint(
  page: Page,
  mode: "close" | "stay",
): Promise<void> {
  await openLabelSettings(page);
  const choice = page.getByRole("button", {
    name: mode === "close" ? "Close the popup" : "Keep it open",
  });
  if ((await choice.getAttribute("aria-pressed")) === "true") return;
  await choice.click();
  await expect(
    page.getByRole("status").filter({ hasText: /^Saved\./ }),
  ).toBeVisible();
  await expect(choice).toHaveAttribute("aria-pressed", "true");
}

/** "Print 50 × 40 mm labels too". */
export async function setLargeLabels(page: Page, on: boolean): Promise<void> {
  await openLabelSettings(page);
  const toggle = page.getByRole("switch", {
    name: "Print 50 × 40 mm labels too",
  });
  if ((await toggle.getAttribute("aria-checked")) === String(on)) return;
  await toggle.click();
  await expect(
    page.getByRole("status").filter({ hasText: /^Saved\./ }),
  ).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-checked", String(on));
}

/**
 * The default minimum of Settings, Reorder settings: a whole number, or null for
 * none. It is instance-wide, and a part with no minimum of its own is low at or
 * below it, so a spec that sets one clears it again in a `finally` and calls
 * `setDefaultMinimum(page, null)` first, as a run that stopped early may have
 * left one. When the page already holds the value, Save is held and there is
 * nothing to do.
 */
export async function setDefaultMinimum(
  page: Page,
  value: number | null,
): Promise<void> {
  await page.goto("/settings/reorder");
  await page.waitForFunction(() =>
    Object.keys(document).some((key) => key.startsWith("__reactContainer")),
  );
  await expect(
    page.getByRole("heading", { name: "Reorder settings", level: 1 }),
  ).toBeVisible();
  await page
    .getByLabel("Parts are low at or below")
    .fill(value === null ? "" : String(value));
  const save = page.getByRole("button", { name: "Save", exact: true });
  if ((await save.getAttribute("aria-disabled")) === "true") return;
  await save.click();
  await expect(
    page.getByRole("status").filter({ hasText: /^Saved\./ }),
  ).toBeVisible();
}
