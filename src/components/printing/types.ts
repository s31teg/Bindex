import type { PrinterStateView } from "./printer-state";

/** A printer row as the settings screen needs it: plain data, safe to pass to a Client Component. */
export type PrinterView = {
  id: string;
  name: string;
  host: string;
  port: number;
  dpmm: 8 | 12;
  labelWidthMm: number;
  labelHeightMm: number;
  mediaTracking: "gap" | "mark" | "continuous";
  darkness: number | null;
  speed: number | null;
  offsetX: number;
  offsetY: number;
  qrYNudge: number;
  qrMagnification: number;
  glyphWidthRatio: number;
  asciiFold: boolean;
  useStoredFormats: boolean;
  isDefault: boolean;
  /** What the printer said about itself the last time it was asked (~HI). */
  info: {
    model: string;
    dpmm: number;
    checkedAt: string;
  } | null;
  /** The last status stored in the database, in words. */
  state: PrinterStateView;
};

export type FormatState = "installed" | "outdated" | "missing";

/** One stored format this printer should hold, and what Bindex last recorded about it. */
export type FormatRow = {
  name: string;
  kind: "part" | "place" | "tool";
  tier: "A" | "B" | "C";
  state: FormatState;
  /** ISO time of the last directory check that saw it; null when never verified. */
  verifiedAt: string | null;
};

export type PrinterChoice = { id: string; name: string; isDefault: boolean };

/** A live status result, for the Status section and the /labels strip. */
export type StatusResult = {
  state: PrinterStateView;
  /** The label length the printer measured, in millimetres. */
  labelLengthMm: number | null;
};
