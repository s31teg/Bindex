/**
 * Closed vocabularies shared by the database schema, zod validators and the UI.
 * The schema turns each list into a CHECK constraint, so a value added here
 * needs a migration as well.
 */

export const LOCATION_KINDS = [
  "room",
  "cabinet",
  "drawer",
  "shelf",
  "box",
  "compartment",
  "other",
  "storage_box",
  "bag",
] as const;
export type LocationKind = (typeof LOCATION_KINDS)[number];

export const ITEM_KINDS = ["part", "tool"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

export const MOVEMENT_REASONS = [
  "initial",
  "receive",
  "consume",
  "adjust",
  "count",
  "move",
] as const;
export type MovementReason = (typeof MOVEMENT_REASONS)[number];

export const STOCK_CHECK_STATUSES = ["open", "committed", "abandoned"] as const;
export type StockCheckStatus = (typeof STOCK_CHECK_STATUSES)[number];

/** How a barcode came to be remembered for an item (design-spec amendment 45). */
export const BARCODE_SOURCES = ["scan", "photo", "typed", "api"] as const;
export type BarcodeSource = (typeof BARCODE_SOURCES)[number];

export const PHOTO_KINDS = ["packaging", "item", "location", "other"] as const;
export type PhotoKind = (typeof PHOTO_KINDS)[number];

export const INTAKE_STATUSES = ["draft", "done", "discarded"] as const;
export type IntakeStatus = (typeof INTAKE_STATUSES)[number];

export const EXTRACTION_STATUSES = [
  "idle",
  "running",
  "done",
  "error",
] as const;
export type ExtractionStatus = (typeof EXTRACTION_STATUSES)[number];

export const MEDIA_TRACKING_MODES = ["gap", "mark", "continuous"] as const;
export type MediaTracking = (typeof MEDIA_TRACKING_MODES)[number];

export const PRINT_JOB_STATUSES = [
  "pending",
  "sent",
  "failed",
  "browser",
  "cancelled",
] as const;
export type PrintJobStatus = (typeof PRINT_JOB_STATUSES)[number];

export const API_SCOPES = ["read", "write", "print", "admin"] as const;
export type ApiScope = (typeof API_SCOPES)[number];
