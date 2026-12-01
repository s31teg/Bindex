import type { ScanMode } from "./types";

const KEY = "bindex:scan-mode";

/** The values `?mode=` accepts, for a shortcut or a Home Screen link. */
const PARAM_MODES: Record<string, ScanMode> = {
  "look-up": "look",
  look: "look",
  "take-out": "take",
  take: "take",
  count: "count",
  "put-away": "put",
  put: "put",
};

/** The mode a `?mode=` value stands for, or null when it is missing or unknown. */
export function modeFromParam(
  value: string | string[] | null | undefined,
): ScanMode | null {
  const one = (Array.isArray(value) ? value[0] : value)?.toLowerCase();
  return one && Object.hasOwn(PARAM_MODES, one) ? PARAM_MODES[one] : null;
}

function isMode(value: unknown): value is ScanMode {
  return (
    value === "look" || value === "take" || value === "count" || value === "put"
  );
}

/** The mode used last on this device. Storage can be missing or refuse: then null. */
export function readStoredMode(
  storage: Pick<Storage, "getItem"> | null | undefined,
): ScanMode | null {
  try {
    const value = storage?.getItem(KEY);
    return isMode(value) ? value : null;
  } catch {
    return null;
  }
}

/** Remembers the mode; a private window or blocked storage is fine, nothing is lost but the memory. */
export function storeMode(
  storage: Pick<Storage, "setItem"> | null | undefined,
  mode: ScanMode,
): void {
  try {
    storage?.setItem(KEY, mode);
  } catch {
    // Not remembered; the screen works the same.
  }
}

/** The browser's localStorage, or null where reading the property itself throws. */
export function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Which mode a visit opens in: the address's own, else the last used, else Look up. */
export function openingMode(
  param: string | string[] | null | undefined,
  storage: Pick<Storage, "getItem"> | null | undefined,
): ScanMode {
  return modeFromParam(param) ?? readStoredMode(storage) ?? "look";
}
