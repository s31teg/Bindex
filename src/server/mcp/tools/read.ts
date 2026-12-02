import "server-only";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  binDescription,
  gridDescription,
  gridUnitsRowsByCols,
} from "@/lib/bin-grid";
import { formatPath, gridKind, isBinGrid } from "@/lib/grid";
import { formatLooseDate } from "@/lib/loose";
import { pictureShown } from "@/lib/picture-choice/choice";
import { firstNoteLine } from "@/lib/place-options";
import { minimumPhrase } from "@/lib/stock-state";
import { NotFoundError } from "@/server/errors";
import {
  type AvailabilityLine,
  checkAvailability,
} from "@/server/services/availability";
import { binPlaceWords } from "@/server/services/bins";
import {
  findItem,
  type ItemSummary,
  searchItems,
  stockPlacesFor,
} from "@/server/services/items";
import {
  getContents,
  getPaths,
  getTree,
  type TreeNode,
} from "@/server/services/locations";
import {
  getLooseFor,
  type LooseContents,
  type LooseHit,
  searchLooseContents,
} from "@/server/services/loose-contents";
import { lowStock, MAX_QUANTITY, reorderList } from "@/server/services/stock";
import {
  cursorField,
  defineTool,
  limitField,
  moreHint,
  pageLimit,
  pageOf,
  plural,
  quote,
  READ_ONLY,
  type ToolEnv,
} from "../kit";
import { requirePlace } from "./refs";
import {
  availabilityReasonSchema,
  itemKindSchema,
  itemSummarySchema,
  locationKindSchema,
  minQtyField,
  minQtyInForceField,
  pictureField,
  placeRefSchema,
  stockRowSchema,
  stockStateSchema,
  supplierSchema,
} from "./schemas";

const PATH_SEPARATOR = " / ";

function summaryRow(item: ItemSummary) {
  return {
    id: item.id,
    code: item.code,
    kind: item.kind,
    name: item.name,
    spec: item.spec,
    material: item.material,
    category: item.category,
    brand: item.brand,
    unit: item.unit,
    quantity: item.quantity,
    minQty: item.minQty,
    minQtyInForce: item.minQtyInForce,
    state: item.state,
    location: item.locationPath,
    locationId: item.locationId,
    productCode: item.productCode,
    picture: pictureShown(item),
  };
}

function itemLine(item: {
  code: string | null;
  name: string;
  spec: string | null;
  quantity: number;
  unit: string;
  state: string;
  location: string | null;
}): string {
  const spec = item.spec ? ` (${quote(item.spec)})` : "";
  const code = item.code ? `[${item.code}] ` : "";
  const where = item.location
    ? ` in ${quote(item.location, 200)}`
    : " (no place yet)";
  const flag = item.state === "ok" ? "" : ` ${item.state.toUpperCase()}`;
  return `- ${code}${quote(item.name)}${spec}: ${item.quantity} ${quote(item.unit, 40)}${flag}${where}`;
}

/** The heading of the block of places that keep things by name without counting them. */
const LOOSE_HEAD = "Loose contents (listed by the owner, not counted):";

/** At most this many places with loose contents in one answer of get_location_contents. */
const MAX_LOOSE_PLACES = 50;
/** At most this many places in the `places` of one search_parts answer. */
const MAX_PLACE_HITS = 10;

/** " (photo added 3 Nov 2026)" or nothing. */
const photoNote = (addedAt: string | null) =>
  addedAt ? `photo added ${formatLooseDate(addedAt)}` : null;

/** A place that matched, as the answer gives it. */
function placeHit(hit: LooseHit) {
  return {
    location: {
      id: hit.location.id,
      code: hit.location.code,
      name: hit.location.name,
      kind: hit.location.kind,
      path: hit.location.pathText,
    },
    matched: hit.matched,
    lineCount: hit.lineCount,
    photoAddedAt: hit.photo?.addedAt ?? null,
  };
}

/** A storage box and a bag are named in words, not by their stored value. */
const KIND_WORDS: Partial<Record<TreeNode["kind"], string>> = {
  storage_box: "storage box",
  bag: "bag",
};

/** The description of a place, as every answer gives it: the first line of its notes. */
const DESCRIPTION_FIELD = z
  .string()
  .nullable()
  .describe(
    "The first line of the place's notes; on a storage box or a bag it is printed on its label.",
  );

/**
 * `- [B4K9QX] "<path>": "Power bank" (5 things listed; photo added 3 Nov 2026)`;
 * for a bag or a storage box the notes begin with the kind word:
 * `- [7K2Q9X] "<path>": "SD cards" (bag; 4 things listed; photo added 30 Nov 2026)`
 */
function placeHitLine(hit: LooseHit): string {
  const code = hit.location.code ? `[${hit.location.code}] ` : "";
  const notes = [
    KIND_WORDS[hit.location.kind] ?? null,
    `${plural(hit.lineCount, "thing")} listed`,
    photoNote(hit.photo?.addedAt ?? null),
  ].filter((note) => note !== null);
  return `- ${code}${quote(hit.location.pathText, 200)}: ${hit.matched.map((line) => quote(line)).join(", ")} (${notes.join("; ")})`;
}

type LoosePlace = {
  location: {
    id: string;
    code: string | null;
    name: string;
    kind: TreeNode["kind"];
    path: string;
  };
  lines: string[];
  photoAddedAt: string | null;
};

/**
 * The loose contents of a place and, when `recursive`, of every live place
 * beneath it: the place first, then the others by path. A place that is
 * archived, or inside an archived one, has none to show.
 */
async function looseContentsOf(
  db: ToolEnv["db"],
  place: {
    id: string;
    code: string | null;
    name: string;
    kind: TreeNode["kind"];
    pathText: string;
  },
  recursive: boolean,
): Promise<{ loose: LoosePlace[]; total: number }> {
  const beneath: TreeNode[] = [];
  if (recursive) {
    // The tree leaves out archived places and everything inside them, so a
    // place that is archived, or inside an archived one, is not found.
    const find = (nodes: TreeNode[]): TreeNode | undefined => {
      for (const node of nodes) {
        if (node.id === place.id) return node;
        const inside = find(node.children);
        if (inside) return inside;
      }
      return undefined;
    };
    const collect = (node: TreeNode) => {
      for (const child of node.children) {
        beneath.push(child);
        collect(child);
      }
    };
    const root = find(await getTree(db));
    if (root) collect(root);
  }
  const found = await getLooseFor(db, [place.id, ...beneath.map((n) => n.id)]);
  const shown = (contents: LooseContents | undefined) =>
    contents !== undefined &&
    (contents.lines.length > 0 || contents.photo !== null);
  const own = found.get(place.id);
  const loose: LoosePlace[] = [];
  if (shown(own) && own?.editable) {
    loose.push({
      location: {
        id: place.id,
        code: place.code,
        name: place.name,
        kind: place.kind,
        path: place.pathText,
      },
      lines: own.lines,
      photoAddedAt: own.photo?.addedAt ?? null,
    });
  }
  const withContents = beneath.filter((node) => shown(found.get(node.id)));
  const paths = await getPaths(
    db,
    withContents.map((node) => node.id),
  );
  const others = withContents
    .map((node) => {
      const contents = found.get(node.id) as LooseContents;
      return {
        location: {
          id: node.id,
          code: node.code,
          name: node.name,
          kind: node.kind,
          path: formatPath(paths.get(node.id) ?? []),
        },
        lines: contents.lines,
        photoAddedAt: contents.photo?.addedAt ?? null,
      };
    })
    .sort(
      (a, b) =>
        a.location.path.localeCompare(b.location.path) ||
        (a.location.id < b.location.id ? -1 : 1),
    );
  loose.push(...others);
  return { loose: loose.slice(0, MAX_LOOSE_PLACES), total: loose.length };
}

/** `- "<path>": "Power bank", "USB sticks" (photo added 3 Nov 2026)` */
function looseLine(place: LoosePlace): string {
  const things =
    place.lines.length > 0
      ? place.lines.map((line) => quote(line)).join(", ")
      : "no things listed";
  const note = photoNote(place.photoAddedAt);
  return `- ${quote(place.location.path, 200)}: ${things}${note ? ` (${note})` : ""}`;
}

type PlaceRow = { path: string; code: string | null; quantity: number };

const MAX_PLACES_IN_TEXT = 4;

/** One search hit as a line: one place keeps "in <place>", several are listed with their share. */
function searchLine(
  item: ReturnType<typeof summaryRow>,
  places: PlaceRow[],
): string {
  if (places.length <= 1) return itemLine(item);
  const spec = item.spec ? ` (${quote(item.spec)})` : "";
  const code = item.code ? `[${item.code}] ` : "";
  const flag = item.state === "ok" ? "" : ` ${item.state.toUpperCase()}`;
  const shown = places
    .slice(0, MAX_PLACES_IN_TEXT)
    .map((p) => `${p.quantity} in ${quote(p.path, 200)}`);
  const rest = places.length - shown.length;
  if (rest > 0)
    shown.push(`and ${rest} more ${rest === 1 ? "place" : "places"}`);
  return `- ${code}${quote(item.name)}${spec}: ${item.quantity} ${quote(item.unit, 40)}${flag}, in ${places.length} places: ${shown.join(", ")}`;
}

/** The size a reason names, quoted for the readable text. */
const reasonSize = (reason: AvailabilityLine["reason"]) =>
  reason?.size ? quote(reason.size) : "that size";

/** What makes a line ambiguous, and what to do about it. */
function ambiguousWhy(
  reason: AvailabilityLine["reason"],
  candidates: AvailabilityLine["candidates"],
  list: string,
): string {
  const settle =
    "If it is the right part, repeat this line with that itemId; if not, nothing in the inventory matches";
  const only = candidates.length === 1 ? candidates[0] : undefined;
  switch (reason?.kind) {
    case "size_not_carried":
      return only
        ? `the only close match is ${list}, but it does not carry the size ${reasonSize(reason)} the line names. ${settle}`
        : `${list} are close, but the first does not carry the size ${reasonSize(reason)} the line names. Repeat this line with the right itemId if one is the part`;
    case "other_dimension": {
      const size = reasonSize(reason);
      const count = "If the line meant a count, put it in quantity";
      return only
        ? `the only close match is ${list}, but its ${only.spec ? `spec ${quote(only.spec)}` : "spec"} has ${size} only as a later dimension (a thickness or a length), not as its size. ${settle}. ${count}`
        : `${list} have ${size} only as a later dimension of their spec (a thickness or a length), not as their size. Repeat this line with the right itemId if one is the part. ${count}`;
    }
    case "different_description":
      return only
        ? `the only close match is ${list}, which has the size or spec but a different description. ${settle}`
        : `${list} have the size or spec but a different description. Repeat this line with the right itemId if one is the part`;
    default:
      return `could be ${list}. Repeat this line with the right itemId`;
  }
}

/** What to try next when a line is missing and has nothing near it to show. */
function missingHint(reason: AvailabilityLine["reason"]): string {
  switch (reason?.kind) {
    case "unknown_item_id":
      return "Check the itemId (or short code), or describe the part in a query instead";
    case "unknown_product_code":
      return "Check the product code, or describe the part in a query instead";
    default:
      return "Try different words or add it with add_item";
  }
}

/** What makes a line missing. The first clause keeps the words Claude has been told to look for. */
function missingWhy(reason: AvailabilityLine["reason"]): string {
  switch (reason?.kind) {
    case "size_not_found":
      return reason.size
        ? `nothing in the inventory has that size (${quote(reason.size)})`
        : "nothing in the inventory has that size";
    case "unknown_item_id":
      return "no item has that itemId or short code";
    case "unknown_product_code":
      return "no item has that product code";
    default:
      return "nothing in the inventory matches the words of the line";
  }
}

export function registerReadTools(server: McpServer, env: ToolEnv): void {
  // --- search_parts ---------------------------------------------------------------
  defineTool(server, env, {
    name: "search_parts",
    title: "Search parts and tools",
    description:
      "Find parts and tools in the workshop inventory by name, size (e.g. 'M3 x 8'), material, short code, supplier product code or a barcode number from a packet that the owner has paired with an item (a UPC-A and its 13-digit form are one barcode). Use it first to answer 'do I have ...?' or 'where is ...?'. Returns how many are on hand and where. It also returns places whose loose contents match: things the owner keeps in a place and lists by name without counting, such as a power bank in a bin. For those, say where they are and that they are not counted; never give a quantity for them. A place hit may be a bag (kind bag): a place of mixed things inside a storage box. Say which box it is in; never give a quantity for it. For a whole bill of materials use check_availability instead.",
    scope: "read",
    inputSchema: z.object({
      query: z
        .string()
        .max(200)
        .optional()
        .describe(
          "Words to look for, e.g. 'M3 x 8 socket screw' or 'heat set insert'. Leave out to list everything.",
        ),
      kind: itemKindSchema
        .optional()
        .describe("Only parts (consumables) or only tools."),
      locationId: z
        .string()
        .max(100)
        .optional()
        .describe(
          "Only items stored in this place or anywhere beneath it. A place id or its short code.",
        ),
      state: stockStateSchema
        .optional()
        .describe("Only items that are low, out or ok."),
      limit: limitField,
      cursor: cursorField,
    }),
    outputSchema: z.object({
      items: z.array(
        itemSummarySchema.extend({
          locations: z
            .array(stockRowSchema)
            .describe(
              "Every place that holds it, most first. `location` is only the biggest one.",
            ),
        }),
      ),
      total: z.number().int().describe("All matches, not just this page."),
      nextCursor: z.string().nullable(),
      places: z
        .array(
          z.object({
            location: placeRefSchema,
            matched: z.array(z.string()),
            lineCount: z.number().int(),
            photoAddedAt: z.string().nullable(),
          }),
        )
        .describe(
          "Places whose loose contents match the query: things the owner keeps there and lists by name, without a count. Filled on the first page of a search with words and no kind or state; limited to locationId's subtree when one is given.",
        ),
    }),
    annotations: READ_ONLY,
    run: async (input, { db }) => {
      const place = input.locationId
        ? await requirePlace(db, input.locationId)
        : null;
      const result = await searchItems(db, {
        query: input.query,
        kind: input.kind,
        locationId: place?.id,
        state: input.state,
        limit: pageLimit(input.limit),
        cursor: input.cursor,
      });
      const placesByItem = await stockPlacesFor(
        db,
        result.items.map((i) => i.id),
      );
      const rows = result.items.map((item) => ({
        ...summaryRow(item),
        locations: placesByItem.get(item.id) ?? [],
      }));
      // Loose contents: only a first page of a search with words and nothing
      // that is about counted stock (a kind or a state).
      const looksForPlaces =
        (input.query ?? "").trim() !== "" &&
        input.kind === undefined &&
        input.state === undefined &&
        input.cursor === undefined;
      const hits = looksForPlaces
        ? await searchLooseContents(db, {
            query: input.query as string,
            locationId: place?.id,
            limit: MAX_PLACE_HITS,
          })
        : [];
      const places = hits.map(placeHit);
      const head =
        rows.length === 0
          ? places.length > 0
            ? "No counted item matches."
            : "Nothing matches. Try fewer or different words, a size like 'M3 x 8', or search without a filter."
          : `${rows.length} of ${plural(result.total, "match", "matches")}:`;
      const text = [
        head,
        ...rows.map((r) => searchLine(r, r.locations)),
        ...(places.length > 0
          ? [LOOSE_HEAD, ...hits.map((hit) => placeHitLine(hit))]
          : []),
      ].join("\n");
      return {
        data: {
          items: rows,
          total: result.total,
          nextCursor: result.nextCursor,
          places,
        },
        text: text + moreHint(result.nextCursor),
      };
    },
  });

  // --- get_item -------------------------------------------------------------------
  defineTool(server, env, {
    name: "get_item",
    title: "Get one item",
    description:
      "Full detail for one part or tool: every place it is stored with the quantity there, supplier links with pack size and price, its latest stock movements, and the barcodes remembered for it. Use it after search_parts when you need the exact places, or before changing stock.",
    scope: "read",
    inputSchema: z.object({
      idOrCode: z
        .string()
        .min(1)
        .max(100)
        .describe("The item id (UUID) or the short code printed on its label."),
    }),
    outputSchema: z.object({
      id: z.string(),
      code: z.string().nullable(),
      kind: itemKindSchema,
      name: z.string(),
      spec: z.string().nullable(),
      material: z.string().nullable(),
      category: z.string().nullable(),
      brand: z.string().nullable(),
      tags: z.array(z.string()),
      unit: z.string(),
      notes: z.string().nullable(),
      archived: z.boolean(),
      minQty: minQtyField,
      minQtyInForce: minQtyInForceField,
      picture: pictureField,
      quantity: z.number().int().describe("Total across every place."),
      state: stockStateSchema,
      stock: z.array(stockRowSchema),
      suppliers: z.array(supplierSchema.extend({ isPrimary: z.boolean() })),
      recentMovements: z.array(
        z.object({
          at: z.string().describe("ISO time."),
          delta: z.number().int(),
          reason: z.string(),
          locationPath: z.string(),
          note: z.string().nullable(),
        }),
      ),
      barcodes: z
        .array(z.string())
        .describe(
          "Barcodes from the item's packets that the owner paired with it; a scan of one finds it. Bindex never looks a barcode up anywhere.",
        ),
    }),
    annotations: READ_ONLY,
    run: async (input, { db }) => {
      const item = await findItem(db, input.idOrCode);
      if (!item) {
        throw new NotFoundError(`No item matches "${input.idOrCode}"`);
      }
      const data = {
        id: item.id,
        code: item.code,
        kind: item.kind,
        name: item.name,
        spec: item.spec,
        material: item.material,
        category: item.category,
        brand: item.brand,
        tags: item.tags,
        unit: item.unit,
        notes: item.notes,
        archived: item.archivedAt !== null,
        minQty: item.minQty,
        minQtyInForce: item.minQtyInForce,
        picture: pictureShown(item),
        quantity: item.quantity,
        state: item.state,
        stock: item.stock,
        suppliers: item.supplierLinks.map((link) => ({
          supplier: link.supplier,
          productName: link.productName,
          productCode: link.productCode,
          url: link.url,
          packQty: link.packQty,
          priceMinor: link.priceMinor,
          currency: link.currency ? link.currency.trim() : null,
          isPrimary: link.isPrimary,
        })),
        recentMovements: item.recentMovements.slice(0, 5).map((m) => ({
          at: m.createdAt.toISOString(),
          delta: m.delta,
          reason: m.reason,
          locationPath: m.locationPath,
          note: m.note,
        })),
        barcodes: item.barcodes.map((barcode) => barcode.text),
      };
      const places =
        data.stock.length === 0
          ? "  (not stored anywhere yet)"
          : data.stock
              .map((s) => `  - ${quote(s.path, 200)}: ${s.quantity}`)
              .join("\n");
      const phrase = minimumPhrase(data);
      const min = phrase ? `, ${phrase}` : "";
      const lines = [
        `${data.code ? `[${data.code}] ` : ""}${quote(data.name)}${data.spec ? ` (${quote(data.spec)})` : ""} - ${data.kind}, ${data.quantity} ${quote(data.unit, 40)} in total (${data.state}${min})`,
        "Stored in:",
        places,
      ];
      if (data.suppliers.length > 0) {
        lines.push(
          "Suppliers:",
          ...data.suppliers.map(
            (s) =>
              `  - ${quote(s.supplier)}${s.productCode ? ` ${quote(s.productCode, 100)}` : ""}${s.packQty ? `, pack of ${s.packQty}` : ""}: ${quote(s.url, 500)}`,
          ),
        );
      }
      if (data.barcodes.length > 0) {
        lines.push(
          `Barcodes: ${data.barcodes.map((text) => quote(text, 200)).join(", ")}.`,
        );
      }
      return { data, text: lines.join("\n") };
    },
  });

  // --- list_locations -------------------------------------------------------------
  defineTool(server, env, {
    name: "list_locations",
    title: "List places",
    description:
      "Browse the tree of places (rooms, cabinets, drawers, shelves, organiser boxes and their compartments, Gridfinity drawers and their bins, storage boxes and the bags in them) with how many items and how much stock each holds. Use it to find a place id or to see how the workshop is organised. Start with no arguments for the top level, then pass parentId to go deeper.",
    scope: "read",
    inputSchema: z.object({
      parentId: z
        .string()
        .max(100)
        .optional()
        .describe(
          "List the places beneath this one (id or short code). Leave out for the top level.",
        ),
      depth: z
        .number()
        .int()
        .min(1)
        .max(4)
        .optional()
        .describe("How many levels to include below the start. Default 1."),
      limit: limitField,
      cursor: cursorField,
    }),
    outputSchema: z.object({
      parent: placeRefSchema.nullable(),
      locations: z.array(
        z.object({
          id: z.string(),
          code: z.string().nullable(),
          name: z.string(),
          kind: locationKindSchema,
          path: z.string(),
          description: DESCRIPTION_FIELD,
          depth: z.number().int().describe("1 = directly beneath the start."),
          childCount: z.number().int(),
          itemCount: z
            .number()
            .int()
            .describe("Distinct items stored here or beneath."),
          totalQty: z.number().int(),
          lowOrOutCount: z.number().int(),
          grid: z
            .string()
            .nullable()
            .describe(
              "Rows x columns: an organiser box's compartments, or a drawer's Gridfinity units (6x9 is 9 units across and 6 front to back; a half unit is .5).",
            ),
          heightUnits: z
            .number()
            .int()
            .nullable()
            .describe(
              "A bin's height in Gridfinity units of 7 mm, when one is recorded.",
            ),
        }),
      ),
      total: z.number().int(),
      nextCursor: z.string().nullable(),
    }),
    annotations: READ_ONLY,
    run: async (input, { db }) => {
      const parent = input.parentId
        ? await requirePlace(db, input.parentId)
        : null;
      const tree = await getTree(db);
      let roots: TreeNode[] = tree;
      let prefix: string[] = [];
      if (parent) {
        const found = findNode(tree, parent.id);
        if (!found) {
          throw new NotFoundError(
            `The place "${input.parentId}" is archived, so it is not listed`,
          );
        }
        roots = found.children;
        prefix = parent.path.map((node) => node.name);
      }
      const maxDepth = input.depth ?? 1;
      const flat: {
        node: TreeNode;
        parent: TreeNode | null;
        depth: number;
        path: string;
      }[] = [];
      const walk = (
        nodes: TreeNode[],
        depth: number,
        trail: string[],
        above: TreeNode | null,
      ) => {
        for (const node of nodes) {
          const names = [...trail, node.name];
          flat.push({
            node,
            parent: above,
            depth,
            path: names.join(PATH_SEPARATOR),
          });
          if (depth < maxDepth) walk(node.children, depth + 1, names, node);
        }
      };
      walk(roots, 1, prefix, parent ? findNode(tree, parent.id) : null);
      const { page, total, nextCursor } = pageOf(
        flat,
        input.limit,
        input.cursor,
      );
      // A bin: a box with no grid in a drawer, shelf or other place that has one.
      const isBin = (node: TreeNode, above: TreeNode | null) =>
        above !== null &&
        node.kind === "box" &&
        gridKind(node) === null &&
        isBinGrid(above);
      const locations = page.map(({ node, parent: above, depth, path }) => ({
        id: node.id,
        code: node.code,
        name: node.name,
        kind: node.kind,
        path,
        depth,
        childCount: node.children.length,
        itemCount: node.itemCount,
        totalQty: node.totalQty,
        lowOrOutCount: node.lowOrOutCount,
        // A bin grid counts cells of 21 mm; the answer gives units, never cells.
        grid:
          node.gridRows !== null && node.gridCols !== null
            ? isBinGrid(node)
              ? gridUnitsRowsByCols(node.gridRows, node.gridCols)
              : `${node.gridRows}x${node.gridCols}`
            : null,
        heightUnits: node.heightUnits,
        description: firstNoteLine(node.notes),
        // Words for the text: what the place is, beyond its kind.
        words: KIND_WORDS[node.kind]
          ? `${KIND_WORDS[node.kind]}${
              firstNoteLine(node.notes)
                ? `, ${quote(firstNoteLine(node.notes) as string)}`
                : ""
            }`
          : isBin(node, above)
            ? binDescription(
                node.rowIdx === null || node.colIdx === null
                  ? null
                  : {
                      rowIdx: node.rowIdx,
                      colIdx: node.colIdx,
                      rowSpan: node.rowSpan,
                      colSpan: node.colSpan,
                    },
                node,
                node.heightUnits,
              )
            : isBinGrid(node) &&
                node.gridRows !== null &&
                node.gridCols !== null
              ? `${node.kind}, ${gridDescription(node.gridRows, node.gridCols)}`
              : node.kind,
      }));
      const head =
        locations.length === 0
          ? parent
            ? `${quote(parent.pathText, 200)} has no places beneath it. Use get_location_contents to see what is stored in it.`
            : "There are no places yet."
          : `${locations.length} of ${plural(total, "place")}${parent ? ` beneath ${quote(parent.pathText, 200)}` : " at the top level"}:`;
      const lines = locations.map(
        (l) =>
          `${"  ".repeat(l.depth - 1)}- ${l.code ? `[${l.code}] ` : ""}${quote(l.name)} (${l.words}): ${plural(l.itemCount, "item")}${l.lowOrOutCount ? `, ${l.lowOrOutCount} low or out` : ""}`,
      );
      return {
        data: {
          parent: parent
            ? {
                id: parent.id,
                code: parent.code,
                name: parent.name,
                kind: parent.kind,
                path: parent.pathText,
              }
            : null,
          locations: locations.map(({ words: _words, ...rest }) => rest),
          total,
          nextCursor,
        },
        text: [head, ...lines].join("\n") + moreHint(nextCursor),
      };
    },
  });

  // --- get_location_contents ------------------------------------------------------
  defineTool(server, env, {
    name: "get_location_contents",
    title: "What is in a place",
    description:
      "List the items stored in one place (a box, compartment, drawer, cabinet ...) with quantities. Use it to answer 'what is in Box 01?' or 'what is in the garage cabinet?'. It also lists the loose contents kept there: things listed by name, not counted. Set recursive to include everything in the places beneath it. For a storage box, pass recursive to see what each bag in it holds: each bag is a place with its own list.",
    scope: "read",
    inputSchema: z.object({
      idOrCode: z
        .string()
        .min(1)
        .max(100)
        .describe(
          "The place id (UUID) or the short code printed on its label.",
        ),
      recursive: z
        .boolean()
        .optional()
        .describe(
          "Include places beneath this one, e.g. every compartment of a box. Default false.",
        ),
      limit: limitField,
      cursor: cursorField,
    }),
    outputSchema: z.object({
      location: placeRefSchema.extend({ description: DESCRIPTION_FIELD }),
      items: z.array(
        z.object({
          itemId: z.string(),
          name: z.string(),
          spec: z.string().nullable(),
          kind: itemKindSchema,
          unit: z.string(),
          quantity: z.number().int().describe("How many are in this place."),
          minQty: minQtyField,
          minQtyInForce: minQtyInForceField,
          state: stockStateSchema,
          locationId: z.string(),
          path: z.string().describe("The exact place holding this stock."),
        }),
      ),
      total: z.number().int(),
      nextCursor: z.string().nullable(),
      loose: z
        .array(
          z.object({
            location: placeRefSchema,
            lines: z.array(z.string()),
            photoAddedAt: z.string().nullable(),
          }),
        )
        .describe(
          "Things the owner keeps here and lists by name, not counted: the place itself first when it has a list or a photo, then, with recursive, every place beneath it that has. At most 50.",
        ),
      looseTotal: z
        .number()
        .int()
        .describe(
          "How many places have loose contents, not just those listed.",
        ),
    }),
    annotations: READ_ONLY,
    run: async (input, { db }) => {
      const place = await requirePlace(db, input.idOrCode);
      const { loose, total: looseTotal } = await looseContentsOf(
        db,
        place,
        input.recursive ?? false,
      );
      const rows = await getContents(db, place.id, {
        recursive: input.recursive ?? false,
      });
      const { page, total, nextCursor } = pageOf(
        rows,
        input.limit,
        input.cursor,
      );
      // A bin's place on its drawer follows its name: ".../ Drawer 2 / Bin 3 (C1-C5)".
      const binPlaces = await binPlaceWords(
        db,
        page.map((row) => row.locationId),
      );
      const items = page.map((row) => {
        const at = binPlaces.get(row.locationId);
        return {
          itemId: row.itemId,
          name: row.name,
          spec: row.spec,
          kind: row.kind,
          unit: row.unit,
          quantity: row.qty,
          minQty: row.minQty,
          minQtyInForce: row.minQtyInForce,
          state: row.state,
          locationId: row.locationId,
          path: at?.place ? `${row.pathText} (${at.place})` : row.pathText,
        };
      });
      const head =
        items.length === 0
          ? loose.length > 0
            ? `${quote(place.pathText, 200)} holds no counted stock${input.recursive ? "" : " directly"}.`
            : `${quote(place.pathText, 200)} holds nothing${input.recursive ? "" : " directly; try recursive: true to include the places beneath it"}.`
          : `${items.length} of ${plural(total, "stock row")} in ${quote(place.pathText, 200)}:`;
      const lines = items.map(
        (i) =>
          `- ${quote(i.name)}${i.spec ? ` (${quote(i.spec)})` : ""}: ${i.quantity} ${quote(i.unit, 40)}${i.state === "ok" ? "" : ` ${i.state.toUpperCase()}`}${input.recursive ? ` in ${quote(i.path, 200)}` : ""}`,
      );
      return {
        data: {
          location: {
            id: place.id,
            code: place.code,
            name: place.name,
            kind: place.kind,
            path: place.pathText,
            description: firstNoteLine(place.notes),
          },
          items,
          total,
          nextCursor,
          loose,
          looseTotal,
        },
        text:
          [
            head,
            ...lines,
            ...(loose.length > 0
              ? [
                  LOOSE_HEAD,
                  ...loose.map(looseLine),
                  ...(looseTotal > loose.length
                    ? [`- and ${looseTotal - loose.length} more places`]
                    : []),
                ]
              : []),
          ].join("\n") + moreHint(nextCursor),
      };
    },
  });

  // --- check_availability ---------------------------------------------------------
  const lineSchema = z.object({
    itemId: z
      .string()
      .min(1)
      .max(100)
      .optional()
      .describe(
        "Exact item id from an earlier result, or the short code printed on its label.",
      ),
    productCode: z
      .string()
      .max(100)
      .optional()
      .describe("Supplier product code, e.g. AB012."),
    query: z
      .string()
      .max(500)
      .optional()
      .describe(
        "Free text such as 'M3 x 8 socket head screw' or 'M2 heat set insert'.",
      ),
    quantity: z
      .number()
      .int()
      .min(1)
      .max(MAX_QUANTITY)
      .describe("How many are needed in total for this line."),
    note: z
      .string()
      .max(500)
      .optional()
      .describe(
        "Free note echoed back, e.g. which part of the design needs it.",
      ),
  });
  defineTool(server, env, {
    name: "check_availability",
    title: "Check a bill of materials",
    description:
      "Bill-of-materials check: for each line (a part and how many are needed) say whether the workshop has enough, where it is, and for shortfalls what to reorder. Use it when the owner is designing something and asks 'do I have everything for this?'. Give each line an itemId, a productCode or a query; a count written in the query ('M3 washers x4', 'M3 inserts (10)', '4 off') is not a size, put the number in quantity; but a 'x N' after a number with a unit ('8mm x 3') is a dimension, a size the item must carry. A number and its unit are one size ('12 V', '100 uF', '2 m'), and a bare number is millimetres or no unit, so '12' is not '12 V'. Write a decimal with a point ('M2.5'): a comma between digits ('M2,5') is read as two sizes. A number that opens a line in front of a word may be a size of the part ('12 point socket' is not the '6 point' one, '4 jaw chuck' is not the '3 jaw' one), so put the count in quantity. When the check is not sure the answer is 'ambiguous' or 'missing', never 'ok': a wrong 'ok' sends the owner to build without the part. A line comes back 'ambiguous', with up to 3 candidates, when it could be one of several items, and also when exactly one item has the size or spec it names but a different description (asked for 'M3x23 bolt', the only M3x23 item is a 'Socket cap screw'), or when it lacks another size the line names: that is a possible match, not a miss. Words are strict: every word of the line must be a whole word of the item's name, material, category, brand or tags (or a letter-only token of its spec, such as the ZZ of '608-ZZ'), so 'M3 hex lock nut' is not the plain M3 hex nut, 'M3x12 countersunk head screw' is not the M3x12 button head screw and a misspelt word is not a fit; those lines are ambiguous with the item as a candidate. A size that is only a later dimension of an item's spec is not its size either: '3mm magnet' is not the '6×3 mm' disc magnet (reason other_dimension, the candidate is shown), while '6mm magnet' is. Look at the candidates and decide: if one is the part, repeat the line with its itemId; if none is, tell the owner there is no such part. `reason` says why a line is ambiguous or missing. Only 'missing' means nothing in the inventory matches: a line is never matched to an item of another size, so for 'M3x8 screw' when only an M3x23 exists it is 'missing', and the candidates it carries are the nearest items by name, NOT matches (say 'no M3x8, but there is an M3x23'). Does not change stock.",
    scope: "read",
    inputSchema: z.object({
      lines: z
        .array(lineSchema)
        .min(1)
        .max(50)
        .describe(
          "What is needed. At most 50 lines per call; split longer lists.",
        ),
    }),
    outputSchema: z.object({
      summary: z.object({
        ok: z.number().int(),
        short: z.number().int(),
        missing: z.number().int(),
        ambiguous: z.number().int(),
        total: z.number().int(),
      }),
      lines: z.array(
        z.object({
          index: z.number().int().describe("Position in the request, from 0."),
          status: z.enum(["ok", "short", "missing", "ambiguous"]),
          query: z.string().nullable(),
          productCode: z.string().nullable(),
          requestedItemId: z
            .string()
            .nullable()
            .describe(
              "The itemId the request gave, whether or not it matched an item.",
            ),
          note: z.string().nullable(),
          itemId: z.string().nullable(),
          code: z.string().nullable(),
          name: z.string().nullable(),
          spec: z.string().nullable(),
          need: z.number().int(),
          totalNeed: z
            .number()
            .int()
            .describe("Need summed over every line that matched this item."),
          have: z.number().int().describe("On hand in every place."),
          shortBy: z.number().int().nullable().describe("Only when short."),
          locations: z
            .array(
              z.object({
                path: z.string(),
                code: z.string().nullable(),
                quantity: z.number().int(),
              }),
            )
            .describe("Up to 5 places, most stock first."),
          candidates: z
            .array(
              z.object({
                itemId: z.string(),
                code: z.string().nullable(),
                name: z.string(),
                spec: z.string().nullable(),
                quantity: z.number().int(),
                path: z.string().nullable(),
              }),
            )
            .describe(
              "Up to 3. On an 'ambiguous' line: possible matches. On a 'missing' line: the nearest items by name, NOT matches (nothing has the size the line names). Empty otherwise.",
            ),
          reason: availabilityReasonSchema,
          reorder: z
            .object({
              url: z.string(),
              productCode: z.string().nullable(),
              packQty: z.number().int().nullable(),
              packsToBuy: z.number().int().nullable(),
            })
            .nullable(),
        }),
      ),
    }),
    annotations: READ_ONLY,
    run: async (input, { db }) => {
      // An itemId may be an id or a short code: the service resolves both, and
      // one that matches nothing makes that line "missing", not an error.
      const result = await checkAvailability(db, { lines: input.lines });
      const rows = result.lines.map((line) => {
        const shortBy =
          line.status === "short" ? line.totalNeed - line.have : null;
        return {
          index: line.index,
          status: line.status,
          query: line.query,
          productCode: line.productCode,
          requestedItemId: line.requestedItemId,
          note: line.note,
          itemId: line.itemId,
          code: line.code,
          name: line.name,
          spec: line.spec,
          need: line.need,
          totalNeed: line.totalNeed,
          have: line.have,
          shortBy,
          locations: line.locations.slice(0, 5),
          candidates: line.candidates,
          reason: line.reason,
          reorder: line.reorder,
        };
      });
      const s = result.summary;
      const head = `${s.ok} ok, ${s.short} short, ${s.missing} missing, ${s.ambiguous} ambiguous (of ${s.total} lines).`;
      const text = rows.map((line) => {
        const label =
          line.name !== null
            ? `${quote(line.name)}${line.spec ? ` (${quote(line.spec)})` : ""}`
            : quote(
                line.query ?? line.productCode ?? line.requestedItemId ?? "?",
              );
        const where =
          line.locations.length > 0
            ? ` in ${line.locations.map((l) => `${quote(l.path, 200)} (${l.quantity})`).join(", ")}`
            : "";
        switch (line.status) {
          case "ok":
            return `OK ${label}: need ${line.need}, have ${line.have}${where}`;
          case "short": {
            const buy = line.reorder
              ? `. Reorder${line.reorder.packsToBuy ? ` ${plural(line.reorder.packsToBuy, "pack")}` : ""}: ${quote(line.reorder.url, 500)}`
              : ". No supplier link on file";
            return `SHORT ${label}: need ${line.totalNeed}, have ${line.have} (short by ${line.shortBy})${where}${buy}`;
          }
          case "ambiguous": {
            const list = line.candidates
              .map(
                (c) =>
                  `${quote(c.name)}${c.spec ? ` (${quote(c.spec)})` : ""} [itemId ${c.itemId}]`,
              )
              .join("; ");
            return `AMBIGUOUS ${label}: ${ambiguousWhy(line.reason, line.candidates, list)}`;
          }
          default: {
            const why = missingWhy(line.reason);
            if (line.candidates.length === 0) {
              return `MISSING ${label}: ${why}. ${missingHint(line.reason)}`;
            }
            const near = line.candidates
              .map(
                (c) =>
                  `${quote(c.name)}${c.spec ? ` (${quote(c.spec)})` : ""}, ${c.quantity} in stock [itemId ${c.itemId}]`,
              )
              .join("; ");
            return `MISSING ${label}: ${why}. Nearest: ${near}`;
          }
        }
      });
      return {
        data: { summary: result.summary, lines: rows },
        text: [head, ...text].join("\n"),
      };
    },
  });

  // --- low_stock ------------------------------------------------------------------
  defineTool(server, env, {
    name: "low_stock",
    title: "Low and empty stock",
    description:
      "Items at or below their minimum in force, worst first: their own minimum, or for a part with none the default minimum set in Settings. Use it for 'what am I running out of?'. Items with no minimum in force are never listed. For supplier links and pack counts use reorder_list.",
    scope: "read",
    inputSchema: z.object({ limit: limitField }),
    outputSchema: z.object({
      items: z.array(
        z.object({
          itemId: z.string(),
          code: z.string().nullable(),
          name: z.string(),
          spec: z.string().nullable(),
          unit: z.string(),
          quantity: z.number().int(),
          minQty: minQtyField,
          minQtyInForce: z
            .number()
            .int()
            .describe(
              "The minimum its state is judged on: minQty, or for a part with none the default minimum when one is set in Settings.",
            ),
          state: stockStateSchema,
        }),
      ),
      truncated: z
        .boolean()
        .describe("True when more items are low than are shown here."),
    }),
    annotations: READ_ONLY,
    run: async (input, { db }) => {
      const size = pageLimit(input.limit);
      const rows = await lowStock(db, { limit: size + 1 });
      const items = rows.slice(0, size);
      const truncated = rows.length > size;
      const head =
        items.length === 0
          ? "Nothing is at or below its minimum."
          : `${plural(items.length, "item")} at or below minimum${truncated ? " (more exist; use reorder_list to page through all of them)" : ""}:`;
      const lines = items.map(
        (i) =>
          `- ${quote(i.name)}${i.spec ? ` (${quote(i.spec)})` : ""}: ${i.quantity} ${quote(i.unit, 40)}, ${minimumPhrase(i)} (${i.state})`,
      );
      return { data: { items, truncated }, text: [head, ...lines].join("\n") };
    },
  });

  // --- reorder_list ---------------------------------------------------------------
  defineTool(server, env, {
    name: "reorder_list",
    title: "Reorder list",
    description:
      "What to buy: items at or below their minimum in force (their own, or for a part with none the default minimum; or every item when onlyLow is false) with the primary supplier link, pack size and how many packs to order. Use it for 'what should I order?'. Lines without a supplier link are kept so they can be fixed.",
    scope: "read",
    inputSchema: z.object({
      onlyLow: z
        .boolean()
        .optional()
        .describe(
          "Only items at or below their minimum in force. Default true.",
        ),
      limit: limitField,
      cursor: cursorField,
    }),
    outputSchema: z.object({
      lines: z.array(
        z.object({
          itemId: z.string(),
          code: z.string().nullable(),
          name: z.string(),
          spec: z.string().nullable(),
          unit: z.string(),
          quantity: z.number().int(),
          minQty: minQtyField,
          minQtyInForce: minQtyInForceField,
          state: stockStateSchema,
          packQty: z.number().int().nullable(),
          packsToBuy: z
            .number()
            .int()
            .nullable()
            .describe(
              "Null when no pack size is known; 0 when above the minimum in force.",
            ),
          supplier: supplierSchema.nullable(),
        }),
      ),
      total: z.number().int(),
      nextCursor: z.string().nullable(),
    }),
    annotations: READ_ONLY,
    run: async (input, { db }) => {
      const all = await reorderList(db, { onlyLow: input.onlyLow ?? true });
      const { page, total, nextCursor } = pageOf(
        all,
        input.limit,
        input.cursor,
      );
      const head =
        page.length === 0
          ? "Nothing needs reordering."
          : `${page.length} of ${plural(total, "line")} to reorder:`;
      const lines = page.map(
        (l) =>
          `- ${quote(l.name)}${l.spec ? ` (${quote(l.spec)})` : ""}: ${l.quantity} ${quote(l.unit, 40)}${minimumPhrase(l) ? `, ${minimumPhrase(l)}` : ""}${l.packsToBuy ? `, buy ${plural(l.packsToBuy, "pack")}` : ""}${l.supplier ? ` - ${quote(l.supplier.url, 500)}` : " - no supplier link"}`,
      );
      return {
        data: { lines: page, total, nextCursor },
        text: [head, ...lines].join("\n") + moreHint(nextCursor),
      };
    },
  });
}

function findNode(nodes: TreeNode[], id: string): TreeNode | null {
  for (const node of nodes) {
    if (node.id === id) return node;
    const inner = findNode(node.children, id);
    if (inner) return inner;
  }
  return null;
}
