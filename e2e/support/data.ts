import { createBarcodeMaker } from "../../test/helpers/barcodes";
import type { Api } from "./test";

/**
 * Arranging data through the REST API with the signed-in session, for the
 * specs whose subject is something other than creating it. Names are unique
 * per call so specs never depend on what another spec left behind.
 */

let counter = 0;

/** A short unique tag for names: letters and digits only. */
export function tag(): string {
  counter += 1;
  const random = Math.random().toString(36).slice(2, 6);
  return `${Date.now().toString(36).slice(-4)}${random}${counter}`;
}

type Place = { id: string; code: string | null; name: string };

export async function createPlace(
  api: Api,
  input: {
    kind: string;
    name: string;
    parentId?: string | null;
    notes?: string;
  },
): Promise<Place> {
  return api.post<Place>("/api/v1/locations", input);
}

export type BoxMade = {
  box: Place;
  compartments: (Place & { rowIdx: number; colIdx: number })[];
};

/** An organiser box with one compartment per cell. */
export async function createBox(
  api: Api,
  input: {
    name: string;
    rows: number;
    cols: number;
    parentId?: string | null;
    notes?: string;
  },
): Promise<BoxMade> {
  return api.post<BoxMade>("/api/v1/locations/boxes", input);
}

/** The compartment of a box named like "B2". */
export function cell(box: BoxMade, name: string) {
  const found = box.compartments.find((c) => c.name === name);
  if (!found) throw new Error(`no compartment ${name} in ${box.box.name}`);
  return found;
}

export type ItemMade = {
  id: string;
  code: string;
  name: string;
  spec: string | null;
};

export async function createItem(
  api: Api,
  input: {
    kind?: "part" | "tool";
    name: string;
    spec?: string;
    material?: string;
    /** A typed category: it replaces what Bindex would read from the name and size. */
    category?: string;
    /** Tags are searched, so a spec can find its own items without a word in their names. */
    tags?: string[];
    minQty?: number;
    labelQty?: number;
    /** The owner's chosen picture (design-spec amendment 48): `null`, `{ source: "none" }` or a drawing. */
    pictureChoice?: unknown;
    placement?: { locationId: string; quantity: number };
    supplier?: {
      url: string;
      supplier?: string;
      productName?: string;
      productCode?: string;
      packQty?: number;
    };
  },
): Promise<ItemMade> {
  return api.post<ItemMade>("/api/v1/items", { kind: "part", ...input });
}

type PrinterRow = { id: string; name: string; host: string; port: number };

/** The one printer, pointed at the fake and with the label formats installed. */
export async function ensurePrinter(api: Api, port: number): Promise<void> {
  const existing = await api.get<{ items: PrinterRow[] }>("/api/v1/printers");
  let printer = existing.items[0];
  if (!printer) {
    printer = await api.post<PrinterRow>("/api/v1/printers", {
      name: "Workshop Zebra",
      host: "127.0.0.1",
      port,
    });
  }
  await api.post(`/api/v1/printers/${printer.id}/install-formats`, {});
}

// --- Barcodes ----------------------------------------------------------------------------------------

/**
 * Made-up barcodes with a correct check digit, new for every call and never the
 * contract's own numbers (test/helpers/barcodes.ts holds the rule, and
 * test/barcode-maker.test.ts holds it to Bindex's own reading of a retail number).
 */
const barcodes = createBarcodeMaker();

/** A made-up EAN-13 for one test to remember. */
export const ean13 = (): string => barcodes.ean13();

/** A made-up UPC-A (its 13-digit camera form is "0" and the number: one barcode). */
export const upcA = (): string => barcodes.upcA();

/** Remembers a barcode for an item through the API (source `api`). */
export async function rememberBarcode(
  api: Api,
  item: { id: string },
  text: string,
): Promise<{ id: string; text: string; key: string }> {
  const { barcode } = await api.post<{
    barcode: { id: string; text: string; key: string };
  }>(`/api/v1/items/${item.id}/barcodes`, { text });
  return barcode;
}

/** The barcodes an item carries now, oldest first. */
export async function barcodesOf(
  api: Api,
  item: { id: string },
): Promise<{ id: string; text: string; source: string }[]> {
  const { barcodes } = await api.get<{
    barcodes: { id: string; text: string; source: string }[];
  }>(`/api/v1/items/${item.id}/barcodes`);
  return barcodes;
}
