import { expect, type Locator, type Page } from "@playwright/test";

const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A regular expression that matches an accessible name starting with `text`. */
export const startsWith = (text: string) =>
  new RegExp(`^${escapeRegExp(text)}`);

/**
 * Chooses a place in a PlacePicker: opens it from its button (named like
 * "Place: no place chosen"), searches, and taps the match. With `cell`, taps
 * that compartment of the box that was chosen.
 */
export async function choosePlace(
  scope: Locator | Page,
  options: {
    /** The picker's label: "Place", "Where", "Inside", "Move to". */
    label: string;
    /** What to search for: a name (every word must be in the path). */
    search: string;
    /** The start of the result's accessible name, for example "Room Garage". */
    result: string;
    /** A compartment of the chosen box, for example "B2". */
    cell?: string;
  },
): Promise<void> {
  await scope
    .getByRole("button", { name: startsWith(`${options.label}:`) })
    .click();
  await scope
    .getByRole("searchbox", { name: "Search places" })
    .fill(options.search);
  await scope
    .getByRole("list", { name: "Matching places" })
    .getByRole("button", { name: startsWith(options.result) })
    .click();
  if (options.cell) {
    await scope
      .getByRole("group", { name: /compartments$/ })
      .getByRole("button", { name: startsWith(`${options.cell},`) })
      .click();
  }
}

/** A toast (success or information). */
export const toast = (page: Page, text: string | RegExp) =>
  page.getByRole("status").filter({ hasText: text });

/** An error toast or inline alert; the route announcer is also an alert, so filter by text. */
export const alert = (page: Page, text: string | RegExp) =>
  page.getByRole("alert").filter({ hasText: text });

/** The compartment map's cells (the group named "<box> compartments"). */
export const mapCells = (page: Page) =>
  page.getByRole("group", { name: /compartments$/ }).getByRole("button");

/** The rows of the sheet "Add to <place>" (design-spec amendment 50). */
export type AddHereRow =
  | "Part"
  | "Tool"
  | "Run of sizes"
  | "Place inside"
  | "Organiser box"
  | "Grid"
  | "Bags"
  | RegExp; // RegExp for "Something in …"

const LINK_ROWS = new Set(["Part", "Tool", "Run of sizes"]);

/**
 * Presses "Add here" (the bar on a phone, the header's button from 1024 px) and
 * returns the sheet. With `row`, presses that row too: a link row navigates; a
 * row with a sheet of its own waits until the Add sheet has gone.
 */
export async function addHere(page: Page, row?: AddHereRow): Promise<Locator> {
  await page.getByRole("button", { name: "Add here", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: /^Add to / });
  await expect(sheet).toBeVisible();
  if (row === undefined) return sheet;
  const role =
    typeof row === "string" && LINK_ROWS.has(row) ? "link" : "button";
  await sheet
    .getByRole(role, { name: row, exact: typeof row === "string" })
    .click();
  if (role === "button") await expect(sheet).toBeHidden();
  return sheet;
}
