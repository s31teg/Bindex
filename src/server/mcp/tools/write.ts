import "server-only";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { ValidationError } from "@/server/errors";
import { createItem, getItem } from "@/server/services/items";
import { adjustStock, MAX_QUANTITY, moveStock } from "@/server/services/stock";
import { defineTool, quote, type ToolEnv } from "../kit";
import { requireItemId, requirePlace } from "./refs";
import { itemKindSchema, stockStateSchema } from "./schemas";

const idempotencyKeyField = z
  .string()
  .regex(
    /^[A-Za-z0-9._~:-]{1,128}$/,
    "1-128 characters: letters, digits and . _ ~ : -",
  )
  .describe(
    "A unique key you invent for this one change (1-128 characters: letters, digits and . _ ~ : -), for example 'bracket-v2-print-1'. If you retry after an error or a timeout, send the SAME key and the change is applied once. Use a NEW key for every genuinely new change.",
  );

const WRITE_HINTS = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

export function registerWriteTools(server: McpServer, env: ToolEnv): void {
  // --- adjust_stock ---------------------------------------------------------------
  defineTool(server, env, {
    name: "adjust_stock",
    title: "Adjust stock",
    description:
      "Record that parts were used up, received or corrected: adds delta (positive or negative) to the quantity in one place and writes it to the stock ledger. Use reason 'consume' when parts were used (negative delta), 'receive' when an order arrived (positive delta), 'adjust' for a correction. Only call it when the owner asked you to record usage. If the item is stored in several places, pass locationId (the error lists them). Safe to retry with the same idempotencyKey.",
    scope: "write",
    inputSchema: z.object({
      itemId: z
        .string()
        .min(1)
        .max(100)
        .describe("The item id (UUID) or its short code."),
      locationId: z
        .string()
        .max(100)
        .optional()
        .describe(
          "The place to change (id or short code). May be left out only when the item is stored in exactly one place.",
        ),
      delta: z
        .number()
        .int()
        .min(-MAX_QUANTITY)
        .max(MAX_QUANTITY)
        .refine((value) => value !== 0, "delta must not be 0")
        .describe(
          "Change in quantity: negative removes (e.g. -6 when six were used), positive adds. Never 0.",
        ),
      reason: z
        .enum(["consume", "receive", "adjust"])
        .describe(
          "consume = used up (negative delta), receive = arrived (positive delta), adjust = correction (either sign).",
        ),
      note: z
        .string()
        .max(500)
        .optional()
        .describe(
          "Optional note kept with the movement, e.g. the project name.",
        ),
      idempotencyKey: idempotencyKeyField,
    }),
    outputSchema: z.object({
      movementId: z.number().int(),
      itemId: z.string(),
      itemName: z.string(),
      locationId: z.string(),
      locationPath: z.string(),
      delta: z.number().int(),
      reason: z.string(),
      quantityAtLocation: z
        .number()
        .int()
        .describe("Left in that place afterwards."),
      totalQuantity: z.number().int().describe("Left in every place together."),
      state: stockStateSchema,
      replayed: z
        .boolean()
        .describe(
          "True when this idempotencyKey was already applied; nothing new was written.",
        ),
    }),
    annotations: WRITE_HINTS,
    run: async (input, { db, principal }) => {
      const itemId = await requireItemId(db, input.itemId);
      const place = input.locationId
        ? await requirePlace(db, input.locationId)
        : null;
      const result = await adjustStock(
        db,
        {
          itemId,
          locationId: place?.id,
          delta: input.delta,
          reason: input.reason,
          note: input.note,
          idempotencyKey: input.idempotencyKey,
        },
        principal.label,
      );
      const item = await getItem(db, itemId);
      const row = item.stock.find(
        (s) => s.locationId === result.movement.locationId,
      );
      const path = row?.path ?? place?.pathText ?? "?";
      const name = item.spec
        ? `${quote(item.name)} (${quote(item.spec)})`
        : quote(item.name);
      const verb = result.movement.delta < 0 ? "Removed" : "Added";
      const text = result.replayed
        ? `Already recorded (same idempotencyKey), nothing changed: ${name} has ${result.quantity} in ${quote(path, 200)}, ${item.quantity} in total.`
        : `${verb} ${Math.abs(result.movement.delta)} ${result.movement.delta < 0 ? "from" : "to"} ${quote(path, 200)}: ${name} now has ${result.quantity} there, ${item.quantity} in total (${item.state}).`;
      return {
        data: {
          movementId: result.movement.id,
          itemId,
          itemName: item.name,
          locationId: result.movement.locationId,
          locationPath: path,
          delta: result.movement.delta,
          reason: result.movement.reason,
          quantityAtLocation: result.quantity,
          totalQuantity: item.quantity,
          state: item.state,
          replayed: result.replayed,
        },
        text,
      };
    },
  });

  // --- move_stock -----------------------------------------------------------------
  defineTool(server, env, {
    name: "move_stock",
    title: "Move stock between places",
    description:
      "Move a quantity of one item from one place to another (for example from a bag in the drawer to a box compartment). Both halves are recorded together or not at all. Only call it when the owner asked for it. Safe to retry with the same idempotencyKey.",
    scope: "write",
    inputSchema: z.object({
      itemId: z
        .string()
        .min(1)
        .max(100)
        .describe("The item id (UUID) or its short code."),
      fromLocationId: z
        .string()
        .min(1)
        .max(100)
        .describe(
          "The place to take it from (id or short code). It must hold enough.",
        ),
      toLocationId: z
        .string()
        .min(1)
        .max(100)
        .describe("The place to put it in (id or short code)."),
      quantity: z
        .number()
        .int()
        .min(1)
        .max(MAX_QUANTITY)
        .describe("How many to move. At least 1."),
      idempotencyKey: idempotencyKeyField,
    }),
    outputSchema: z.object({
      transferId: z.string(),
      itemId: z.string(),
      itemName: z.string(),
      quantity: z.number().int(),
      from: z.object({
        locationId: z.string(),
        path: z.string(),
        quantity: z.number().int().describe("Left there afterwards."),
      }),
      to: z.object({
        locationId: z.string(),
        path: z.string(),
        quantity: z.number().int().describe("There afterwards."),
      }),
      replayed: z.boolean(),
    }),
    annotations: WRITE_HINTS,
    run: async (input, { db, principal }) => {
      const itemId = await requireItemId(db, input.itemId);
      const from = await requirePlace(db, input.fromLocationId);
      const to = await requirePlace(db, input.toLocationId);
      const result = await moveStock(
        db,
        {
          itemId,
          fromLocationId: from.id,
          toLocationId: to.id,
          quantity: input.quantity,
          idempotencyKey: input.idempotencyKey,
        },
        principal.label,
      );
      const item = await getItem(db, itemId);
      const data = {
        transferId: result.transferId,
        itemId,
        itemName: item.name,
        quantity: result.quantity,
        from: {
          locationId: from.id,
          path: from.pathText,
          quantity: result.from.quantity,
        },
        to: {
          locationId: to.id,
          path: to.pathText,
          quantity: result.to.quantity,
        },
        replayed: result.replayed,
      };
      const text = result.replayed
        ? `Already recorded (same idempotencyKey), nothing changed: ${result.quantity} x ${quote(item.name)} was moved from ${quote(from.pathText, 200)} to ${quote(to.pathText, 200)}.`
        : `Moved ${result.quantity} x ${quote(item.name)} from ${quote(from.pathText, 200)} (${data.from.quantity} left) to ${quote(to.pathText, 200)} (${data.to.quantity} there now).`;
      return { data, text };
    },
  });

  // --- add_item -------------------------------------------------------------------
  defineTool(server, env, {
    name: "add_item",
    title: "Add a part or tool",
    description:
      "Create a new part or tool, optionally with where it is stored, how many there are, a reorder minimum and a supplier link. Call search_parts first so you do not create a duplicate. Only call it when the owner asked for it. Not idempotent: calling it twice creates two items. The new item gets a short code that can be printed with print_label.",
    scope: "write",
    inputSchema: z.object({
      kind: itemKindSchema.describe(
        "part = consumable counted in pieces (screws, inserts); tool = an individual tool.",
      ),
      name: z
        .string()
        .min(1)
        .max(200)
        .describe("What it is, e.g. 'Socket head cap screw'."),
      spec: z
        .string()
        .max(200)
        .optional()
        .describe(
          "Size or specification, e.g. 'M3 x 8'. Used to match bill-of-materials lines.",
        ),
      material: z.string().max(200).optional().describe("e.g. 'Stainless A2'."),
      category: z.string().max(200).optional().describe("e.g. 'Screws'."),
      locationId: z
        .string()
        .max(100)
        .optional()
        .describe(
          "Where it is stored (place id or short code). Needed when you give a quantity.",
        ),
      quantity: z
        .number()
        .int()
        .min(0)
        .max(MAX_QUANTITY)
        .optional()
        .describe(
          "How many are in that place now. 0 means it lives there but is empty. Needs locationId. Default 0.",
        ),
      minQty: z
        .number()
        .int()
        .min(0)
        .max(MAX_QUANTITY)
        .optional()
        .describe(
          "Minimum: low when the total falls to this or below. Leave it out and a part follows the default minimum, if one is set; 0 means never low.",
        ),
      supplier: z
        .object({
          supplier: z
            .string()
            .max(200)
            .optional()
            .describe("Shop name. Defaults to the owner's usual supplier."),
          productName: z
            .string()
            .max(500)
            .optional()
            .describe("The shop's product title."),
          productCode: z
            .string()
            .max(100)
            .optional()
            .describe("The shop's product code."),
          url: z
            .string()
            .max(2000)
            .describe("The product page address (http or https)."),
          packQty: z
            .number()
            .int()
            .min(1)
            .max(1_000_000)
            .optional()
            .describe("Pieces per pack."),
          priceMinor: z
            .number()
            .int()
            .min(0)
            .max(2_000_000_000)
            .optional()
            .describe("Price per pack in minor units (pence, cents)."),
          currency: z
            .string()
            .max(3)
            .optional()
            .describe("Three-letter currency code, e.g. GBP."),
        })
        .optional()
        .describe("Where to reorder it."),
    }),
    outputSchema: z.object({
      id: z.string(),
      code: z.string().nullable(),
      kind: itemKindSchema,
      name: z.string(),
      spec: z.string().nullable(),
      quantity: z.number().int(),
      location: z.string().nullable(),
      state: stockStateSchema,
      hasSupplierLink: z.boolean(),
    }),
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    run: async (input, { db, principal }) => {
      if (input.quantity !== undefined && !input.locationId) {
        throw new ValidationError(
          "quantity needs a locationId to say where those are stored. Pass locationId (list_locations finds places) or leave quantity out",
        );
      }
      const place = input.locationId
        ? await requirePlace(db, input.locationId)
        : null;
      const created = await createItem(
        db,
        {
          kind: input.kind,
          name: input.name,
          spec: input.spec,
          material: input.material,
          category: input.category,
          minQty: input.minQty,
          placement: place
            ? { locationId: place.id, quantity: input.quantity ?? 0 }
            : undefined,
          supplier: input.supplier,
        },
        principal.label,
      );
      const where = created.stock[0]?.path ?? null;
      const data = {
        id: created.id,
        code: created.code,
        kind: created.kind,
        name: created.name,
        spec: created.spec,
        quantity: created.quantity,
        location: where,
        state: created.state,
        hasSupplierLink: created.supplierLinks.length > 0,
      };
      const text = `Added ${created.kind} ${created.code ? `[${created.code}] ` : ""}${quote(created.name)}${created.spec ? ` (${quote(created.spec)})` : ""}${where ? `: ${created.quantity} in ${quote(where, 200)}` : " (no place yet)"}. Item id ${created.id}.`;
      return { data, text };
    },
  });
}
