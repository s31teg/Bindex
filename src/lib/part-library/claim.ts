import { z } from "zod";
import { type Namer, shapeProblems } from "./issues";

/**
 * A barcode claim: "this barcode is a pack of this part". Reserved: the format
 * is fixed early and nothing uses it yet. The key is a
 * barcode as Bindex keys it (14 digits, `barcodeKey`).
 */
export const CLAIM_FORMAT = 1;

export const claimSchema = z.strictObject({
  format: z.literal(CLAIM_FORMAT),
  key: z.string().regex(/^[0-9]{14}$/),
  part: z.string().regex(/^[a-z][a-z0-9-]{2,39}$/),
  size: z.string().min(1).max(24),
  material: z.string().min(1).max(30),
  count: z.int().min(1).max(100_000),
});

const CLAIM_FIELDS: Readonly<Record<string, string>> = {
  format: "Format",
  key: "Barcode",
  part: "Part",
  size: "Size",
  material: "Material",
  count: "Count",
};

const claimFieldName: Namer = (path) => {
  const head = path[0];
  return head === undefined
    ? "Claim"
    : (CLAIM_FIELDS[String(head)] ?? String(head));
};

/** True when `soldAs` is a key anywhere in the value. */
function hasSoldAs(value: unknown, depth = 0): boolean {
  if (depth > 8 || typeof value !== "object" || value === null) return false;
  if (Array.isArray(value)) return value.some((v) => hasSoldAs(v, depth + 1));
  return Object.entries(value).some(
    ([key, item]) => key === "soldAs" || hasSoldAs(item, depth + 1),
  );
}

/**
 * Whether a value has the shape of a claim. `soldAs`, anywhere in it, is
 * refused with its own words: where to buy is reserved until it is decided.
 */
export function checkClaimShape(
  value: unknown,
): { ok: true } | { ok: false; text: string } {
  if (hasSoldAs(value))
    return { ok: false, text: "soldAs is not accepted yet." };
  const parsed = claimSchema.safeParse(value);
  if (parsed.success) return { ok: true };
  const first = shapeProblems(parsed.error, value, claimFieldName, "claim")[0];
  return { ok: false, text: first?.text ?? "This is not a claim." };
}
