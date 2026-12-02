import "server-only";
import { z } from "zod";
import { ITEM_KINDS } from "@/lib/domain";
import { decodeFormPicture } from "@/lib/picture-choice/field";
import { PICTURE_REFUSED } from "@/lib/picture-choice/words";
import { formatSpec } from "@/lib/spec";
import type { ActionContext } from "@/server/actions";
import { isAppError, NotFoundError, ValidationError } from "@/server/errors";
import {
  createItem,
  getItem,
  type ItemDetail,
  updateItem,
} from "@/server/services/items";
import { promoteLooseLine } from "@/server/services/loose-contents";
import {
  assignLocation,
  moveStock,
  unassignLocation,
} from "@/server/services/stock";
import {
  addSupplierLink,
  updateSupplierLink,
} from "@/server/services/suppliers";

/**
 * What saving the add and edit form does, apart from reading the request and
 * redirecting: the schema for the posted fields and the two handlers.
 */

const WHOLE = "Enter a whole number, like 20.";

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer.`)
    .transform((value) => (value === "" ? null : value));

/** A whole number from a text field, or null when it is empty. */
const whole = (min: number) =>
  z
    .string()
    .trim()
    .transform((value, ctx) => {
      if (value === "") return null;
      const n = /^\d{1,10}$/.test(value) ? Number(value) : Number.NaN;
      if (!Number.isSafeInteger(n) || n < min) {
        ctx.addIssue({
          code: "custom",
          message: min > 0 ? "Enter a whole number above 0, like 20." : WHOLE,
        });
        return z.NEVER;
      }
      return n;
    });

export const itemFormSchema = z
  .object({
    /** Present when editing. */
    itemId: z
      .string()
      .trim()
      .transform((value) => value || null)
      .pipe(z.string().uuid().nullable()),
    kind: z.enum(ITEM_KINDS),
    name: z
      .string()
      .trim()
      .min(1, "Enter a name.")
      .max(200, "Use 200 characters or fewer."),
    /** Typed on a phone keyboard as "M5x1"; stored as "M5×1". */
    spec: text(200).transform((value) =>
      value === null ? null : formatSpec(value),
    ),
    material: text(200),
    category: text(200),
    notes: text(5000),
    minQty: whole(0),
    /** Where it lives: a place's id. */
    locationId: z
      .string()
      .trim()
      .transform((value) => value || null)
      .pipe(z.string().uuid("Choose a place from the list.").nullable()),
    /** The starting quantity (a new item only). */
    quantity: whole(0),
    bagged: z.string().transform((value) => value === "on"),
    labelQty: whole(1),
    supplierUrl: text(2000),
    supplierName: text(200),
    productName: text(500),
    productCode: text(100),
    packQty: whole(1),
    /** A new item only: the barcode of the packet Put away did not know. */
    barcode: text(200),
    /**
     * The picture the owner chose: undefined when it was not touched (a new
     * item stores none, an edit leaves what is stored), null for "Bindex
     * decides", or a choice the picture route would answer.
     */
    picture: z
      .string()
      .trim()
      .transform((text, ctx) => {
        const decoded = decodeFormPicture(text);
        if (!decoded.ok) {
          ctx.addIssue({ code: "custom", message: PICTURE_REFUSED });
          return z.NEVER;
        }
        return decoded.value;
      }),
  })
  .superRefine((data, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    if (data.kind === "part" && data.bagged && data.labelQty === null) {
      issue("labelQty", "Enter how many are in the bag, like 20.");
    }
    if ((data.quantity ?? 0) > 0 && !data.locationId && !data.itemId) {
      issue("locationId", "Choose where it lives to start with a quantity.");
    }
    const storeFields = [
      data.productName,
      data.productCode,
      data.packQty,
      data.supplierName,
    ];
    if (storeFields.some((value) => value !== null) && !data.supplierUrl) {
      issue(
        "supplierUrl",
        "Add the store address, or clear the other store fields.",
      );
    }
  });
export type ItemFormData = z.output<typeof itemFormSchema>;

/** The supplier link the form describes, or undefined when no address was given. */
function storeLink(data: ItemFormData) {
  if (!data.supplierUrl) return undefined;
  return {
    url: data.supplierUrl,
    productName: data.productName,
    productCode: data.productCode,
    packQty: data.packQty,
    ...(data.supplierName ? { supplier: data.supplierName } : {}),
  };
}

/** Fields shared by creating and editing; a tool has no minimum, no bag and no chosen picture. */
function itemFields(data: ItemFormData) {
  const part = data.kind === "part";
  return {
    kind: data.kind,
    name: data.name,
    spec: data.spec,
    material: data.material,
    category: data.category,
    notes: data.notes,
    minQty: part ? data.minQty : null,
    labelQty: part && data.bagged ? data.labelQty : null,
    pictureChoice: part ? data.picture : null,
  };
}

/** The line of a place's loose contents a new item is made from. */
export type LooseLine = { locationId: string; line: string };

/** The line of a place's list the form was opened from (the hidden fields beside `fromPlace`). */
const looseLineSchema = z.object({
  locationId: z.uuid(),
  line: z.string().trim().min(1).max(200),
});

/** The line named by the form's two hidden fields, or undefined when it names none. */
export function looseLineFromForm(formData: FormData): LooseLine | undefined {
  const parsed = looseLineSchema.safeParse({
    locationId: formData.get("fromLoosePlace"),
    line: formData.get("fromLooseLine"),
  });
  return parsed.success ? parsed.data : undefined;
}

/**
 * Creates the item. Given `looseLine`, the item is made from that line of a
 * place's loose contents: the line leaves the list in the same transaction. The
 * place the form chose is where the item lives, whatever place the line was on.
 */
export async function createItemHandler(
  data: ItemFormData,
  { db, actor }: ActionContext,
  options: { looseLine?: LooseLine } = {},
) {
  const input = {
    ...itemFields(data),
    placement: data.locationId
      ? { locationId: data.locationId, quantity: data.quantity ?? 0 }
      : undefined,
    supplier: storeLink(data),
  };
  const item = options.looseLine
    ? await promoteLooseLine(db, input, options.looseLine, actor)
    : await createItem(
        db,
        input,
        actor,
        data.barcode ? { barcodes: [data.barcode], barcodeSource: "scan" } : {},
      ).catch((error: unknown) => {
        // A barcode that is refused is the form's own error, in the sentence the service gave.
        if (isAppError(error) && error.details?.field === "barcodes") {
          throw new ValidationError(error.message, {
            details: {
              field: "barcode",
              issues: [{ path: "barcode", message: error.message }],
            },
          });
        }
        throw error;
      });
  return { id: item.id, code: item.code };
}

/** Puts the item where the form says. Only an item with at most one place can be placed from here. */
async function replace(
  { db, actor }: ActionContext,
  item: ItemDetail,
  locationId: string | null,
) {
  if (!locationId || item.stock.length > 1) return;
  const current = item.stock[0];
  if (!current) {
    await assignLocation(db, item.id, locationId);
    return;
  }
  if (current.locationId === locationId) return;
  if (current.quantity === 0) {
    await assignLocation(db, item.id, locationId);
    await unassignLocation(db, item.id, current.locationId);
    return;
  }
  await moveStock(
    db,
    {
      itemId: item.id,
      fromLocationId: current.locationId,
      toLocationId: locationId,
      quantity: current.quantity,
      removeEmptySource: true,
    },
    actor,
  );
}

export async function updateItemHandler(
  data: ItemFormData,
  context: ActionContext,
) {
  const { db } = context;
  if (!data.itemId) throw new NotFoundError("Item not found");
  const before = await getItem(db, data.itemId);
  await updateItem(db, data.itemId, itemFields(data));
  await replace(context, before, data.locationId);
  const link = storeLink(data);
  if (link) {
    const primary = before.supplierLinks[0];
    if (primary) await updateSupplierLink(db, primary.id, link);
    else await addSupplierLink(db, data.itemId, link);
  }
  const after = await getItem(db, data.itemId);
  return { id: after.id, code: after.code };
}
