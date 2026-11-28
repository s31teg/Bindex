import type { Locator, Page } from "@playwright/test";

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
