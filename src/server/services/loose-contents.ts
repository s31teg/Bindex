import "server-only";
import { eq, sql } from "drizzle-orm";
import { PgTransaction } from "drizzle-orm/pg-core";
import { z } from "zod";
import type { LocationKind } from "@/lib/domain";
import {
  cleanLooseLine,
  LOOSE_LINE_MAX,
  LOOSE_LINES_MAX,
  type LooseNote,
  looseKey,
} from "@/lib/loose";
import { transaction } from "@/server/db/client";
import { locations, looseContents, photos } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
  validationFromZod,
} from "@/server/errors";
import {
  type CreateItemInput,
  createItemInputSchema,
  getItem,
  type ItemDetail,
  insertItem,
  toTsQuery,
} from "./items";
import { getPaths } from "./locations";
import { removeFilesIfUnshared, type StoredPhoto, storePhoto } from "./media";
import { rowsOf, translateServiceError } from "./stock";

/**
 * Loose contents (design-spec amendment 42): what a place keeps without
 * counting it. One photo (`locations.photo_id`) and a short list of names (the
 * `loose_contents` row), searched line by line. Never stock: nothing here
 * writes `stock`, `stock_movements` or `stock_check_lines`, except making a
 * line a real item, which adds that item's own rows. The rules the database
 * does not hold are in docs/migrations.md.
 */

// --- Types -------------------------------------------------------------------------

export type LoosePhoto = {
  id: string;
  url: string;
  thumbUrl: string;
  width: number;
  height: number;
  addedAt: string;
};

export type LooseSuggestion = {
  names: string[];
  note: LooseNote | null;
  photoId: string;
  at: string;
};

export type LooseContents = {
  locationId: string;
  lines: string[];
  rev: number;
  linesUpdatedAt: string | null;
  /** `locations.photo_id`. */
  photo: LoosePhoto | null;
  /** Only while it was read from the place's current photo. */
  suggestion: LooseSuggestion | null;
  /** A claim younger than 3 minutes. */
  reading: { startedAt: string } | null;
  /** False for a compartment, an archived place and a place inside an archived one. */
  editable: boolean;
};

export type LooseHit = {
  location: {
    id: string;
    code: string | null;
    name: string;
    kind: LocationKind;
    path: string[];
    pathText: string;
    shortPath: string;
  };
  /** The matching lines, in list order. */
  matched: string[];
  lineCount: number;
  photo: {
    id: string;
    url: string;
    thumbUrl: string;
    addedAt: string;
  } | null;
  match: "text" | "similar";
};

// --- Reading a place's loose contents ----------------------------------------------

const uuid = z.uuid();

/** The same two paths `media.ts` serves a photo at. */
const photoUrls = (id: string) => ({
  url: `/media/${id}/full.jpg`,
  thumbUrl: `/media/${id}/thumb.webp`,
});

/** A timestamp as ISO text, written by the database so no precision is lost on the way. */
const iso = (column: string) =>
  sql.raw(
    `to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`,
  );

/** Minutes after which a reading's claim counts as gone. */
const CLAIM_MINUTES = 3;

type Raw = {
  id: string;
  name: string;
  kind: LocationKind;
  blocked: boolean;
  archived_name: string | null;
  has_row: boolean;
  lines: string[] | null;
  rev: number | null;
  lines_updated_at: string | null;
  suggested: string[] | null;
  suggested_note: LooseNote | null;
  suggested_photo_id: string | null;
  suggested_at: string | null;
  reading_started_at: string | null;
  reading_live: boolean | null;
  photo_id: string | null;
  photo_width: number | null;
  photo_height: number | null;
  photo_at: string | null;
};

/**
 * The places, each with its row (when it has one), its photo and whether it
 * or a place above it is archived, in one query.
 */
async function loadRaw(
  db: Database,
  ids: readonly string[],
): Promise<Map<string, Raw>> {
  const valid = [...new Set(ids.filter((id) => uuid.safeParse(id).success))];
  const found = new Map<string, Raw>();
  if (valid.length === 0) return found;
  const list = sql.join(
    valid.map((id) => sql`${id}::uuid`),
    sql`, `,
  );
  const result = await db.execute(sql`
    with recursive up as (
      select l.id as leaf, l.id, l.parent_id, l.name,
             l.archived_at is not null as archived, 0 as depth
        from locations l where l.id in (${list})
      union all
      select u.leaf, p.id, p.parent_id, p.name,
             p.archived_at is not null, u.depth + 1
        from up u join locations p on p.id = u.parent_id
    ),
    chain as (
      select leaf,
             bool_or(archived) as blocked,
             (array_agg(name order by depth) filter (where archived))[1] as archived_name
        from up group by leaf
    )
    select l.id, l.name, l.kind, c.blocked, c.archived_name,
           (lc.location_id is not null) as has_row,
           lc.lines, lc.rev,
           ${iso("lc.lines_updated_at")} as lines_updated_at,
           lc.suggested, lc.suggested_note, lc.suggested_photo_id,
           ${iso("lc.suggested_at")} as suggested_at,
           ${iso("lc.reading_started_at")} as reading_started_at,
           (lc.reading_started_at > now() - ${sql.raw(`interval '${CLAIM_MINUTES} minutes'`)}) as reading_live,
           l.photo_id, p.width as photo_width, p.height as photo_height,
           ${iso("p.created_at")} as photo_at
      from locations l
      join chain c on c.leaf = l.id
      left join loose_contents lc on lc.location_id = l.id
      left join photos p on p.id = l.photo_id
     where l.id in (${list})
  `);
  for (const row of rowsOf<Raw>(result)) found.set(row.id, row);
  return found;
}

function toContents(raw: Raw): LooseContents {
  const photoId = raw.photo_id;
  const photo =
    photoId !== null && raw.photo_at !== null
      ? {
          id: photoId,
          ...photoUrls(photoId),
          width: Number(raw.photo_width),
          height: Number(raw.photo_height),
          addedAt: raw.photo_at,
        }
      : null;
  const shown =
    raw.suggested !== null &&
    raw.suggested_at !== null &&
    raw.suggested_photo_id !== null &&
    raw.suggested_photo_id === photoId;
  return {
    locationId: raw.id,
    lines: raw.lines ?? [],
    rev: Number(raw.rev ?? 0),
    linesUpdatedAt: raw.lines_updated_at,
    photo,
    suggestion: shown
      ? {
          names: raw.suggested ?? [],
          note: raw.suggested_note,
          photoId: raw.suggested_photo_id as string,
          at: raw.suggested_at as string,
        }
      : null,
    reading:
      raw.reading_live === true && raw.reading_started_at !== null
        ? { startedAt: raw.reading_started_at }
        : null,
    editable: raw.kind !== "compartment" && !raw.blocked,
  };
}

/** The loose contents of one place; a place with no row has an empty list at rev 0. */
export async function getLooseContents(
  db: Database,
  locationId: string,
): Promise<LooseContents> {
  const raw = (await loadRaw(db, [locationId])).get(locationId);
  if (!raw) throw new NotFoundError("Place not found");
  return toContents(raw);
}

/**
 * The loose contents of many places, holding only those that have lines, a
 * photo, a suggestion that is shown or a running claim.
 */
export async function getLooseFor(
  db: Database,
  locationIds: readonly string[],
): Promise<Map<string, LooseContents>> {
  const result = new Map<string, LooseContents>();
  for (const [id, raw] of await loadRaw(db, locationIds)) {
    const contents = toContents(raw);
    if (
      contents.lines.length > 0 ||
      contents.photo !== null ||
      contents.suggestion !== null ||
      contents.reading !== null
    ) {
      result.set(id, contents);
    }
  }
  return result;
}

/**
 * For each of these places that is archived or inside an archived place, the
 * name of the nearest archived place (the one to unarchive), as the refusal of
 * a change names it. A place that is not blocked is not in the map.
 */
export async function getArchivedBlockers(
  db: Database,
  locationIds: readonly string[],
): Promise<Map<string, string>> {
  const blockers = new Map<string, string>();
  for (const [id, raw] of await loadRaw(db, locationIds)) {
    if (raw.blocked) blockers.set(id, raw.archived_name ?? raw.name);
  }
  return blockers;
}

// --- Checking a place before a change ---------------------------------------------------

async function requirePlace(db: Database, locationId: string): Promise<Raw> {
  const raw = (await loadRaw(db, [locationId])).get(locationId);
  if (!raw) throw new NotFoundError("Place not found");
  return raw;
}

function refuseArchived(raw: Raw): never {
  throw new ConflictError(
    `Unarchive ${raw.archived_name ?? raw.name} to change its photo or list.`,
    { details: { reason: "archived" } },
  );
}

/** For a change of the list or the photo: not a compartment (when `own`), not archived. */
function assertChangeable(raw: Raw, own: "list" | "photo" | null): void {
  if (own !== null && raw.kind === "compartment") {
    throw new ValidationError(
      own === "list"
        ? "A compartment has no list of its own. Give its box one."
        : "A compartment has no photo of its own. Give its box one.",
    );
  }
  if (raw.blocked) refuseArchived(raw);
}

/** `db.transaction` with database errors turned into domain errors. */
async function inTransaction<T>(
  db: Database,
  fn: (tx: Database) => Promise<T>,
): Promise<T> {
  try {
    return await db.transaction((tx) => fn(tx));
  } catch (error) {
    throw translateServiceError(error);
  }
}

// --- The list ------------------------------------------------------------------------------

/** Cleans each line, drops empties and lines whose key repeats (the first is kept). */
function cleanLines(lines: readonly string[]): string[] {
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const line of lines) {
    const clean = cleanLooseLine(line);
    if (clean === "") continue;
    const key = looseKey(clean);
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(clean);
  }
  return kept;
}

export type SaveLooseLinesInput = {
  lines: string[];
  /** The `rev` the list was read at. */
  rev: number;
  /** The `at` of the suggestion the list was made from. */
  reviewed?: string;
};

/**
 * Replaces the list. The lines are cleaned, empties and repeats dropped, the
 * limits checked; a `rev` that is no longer the row's is a ConflictError that
 * carries the current list. A suggestion goes only when `reviewed` names it.
 */
export async function saveLooseLines(
  db: Database,
  locationId: string,
  input: SaveLooseLinesInput,
): Promise<LooseContents> {
  if (!Number.isInteger(input.rev) || input.rev < 0) {
    throw new ValidationError("rev must be a whole number of 0 or more", {
      details: { field: "rev" },
    });
  }
  let reviewed: string | null = null;
  if (input.reviewed !== undefined) {
    const at = new Date(input.reviewed);
    if (Number.isNaN(at.getTime())) {
      throw new ValidationError("reviewed must be a date and time", {
        details: { field: "reviewed" },
      });
    }
    reviewed = at.toISOString();
  }
  const lines = cleanLines(input.lines);
  for (const line of lines) {
    if (line.length > LOOSE_LINE_MAX) {
      throw new ValidationError(
        `A line can be at most ${LOOSE_LINE_MAX} characters: “${line.slice(0, 20)}…”.`,
        { details: { field: "lines" } },
      );
    }
  }
  if (lines.length > LOOSE_LINES_MAX) {
    throw new ValidationError(
      `A list holds at most ${LOOSE_LINES_MAX} things.`,
    );
  }

  await inTransaction(db, async (tx) => {
    assertChangeable(await requirePlace(tx, locationId), "list");
    await tx
      .insert(looseContents)
      .values({ locationId })
      .onConflictDoNothing({ target: looseContents.locationId });
    const [row] = await tx
      .select({ rev: looseContents.rev, lines: looseContents.lines })
      .from(looseContents)
      .where(eq(looseContents.locationId, locationId))
      .for("update");
    if (!row) throw new NotFoundError("Place not found");
    if (row.rev !== input.rev) {
      throw new ConflictError(
        "This list was changed on another device a moment ago. Save again to replace it with yours, or Cancel to see the other one.",
        {
          details: {
            reason: "loose-changed",
            rev: row.rev,
            lines: row.lines,
          },
        },
      );
    }
    // The suggestion the list was made from is compared to the millisecond:
    // the token a caller holds is an ISO string, the column keeps microseconds.
    const reviewedHere =
      reviewed === null
        ? sql`false`
        : sql`date_trunc('milliseconds', ${looseContents.suggestedAt}) = ${reviewed}::timestamptz`;
    await tx
      .update(looseContents)
      .set({
        lines,
        rev: sql`${looseContents.rev} + 1`,
        linesUpdatedAt: sql`now()`,
        ...(reviewed === null
          ? {}
          : {
              suggested: sql`case when ${reviewedHere} then null else ${looseContents.suggested} end`,
              suggestedNote: sql`case when ${reviewedHere} then null else ${looseContents.suggestedNote} end`,
              suggestedPhotoId: sql`case when ${reviewedHere} then null else ${looseContents.suggestedPhotoId} end`,
              suggestedAt: sql`case when ${reviewedHere} then null else ${looseContents.suggestedAt} end`,
            }),
      })
      .where(eq(looseContents.locationId, locationId));
  });
  return getLooseContents(db, locationId);
}

/**
 * Takes the first line whose key equals the given line's off the list. A line
 * that is not there changes nothing (`removed: false`).
 */
export async function removeLooseLine(
  db: Database,
  locationId: string,
  line: string,
): Promise<{ removed: boolean; contents: LooseContents }> {
  const key = looseKey(line);
  const removed = await inTransaction(db, async (tx) => {
    assertChangeable(await requirePlace(tx, locationId), null);
    const [row] = await tx
      .select({ lines: looseContents.lines })
      .from(looseContents)
      .where(eq(looseContents.locationId, locationId))
      .for("update");
    if (!row) return false;
    const at = row.lines.findIndex((own) => looseKey(own) === key);
    if (at === -1) return false;
    await tx
      .update(looseContents)
      .set({
        lines: row.lines.filter((_, index) => index !== at),
        rev: sql`${looseContents.rev} + 1`,
        linesUpdatedAt: sql`now()`,
      })
      .where(eq(looseContents.locationId, locationId));
    return true;
  });
  return { removed, contents: await getLooseContents(db, locationId) };
}

/** Clears the waiting suggestion. Idempotent; a place with no row gets none. */
export async function dismissSuggestion(
  db: Database,
  locationId: string,
): Promise<LooseContents> {
  await requirePlace(db, locationId);
  await clearSuggestion(db, locationId);
  return getLooseContents(db, locationId);
}

async function clearSuggestion(
  db: Database,
  locationId: string,
): Promise<void> {
  await db
    .update(looseContents)
    .set({
      suggested: null,
      suggestedNote: null,
      suggestedPhotoId: null,
      suggestedAt: null,
    })
    .where(eq(looseContents.locationId, locationId));
}

// --- Search --------------------------------------------------------------------------------

/**
 * The item search's thresholds (`WORD_SIMILARITY_MIN` and
 * `WORDS_SIMILARITY_MIN` in items.ts), used again so a line is "similar" on
 * the same terms as an item's name: strict word similarity for a one-word
 * query, word similarity for several.
 */
const WORD_SIMILARITY_MIN = 0.35;
const WORDS_SIMILARITY_MIN = 0.6;

const SEARCH_DEFAULT_LIMIT = 20;
const SEARCH_MAX_LIMIT = 50;

export type SearchLooseInput = {
  query: string;
  /** Search this place and everything beneath it. */
  locationId?: string;
  limit?: number;
};

/**
 * The places whose list has a line that matches, line by line: every word of
 * the query in the line (the last as a prefix, a plural also finding its
 * singular) is a "text" match, a line spelled like the query a "similar" one.
 * Archived places and places inside them are left out. Text before similar,
 * then the better match, then shallower places, then the path.
 */
export async function searchLooseContents(
  db: Database,
  input: SearchLooseInput,
): Promise<LooseHit[]> {
  const limit = input.limit ?? SEARCH_DEFAULT_LIMIT;
  if (!Number.isInteger(limit) || limit < 1 || limit > SEARCH_MAX_LIMIT) {
    throw new ValidationError(
      `limit must be a whole number from 1 to ${SEARCH_MAX_LIMIT}`,
      { details: { field: "limit" } },
    );
  }
  if (
    input.locationId !== undefined &&
    !uuid.safeParse(input.locationId).success
  ) {
    throw new ValidationError("locationId must be a valid id", {
      details: { field: "locationId" },
    });
  }
  const query = input.query.trim();
  const tsq = toTsQuery(query);
  if (tsq === null) return [];

  let start = sql`select l.id, l.name::text as path, 0 as depth
        from locations l where l.parent_id is null and l.archived_at is null`;
  if (input.locationId !== undefined) {
    const place = (await loadRaw(db, [input.locationId])).get(input.locationId);
    if (!place || place.blocked) return [];
    start = sql`select l.id, l.name::text as path, 0 as depth
        from locations l where l.id = ${input.locationId}::uuid`;
  }
  const similar = /\s/.test(query)
    ? sql`word_similarity(${query}, u.line) >= ${WORDS_SIMILARITY_MIN}::real`
    : sql`strict_word_similarity(${query}, u.line) >= ${WORD_SIMILARITY_MIN}::real`;

  const result = await db.execute(sql`
    with recursive live as (
      ${start}
      union all
      select l.id, live.path || ' / ' || l.name, live.depth + 1
        from locations l join live on l.parent_id = live.id
       where l.archived_at is null
    ),
    scored as (
      select lc.location_id, u.line, u.ord,
             (to_tsvector('simple', u.line) @@ to_tsquery('simple', ${tsq})) as hit_text,
             (${similar}) as hit_sim,
             ts_rank(to_tsvector('simple', u.line), to_tsquery('simple', ${tsq})) as rank_text,
             greatest(similarity(u.line, ${query}), word_similarity(${query}, u.line)) as rank_sim
        from loose_contents lc
        join live on live.id = lc.location_id,
        unnest(lc.lines) with ordinality as u(line, ord)
    ),
    hits as (
      select s.location_id,
             bool_or(s.hit_text) as any_text,
             array_agg(s.line order by s.ord) filter (where s.hit_text or s.hit_sim) as matched,
             coalesce(round(max(s.rank_text) filter (where s.hit_text)::numeric, 4), 0) as best_text,
             coalesce(round(max(s.rank_sim) filter (where s.hit_sim)::numeric, 4), 0) as best_sim
        from scored s
       where s.hit_text or s.hit_sim
       group by s.location_id
    )
    select h.location_id as id, h.matched, h.any_text,
           cardinality(lc.lines) as line_count,
           l.photo_id, ${iso("p.created_at")} as photo_at
      from hits h
      join live on live.id = h.location_id
      join loose_contents lc on lc.location_id = h.location_id
      join locations l on l.id = h.location_id
      left join photos p on p.id = l.photo_id
     order by (case when h.any_text then 0 else 1 end),
              -(case when h.any_text then h.best_text else h.best_sim end),
              live.depth, lower(live.path), live.path, h.location_id
     limit ${limit}
  `);
  const rows = rowsOf<{
    id: string;
    matched: string[];
    any_text: boolean;
    line_count: number;
    photo_id: string | null;
    photo_at: string | null;
  }>(result);
  if (rows.length === 0) return [];
  const paths = await getPaths(
    db,
    rows.map((row) => row.id),
  );
  return rows.map((row) => {
    const path = paths.get(row.id) ?? [];
    const names = path.map((step) => step.name);
    const leaf = path[path.length - 1];
    return {
      location: {
        id: row.id,
        code: leaf?.code ?? null,
        name: leaf?.name ?? "",
        kind: leaf?.kind as LocationKind,
        path: names,
        pathText: names.join(" / "),
        shortPath: names.slice(-2).join(" / "),
      },
      matched: row.matched,
      lineCount: Number(row.line_count),
      photo:
        row.photo_id !== null && row.photo_at !== null
          ? {
              id: row.photo_id,
              ...photoUrls(row.photo_id),
              addedAt: row.photo_at,
            }
          : null,
      match: row.any_text ? ("text" as const) : ("similar" as const),
    };
  });
}

// --- The photo -------------------------------------------------------------------------------

/** Photos a replaced photo leaves behind that are free to delete: attached to nothing and named by no place, item or draft. */
type FreedPhoto = { id: string; storageKey: string; thumbKey: string };

/**
 * Makes `photoId` the place's photo, or removes it with null. The place's
 * waiting suggestion is cleared. The photo it replaces is detached from the
 * place and, when nothing else uses it (no item, draft or other place), its
 * row is deleted. Its files go after the commit, unless the caller's own
 * transaction is the outer one, when the hourly clean-up removes them.
 */
export async function setPlacePhoto(
  db: Database,
  locationId: string,
  photoId: string | null,
): Promise<{ replacedPhotoId: string | null }> {
  assertChangeable(await requirePlace(db, locationId), null);
  if (photoId !== null) {
    const [row] = await db
      .select({ id: photos.id })
      .from(photos)
      .where(
        uuid.safeParse(photoId).success ? eq(photos.id, photoId) : sql`false`,
      );
    if (!row) throw new NotFoundError("Photo not found");
  }
  const { replacedPhotoId, freed } = await inTransaction(db, async (tx) => {
    const [place] = await tx
      .select({ photoId: locations.photoId })
      .from(locations)
      .where(eq(locations.id, locationId))
      .for("update");
    if (!place) throw new NotFoundError("Place not found");
    const old = place.photoId;
    if (old === photoId) {
      return { replacedPhotoId: null, freed: null as FreedPhoto | null };
    }
    await tx
      .update(locations)
      .set({ photoId })
      .where(eq(locations.id, locationId));
    await clearSuggestion(tx, locationId);
    if (old === null) {
      return { replacedPhotoId: null, freed: null as FreedPhoto | null };
    }
    await tx
      .update(photos)
      .set({ locationId: null })
      .where(
        sql`${photos.id} = ${old} and ${photos.locationId} = ${locationId}`,
      );
    // Deleted only when it is free: the conditions of an orphan in media.ts,
    // without the age. This place no longer names it; another place, an item
    // or a draft that does keeps the row.
    const [gone] = await tx
      .delete(photos)
      .where(sql`${photos.id} = ${old}
        and ${photos.itemId} is null and ${photos.locationId} is null and ${photos.intakeId} is null
        and not exists (select 1 from items where items.primary_photo_id = ${photos.id})
        and not exists (select 1 from locations where locations.photo_id = ${photos.id})`)
      .returning({
        id: photos.id,
        storageKey: photos.storageKey,
        thumbKey: photos.thumbKey,
      });
    return { replacedPhotoId: old, freed: gone ?? null };
  });
  if (freed && !(db instanceof PgTransaction)) {
    await removeFilesIfUnshared(db, freed);
  }
  return { replacedPhotoId };
}

/** Removes the place's photo (the row and files, unless an item or draft has it too). The list stays. */
export async function removePlacePhoto(
  db: Database,
  locationId: string,
): Promise<{ removedPhotoId: string | null }> {
  const { replacedPhotoId } = await setPlacePhoto(db, locationId, null);
  return { removedPhotoId: replacedPhotoId };
}

export type StorePlacePhotoInput = { locationId: string; bytes: Uint8Array };

/**
 * Stores an uploaded picture and makes it the place's photo, deleting the one
 * it replaces. The place is checked first, so a refused place stores nothing.
 * `storePhoto` is not a transaction, so storing and swapping are two steps: a
 * failure between them leaves the new photo attached to the place but not
 * shown, the old one still shown, and a retry of the same upload is safe.
 */
export async function storePlacePhoto(
  db: Database,
  input: StorePlacePhotoInput,
): Promise<StoredPhoto & { replacedPhotoId: string | null }> {
  assertChangeable(await requirePlace(db, input.locationId), "photo");
  const stored = await storePhoto(db, {
    bytes: input.bytes,
    locationId: input.locationId,
    kind: "location",
    // Nothing in the drawer is read as a code, and no decoded text is kept or answered.
    decode: false,
  });
  const { replacedPhotoId } = await setPlacePhoto(
    db,
    input.locationId,
    stored.id,
  );
  return { ...stored, decoded: [], replacedPhotoId };
}

// --- Making a line an item ------------------------------------------------------------------

/**
 * Creates the item and takes the line off the list in one transaction. A line
 * that is already gone is not an error: the item is made and nothing else
 * changes. `createItemInputSchema` and `createItem` are as they were.
 */
export async function promoteLooseLine(
  db: Database,
  input: CreateItemInput,
  from: { locationId: string; line: string },
  actor: string,
): Promise<ItemDetail> {
  const parsed = createItemInputSchema.safeParse(input);
  if (!parsed.success) throw validationFromZod(parsed.error);
  const data = parsed.data;
  if (data.labelQty != null && data.kind === "tool") {
    throw new ValidationError("Only parts carry a label quantity", {
      details: { field: "labelQty" },
    });
  }
  const id = await transaction(async (tx) => {
    const { id: made } = await insertItem(tx, data, actor);
    await removeLooseLine(tx, from.locationId, from.line);
    return made;
  }, db).catch((error) => {
    throw translateServiceError(error);
  });
  return getItem(db, id);
}
