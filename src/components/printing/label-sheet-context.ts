"use client";

import { createContext } from "react";

/**
 * Set by a label popup (the part and tool label sheet, the place label sheet)
 * around the label block it holds. `close` closes the popup and raises the
 * toast with the sentence it is given. The item page's Label card and the
 * desktop item panel are not popups: there it is null, and nothing closes.
 */
export type LabelSheetApi = { close: (toastText: string) => void };

export const LabelSheetContext = createContext<LabelSheetApi | null>(null);
