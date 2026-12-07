import { createPlace, tag } from "./support/data";
import { expect, test } from "./support/test";

/**
 * Flow 64 on a phone: /places is the list it always was (design-spec
 * amendment 55 changes it from 1024 px only).
 */

test("the phone's /places is unchanged", async ({ app, page }) => {
  const id = tag();
  await app.signIn("/inventory");
  const room = await createPlace(app.api, {
    kind: "room",
    name: `Phone room ${id}`,
  });
  await createPlace(app.api, {
    kind: "shelf",
    name: `Phone shelf ${id}`,
    parentId: room.id,
  });
  for (const [width, height] of [
    [390, 844],
    [320, 568],
  ] as const) {
    await page.setViewportSize({ width, height });
    await app.visit("/places");
    await expect(page.locator("[data-place-columns]")).toBeHidden();
    const nav = page.getByRole("navigation", { name: "Places" });
    await expect(nav).toHaveCount(1);
    const card = nav.locator("> div.rounded-lg");
    await expect(card).toHaveCount(1);
    await expect(card.getByRole("link").first()).toBeVisible();
    const heights = await card
      .getByRole("link")
      .evaluateAll((links) =>
        links.map((a) => a.getBoundingClientRect().height),
      );
    for (const h of heights) expect(h).toBeGreaterThanOrEqual(72);
    await expect(nav.locator("h2")).toHaveCount(0);
    const add = page.getByRole("button", { name: "Add place" });
    const addBox = page.getByRole("button", { name: "Add organiser box" });
    await expect(add).toBeVisible();
    await expect(addBox).toBeVisible();
    const gap = await page.evaluate(() => {
      const buttons = [...document.querySelectorAll("main button")].filter(
        (b) =>
          /^Add (place|organiser box)/.test(b.textContent ?? "") &&
          b.getClientRects().length > 0,
      );
      const bottom = Math.max(
        ...buttons.map((b) => b.getBoundingClientRect().bottom),
      );
      const nav = [...document.querySelectorAll("nav[aria-label=Places]")].find(
        (n) => n.getClientRects().length > 0,
      );
      const c = nav?.firstElementChild?.getBoundingClientRect();
      return { gap: (c?.top ?? 0) - bottom, width: c?.width ?? 0 };
    });
    expect(Math.abs(gap.gap - 16)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(gap.width - (width - 32))).toBeLessThanOrEqual(1);
    await expect(page.locator('aside[aria-label="Place tree"]')).toBeHidden();
  }
});
