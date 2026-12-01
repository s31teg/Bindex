import { z } from "zod";
import type { Database } from "@/server/db/types";
import { route } from "@/server/http";
import { csv } from "@/server/http/csv";
import type { ItemDetail } from "@/server/services/items";
import { findItem, searchItems } from "@/server/services/items";

/**
 * GET /api/v1/export?format=json|csv: every item with its stock and supplier
 * links, archived ones included. JSON is one object per item. CSV has one row
 * per item and place (an item with no place gets one row with the place
 * columns empty) and the primary supplier link's columns.
 */

const PAGE = 100;
const CHUNK = 20;

/** Every item, in the search order (by name), as full details. */
async function allItems(db: Database): Promise<ItemDetail[]> {
  const result: ItemDetail[] = [];
  let cursor: string | undefined;
  do {
    const page = await searchItems(db, {
      includeArchived: true,
      limit: PAGE,
      cursor,
    });
    for (let i = 0; i < page.items.length; i += CHUNK) {
      const chunk = page.items.slice(i, i + CHUNK);
      const details = await Promise.all(
        chunk.map((item) => findItem(db, item.id)),
      );
      for (const detail of details) if (detail) result.push(detail);
    }
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return result;
}

const CSV_HEADER = [
  "code",
  "name",
  "kind",
  "spec",
  "material",
  "category",
  "brand",
  "unit",
  "tags",
  "min_qty",
  "total_quantity",
  "state",
  "archived",
  "location_code",
  "location_path",
  "location_quantity",
  "supplier",
  "supplier_product_code",
  "supplier_url",
  "pack_qty",
  "price_minor",
  "currency",
  "min_qty_in_force",
] as const;

function csvRows(items: readonly ItemDetail[]) {
  return items.flatMap((item) => {
    const link = item.supplierLinks[0];
    const itemCells = [
      item.code,
      item.name,
      item.kind,
      item.spec,
      item.material,
      item.category,
      item.brand,
      item.unit,
      item.tags.join("; "),
      item.minQty,
      item.quantity,
      item.state,
      item.archivedAt !== null,
    ];
    const supplierCells = [
      link?.supplier,
      link?.productCode,
      link?.url,
      link?.packQty,
      link?.priceMinor,
      link?.currency,
    ];
    const places = item.stock.length > 0 ? item.stock : [undefined];
    return places.map((place) => [
      ...itemCells,
      place?.code,
      place?.path,
      place?.quantity,
      ...supplierCells,
      item.minQtyInForce,
    ]);
  });
}

export const GET = route({
  scope: "read",
  query: z.object({ format: z.enum(["json", "csv"]).optional() }),
  handler: async ({ db, query }) => {
    const items = await allItems(db);
    const stamp = new Date().toISOString().slice(0, 10);
    if (query.format === "csv") {
      return new Response(csv(CSV_HEADER, csvRows(items)), {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="bindex-export-${stamp}.csv"`,
          "Cache-Control": "no-store",
        },
      });
    }
    return {
      exportedAt: new Date().toISOString(),
      count: items.length,
      items,
    };
  },
});
