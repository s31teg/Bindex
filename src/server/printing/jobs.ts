import "server-only";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  like,
  lt,
  or,
  sql,
} from "drizzle-orm";
import { z } from "zod";
import { isBagOrBox } from "@/lib/bags";
import {
  binLabelAdvice,
  binLabelFull,
  binLabelText,
  gridLabelText,
} from "@/lib/bin-grid";
import type { LocationKind, PrintJobStatus } from "@/lib/domain";
import { gridKind, isBinGrid } from "@/lib/grid";
import {
  buildLabelUrl,
  checkQrPayload,
  DEFAULT_PRINTER_GLYPH_WIDTH_RATIO,
  type FittedLabel,
  fitLabel,
  fitLargeLabel,
  fitWarnings,
  foldLabelLine,
  getTemplate,
  jobTemplate,
  LABEL_SIZES,
  LARGE_TEMPLATES,
  type LabelSize,
  type LabelTemplate,
  type LabelText,
  type LargeContent,
  largePart,
  largePlace,
  largeTool,
  layoutFor,
  PLACE_TEMPLATE,
  parseJobTemplate,
  partLabel,
  placeLabel,
  renderLabelSvg,
  sizeWords,
  type TemplateKind,
  tidy,
  toolLabel,
} from "@/lib/labels";
import { firstNoteLine } from "@/lib/place-options";
import {
  items,
  labelPrintJobs,
  locations,
  printerFormats,
  printers,
} from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import {
  ConflictError,
  isAppError,
  NotFoundError,
  RollMismatchError,
  UnavailableError,
  ValidationError,
  validationFromZod,
} from "@/server/errors";
import { allocateCode } from "@/server/services/codes";
import { getLocation } from "@/server/services/locations";
import {
  addressOf,
  expectedFormats,
  getDefaultPrinter,
  getPrinter,
  installFormats,
  type Printer,
  profileFor,
  readFormatDirectory,
  refreshStoredStatus,
  requireBaseUrl,
} from "./printers";
import { loadRollState, rollOf } from "./roll-state";
import {
  assertRollsFit,
  choosePrinter,
  choosePrinterForRetry,
  LargeLabelsOffError,
  printersInOrder,
  resolvePrinter,
} from "./rolls";
import { isPrinterUnreachable, send } from "./zebra-client";
import { buildInlineJob, buildRecallJob, formatName } from "./zpl";

/**
 * Print jobs: what a label says, how it is sent, and the history of it.
 *
 * Port 9100 gives no acknowledgement, so nothing here retries by itself: a
 * write that fails is recorded as "failed" and waits in the tray for a person
 * to retry it. A retry after a dropped connection could print twice, and only
 * the owner can see the paper.
 */

export type LabelTarget = { itemId: string } | { locationId: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** How long a printer's directory listing is trusted before it is read again. */
export const FORMAT_VERIFY_INTERVAL_MS = 10 * 60 * 1000;

/** The most labels one call prints, and the most copies of one (the table's own limit). */
export const MAX_TARGETS = 200;
export const MAX_JOB_COPIES = 100;

export type PrintJob = typeof labelPrintJobs.$inferSelect;

// --- What a label says ---------------------------------------------------------

export interface LabelSource {
  kind: TemplateKind;
  /** The size of the label: the 35 x 15 mm label, or the 50 x 40 mm label. */
  size: LabelSize;
  /** The base (8 dots/mm) template; the generators scale it to the printer. */
  template: LabelTemplate;
  text: LabelText;
  /**
   * Where to stick the label, for a bin's 35 x 15 mm label (shown under the
   * label); null for every other label.
   */
  advice: string | null;
  /** What a 50 x 40 mm label says (its hero is the name); null for a 35 x 15 mm label. */
  large: LargeContent | null;
  code: string;
  /** The URL in the QR code. */
  qrPayload: string;
  /** The item's or place's name, for lists and messages. */
  title: string;
  itemId: string | null;
  locationId: string | null;
}

const PLACE_KIND_TEXT: Record<LocationKind, string> = {
  room: "ROOM",
  cabinet: "CABINET",
  drawer: "DRAWER",
  shelf: "SHELF",
  box: "BOX",
  compartment: "COMPARTMENT",
  other: "",
  storage_box: "STORAGE BOX",
  bag: "BAG",
};

/** How much of a place's path is shown on its label, nearest parents first. */
const PATH_TAIL_CHARS = 20;

function pathTail(ancestors: readonly string[]): string {
  const kept: string[] = [];
  for (let index = ancestors.length - 1; index >= 0; index--) {
    const name = ancestors[index] ?? "";
    const candidate = [name, ...kept].join(" / ");
    if (kept.length > 0 && candidate.length > PATH_TAIL_CHARS) break;
    kept.unshift(name);
  }
  return kept.join(" / ");
}

/** How many characters the third line of a 35 x 15 mm place label holds (design/label-spec.json). */
const PLACE_META_CHARS =
  PLACE_TEMPLATE.fields.find((field) => field.id === "meta")?.sizes[0]
    ?.maxChars ?? 13;

type PlaceKindInput = {
  kind: LocationKind;
  gridRows: number | null;
  gridCols: number | null;
  rowSpan: number;
  colSpan: number;
  heightUnits: number | null;
};

/** What a place is, for the kind line of its label, built once for both label sizes. */
function placeKindText(
  location: PlaceKindInput,
  parent: Pick<PlaceKindInput, "kind" | "gridRows" | "gridCols"> | null,
  options: { compact: boolean },
): string {
  if (gridKind(location) === "bins") {
    // A drawer, shelf or other place with a Gridfinity grid: its size in units.
    return gridLabelText(
      location.gridRows as number,
      location.gridCols as number,
    );
  }
  if (location.gridRows !== null && location.gridCols !== null) {
    // Columns × rows, the way the map is read (A–F across, 1–4 down): 6×4.
    return `ORGANISER ${location.gridCols}×${location.gridRows}`;
  }
  if (location.kind === "box" && parent !== null && isBinGrid(parent)) {
    // A bin: its size and height. The 35 x 15 mm label's third line holds 13
    // characters, so "BIN " and then the height are left out when it is longer;
    // the 50 x 40 mm label has the room, and fits what it is given.
    return options.compact
      ? binLabelText(location, location.heightUnits, PLACE_META_CHARS)
      : binLabelFull(location, location.heightUnits);
  }
  return PLACE_KIND_TEXT[location.kind];
}

/**
 * Reads an item or a place and returns the template to print it on and the
 * text for it, with its short code and the QR address.
 *
 * - A part: spec, name, material and the bag quantity (only when label_qty is set).
 * - A tool: the tool template, the name wrapped over two lines, then its spec
 *   (else its brand, else its category).
 * - A place: its name, the tail of its path and what it is (a box with a grid
 *   reads "ORGANISER 6×4": columns × rows; a drawer with a Gridfinity grid
 *   "GRID 9×6"; a bin "BIN 1×5 6U": its size and, when it has one, its height).
 *
 * Throws NotFoundError for an unknown id, and a ValidationError telling the
 * owner to set the address in Settings when there is no public base URL.
 */
export async function labelDataFor(
  db: Database,
  target: LabelTarget,
  options: { size?: LabelSize } = {},
): Promise<LabelSource> {
  const size = options.size ?? "35x15";
  const id = "itemId" in target ? target.itemId : target.locationId;
  if (!UUID.test(id)) {
    throw new NotFoundError(
      "itemId" in target ? "Item not found" : "Place not found",
      {
        details: { id },
      },
    );
  }
  if ("itemId" in target) {
    const [item] = await db
      .select()
      .from(items)
      .where(eq(items.id, target.itemId));
    if (!item) {
      throw new NotFoundError("Item not found", {
        details: { itemId: target.itemId },
      });
    }
    const baseUrl = await requireBaseUrl(db);
    const code = await allocateCode(db, { itemId: item.id });
    const text =
      item.kind === "tool"
        ? toolLabel({
            name: item.name,
            // The spec tells two calipers or wrenches apart; without one the
            // brand, then the category, fills the line.
            meta: item.spec ?? item.brand ?? item.category,
          })
        : partLabel({
            spec: item.spec,
            name: item.name,
            material: item.material,
            labelQty: item.labelQty,
          });
    return {
      kind: text.kind,
      size,
      template:
        size === "50x40" ? LARGE_TEMPLATES[text.kind] : getTemplate(text.kind),
      text,
      advice: null,
      large:
        size === "50x40"
          ? item.kind === "tool"
            ? largeTool({
                name: item.name,
                spec: item.spec,
                brand: item.brand,
                category: item.category,
                code,
              })
            : largePart({
                spec: item.spec,
                name: item.name,
                material: item.material,
                labelQty: item.labelQty,
                code,
              })
          : null,
      code,
      qrPayload: buildLabelUrl(baseUrl, code),
      title: item.name,
      itemId: item.id,
      locationId: null,
    };
  }

  const location = await getLocation(db, target.locationId);
  if (!location) {
    throw new NotFoundError("Place not found", {
      details: { locationId: target.locationId },
    });
  }
  const baseUrl = await requireBaseUrl(db);
  const code =
    location.code ?? (await allocateCode(db, { locationId: location.id }));
  const [parent] = location.parentId
    ? await db
        .select({
          kind: locations.kind,
          gridRows: locations.gridRows,
          gridCols: locations.gridCols,
          rowSpan: locations.rowSpan,
          colSpan: locations.colSpan,
          heightUnits: locations.heightUnits,
        })
        .from(locations)
        .where(eq(locations.id, location.parentId))
    : [];
  const isBin =
    location.kind === "box" &&
    location.gridRows === null &&
    parent !== undefined &&
    isBinGrid(parent);
  // A storage box or a bag with a description prints it on the second line and
  // leaves the third empty; every other place, and one of these two without a
  // description, prints its path tail and its kind as ever. A description of
  // only characters the label cannot print (emoji, CJK) is no description:
  // its line would print blank and take the path and the kind with it.
  const written = isBagOrBox(location.kind)
    ? firstNoteLine(location.notes)
    : null;
  const description =
    written !== null && tidy(foldLabelLine(written)) !== "" ? written : null;
  const text = placeLabel({
    name: location.name,
    pathTail:
      description ?? pathTail(location.ancestors.map((node) => node.name)),
    kindText: description
      ? ""
      : placeKindText(location, parent ?? null, { compact: true }),
  });
  return {
    kind: "place",
    size,
    template: size === "50x40" ? LARGE_TEMPLATES.place : getTemplate("place"),
    text,
    advice: isBin && size === "35x15" ? binLabelAdvice(location) : null,
    large:
      size === "50x40"
        ? largePlace({
            name: location.name,
            notes: location.notes,
            ancestors: location.ancestors.map((node) => node.name),
            kindText: placeKindText(location, parent ?? null, {
              compact: false,
            }),
            code,
          })
        : null,
    code,
    qrPayload: buildLabelUrl(baseUrl, code),
    title: location.name,
    itemId: null,
    locationId: location.id,
  };
}

function fitFor(source: LabelSource, printer: Printer | null): FittedLabel {
  const options = printer
    ? {
        asciiFold: printer.asciiFold,
        glyphWidthRatio: Number(printer.glyphWidthRatio),
      }
    : // No printer yet: fit as a new printer would, so the preview is honest.
      { glyphWidthRatio: DEFAULT_PRINTER_GLYPH_WIDTH_RATIO };
  if (source.large) {
    return fitLargeLabel({
      template: source.template,
      content: source.large,
      qrPayload: source.qrPayload,
      options,
    });
  }
  return fitLabel({
    template: source.template,
    text: source.text,
    qrPayload: source.qrPayload,
    options,
  });
}

// --- Preview ---------------------------------------------------------------------

export interface LabelPreview {
  /** The label as SVG in printer dots (viewBox only; size it in CSS). Empty when the QR cannot be printed. */
  svg: string;
  /** Which template the label uses. */
  template: TemplateKind;
  /** The label's size. */
  size: LabelSize;
  tier: string;
  /** The fitted lines, as they will be printed. */
  lines: readonly string[];
  /** Where to stick a bin's 35 x 15 mm label; null for every other label. */
  advice: string | null;
  /** Things the owner should know: a shortened line, a smaller QR, a QR that cannot be made. */
  warnings: string[];
  widthMm: number;
  heightMm: number;
  dpmm: number;
}

/**
 * The label as the printer would print it, as an SVG, with the warnings that
 * apply. Uses `printerId` (or the default printer) for the resolution, the QR
 * module size and the text-fitting settings; with no printer, 8 dots/mm and
 * the defaults. The preview is a layout check, not a colour-accurate render.
 */
export async function previewFor(
  db: Database,
  target: LabelTarget,
  options: { printerId?: string; size?: LabelSize } = {},
): Promise<LabelPreview> {
  const source = await labelDataFor(db, target, { size: options.size });
  const printer = options.printerId
    ? await getPrinter(db, options.printerId)
    : await getDefaultPrinter(db);
  const profile = printer ? profileFor(printer) : null;
  const dpmm = printer?.dpmm ?? 8;
  const fitted = fitFor(source, printer);
  const layout = layoutFor(source.template, {
    dpmm,
    qrMagnification: profile?.qrMagnification,
  });

  const warnings = fitWarnings(fitted);
  const fit = checkQrPayload(fitted.qrPayload, layout);
  let svg = "";
  if (fit.ok) {
    if (fit.fit === "v3") {
      warnings.push(
        "The address in the QR code is long, so the code is printed smaller and may scan less well. Use a shorter address in Settings.",
      );
    }
    svg = renderLabelSvg(source.template, fitted, {
      dpmm,
      glyphWidthRatio: printer
        ? Number(printer.glyphWidthRatio)
        : DEFAULT_PRINTER_GLYPH_WIDTH_RATIO,
      qrMagnification: profile?.qrMagnification,
    });
  } else if (fit.fit === "too-long") {
    warnings.push(
      `The address in the QR code is ${fit.length} characters; at most ${fit.max} fit. Use a shorter address in Settings.`,
    );
  } else {
    warnings.push(
      `The QR code cannot carry these characters: ${fit.invalid.join(" ")}.`,
    );
  }
  return {
    svg,
    template: source.kind,
    size: source.size,
    tier: fitted.tier,
    lines: fitted.lines,
    advice: source.advice,
    warnings,
    widthMm: layout.width / dpmm,
    heightMm: layout.height / dpmm,
    dpmm,
  };
}

// --- Stored formats on the printer ---------------------------------------------------

interface FormatAvailability {
  available: Set<string> | null;
  unreachable: UnavailableError | null;
}

/**
 * Makes sure the printer holds the stored formats a batch needs. `available`
 * holds their names, or is null when it cannot be sure (the printer was
 * reached but would not list its files, or the install failed) so the batch is
 * printed inline instead.
 *
 * `unreachable` is set instead when the batch's FIRST connection, the read of
 * the printer's directory, failed to be made (nothing answered, the port
 * refused, the address led nowhere). Printing inline would connect again and
 * fail the same way after the same wait, so the batch must not be sent at all:
 * its labels fail with that error and wait in the tray.
 *
 * Only that first connection decides "unreachable". By the install and its
 * verifying read the printer has answered at least once, and a printer busy
 * writing its flash can refuse a new connection for a moment. A connection
 * failure of any kind there means only "formats not available": the batch is
 * printed whole and no offline status is stored.
 *
 * A format counts as there when printer_formats holds its current hash and the
 * printer's directory was read in the last ten minutes. Otherwise the
 * directory is read, and any format that is missing or out of date is
 * installed.
 */
async function ensureFormats(
  db: Database,
  printer: Printer,
  needed: ReadonlySet<string>,
): Promise<FormatAvailability> {
  if (needed.size === 0) return { available: new Set(), unreachable: null };
  const expected = new Map(
    (await expectedFormats(db, printer, { names: [...needed] })).map(
      (format) => [format.name, format.hash],
    ),
  );
  const rows = await db
    .select()
    .from(printerFormats)
    .where(eq(printerFormats.printerId, printer.id));
  const recorded = new Map(rows.map((row) => [row.formatName, row]));
  const now = Date.now();
  const isCurrent = (name: string) => {
    const row = recorded.get(name);
    return row !== undefined && row.layoutHash === expected.get(name);
  };
  const fresh = [...needed].every((name) => {
    const verified = recorded.get(name)?.verifiedAt;
    return (
      isCurrent(name) &&
      verified != null &&
      now - verified.getTime() < FORMAT_VERIFY_INTERVAL_MS
    );
  });
  if (fresh) return { available: new Set(needed), unreachable: null };

  // The first connection of the batch: its failure alone says "unreachable".
  let listing: Awaited<ReturnType<typeof readFormatDirectory>>;
  try {
    listing = await readFormatDirectory(addressOf(printer));
  } catch (error) {
    if (isPrinterUnreachable(error)) {
      return { available: null, unreachable: error };
    }
    if (error instanceof UnavailableError) {
      return { available: null, unreachable: null };
    }
    throw error;
  }
  if (!listing) return { available: null, unreachable: null };

  const present = new Set(
    listing.files.map((file) => file.name.replace(/\.ZPL$/i, "")),
  );
  const toInstall = [...needed].filter(
    (name) => !present.has(name) || !isCurrent(name),
  );
  if (toInstall.length > 0) {
    // The printer has answered, so whatever goes wrong with the install or its
    // verifying read, of whatever kind, is "not available": print whole.
    try {
      const result = await installFormats(db, printer.id, { only: toInstall });
      if (!result.verified) return { available: null, unreachable: null };
    } catch (error) {
      if (error instanceof UnavailableError) {
        return { available: null, unreachable: null };
      }
      throw error;
    }
  }
  const good = [...needed].filter((name) => !toInstall.includes(name));
  if (good.length > 0) {
    await db
      .update(printerFormats)
      .set({ verifiedAt: new Date() })
      .where(
        and(
          eq(printerFormats.printerId, printer.id),
          inArray(printerFormats.formatName, good),
        ),
      );
  }
  return { available: new Set(needed), unreachable: null };
}

// --- Printing ----------------------------------------------------------------------

const targetSchema = z.union([
  z.object({ itemId: z.uuid() }),
  z.object({ locationId: z.uuid() }),
]);

const sizeSchema = z.enum(LABEL_SIZES);

const printInputSchema = z.object({
  targets: z
    .array(
      z.intersection(
        targetSchema,
        z.object({
          copies: z.number().int().min(1).max(MAX_JOB_COPIES).default(1),
          size: sizeSchema.optional(),
        }),
      ),
    )
    .min(1, "Choose something to print")
    .max(MAX_TARGETS),
  printerId: z.uuid().optional(),
  size: sizeSchema.optional(),
  actor: z.string().trim().min(1).max(200),
});

export type PrintLabelsInput = {
  targets: Array<LabelTarget & { copies?: number; size?: LabelSize }>;
  printerId?: string;
  /**
   * The size of every label in the call: 35 x 15 mm unless said. A printer
   * holds one roll at a time, so one call carries one size.
   */
  size?: LabelSize;
  /** Who asked, stored as requested_by (for example "user:ada" or "token:abc123"). */
  actor: string;
};

export interface PrintResult {
  jobs: PrintJob[];
  /** stored: recalled formats; inline: whole labels; mixed: both in one write. */
  mode: "stored" | "inline" | "mixed" | "none";
  printerId: string;
  /** Labels that were sent but will not read as the owner expects, such as a name that prints blank. */
  warnings: string[];
  /**
   * Waiting labels a retry did not take because of their size: the printer's
   * roll is the other size, or 50 x 40 mm labels are turned off. They stay
   * waiting. Empty for a print, and for a retry with only labels that fit.
   */
  left: { size: LabelSize; count: number }[];
}

/** The size a batch item is printed at: its source's, else the one its recorded job template names. */
const sizeOfItem = (item: BatchItem): LabelSize =>
  item.source ? item.source.size : parseJobTemplate(item.template).size;

/** One label waiting to be built and sent. */
interface BatchItem {
  /** The existing row when this is a retry. */
  job: PrintJob | null;
  target: LabelTarget | null;
  copies: number;
  /** Set for a retry whose item or place is gone: the ZPL that was recorded. */
  fallbackZpl: string | null;
  source: LabelSource | null;
  requestedBy: string | null;
  template: string;
}

const messageOf = (error: unknown): string => {
  if (isAppError(error)) return error.message;
  console.error("[printing] unexpected error:", error);
  return "Unexpected error while printing";
};

/**
 * Builds the ZPL for each item, records a row for each, sends all of it in one
 * write and records how that went. Never retries.
 */
async function runBatch(
  db: Database,
  printer: Printer,
  batch: BatchItem[],
): Promise<PrintResult> {
  // The last guard, before anything is recorded or sent: every label here
  // must fit the roll this printer holds, whichever path brought it.
  await assertRollsFit(db, printer, new Set(batch.map(sizeOfItem)));
  const profile = profileFor(printer);

  // Which stored formats are in play, and are they there?
  const fitted = new Map<BatchItem, FittedLabel>();
  const needed = new Set<string>();
  for (const item of batch) {
    if (!item.source) continue;
    try {
      const label = fitFor(item.source, printer);
      fitted.set(item, label);
      const layout = layoutFor(item.source.template, {
        dpmm: printer.dpmm,
        qrMagnification: profile.qrMagnification,
      });
      if (checkQrPayload(label.qrPayload, layout).fit === "v2") {
        needed.add(formatName(item.source.template, label.tier));
      }
    } catch {
      // Reported per label below.
    }
  }
  const { available, unreachable } = printer.useStoredFormats
    ? await ensureFormats(db, printer, needed)
    : { available: null, unreachable: null };

  // Build each label's ZPL. A label that cannot be built fails alone.
  type Built = {
    item: BatchItem;
    zpl: string | null;
    error: string | null;
    stored: boolean;
  };
  const built: Built[] = batch.map((item) => {
    try {
      const label = fitted.get(item);
      if (!item.source || !label) {
        if (item.fallbackZpl) {
          return { item, zpl: item.fallbackZpl, error: null, stored: false };
        }
        // Build the error for a source that failed to fit.
        if (item.source) fitFor(item.source, printer);
        throw new ValidationError(
          "The item or place this label was for no longer exists, and its stored text cannot be resent; print it again from the item",
        );
      }
      const name = formatName(item.source.template, label.tier);
      const layout = layoutFor(item.source.template, {
        dpmm: printer.dpmm,
        qrMagnification: profile.qrMagnification,
      });
      const recall =
        available?.has(name) === true &&
        checkQrPayload(label.qrPayload, layout).fit === "v2";
      const zpl = recall
        ? buildRecallJob({
            template: item.source.template,
            tier: label.tier,
            data: label,
            printer: profile,
            copies: item.copies,
          })
        : buildInlineJob({
            template: item.source.template,
            tier: label.tier,
            data: label,
            printer: profile,
            copies: item.copies,
          });
      return { item, zpl, error: null, stored: recall };
    } catch (error) {
      return { item, zpl: null, error: messageOf(error), stored: false };
    }
  });

  // Record the rows before anything is sent, so a crash leaves a trace.
  const ids: number[] = [];
  for (const entry of built) {
    const status: PrintJobStatus = entry.zpl ? "pending" : "failed";
    if (entry.item.job) {
      const [row] = await db
        .update(labelPrintJobs)
        .set({
          printerId: printer.id,
          zpl: entry.zpl ?? entry.item.job.zpl,
          status,
          error: entry.error,
          sentAt: status === "pending" ? new Date() : null,
        })
        .where(eq(labelPrintJobs.id, entry.item.job.id))
        .returning({ id: labelPrintJobs.id });
      if (row) ids.push(row.id);
    } else {
      const [row] = await db
        .insert(labelPrintJobs)
        .values({
          printerId: printer.id,
          template: entry.item.template,
          itemId:
            entry.item.target && "itemId" in entry.item.target
              ? entry.item.target.itemId
              : null,
          locationId:
            entry.item.target && "locationId" in entry.item.target
              ? entry.item.target.locationId
              : null,
          copies: entry.item.copies,
          zpl: entry.zpl,
          status,
          error: entry.error,
          requestedBy: entry.item.requestedBy,
          sentAt: status === "pending" ? new Date() : null,
        })
        .returning({ id: labelPrintJobs.id });
      if (row) ids.push(row.id);
    }
  }

  // One write for the whole batch.
  const sendable = built.flatMap((entry, index) =>
    entry.zpl ? [{ id: ids[index], zpl: entry.zpl }] : [],
  );
  if (sendable.length > 0) {
    const sendIds = sendable.flatMap((entry) =>
      entry.id === undefined ? [] : [entry.id],
    );
    // The rows are "in flight" from now: refresh the stamp that keeps a retry
    // from treating them as stale while the printer is slow to read.
    await db
      .update(labelPrintJobs)
      .set({ sentAt: new Date() })
      .where(
        and(
          inArray(labelPrintJobs.id, sendIds),
          eq(labelPrintJobs.status, "pending"),
        ),
      );
    // Only the write itself is inside the try: a database error afterwards
    // must not mark labels that already printed as failed.
    // When the stored formats could not be checked because the connection
    // failed, that was this batch's attempt: do not connect a second time.
    let sendError: unknown = unreachable;
    if (unreachable === null) {
      try {
        await send(
          addressOf(printer),
          sendable.map((entry) => entry.zpl).join(""),
        );
      } catch (error) {
        sendError = error;
      }
    }
    if (sendError === null) {
      await db
        .update(labelPrintJobs)
        .set({
          status: "sent",
          error: null,
          sentAt: new Date(),
          attempts: sql`${labelPrintJobs.attempts} + 1`,
        })
        .where(inArray(labelPrintJobs.id, sendIds));
      try {
        await db
          .update(printers)
          .set({ lastSeenAt: new Date() })
          .where(eq(printers.id, printer.id));
      } catch (error) {
        console.error("[printing] could not record lastSeenAt:", error);
      }
    } else {
      await db
        .update(labelPrintJobs)
        .set({
          status: "failed",
          error: messageOf(sendError),
          sentAt: null,
          attempts: sql`${labelPrintJobs.attempts} + 1`,
        })
        .where(inArray(labelPrintJobs.id, sendIds));
    }
    await refreshStoredStatus(db, printer, sendError);
  }

  const jobs =
    ids.length === 0
      ? []
      : await db
          .select()
          .from(labelPrintJobs)
          .where(inArray(labelPrintJobs.id, ids))
          .orderBy(asc(labelPrintJobs.id));
  const warnings = batch.flatMap((item) => {
    const label = fitted.get(item);
    if (!label || !item.source) return [];
    return label.unprintable?.some(Boolean)
      ? fitWarnings(label)
          .filter((w) => w.includes("no printable"))
          .map(
            (w) => `${JSON.stringify(item.source?.title.slice(0, 80))}: ${w}`,
          )
      : [];
  });
  const stored = built.filter((entry) => entry.zpl && entry.stored).length;
  const inline = built.filter((entry) => entry.zpl && !entry.stored).length;
  return {
    jobs,
    mode:
      stored > 0 && inline > 0
        ? "mixed"
        : stored > 0
          ? "stored"
          : inline > 0
            ? "inline"
            : "none",
    printerId: printer.id,
    warnings,
    left: [],
  };
}

/**
 * Prints labels. One label_print_jobs row per target, holding the exact ZPL
 * that was sent. With the printer's use_stored_formats on, labels use its
 * stored formats (installed first when missing or out of date, and printed
 * inline instead if the printer will not say what it holds); otherwise whole
 * labels are sent inline. The batch goes out as one write: status "sent" after
 * a clean write, "failed" with the message otherwise. Nothing is retried.
 *
 * A label goes only to a printer whose roll is its size (see rolls.ts); the
 * call carries one size, and mixed sizes are refused. Throws before anything is
 * recorded when a target does not exist, there is no printer, no printer holds
 * the roll, or no public base URL is set.
 */
export async function printLabels(
  db: Database,
  input: PrintLabelsInput,
): Promise<PrintResult> {
  const parsed = printInputSchema.safeParse(input);
  if (!parsed.success) {
    throw validationFromZod(parsed.error, "Invalid print request");
  }
  const sizes = new Set<LabelSize>(
    parsed.data.targets.map(
      (entry) => entry.size ?? parsed.data.size ?? "35x15",
    ),
  );
  const [size] = sizes;
  if (sizes.size > 1 || size === undefined) {
    throw new ValidationError(
      `Print ${sizeWords("35x15")} and ${sizeWords("50x40")} labels separately: a printer holds one roll at a time.`,
    );
  }
  const printer = await choosePrinter(db, {
    size,
    printerId: parsed.data.printerId,
  });
  const batch: BatchItem[] = [];
  for (const entry of parsed.data.targets) {
    const target: LabelTarget =
      "itemId" in entry
        ? { itemId: entry.itemId }
        : { locationId: entry.locationId };
    const source = await labelDataFor(db, target, { size });
    batch.push({
      job: null,
      target,
      copies: entry.copies,
      fallbackZpl: null,
      source,
      requestedBy: parsed.data.actor,
      template: jobTemplate(source.kind, size),
    });
  }
  return runBatch(db, printer, batch);
}

async function itemsForJobs(
  db: Database,
  jobs: readonly PrintJob[],
): Promise<BatchItem[]> {
  const batch: BatchItem[] = [];
  for (const job of jobs) {
    const target: LabelTarget | null = job.itemId
      ? { itemId: job.itemId }
      : job.locationId
        ? { locationId: job.locationId }
        : null;
    let source: LabelSource | null = null;
    if (target) {
      try {
        source = await labelDataFor(db, target, {
          size: parseJobTemplate(job.template).size,
        });
      } catch (error) {
        if (!(error instanceof NotFoundError)) throw error;
      }
    }
    // A recall job needs the format on the printer; only an inline job can be resent as it was.
    const resendable = job.zpl !== null && !job.zpl.includes("^XFE:");
    batch.push({
      job,
      target,
      copies: job.copies,
      fallbackZpl: source === null && resendable ? job.zpl : null,
      source,
      requestedBy: job.requestedBy,
      template: job.template,
    });
  }
  return batch;
}

/** When this process started: a "pending" row stamped before it cannot be in flight here. */
const PROCESS_STARTED_AT = new Date();

/**
 * How long a row may stay "pending" before a retry treats it as abandoned. It
 * must exceed one batch's connect plus send time; the stamp is refreshed just
 * before the write, so only the write itself has to fit.
 */
export const PENDING_STALE_MS = 60_000;

/**
 * Atomically claims jobs for a retry and returns the ids won. A job is
 * claimable when it failed, or when it is "pending" but stale (an earlier
 * attempt that never finished: older than PENDING_STALE_MS or left over from
 * before this process started). A claimed row is "pending" with a fresh stamp,
 * so a second retry of the same row (double click, a second tab) wins nothing
 * and the labels are never sent twice.
 */
async function claimJobs(
  db: Database,
  ids: readonly number[],
): Promise<Set<number>> {
  if (ids.length === 0) return new Set();
  const stamp = sql<Date>`coalesce(${labelPrintJobs.sentAt}, ${labelPrintJobs.createdAt})`;
  const staleBefore = new Date(Date.now() - PENDING_STALE_MS);
  const rows = await db
    .update(labelPrintJobs)
    .set({ status: "pending", sentAt: new Date() })
    .where(
      and(
        inArray(labelPrintJobs.id, [...ids]),
        or(
          eq(labelPrintJobs.status, "failed"),
          and(
            eq(labelPrintJobs.status, "pending"),
            or(lt(stamp, staleBefore), lt(stamp, PROCESS_STARTED_AT)),
          ),
        ),
      ),
    )
    .returning({ id: labelPrintJobs.id });
  return new Set(rows.map((row) => row.id));
}

/** Puts claimed rows back in the tray when the retry failed before anything was sent. */
async function releaseJobs(db: Database, ids: ReadonlySet<number>) {
  if (ids.size === 0) return;
  await db
    .update(labelPrintJobs)
    .set({ status: "failed", sentAt: null })
    .where(
      and(
        inArray(labelPrintJobs.id, [...ids]),
        eq(labelPrintJobs.status, "pending"),
      ),
    );
}

async function runClaimed(
  db: Database,
  printer: Printer,
  jobs: readonly PrintJob[],
  claimed: ReadonlySet<number>,
): Promise<PrintResult> {
  let batch: BatchItem[];
  try {
    batch = await itemsForJobs(db, jobs);
  } catch (error) {
    await releaseJobs(db, claimed);
    throw error;
  }
  try {
    return await runBatch(db, printer, batch);
  } catch (error) {
    // A roll that does not fit is refused before any row is written: the
    // claimed rows go back to waiting.
    if (
      error instanceof RollMismatchError ||
      error instanceof LargeLabelsOffError
    ) {
      await releaseJobs(db, claimed);
    }
    throw error;
  }
}

/**
 * Sends a failed or waiting job again, rebuilt from the item's current data
 * (or, when the item has been deleted, as recorded if that was a whole inline
 * label). A job that was sent, cancelled or printed from the browser cannot be
 * retried here: print it again from the item instead, since a retry of a sent
 * job would print a second copy.
 */
export async function retryJob(
  db: Database,
  jobId: number,
  options: { printerId?: string } = {},
): Promise<PrintResult> {
  const job = await requireJob(db, jobId);
  if (job.status !== "failed" && job.status !== "pending") {
    throw new ConflictError(
      `That label is ${job.status === "browser" ? "printed from the browser" : job.status}; only failed or waiting labels can be retried`,
      { details: { status: job.status } },
    );
  }
  // Checked before the job is claimed: a refusal leaves the row as it was.
  const printer = await choosePrinterForRetry(db, {
    size: parseJobTemplate(job.template).size,
    printerId: options.printerId,
    jobPrinterId: job.printerId,
  });
  const claimed = await claimJobs(db, [job.id]);
  if (!claimed.has(job.id)) {
    throw new ConflictError(
      "That label is already being sent; wait for it to finish before retrying",
      { details: { status: job.status } },
    );
  }
  return runClaimed(db, printer, [job], claimed);
}

/**
 * Retries every failed or abandoned job for a printer (the default printer when
 * none is given), oldest first, as one write. Rows another call is sending at
 * this moment are skipped, not sent again.
 */
export async function retryPending(
  db: Database,
  options: { printerId?: string } = {},
): Promise<PrintResult> {
  const printer = await resolvePrinter(db, options.printerId);
  const all = await db
    .select()
    .from(labelPrintJobs)
    .where(
      and(
        eq(labelPrintJobs.printerId, printer.id),
        inArray(labelPrintJobs.status, ["failed", "pending"]),
      ),
    )
    .orderBy(asc(labelPrintJobs.createdAt), asc(labelPrintJobs.id));
  // Only the labels that fit this printer's roll are taken; the others stay waiting.
  const roll = rollOf(await loadRollState(db), printer);
  const jobs = all.filter(
    (job) => parseJobTemplate(job.template).size === roll,
  );
  const left = tallyBySize(all.filter((job) => !jobs.includes(job)));
  const claimed = await claimJobs(
    db,
    jobs.map((job) => job.id),
  );
  const mine = jobs.filter((job) => claimed.has(job.id));
  if (mine.length === 0) {
    return {
      jobs: [],
      mode: "none",
      printerId: printer.id,
      warnings: [],
      left,
    };
  }
  return { ...(await runClaimed(db, printer, mine, claimed)), left };
}

/** How many of these jobs there are of each size, only the sizes there are. */
function tallyBySize(
  jobs: readonly PrintJob[],
): { size: LabelSize; count: number }[] {
  return LABEL_SIZES.flatMap((size) => {
    const count = jobs.filter(
      (job) => parseJobTemplate(job.template).size === size,
    ).length;
    return count > 0 ? [{ size, count }] : [];
  });
}

/**
 * Retries every failed or abandoned job of every printer that still exists,
 * for when more than one size is in use. Each job goes to the printer whose
 * roll is its size: its own when that fits, else the first that does (the
 * default first). One claimed batch is sent per printer, oldest first. A job
 * that fits no printer stays waiting and is counted in `left`.
 */
export async function retryAllWaiting(db: Database): Promise<PrintResult> {
  const state = await loadRollState(db);
  const order = await printersInOrder(db);
  const waiting = await db
    .select()
    .from(labelPrintJobs)
    .where(
      and(
        isNotNull(labelPrintJobs.printerId),
        inArray(labelPrintJobs.status, ["failed", "pending"]),
      ),
    )
    .orderBy(asc(labelPrintJobs.createdAt), asc(labelPrintJobs.id));
  const byPrinter = new Map<string, PrintJob[]>();
  const unplaced: PrintJob[] = [];
  for (const job of waiting) {
    const size = parseJobTemplate(job.template).size;
    const own = order.find((printer) => printer.id === job.printerId);
    const chosen =
      own && rollOf(state, own) === size
        ? own
        : order.find((printer) => rollOf(state, printer) === size);
    if (!chosen) {
      unplaced.push(job);
      continue;
    }
    byPrinter.set(chosen.id, [...(byPrinter.get(chosen.id) ?? []), job]);
  }
  const results: PrintResult[] = [];
  for (const printer of order) {
    const jobs = byPrinter.get(printer.id);
    if (!jobs) continue;
    const claimed = await claimJobs(
      db,
      jobs.map((job) => job.id),
    );
    const mine = jobs.filter((job) => claimed.has(job.id));
    if (mine.length === 0) continue;
    results.push(await runClaimed(db, printer, mine, claimed));
  }
  const modes = new Set(results.map((result) => result.mode));
  const first = results[0];
  return {
    jobs: results.flatMap((result) => result.jobs),
    mode: modes.size > 1 ? "mixed" : (first?.mode ?? "none"),
    printerId: first?.printerId ?? (await resolvePrinter(db)).id,
    warnings: results.flatMap((result) => result.warnings),
    left: tallyBySize(unplaced),
  };
}

/** How many waiting labels (failed, or never confirmed sent) are 50 x 40 mm labels. */
export async function waitingLargeCount(db: Database): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(labelPrintJobs)
    .where(
      and(
        inArray(labelPrintJobs.status, ["failed", "pending"]),
        like(labelPrintJobs.template, "%-50x40"),
      ),
    );
  return row?.total ?? 0;
}

async function requireJob(db: Database, jobId: number): Promise<PrintJob> {
  const [job] = Number.isInteger(jobId)
    ? await db.select().from(labelPrintJobs).where(eq(labelPrintJobs.id, jobId))
    : [];
  if (!job)
    throw new NotFoundError("Print job not found", { details: { jobId } });
  return job;
}

/** Drops a failed or waiting job from the tray. A sent job cannot be cancelled. */
export async function cancelJob(
  db: Database,
  jobId: number,
): Promise<PrintJob> {
  const job = await requireJob(db, jobId);
  if (job.status !== "failed" && job.status !== "pending") {
    throw new ConflictError(
      `That label is already ${job.status}; only failed or waiting labels can be cancelled`,
      { details: { status: job.status } },
    );
  }
  const [row] = await db
    .update(labelPrintJobs)
    .set({ status: "cancelled" })
    .where(eq(labelPrintJobs.id, jobId))
    .returning();
  if (!row)
    throw new NotFoundError("Print job not found", { details: { jobId } });
  return row;
}

export interface JobSummary extends PrintJob {
  itemName: string | null;
  locationName: string | null;
  printerName: string | null;
}

/** Print history, newest first. `cursor` is the `nextCursor` of the previous page. */
export async function listJobs(
  db: Database,
  options: {
    status?: PrintJobStatus | readonly PrintJobStatus[];
    limit?: number;
    cursor?: number | null;
  } = {},
): Promise<{ jobs: JobSummary[]; nextCursor: number | null }> {
  const limit = Math.min(Math.max(Math.trunc(options.limit ?? 50), 1), 200);
  const statuses =
    options.status === undefined
      ? []
      : Array.isArray(options.status)
        ? [...options.status]
        : [options.status as PrintJobStatus];
  const conditions = [
    statuses.length > 0 ? inArray(labelPrintJobs.status, statuses) : undefined,
    options.cursor != null ? lt(labelPrintJobs.id, options.cursor) : undefined,
  ].filter((condition) => condition !== undefined);
  const rows = await db
    .select({
      job: labelPrintJobs,
      itemName: items.name,
      locationName: locations.name,
      printerName: printers.name,
    })
    .from(labelPrintJobs)
    .leftJoin(items, eq(items.id, labelPrintJobs.itemId))
    .leftJoin(locations, eq(locations.id, labelPrintJobs.locationId))
    .leftJoin(printers, eq(printers.id, labelPrintJobs.printerId))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(labelPrintJobs.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  return {
    jobs: page.map((row) => ({
      ...row.job,
      itemName: row.itemName,
      locationName: row.locationName,
      printerName: row.printerName,
    })),
    nextCursor:
      rows.length > limit ? (page[page.length - 1]?.job.id ?? null) : null,
  };
}

/** How many labels are waiting in the tray: failed or never confirmed sent. */
export async function pendingCount(
  db: Database,
  options: { printerId?: string } = {},
): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(labelPrintJobs)
    .where(
      and(
        inArray(labelPrintJobs.status, ["failed", "pending"]),
        options.printerId
          ? eq(labelPrintJobs.printerId, options.printerId)
          : undefined,
      ),
    );
  return row?.total ?? 0;
}

/**
 * Records a label printed from the browser (status "browser", no printer, no
 * ZPL), so the history shows it.
 */
export async function recordBrowserPrint(
  db: Database,
  input: {
    target: LabelTarget;
    copies?: number;
    actor: string;
    /** The size printed; 35 x 15 mm unless said. */
    size?: LabelSize;
  },
): Promise<PrintJob> {
  const copies = input.copies ?? 1;
  if (!Number.isInteger(copies) || copies < 1 || copies > MAX_JOB_COPIES) {
    throw new ValidationError(
      `Copies must be a whole number from 1 to ${MAX_JOB_COPIES}`,
    );
  }
  const size = input.size ?? "35x15";
  const source = await labelDataFor(db, input.target, { size });
  const [row] = await db
    .insert(labelPrintJobs)
    .values({
      printerId: null,
      template: jobTemplate(source.kind, size),
      itemId: source.itemId,
      locationId: source.locationId,
      copies,
      zpl: null,
      status: "browser",
      requestedBy: input.actor,
      sentAt: new Date(),
    })
    .returning();
  if (!row) throw new Error("insert returned no row");
  return row;
}
