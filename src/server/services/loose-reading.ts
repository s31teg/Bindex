import "server-only";
import { readFile } from "node:fs/promises";
import { and, eq, sql } from "drizzle-orm";
import { looseContents } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { ConflictError, NotFoundError, ValidationError } from "@/server/errors";
import { getLooseContents, type LooseContents } from "./loose-contents";
import { openPhoto } from "./media";
import { clearSetting, getSetting, setSetting } from "./settings";
import { rowsOf } from "./stock";
import {
  isCreditProblem,
  isVisionEnabled,
  LOOSE_DISABLED_MESSAGE,
  type ReadPackagingOptions,
  readLooseContents,
  VisionError,
} from "./vision";

/**
 * Read the photo (design-spec amendment 42): the one thing that sends a
 * place's photo to Anthropic. Only `POST /locations/{id}/loose-contents/read`
 * calls `readPlacePhoto`, and that route only on the press of the button. The
 * names come back as a waiting suggestion on the place's `loose_contents`
 * row; they are never the list until the owner saves it.
 */

/** A claim older than this counts as gone (a reading takes at most a minute). */
const CLAIM_MINUTES = 3;
/** "No credit" is remembered this long, so the card can say so before the next press. */
const CREDIT_MEMORY_DAYS = 7;

export type LooseReadingDeps = {
  /** Vision client and settings; `enabled` overrides the ANTHROPIC_API_KEY check. */
  vision?: ReadPackagingOptions & { enabled?: boolean };
};

type PlaceFacts = {
  name: string;
  kind: string;
  archived_name: string | null;
};

/** The place's name and kind, and the nearest archived place on the way up (itself included). */
async function placeFacts(
  db: Database,
  locationId: string,
): Promise<PlaceFacts | null> {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      locationId,
    )
  ) {
    return null;
  }
  const [row] = rowsOf<PlaceFacts>(
    await db.execute(sql`
      with recursive up as (
        select id, parent_id, name, archived_at is not null as archived, 0 as depth
          from locations where id = ${locationId}::uuid
        union all
        select p.id, p.parent_id, p.name, p.archived_at is not null, u.depth + 1
          from up u join locations p on p.id = u.parent_id
      )
      select l.name, l.kind,
             (select name from up where archived order by depth limit 1) as archived_name
        from locations l where l.id = ${locationId}::uuid
    `),
  );
  return row ?? null;
}

/**
 * Reads the place's photo and keeps the names as its waiting suggestion.
 * Returns the place's loose contents with that suggestion.
 *
 * The call is never given the request's abort signal, so a caller that has
 * gone (a locked phone) still gets the suggestion stored; the result is shown
 * on its next visit. A claim on the row stops a second press from being
 * charged while one reading runs.
 */
export async function readPlacePhoto(
  db: Database,
  locationId: string,
  deps: LooseReadingDeps = {},
): Promise<LooseContents> {
  const place = await placeFacts(db, locationId);
  if (!place) throw new NotFoundError("Place not found");
  if (place.kind === "compartment") {
    throw new ValidationError(
      "A compartment has no photo of its own. Give its box one.",
    );
  }
  if (place.archived_name !== null) {
    throw new ConflictError(
      `Unarchive ${place.archived_name} to change its photo or list.`,
      { details: { reason: "archived" } },
    );
  }
  const before = await getLooseContents(db, locationId);
  const photo = before.photo;
  if (!photo) {
    throw new ValidationError(`Take a photo of ${place.name} first.`);
  }

  const vision = deps.vision ?? {};
  const enabled =
    vision.enabled ??
    (vision.client !== undefined || isVisionEnabled(vision.env ?? process.env));
  if (!enabled) throw new VisionError("disabled", LOOSE_DISABLED_MESSAGE);

  // The claim. No model call is made unless it is ours, so a second press is
  // never charged.
  await db
    .insert(looseContents)
    .values({ locationId })
    .onConflictDoNothing({ target: looseContents.locationId });
  const claimed = rowsOf(
    await db.execute(sql`
      update loose_contents
         set reading_started_at = now(), updated_at = now()
       where location_id = ${locationId}::uuid
         and (reading_started_at is null
              or reading_started_at < now() - ${sql.raw(`interval '${CLAIM_MINUTES} minutes'`)})
      returning location_id
    `),
  );
  if (claimed.length === 0) {
    throw new ConflictError(
      "This photo is already being read. The suggestion appears here when it is ready.",
      { details: { reason: "reading" } },
    );
  }

  const releaseClaim = () =>
    db
      .update(looseContents)
      .set({ readingStartedAt: null })
      .where(eq(looseContents.locationId, locationId));

  try {
    const opened = await openPhoto(db, photo.id, "full");
    const bytes = await readFile(opened.path);
    const { names, note } = await readLooseContents({ bytes }, vision);
    // Stored with the id of the photo that was read. A photo replaced while it
    // was being read leaves a suggestion that is not shown; one whose row has
    // gone is not stored at all.
    const stored = await db
      .update(looseContents)
      .set({
        suggested: names,
        suggestedNote: note,
        suggestedPhotoId: photo.id,
        suggestedAt: sql`now()`,
        readingStartedAt: null,
        updatedAt: sql`now()`,
      })
      .where(
        and(
          eq(looseContents.locationId, locationId),
          sql`exists (select 1 from photos where id = ${photo.id}::uuid)`,
        ),
      )
      .returning({ id: looseContents.locationId });
    if (stored.length === 0) await releaseClaim();
  } catch (error) {
    await releaseClaim();
    if (error instanceof VisionError && isCreditProblem(error)) {
      await setSetting(db, "visionCreditProblemAt", new Date().toISOString());
      // The same error and words, with the answer's `details` saying why.
      throw new VisionError(error.reason, error.message, error.cause, {
        credit: true,
      });
    }
    throw error;
  }
  // A reading that worked: the account has credit after all.
  await clearSetting(db, "visionCreditProblemAt");
  return getLooseContents(db, locationId);
}

/**
 * What the card shows about reading: "off" without an API key, "no-credit"
 * for a week after Anthropic said the account has none (a reading that works
 * clears it), else "on".
 */
export async function visionState(
  db: Database,
  options: { env?: Record<string, string | undefined>; now?: Date } = {},
): Promise<"off" | "on" | "no-credit"> {
  if (!isVisionEnabled(options.env ?? process.env)) return "off";
  const at = await getSetting(db, "visionCreditProblemAt");
  if (at !== undefined) {
    const now = (options.now ?? new Date()).getTime();
    if (now - new Date(at).getTime() < CREDIT_MEMORY_DAYS * 24 * 3_600_000) {
      return "no-credit";
    }
  }
  return "on";
}
