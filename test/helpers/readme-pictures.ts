/**
 * The pictures the README shows, by file name in docs/screenshots. The one
 * list: e2e/80-readme-pictures.spec.ts writes exactly these, and
 * test/repo-docs.test.ts checks that the README uses exactly these. No
 * Playwright import here, so a unit test can read it.
 */
export const README_PICTURES = [
  "hero.png",
  "inventory-phone.png",
  "item-phone.png",
  "item-label-phone.png",
  "box-phone.png",
  "scan-phone.png",
  "add-phone.png",
  "check-phone.png",
  "cabinet-phone.png",
  "item-phone-dark.png",
  "category-phone.png",
  "run-sizes-phone.png",
  "run-places-phone.png",
  "loose-contents-phone.png",
  "storage-box-phone.png",
  "put-away-phone.png",
  "inventory-desktop.png",
  "place-desktop.png",
  "printer-desktop.png",
  "api-desktop.png",
  "labels.png",
  "insert-preview.png",
  "insert-preview-dark.png",
  "gridfinity-preview.png",
  "gridfinity-preview-dark.png",
] as const;

export type ReadmePicture = (typeof README_PICTURES)[number];

/** The pictures of the insert generator's preview: light, and dark for a reader in the dark scheme. */
export const INSERT_PICTURES = [
  "insert-preview.png",
  "insert-preview-dark.png",
] as const satisfies readonly ReadmePicture[];

/** The pictures of the Gridfinity bin generator's preview: light, and dark for a reader in the dark scheme. */
export const GRIDFINITY_PICTURES = [
  "gridfinity-preview.png",
  "gridfinity-preview-dark.png",
] as const satisfies readonly ReadmePicture[];
