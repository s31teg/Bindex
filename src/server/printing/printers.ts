import "server-only";
import { isIPv4, isIPv6 } from "node:net";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { MEDIA_TRACKING_MODES } from "@/lib/domain";
import type { LabelSize } from "@/lib/labels/sizes";
import { printerFormats, printers } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { getEnv } from "@/server/env";
import {
  NotFoundError,
  translateDbError,
  UnavailableError,
  ValidationError,
  validationFromZod,
} from "@/server/errors";
import { getPublicBaseUrl } from "@/server/services/settings";
import { loadRollState, rollOf } from "./roll-state";
import { describeStatus, offlineStatus, type PrinterStatus } from "./status";
import {
  addressText,
  type DirectoryListing,
  type ErrorStatus,
  isPrinterUnreachable,
  type PrinterAddress,
  parseDirectoryListing,
  parseErrorStatus,
  parseHostIdentification,
  parseHostStatus,
  query,
  send,
} from "./zebra-client";
import {
  assertQrOverrides,
  buildGlyphTestLabel,
  buildLargeGlyphTestLabel,
  buildLargeTestLabel,
  buildMediaSetup,
  buildTestLabel,
  FORMAT_DRIVE,
  formatPath,
  listFormats,
  listLargeFormats,
  type PrinterFormat,
  type PrinterProfile,
} from "./zpl";

/**
 * Printers: the rows in `printers`, and everything that talks to one.
 *
 * Every function takes the printer's id and loads its row, so a change made in
 * Settings is used by the next call. Anything that reaches the network throws
 * an UnavailableError naming the printer's address when the printer cannot be
 * used (`testConnection` and `getStatus` report that as a result instead,
 * since that is what they are for).
 *
 * Security: a printer's host and port are free text, and `sendRaw` writes up
 * to MAX_RAW_LENGTH arbitrary bytes to that address and returns the reply. A
 * caller that can edit printers or use `sendRaw` can therefore make this server
 * open a TCP connection to anything it can reach (the database, a cache, other
 * hosts on the network). Adapters must treat `createPrinter`, `updatePrinter`,
 * `deletePrinter`, `sendRaw` and the other calls that connect to a printer
 * outside the label path (`testConnection`, `applyMedia`, `calibrate`,
 * `cancelAll`, `installFormats`, `removeFormats`, `printTestLabel`,
 * `printGlyphTest`) as administrative: require the `admin` scope for an API
 * token (a cookie session belongs to the owner), never `print` alone. The
 * `print` scope may only print labels (`printLabels`, `retryJob`,
 * `retryPending`), which go to a printer an administrator already configured.
 * A printer's port is not restricted here (print servers use others besides
 * 9100 and 6101), so the scope check is the control.
 */

export type Printer = typeof printers.$inferSelect;

/** The column default. A stored 3 means "the template's own size", see profileFor. */
export const DEFAULT_QR_MAGNIFICATION = 3;

/** The longest text `sendRaw` accepts. */
export const MAX_RAW_LENGTH = 5000;

// --- Validation ----------------------------------------------------------------

const HOSTNAME =
  /^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/;

/** A host name or an IP address, nothing else (no scheme, port, path or spaces). */
export function isValidHost(value: string): boolean {
  if (isIPv4(value) || isIPv6(value)) return true;
  // Digits and dots that are not an IPv4 address are a typo, not a name.
  if (/^[\d.]+$/.test(value)) return false;
  return HOSTNAME.test(value);
}

const hostSchema = z
  .string()
  .trim()
  .min(1, "Enter the printer's address")
  .refine(
    isValidHost,
    "Must be a host name or an IP address, without http:// or a port",
  );

const mm = (min: number, max: number) =>
  z.coerce
    .number({ error: "Must be a number of millimetres" })
    .min(min)
    .max(max);

const printerShape = {
  name: z.string().trim().min(1, "Give the printer a name").max(60),
  host: hostSchema,
  port: z.number().int().min(1).max(65535),
  dpmm: z.union([z.literal(8), z.literal(12)], {
    error: "Resolution must be 8 or 12 dots per millimetre",
  }),
  labelWidthMm: mm(5, 110),
  labelHeightMm: mm(5, 500),
  mediaTracking: z.enum(MEDIA_TRACKING_MODES),
  darkness: z.number().int().min(0).max(30).nullable(),
  speed: z.number().int().min(1).max(14).nullable(),
  /**
   * 0 to 80. A negative home offset cannot be written as ^LH, so the printer
   * generators refuse one; the range is therefore 0 and up.
   */
  offsetX: z.number().int().min(0).max(80),
  offsetY: z.number().int().min(0).max(80),
  qrYNudge: z.number().int().min(-80).max(80),
  /**
   * 1 to 4: no label layout has room for a larger version 2 symbol with its
   * quiet zone. The exact limit depends on the resolution and is checked
   * against the whole printer when it is saved (assertQrOverrides).
   */
  qrMagnification: z.number().int().min(1).max(4),
  glyphWidthRatio: z.number().min(0.3).max(1.2),
  asciiFold: z.boolean(),
  useStoredFormats: z.boolean(),
  isDefault: z.boolean(),
};

export const createPrinterInputSchema = z
  .object(printerShape)
  .partial()
  .required({ name: true, host: true });
export const updatePrinterInputSchema = z.object(printerShape).partial();

export type CreatePrinterInput = z.input<typeof createPrinterInputSchema>;
export type UpdatePrinterInput = z.input<typeof updatePrinterInputSchema>;

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw validationFromZod(result.error, "Invalid printer settings");
  }
  return result.data;
}

type Values = Partial<typeof printers.$inferInsert>;

/** Drops undefined keys and turns the numeric columns into the strings the driver uses. */
function toColumns(
  parsed: Partial<Omit<z.output<typeof updatePrinterInputSchema>, "isDefault">>,
): Values {
  const { labelWidthMm, labelHeightMm, glyphWidthRatio, ...rest } = parsed;
  const values: Values = { ...rest };
  if (labelWidthMm !== undefined) values.labelWidthMm = String(labelWidthMm);
  if (labelHeightMm !== undefined) values.labelHeightMm = String(labelHeightMm);
  if (glyphWidthRatio !== undefined)
    values.glyphWidthRatio = glyphWidthRatio.toFixed(3);
  for (const key of Object.keys(values) as Array<keyof Values>) {
    if (values[key] === undefined) delete values[key];
  }
  return values;
}

// --- Rows ----------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getPrinter(db: Database, id: string): Promise<Printer> {
  if (UUID.test(id)) {
    const [row] = await db.select().from(printers).where(eq(printers.id, id));
    if (row) return row;
  }
  throw new NotFoundError("Printer not found", { details: { id } });
}

/** All printers, the default first. */
export async function listPrinters(db: Database): Promise<Printer[]> {
  return db
    .select()
    .from(printers)
    .orderBy(desc(printers.isDefault), asc(printers.name), asc(printers.id));
}

/** The default printer, or null when none is set up. */
export async function getDefaultPrinter(db: Database): Promise<Printer | null> {
  const [row] = await db
    .select()
    .from(printers)
    .where(eq(printers.isDefault, true));
  return row ?? null;
}

/**
 * Creates a printer. The first printer becomes the default. Asking for
 * isDefault clears the old default in the same transaction.
 */
export async function createPrinter(
  db: Database,
  input: CreatePrinterInput,
): Promise<Printer> {
  const { isDefault, ...parsed } = parse(createPrinterInputSchema, input);
  try {
    return await db.transaction(async (tx) => {
      const [{ total } = { total: 0 }] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(printers);
      const makeDefault = total === 0 || isDefault === true;
      if (makeDefault) {
        await tx
          .update(printers)
          .set({ isDefault: false })
          .where(eq(printers.isDefault, true));
      }
      const [row] = await tx
        .insert(printers)
        .values({
          ...toColumns(parsed),
          name: parsed.name,
          host: parsed.host,
          isDefault: makeDefault,
        })
        .returning();
      if (!row) throw new Error("insert returned no row");
      assertQrOverrides(profileFor(row));
      return row;
    });
  } catch (error) {
    throw translateDbError(error);
  }
}

/** The settings that decide where the QR sits; a change to any of them is re-checked. */
const QR_GEOMETRY_KEYS = [
  "dpmm",
  "labelWidthMm",
  "labelHeightMm",
  "qrYNudge",
  "qrMagnification",
] as const;

/**
 * Changes a printer. isDefault: true moves the default here (and clears the
 * old one); isDefault: false on the default printer is refused, because there
 * is always exactly one default while any printer exists: choose another.
 */
export async function updatePrinter(
  db: Database,
  id: string,
  input: UpdatePrinterInput,
): Promise<Printer> {
  const { isDefault, ...parsed } = parse(updatePrinterInputSchema, input);
  try {
    return await db.transaction(async (tx) => {
      const current = await getPrinter(tx, id);
      if (isDefault === false && current.isDefault) {
        throw new ValidationError(
          "This is the default printer. Make another printer the default instead.",
        );
      }
      if (isDefault === true && !current.isDefault) {
        await tx
          .update(printers)
          .set({ isDefault: false })
          .where(eq(printers.isDefault, true));
      }
      const values: Values = toColumns(parsed);
      if (isDefault === true) values.isDefault = true;
      if (Object.keys(values).length === 0) return current;
      const [row] = await tx
        .update(printers)
        .set(values)
        .where(eq(printers.id, id))
        .returning();
      if (!row)
        throw new NotFoundError("Printer not found", { details: { id } });
      if (QR_GEOMETRY_KEYS.some((key) => key in values)) {
        assertQrOverrides(profileFor(row));
      }
      return row;
    });
  } catch (error) {
    throw translateDbError(error);
  }
}

/**
 * Deletes a printer, its installed-format records included. Its print history
 * stays, with no printer. If it was the default, the oldest remaining printer
 * becomes the default.
 */
export async function deletePrinter(db: Database, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const current = await getPrinter(tx, id);
    await tx.delete(printers).where(eq(printers.id, id));
    if (current.isDefault) {
      const [next] = await tx
        .select({ id: printers.id })
        .from(printers)
        .orderBy(asc(printers.createdAt), asc(printers.id))
        .limit(1);
      if (next) {
        await tx
          .update(printers)
          .set({ isDefault: true })
          .where(eq(printers.id, next.id));
      }
    }
  });
}

// --- Profiles --------------------------------------------------------------------

export const addressOf = (
  printer: Pick<Printer, "host" | "port">,
): PrinterAddress => ({
  host: printer.host,
  port: printer.port,
});

/**
 * What the ZPL generators need from a printer row. The module-size column
 * defaults to 3, which is the 8 dots/mm template's own size and would force a
 * small QR on a 12 dots/mm printer, so a stored 3 means "use the template's"
 * and any other value is an override.
 */
export function profileFor(printer: Printer): PrinterProfile {
  return {
    name: printer.name,
    dpmm: printer.dpmm,
    labelWidthMm: printer.labelWidthMm,
    labelHeightMm: printer.labelHeightMm,
    mediaTracking: printer.mediaTracking,
    darkness: printer.darkness,
    speed: printer.speed,
    offsetX: printer.offsetX,
    offsetY: printer.offsetY,
    qrYNudge: printer.qrYNudge,
    qrMagnification:
      printer.qrMagnification === DEFAULT_QR_MAGNIFICATION
        ? null
        : printer.qrMagnification,
  };
}

/** The address labels point at, or a ValidationError telling the owner where to set it. */
export async function requireBaseUrl(db: Database): Promise<string> {
  let env: { PUBLIC_BASE_URL?: string | undefined };
  try {
    env = getEnv();
  } catch {
    env = {};
  }
  const url = await getPublicBaseUrl(db, env);
  if (!url) {
    throw new ValidationError(
      "Set the public address in Settings before printing labels: it is what the QR code on each label points at.",
    );
  }
  return url;
}

// --- Talking to the printer ------------------------------------------------------

export interface ConnectionTest {
  ok: boolean;
  latencyMs: number | null;
  model: string | null;
  firmware: string | null;
  dpmm: number | null;
  memoryKb: number | null;
  /** The printer reported a different resolution and the stored one was changed. */
  dpmmChanged: boolean;
  warnings: string[];
  /** Why it failed, in words, when ok is false. */
  error: string | null;
}

const failedTest = (
  latencyMs: number | null,
  error: string,
): ConnectionTest => ({
  ok: false,
  latencyMs,
  model: null,
  firmware: null,
  dpmm: null,
  memoryKb: null,
  dpmmChanged: false,
  warnings: [],
  error,
});

/**
 * Asks the printer who it is (~HI). On success stores what it said in
 * last_info, stamps last_seen_at and sets the printer's resolution from what it
 * reports, since a wrong setting prints a wrong-sized label.
 */
export async function testConnection(
  db: Database,
  printerId: string,
): Promise<ConnectionTest> {
  const printer = await getPrinter(db, printerId);
  const address = addressOf(printer);
  const started = performance.now();
  let reply: Awaited<ReturnType<typeof query>>;
  try {
    reply = await query(address, "~HI", { expectedEtx: 1 });
  } catch (error) {
    if (error instanceof UnavailableError) {
      return failedTest(null, error.message);
    }
    throw error;
  }
  const latencyMs = Math.round(performance.now() - started);
  if (reply.silent) {
    return failedTest(
      latencyMs,
      `Printer at ${addressText(address)} accepted the connection but did not say what it is`,
    );
  }
  const info = parseHostIdentification(reply.text);
  if (!info) {
    return failedTest(
      latencyMs,
      `Printer at ${addressText(address)} answered, but not like a Zebra printer`,
    );
  }
  const warnings: string[] = [];
  const supported = info.dpmm === 8 || info.dpmm === 12;
  if (!supported) {
    warnings.push(
      `The printer reports ${info.dpmm} dots/mm; Bindex supports 8 (203 dpi) and 12 (300 dpi), so the stored resolution was left alone.`,
    );
  }
  const dpmmChanged = supported && info.dpmm !== printer.dpmm;
  await db
    .update(printers)
    .set({
      lastInfo: {
        model: info.model,
        firmware: info.firmware,
        dpmm: info.dpmm,
        memoryKb: info.memoryKb,
        options: info.options,
        checkedAt: new Date().toISOString(),
      },
      lastSeenAt: new Date(),
      ...(dpmmChanged ? { dpmm: info.dpmm } : {}),
    })
    .where(eq(printers.id, printer.id));
  return {
    ok: true,
    latencyMs,
    model: info.model,
    firmware: info.firmware,
    dpmm: info.dpmm,
    memoryKb: info.memoryKb,
    dpmmChanged,
    warnings,
    error: null,
  };
}

/**
 * The printer's state in plain English. A printer that connects but says
 * nothing to ~HS is in a fault state (out of media, head open, too hot), so
 * silence is reported as a problem and ~HQES is asked why. An unreachable
 * printer is reported as offline, not thrown. The result is stored in
 * last_status.
 */
export async function getStatus(
  db: Database,
  printerId: string,
): Promise<PrinterStatus> {
  const printer = await getPrinter(db, printerId);
  const address = addressOf(printer);
  let status: PrinterStatus;
  let reached = true;
  try {
    const hsReply = await query(address, "~HS", { expectedEtx: 3 });
    const hs = hsReply.silent ? null : parseHostStatus(hsReply.text);
    let hqes: ErrorStatus | null = null;
    try {
      const reply = await query(address, "~HQES", { expectedEtx: 1 });
      hqes = reply.silent ? null : parseErrorStatus(reply.text);
    } catch (error) {
      if (!(error instanceof UnavailableError)) throw error;
    }
    status = describeStatus({
      hs,
      hqes,
      silentOnStatus: hsReply.silent,
      dpmm: printer.dpmm,
    });
  } catch (error) {
    if (!(error instanceof UnavailableError)) throw error;
    reached = false;
    status = offlineStatus(error.message);
  }
  await db
    .update(printers)
    .set({
      lastStatus: status,
      ...(reached ? { lastSeenAt: new Date() } : {}),
    })
    .where(eq(printers.id, printer.id));
  return status;
}

// --- Stored formats --------------------------------------------------------------

/**
 * Format names Bindex owns: the exact grammar formatName() produces, BX, the
 * template letter (P, L or T; W for the 50 x 40 mm label), the layout version
 * digit and the tier letter (BXP1A, BXW1A). Any layout version matches, so an
 * older install is still ours to remove; a foreign file that merely starts
 * with BX is not.
 */
const OWN_FORMAT = /^BX(?:[PLT]\d[A-C]|W\d[A-C])$/;

const LARGE_FORMAT = /^BXW\d[A-C]$/;

/** Whether `name` (no extension) is a stored format of the 50 x 40 mm label. */
export const isLargeFormatName = (name: string): boolean =>
  LARGE_FORMAT.test(name);

/** Whether `name` (no extension) is a stored format Bindex installs. */
export const isOwnFormatName = (name: string): boolean => OWN_FORMAT.test(name);

/** Throws unless `name` is one of ours. Everything that deletes goes through this. */
export function assertOwnFormatName(name: string): void {
  if (!OWN_FORMAT.test(name)) {
    throw new ValidationError(
      `"${name}" is not a Bindex format; only names like BXP1A can be touched`,
    );
  }
}

const baseName = (file: string): string => file.replace(/\.ZPL$/i, "");

/**
 * The stored formats Bindex installs on a printer, for its resolution: the
 * seven of the 35 x 15 mm label and, only while "Print 50 x 40 mm labels too"
 * is on, the three of the 50 x 40 mm label (BXW1A to BXW1C).
 *
 * - With `names` (an install of named formats, or a batch's needs) the result
 *   is those of them that exist; a BXW name is known only while the setting is on.
 * - Otherwise the BXW formats are listed when the printer's roll is the
 *   50 x 40 mm one, or when it already holds a BXW file (`present`: the names
 *   seen on the printer or recorded for it).
 *
 * With the setting off the list is exactly the seven, as it always was.
 */
export async function expectedFormats(
  db: Database,
  printer: Printer,
  options: { names?: readonly string[]; present?: Iterable<string> } = {},
): Promise<PrinterFormat[]> {
  const profile = profileFor(printer);
  const state = await loadRollState(db);
  const wanted = options.names ? new Set(options.names) : null;
  // The 50 x 40 mm formats exist only while that size is on.
  const large =
    state.enabled &&
    (wanted
      ? [...wanted].some(isLargeFormatName)
      : rollOf(state, printer) === "50x40" ||
        [...(options.present ?? [])].some(isLargeFormatName));
  const small = !wanted || [...wanted].some((name) => !isLargeFormatName(name));
  const formats = [
    ...(small ? listFormats(profile) : []),
    ...(large ? listLargeFormats(profile) : []),
  ];
  return wanted ? formats.filter((format) => wanted.has(format.name)) : formats;
}

async function recordedNames(
  db: Database,
  printerId: string,
): Promise<string[]> {
  const rows = await db
    .select({ name: printerFormats.formatName })
    .from(printerFormats)
    .where(eq(printerFormats.printerId, printerId));
  return rows.map((row) => row.name);
}

/**
 * Lists the stored formats whose names start with BX on drive E:. Null when the
 * printer says nothing (the directory query goes unanswered in some fault
 * states) or answers with something that is not a listing.
 */
export async function readFormatDirectory(
  address: PrinterAddress,
): Promise<DirectoryListing | null> {
  const reply = await query(address, `^XA^HW${FORMAT_DRIVE}BX*.ZPL^XZ`, {
    expectedEtx: 1,
  });
  if (reply.silent) return null;
  const listing = parseDirectoryListing(reply.text);
  if (!listing) return null;
  return {
    ...listing,
    files: listing.files.filter(
      (file) =>
        (file.drive === null || file.drive === "E") &&
        file.name.startsWith("BX") &&
        file.name.endsWith(".ZPL"),
    ),
  };
}

export interface InstallResult {
  formats: Array<Pick<PrinterFormat, "name" | "hash" | "kind" | "tier">>;
  /** The directory was read back and every format was in it. */
  verified: boolean;
  bytesFree: number | null;
}

async function recordFormats(
  db: Database,
  printerId: string,
  formats: readonly PrinterFormat[],
  verified: boolean,
): Promise<void> {
  const now = new Date();
  for (const format of formats) {
    await db
      .insert(printerFormats)
      .values({
        printerId,
        formatName: format.name,
        layoutHash: format.hash,
        installedAt: now,
        verifiedAt: verified ? now : null,
      })
      .onConflictDoUpdate({
        target: [printerFormats.printerId, printerFormats.formatName],
        set: {
          layoutHash: format.hash,
          installedAt: now,
          verifiedAt: verified ? now : null,
        },
      });
  }
}

/**
 * Sends the stored formats to the printer's flash in one write, then reads the
 * directory back and records each one that arrived (with its hash) in
 * printer_formats. `only` limits it to some names. Throws when the printer
 * cannot be reached, or when it did not keep a format (a full flash).
 */
export async function installFormats(
  db: Database,
  printerId: string,
  options: { only?: readonly string[] } = {},
): Promise<InstallResult> {
  const printer = await getPrinter(db, printerId);
  const address = addressOf(printer);
  const formats = await expectedFormats(db, printer, {
    names: options.only,
    present: options.only ? undefined : await recordedNames(db, printer.id),
  });
  if (formats.length === 0) {
    return { formats: [], verified: true, bytesFree: null };
  }
  await send(address, formats.map((format) => format.zpl).join(""));
  const listing = await readFormatDirectory(address);
  const summary = formats.map(({ name, hash, kind, tier }) => ({
    name,
    hash,
    kind,
    tier,
  }));
  if (!listing) {
    // Sent, but the printer did not say what it holds. Record them unverified.
    await recordFormats(db, printer.id, formats, false);
    return { formats: summary, verified: false, bytesFree: null };
  }
  const present = new Set(listing.files.map((file) => baseName(file.name)));
  const stored = formats.filter((format) => present.has(format.name));
  await recordFormats(db, printer.id, stored, true);
  const missing = formats.filter((format) => !present.has(format.name));
  if (missing.length > 0) {
    throw new UnavailableError(
      `Printer at ${addressText(address)} did not keep ${missing.map((format) => format.name).join(", ")}; its flash may be full`,
      { details: { missing: missing.map((format) => format.name) } },
    );
  }
  return { formats: summary, verified: true, bytesFree: listing.bytesFree };
}

export interface VerifyResult {
  /** On the printer and matching what Bindex would install now. */
  ok: string[];
  /** Not on the printer. */
  missing: string[];
  /** On the printer, but not recorded as installed from the current layout. */
  stale: string[];
  /** Bindex formats on the printer that no layout uses any more (an older layout version). */
  extra: string[];
  bytesFree: number | null;
}

/**
 * Compares what the printer holds with the formats Bindex would install for it
 * now. Throws UnavailableError when the printer cannot be reached or does not
 * answer the directory query. Records the check time on the formats that are
 * fine, and forgets the ones that have gone missing.
 */
export async function verifyFormats(
  db: Database,
  printerId: string,
): Promise<VerifyResult> {
  const printer = await getPrinter(db, printerId);
  const address = addressOf(printer);
  const listing = await readFormatDirectory(address);
  if (!listing) {
    throw new UnavailableError(
      `Printer at ${addressText(address)} did not answer the directory query`,
      { details: { host: address.host, port: address.port } },
    );
  }
  const rows = await db
    .select()
    .from(printerFormats)
    .where(eq(printerFormats.printerId, printer.id));
  const recorded = new Map(rows.map((row) => [row.formatName, row]));
  const present = new Set(listing.files.map((file) => baseName(file.name)));
  const expected = await expectedFormats(db, printer, { present });
  const result: VerifyResult = {
    ok: [],
    missing: [],
    stale: [],
    extra: [],
    bytesFree: listing.bytesFree,
  };
  const now = new Date();
  for (const format of expected) {
    const row = recorded.get(format.name);
    if (!present.has(format.name)) {
      result.missing.push(format.name);
      if (row) {
        await db
          .delete(printerFormats)
          .where(
            and(
              eq(printerFormats.printerId, printer.id),
              eq(printerFormats.formatName, format.name),
            ),
          );
      }
    } else if (!row || row.layoutHash !== format.hash) {
      result.stale.push(format.name);
    } else {
      result.ok.push(format.name);
      await db
        .update(printerFormats)
        .set({ verifiedAt: now })
        .where(
          and(
            eq(printerFormats.printerId, printer.id),
            eq(printerFormats.formatName, format.name),
          ),
        );
    }
  }
  const known = new Set(expected.map((format) => format.name));
  for (const name of present) if (!known.has(name)) result.extra.push(name);
  return result;
}

/**
 * Deletes Bindex's stored formats from the printer: the ones Bindex installs
 * and any older layout version it finds there, by exact name, one ^ID each.
 * Never a wildcard, and never a name outside Bindex's own grammar (BX, P, L or
 * T, a digit, A to C). Other BX-named files someone else put on the flash are
 * left alone and reported as `extra`.
 */
export async function removeFormats(
  db: Database,
  printerId: string,
): Promise<{
  removed: string[];
  /** BX-named files found on the printer that Bindex did not install, and did not touch. */
  extra: string[];
  directoryAnswered: boolean;
}> {
  const printer = await getPrinter(db, printerId);
  const address = addressOf(printer);
  const listing = await readFormatDirectory(address);
  const names = new Set(
    listFormats(profileFor(printer)).map((format) => format.name),
  );
  const found = (listing?.files ?? []).map((file) => baseName(file.name));
  const listed = found.filter(isOwnFormatName);
  const extra = found.filter((name) => !isOwnFormatName(name)).sort();
  for (const name of listed) names.add(name);
  const ordered = [...names].sort();
  for (const name of ordered) assertOwnFormatName(name);
  await send(
    address,
    ordered.map((name) => `^XA\n^ID${formatPath(name)}^FS\n^XZ\n`).join(""),
  );
  await db
    .delete(printerFormats)
    .where(eq(printerFormats.printerId, printer.id));
  return {
    removed: listing ? listed.sort() : ordered,
    extra,
    directoryAnswered: listing !== null,
  };
}

/** The formats recorded as installed on a printer. */
export async function listInstalledFormats(
  db: Database,
  printerId: string,
): Promise<Array<typeof printerFormats.$inferSelect>> {
  return db
    .select()
    .from(printerFormats)
    .where(eq(printerFormats.printerId, printerId))
    .orderBy(asc(printerFormats.formatName));
}

// --- One-off commands ----------------------------------------------------------

/** Whether the stored status says the printer was not answering. */
function storedStatusIsOffline(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const status = value as { state?: unknown; reachable?: unknown };
  return status.state === "offline" || status.reachable === false;
}

/**
 * Keeps printers.last_status honest after a send, so the top bar and the
 * Labels page agree with what the send just found. Used after a label print
 * and after every one-off send from the printer page (test label, character
 * test, media setup, calibrate, cancel, advanced send). Best effort: a database
 * error here never changes how the send is reported.
 *
 * - The printer could not be reached: store the offline status with the
 *   message the send got.
 * - The send went through while the stored status says the printer was not
 *   answering: clear it. A clean write proves the printer answered and took the
 *   bytes, nothing more, so it cannot honestly be stored as "Ready" (the
 *   printer may be out of labels), and a status query here would open more
 *   connections to the printer straight after a send. The screens then say
 *   "Not checked yet" instead of "Not answering", and the Labels page and the
 *   Settings page read the real state when they open. Any other stored status
 *   is left alone, so an ordinary send changes nothing.
 */
export async function refreshStoredStatus(
  db: Database,
  printer: Printer,
  sendError: unknown,
): Promise<void> {
  try {
    if (isPrinterUnreachable(sendError)) {
      await db
        .update(printers)
        .set({ lastStatus: offlineStatus(sendError.message) })
        .where(eq(printers.id, printer.id));
    } else if (
      sendError === null &&
      storedStatusIsOffline(printer.lastStatus)
    ) {
      await db
        .update(printers)
        .set({ lastStatus: null })
        .where(
          and(
            eq(printers.id, printer.id),
            sql`${printers.lastStatus}->>'state' = 'offline'`,
          ),
        );
    }
  } catch (error) {
    console.error("[printing] could not refresh last_status:", error);
  }
}

/**
 * `send` to the printer, then bring last_status in line with how it went (see
 * refreshStoredStatus). The error, if any, is rethrown unchanged.
 */
async function sendAndRecord(
  db: Database,
  printer: Printer,
  zpl: string | Buffer,
): Promise<void> {
  try {
    await send(addressOf(printer), zpl);
  } catch (error) {
    await refreshStoredStatus(db, printer, error);
    throw error;
  }
  await refreshStoredStatus(db, printer, null);
}

/**
 * Sends the media set-up: label size, tracking mode, print method, speed and
 * darkness. With persist it also saves them in the printer (^JUS).
 */
export async function applyMedia(
  db: Database,
  printerId: string,
  options: { persist: boolean },
): Promise<{ zpl: string }> {
  const printer = await getPrinter(db, printerId);
  const zpl = buildMediaSetup(profileFor(printer), options);
  await sendAndRecord(db, printer, zpl);
  return { zpl };
}

/** Makes the printer measure its label length and recalibrate its sensors (~JC). */
export async function calibrate(
  db: Database,
  printerId: string,
): Promise<void> {
  const printer = await getPrinter(db, printerId);
  await sendAndRecord(db, printer, "~JC\n");
}

/** Cancels everything queued in the printer (~JA). It stops after the label it is printing. */
export async function cancelAll(
  db: Database,
  printerId: string,
): Promise<void> {
  const printer = await getPrinter(db, printerId);
  await sendAndRecord(db, printer, "~JA\n");
}

/** What a test label is made for: the roll the owner said this printer holds, read now. */
export async function testLabelRoll(
  db: Database,
  printer: Pick<Printer, "id">,
): Promise<{ size: LabelSize; largeLabels: boolean }> {
  const state = await loadRollState(db);
  return { size: rollOf(state, printer), largeLabels: state.enabled };
}

/**
 * Prints the calibration label for the roll this printer holds, with the real
 * QR for the base URL: the 35 x 15 mm label (the printer's offsets move it), or
 * the 50 x 40 mm label while the second size is on and the owner said this
 * printer holds that roll. The roll is read at the call; the label is made for
 * it, so it is never refused for its size and never waits.
 */
export async function printTestLabel(
  db: Database,
  printerId: string,
  options: { copies?: number } = {},
): Promise<{ zpl: string; size: LabelSize; largeLabels: boolean }> {
  const printer = await getPrinter(db, printerId);
  const baseUrl = await requireBaseUrl(db);
  const { size, largeLabels } = await testLabelRoll(db, printer);
  const zpl =
    size === "50x40"
      ? buildLargeTestLabel({
          printer: profileFor(printer),
          glyphWidthRatio: Number(printer.glyphWidthRatio),
          baseUrl,
          copies: options.copies,
        })
      : buildTestLabel({
          printer: profileFor(printer),
          baseUrl,
          copies: options.copies,
        });
  await sendAndRecord(db, printer, zpl);
  return { zpl, size, largeLabels };
}

/**
 * Prints the glyph test label (× ° Ø µ · é ⌀) to see which characters the font
 * has, for the roll this printer holds (as `printTestLabel`).
 */
export async function printGlyphTest(
  db: Database,
  printerId: string,
  options: { copies?: number } = {},
): Promise<{ zpl: string; size: LabelSize; largeLabels: boolean }> {
  const printer = await getPrinter(db, printerId);
  const { size, largeLabels } = await testLabelRoll(db, printer);
  const zpl =
    size === "50x40"
      ? buildLargeGlyphTestLabel({
          printer: profileFor(printer),
          copies: options.copies,
        })
      : buildGlyphTestLabel({
          printer: profileFor(printer),
          copies: options.copies,
        });
  await sendAndRecord(db, printer, zpl);
  return { zpl, size, largeLabels };
}

/** Commands that make the printer answer, so a reply is read by default. */
const QUERY_COMMAND = /~HI|~HS|~HQES|~HM|~HD|\^HH|\^HW|!\s*U1\s+getvar/i;

/**
 * Sends text to the printer as written, for the advanced box in the UI. At most
 * MAX_RAW_LENGTH characters. When the text contains a command that makes the
 * printer answer (~HS, ^HW, a getvar...) the reply is read and returned;
 * pass `expectReply` to force it either way.
 */
export async function sendRaw(
  db: Database,
  printerId: string,
  text: string,
  options: { expectReply?: boolean } = {},
): Promise<{ reply: string | null }> {
  if (text.trim() === "") {
    throw new ValidationError("Enter some ZPL to send");
  }
  if (text.length > MAX_RAW_LENGTH) {
    throw new ValidationError(
      `That is ${text.length} characters; the limit is ${MAX_RAW_LENGTH}`,
    );
  }
  const printer = await getPrinter(db, printerId);
  const address = addressOf(printer);
  const expectReply = options.expectReply ?? QUERY_COMMAND.test(text);
  if (!expectReply) {
    await sendAndRecord(db, printer, text.endsWith("\n") ? text : `${text}\n`);
    return { reply: null };
  }
  const reply = await query(address, text, {
    expectedEtx: /~HS/i.test(text) ? 3 : 1,
  });
  return { reply: reply.silent ? "" : reply.text };
}
