import "server-only";
import { eq } from "drizzle-orm";
import { generateCode, parseCode } from "@/lib/codes";
import { publicCodes } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { ConflictError } from "@/server/errors";

/**
 * Short codes: the identifier printed on labels and carried in QR codes.
 * `public_codes` maps a code to exactly one item or location.
 */

export type CodeTarget = { itemId: string } | { locationId: string };

export type ResolvedCode =
  | { code: string; type: "item"; itemId: string }
  | { code: string; type: "location"; locationId: string };

/** How many random codes to try before giving up. A collision is a ~1e-9 event. */
const MAX_ATTEMPTS = 10;

function targetColumn(target: CodeTarget) {
  return "itemId" in target
    ? { column: publicCodes.itemId, id: target.itemId }
    : { column: publicCodes.locationId, id: target.locationId };
}

/** The code already assigned to an item or location, if any. */
export async function getCodeFor(
  db: Database,
  target: CodeTarget,
): Promise<string | null> {
  const { column, id } = targetColumn(target);
  const [row] = await db
    .select({ code: publicCodes.code })
    .from(publicCodes)
    .where(eq(column, id));
  return row?.code ?? null;
}

/**
 * Gives an item or location its code and returns it. Call it with a
 * transaction handle, in the same transaction that creates the item or
 * location. Idempotent: a target that already has a code gets that code back.
 *
 * The insert uses ON CONFLICT DO NOTHING, which leaves the transaction usable.
 * When it writes nothing, either the random code is taken (a new one is
 * tried) or another request gave this target its code in the meantime (that
 * code is returned), so two requests labelling the same item at once both get
 * the one code.
 *
 * `generate` is injectable so tests can force collisions.
 */
export async function allocateCode(
  db: Database,
  target: CodeTarget,
  generate: () => string = generateCode,
): Promise<string> {
  const existing = await getCodeFor(db, target);
  if (existing) return existing;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const code = generate();
    const inserted = await db
      .insert(publicCodes)
      .values({
        code,
        ...("itemId" in target
          ? { itemId: target.itemId }
          : { locationId: target.locationId }),
      })
      .onConflictDoNothing()
      .returning({ code: publicCodes.code });
    if (inserted.length > 0) return code;
    const raced = await getCodeFor(db, target);
    if (raced) return raced;
  }
  throw new ConflictError("Could not allocate a unique short code");
}

/**
 * Looks up what a code points at. Accepts user input (any case, with the
 * look-alike letters and separators `normaliseCode` forgives); null when the
 * input is not a code or nothing carries it.
 */
export async function resolveCode(
  db: Database,
  input: string,
): Promise<ResolvedCode | null> {
  const code = parseCode(input);
  if (!code) return null;
  const [row] = await db
    .select({
      code: publicCodes.code,
      itemId: publicCodes.itemId,
      locationId: publicCodes.locationId,
    })
    .from(publicCodes)
    .where(eq(publicCodes.code, code));
  if (!row) return null;
  if (row.itemId) return { code: row.code, type: "item", itemId: row.itemId };
  if (row.locationId)
    return { code: row.code, type: "location", locationId: row.locationId };
  return null;
}
