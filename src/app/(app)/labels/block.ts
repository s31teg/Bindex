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
import { getItem } from "@/server/services/items";
import { COPIES_COOKIE, readCopies } from "../settings/labels/copies";
import { labelBaseUrl } from "./base-url";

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
    const [preview, printer, item, store] = await Promise.all([
      previewFor(db, target),
      getDefaultPrinter(db),
      "itemId" in target ? getItem(db, target.itemId) : Promise.resolve(null),
      cookies(),
    ]);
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
        printerName: printer?.name ?? null,
        bag:
          item && item.kind === "part"
            ? { on: item.labelQty !== null, qty: item.labelQty ?? packSize }
            : null,
        defaultCopies: readCopies(store.get(COPIES_COOKIE)?.value),
      },
    };
  } catch (error) {
    if (error instanceof NotFoundError) return { status: "not-found" };
    if (isAppError(error)) return { status: "error", message: error.message };
    throw error;
  }
}
