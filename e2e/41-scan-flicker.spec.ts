import {
  arrangeScene,
  caption,
  currentScene,
  markerOf,
  quantityOf,
  shot,
} from "./support/scan-scene";
import { takeSheet } from "./support/take-out";
import { expect, test } from "./support/test";

/**
 * Flow 41: two labels in the square, one of them missed by the reader for
 * 1.2 s of every 2.5 s (scene "flicker"; the second label is drawn for 1.3 s
 * and then not, the first always). The decision used to come from the latest
 * reading alone, and then from the last half second, so the first label was
 * taken by itself while the second was only unreadable (glare). A code that
 * vanishes in the square now still counts there for 1.5 s and three readings,
 * so no sheet opens and nothing is taken, and what is drawn agrees with what is decided: never a
 * found marker beside another marker in the square. Phone size, Take out.
 */

test("a label that is missed for 1.2 s keeps its neighbour from being taken, and the markers agree with the decision (S2)", async ({
  app,
  page,
}) => {
  const scene = currentScene();
  // Samples every 15 ms what the overlay draws and keeps every moment it disagrees with the rule.
  await page.addInitScript(() => {
    const w = window as unknown as {
      __disagree: string[];
      __found: number;
    };
    w.__disagree = [];
    w.__found = 0;
    setInterval(() => {
      const roles = [...document.querySelectorAll("[data-marker-outline]")].map(
        (g) => g.getAttribute("data-marker-role"),
      );
      const found = roles.filter((role) => role === "found").length;
      const square = roles.filter((role) => role === "square").length;
      if (found > 0) w.__found += 1;
      if (found > 1 || (found === 1 && square > 0)) {
        w.__disagree.push(roles.join(","));
      }
    }, 15);
  });
  await app.signIn("/inventory");
  const [first, second] = await arrangeScene(app, scene);
  if (!first || !second) throw new Error("two items are needed");

  await app.visit("/scan?mode=take-out");
  await app.hydrated();
  await expect(markerOf(page, "SCANF1")).toBeVisible({ timeout: 30_000 });
  await expect(caption(page)).toContainText("2 labels in the square", {
    timeout: 10_000,
  });
  await shot(page, "flicker");

  // Four loops of the clip go by, dozens of readings: nothing is taken.
  await page.waitForTimeout(9000);
  await expect(takeSheet(page)).toHaveCount(0);
  expect(await quantityOf(app, first.item)).toBe(5);
  expect(await quantityOf(app, second.item)).toBe(5);
  const disagree = await page.evaluate(
    () => (window as unknown as { __disagree: string[] }).__disagree,
  );
  expect(
    disagree,
    "moments when a found marker was drawn beside another in the square",
  ).toEqual([]);
  await app.check();
});
