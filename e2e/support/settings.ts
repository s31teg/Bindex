import { expect, type Page } from "@playwright/test";

/**
 * The two label settings of Settings, Labels, set the way the owner sets them:
 * through the page. Both are instance-wide and survive from one spec to the
 * next, so a spec that changes one puts it back. Sign in first.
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
