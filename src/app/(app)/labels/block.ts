import "server-only";
import { cookies } from "next/headers";
import type { LabelBlockData } from "@/components/printing/label-block";
import {
  DEFAULT_PRINTER_GLYPH_WIDTH_RATIO,
  getTemplate,
  type TierLetter,
} from "@/lib/labels";
import type { Database } from "@/server/db/types";
import { isAppError, NotFoundError } from "@/server/errors";
import {
  type LabelTarget,
  labelDataFor,
  previewFor,
} from "@/server/printing/jobs";
import { getDefaultPrinter } from "@/server/printing/printers";
import { loadRollState, rollLine } from "@/server/printing/roll-state";
import { printersInOrder } from "@/server/printing/rolls";
import { getItem } from "@/server/services/items";
import { getSetting } from "@/server/services/settings";
import { COPIES_COOKIE, readCopies } from "../settings/labels/copies";
import { labelBaseUrl } from "./base-url";

/** `rollLine` lives with the roll rules in `@/server/printing/roll-state`; the page keeps its old name for it. */
export { rollLine };

/**
 * The glyph ratio the preview is drawn with: the one the label text was fitted
 * with in `previewFor`, the default printer's, or a new printer's default when
 * none is set up.
 */
export function previewGlyphRatio(
  printer: { glyphWidthRatio: string | number } | null,
): number {
  return printer
    ? Number(printer.glyphWidthRatio)
    : DEFAULT_PRINTER_GLYPH_WIDTH_RATIO;
}

/**
 * Loads the label block for an item or a place: the one place its data is
 * built. The page's server component (`LabelPanel`) renders from it and the
 * `loadLabelBlockAction` server action returns it as it is, so a sheet and a
 * page show the same label. Runs per request: it reads the copies cookie.
 */
export async function loadLabelBlock(
  db: Database,
  target: LabelTarget,
): Promise<LabelBlockData> {
  if (!(await labelBaseUrl(db))) return { status: "no-address" };

  try {
    // First alone: it gives the item or place its short code when it has none.
    // Run beside previewFor, which does the same, two inserts race and the
    // second fails on the unique index.
    const source = await labelDataFor(db, target);
    const [preview, printer, item, store, rolls, afterPrint] =
      await Promise.all([
        previewFor(db, target),
        getDefaultPrinter(db),
        "itemId" in target ? getItem(db, target.itemId) : Promise.resolve(null),
        cookies(),
        loadRollState(db),
        getSetting(db, "labelSheetAfterPrint"),
      ]);
    // Two sizes: the same label as a 50 x 40 mm label, and which roll is in.
    const largePreview = rolls.enabled
      ? await previewFor(db, target, { size: "50x40" })
      : null;
    const roll =
      rolls.enabled && printer
        ? rollLine(rolls, await printersInOrder(db))
        : null;
    if (preview.svg === "") {
      // The QR cannot be made: nothing can be printed.
      return { status: "unmakeable", warnings: [...preview.warnings] };
    }
    // A bag holds a pack, not the whole stock: start from the pack size, or from nothing.
    const packSize = item?.supplierLinks[0]?.packQty ?? null;
    return {
      status: "ready",
      controls: {
        target,
        code: source.code,
        template: getTemplate(preview.template),
        data: {
          tier: preview.tier as TierLetter,
          lines: preview.lines,
          truncated: preview.lines.map(() => false),
          qrPayload: source.qrPayload,
        },
        dpmm: preview.dpmm === 12 ? 12 : 8,
        glyphWidthRatio: previewGlyphRatio(printer),
        warnings: [...preview.warnings],
        // Only a bin's label has advice: every other block is what it always was.
        ...(preview.advice ? { advice: preview.advice } : {}),
        printerName: printer?.name ?? null,
        bag:
          item && item.kind === "part"
            ? { on: item.labelQty !== null, qty: item.labelQty ?? packSize }
            : null,
        defaultCopies: readCopies(store.get(COPIES_COOKIE)?.value),
        large:
          largePreview && largePreview.svg !== ""
            ? {
                data: {
                  tier: largePreview.tier as TierLetter,
                  lines: largePreview.lines,
                  truncated: largePreview.lines.map(() => false),
                  qrPayload: source.qrPayload,
                },
                warnings: [...largePreview.warnings],
              }
            : null,
        roll,
        afterPrint: afterPrint ?? "close",
      },
    };
  } catch (error) {
    if (error instanceof NotFoundError) return { status: "not-found" };
    if (isAppError(error)) return { status: "error", message: error.message };
    throw error;
  }
}
