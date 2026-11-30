import "server-only";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { factsOfKind } from "@/lib/category-chips";
import { ITEM_KINDS } from "@/lib/domain";
import { hasMap, isGridSpace } from "@/lib/grid";
import {
  chooseSplit,
  normaliseSplit,
  RUN_KIND_IDS,
  RUN_LINES_MAX,
  type RunExisting,
  type RunIssue,
  type RunKindId,
  type RunParams,
  type Sibling,
  suggestBox,
  tableKeyOf,
} from "@/lib/item-run";
import { readPartMemo } from "@/lib/part-kind/read";
import {
  flattenPlaces,
  isMapSpace,
  type PlaceOption,
} from "@/lib/place-options";
import { foldText, normaliseSpec } from "@/lib/spec";
import {
  isTablePlace,
  type RunSplit,
  tablePlace,
  variantKey,
} from "@/lib/variant-table";
import { transaction } from "@/server/db/client";
import type { Database } from "@/server/db/types";
import {
  ConflictError,
  NotFoundError,
  PG_FOREIGN_KEY_VIOLATION,
  pgErrorInfo,
  ValidationError,
  validationFromZod,
} from "@/server/errors";
import { mainBoxes } from "./categories";
import {
  categoryFacts,
  createItemInputSchema,
  getItemSummaries,
  type ItemSummary,
  insertItem,
  resolveItemId,
} from "./items";
import { findPlaceForNewItem, getLocation, getTree } from "./locations";
import { rowsOf, translateServiceError } from "./stock";

/**
 * Adding a run of sizes: several items made in one transaction, safe to send
 * twice, and what the run's screens ask of the server (the place and its
 * choices, the grid of what the owner already has, the done page). Nothing
 * here prints a label.
 */

export type { RunIssue } from "@/lib/item-run";

// --- createRun ----------------------------------------------------------------------

/** A run has at most this many lines. */
export const MAX_RUN_LINES = RUN_LINES_MAX;

export const runInputSchema = z
  .object({
    lines: z
      .array(
        z
          .object({
            kind: z.enum(ITEM_KINDS),
            name: z.string().max(400),
            spec: z.string().max(400).nullable(),
            material: z.string().max(400).nullable(),
            category: z.string().max(400).nullable(),
            placement: z
              .object({
                locationId: z.uuid(),
                quantity: z.number().int().min(0).max(1_000_000_000),
                share: z.boolean(),
              })
              .strict()
              .nullable(),
          })
          .strict(),
      )
      .min(1)
      .max(MAX_RUN_LINES),
  })
  .strict();

export type RunLineResult = {
  index: number;
  /** created: made by this run. existing: an item with that name, size and material was already there, so nothing was made or placed. */
  status: "created" | "existing";
  item: ItemSummary;
};

type ParsedLine = {
  data: z.output<typeof createItemInputSchema>;
  /** The line may be put in a compartment that already holds something, or in one another line of the run is in. */
  share: boolean;
};

const REFUSED = "Some places changed after you chose them";

/** The natural key of a line: kind, name, size and material, folded as `foldText` folds them (`existingByName` does the same in SQL). */
function naturalKey(data: ParsedLine["data"]): string {
  return [
    data.kind,
    foldText(data.name),
    normaliseSpec(data.spec ?? ""),
    foldText(data.material),
  ].join("|");
}

/**
 * Parses the request, and every line as `createItem` parses an item. Every
 * issue is collected with the path "lines.<i>.<field>" (the shape of
 * `validationFromZod`), and a line in the run twice is refused on its name.
 */
function parseRun(input: unknown): ParsedLine[] {
  const parsed = runInputSchema.safeParse(input);
  if (!parsed.success) throw validationFromZod(parsed.error);
  const issues: { path: string; message: string }[] = [];
  const lines: (ParsedLine | null)[] = parsed.data.lines.map((line, i) => {
    const result = createItemInputSchema.safeParse({
      kind: line.kind,
      name: line.name,
      spec: line.spec,
      material: line.material,
      category: line.category,
      // undefined, never null: the placement is optional, not nullable
      placement: line.placement
        ? {
            locationId: line.placement.locationId,
            quantity: line.placement.quantity,
          }
        : undefined,
    });
    if (!result.success) {
      for (const issue of result.error.issues) {
        issues.push({
          path: ["lines", i, ...issue.path].join("."),
          message: issue.message,
        });
      }
      return null;
    }
    return { data: result.data, share: line.placement?.share ?? false };
  });
  const seen = new Set<string>();
  lines.forEach((line, i) => {
    if (!line) return;
    const key = naturalKey(line.data);
    if (seen.has(key)) {
      issues.push({
        path: `lines.${i}.name`,
        message: "This line is in the run twice.",
      });
    }
    seen.add(key);
  });
  if (issues.length > 0) {
    throw new ValidationError("Invalid input", { details: { issues } });
  }
  return lines as ParsedLine[];
}

/**
 * `foldText` in SQL: lower case, runs of whitespace one space, trimmed. Both
 * sides of a comparison go through it, so a stored name or material typed with
 * a double space or a tab is the same as the run's.
 */
const folded = (expression: string) =>
  sql.raw(`lower(btrim(regexp_replace(${expression}, '\\s+', ' ', 'g')))`);

/** Step 4: for each line, the first item already there by kind, name, size and material. */
async function existingByName(
  tx: Database,
  lines: readonly ParsedLine[],
): Promise<Map<number, string>> {
  const values = sql.join(
    lines.map(
      (line, i) =>
        sql`(${i}::int, ${line.data.kind}::text, ${line.data.name}::text, ${line.data.spec ?? null}::text, ${line.data.material ?? null}::text)`,
    ),
    sql`, `,
  );
  const rows = rowsOf<{ ord: number; id: string }>(
    await tx.execute(sql`
      select l.ord, i.id
      from (values ${values}) as l(ord, kind, name, spec, material)
      join items i on i.archived_at is null and i.kind = l.kind
        and ${folded("i.name")} = ${folded("l.name")}
        and i.spec_norm is not distinct from bindex_spec_norm(l.spec)
        and ${folded("coalesce(i.material, '')")} = ${folded("coalesce(l.material, '')")}
      order by l.ord, i.created_at, i.id
    `),
  );
  const found = new Map<number, string>();
  for (const row of rows) {
    const ord = Number(row.ord);
    if (!found.has(ord)) found.set(ord, row.id);
  }
  return found;
}

/** Step 5: what is wrong with the places of the lines to create. */
async function placeIssues(
  tx: Database,
  lines: readonly ParsedLine[],
  toCreate: readonly number[],
): Promise<RunIssue[]> {
  const ids = [
    ...new Set(
      toCreate.flatMap((i) => {
        const placement = lines[i]?.data.placement;
        return placement ? [placement.locationId] : [];
      }),
    ),
  ];
  if (ids.length === 0) return [];
  const rows = rowsOf<{
    id: string;
    kind: string;
    name: string;
    row_idx: number | null;
    parent_kind: string | null;
    parent_grid_rows: number | null;
    parent_grid_cols: number | null;
    holds: string | null;
  }>(
    await tx.execute(sql`
      select l.id, l.kind, l.name, l.row_idx,
        p.kind as parent_kind, p.grid_rows as parent_grid_rows,
        p.grid_cols as parent_grid_cols,
        (select i.name || coalesce(' ' || i.spec, '')
           from stock s join items i on i.id = s.item_id
          where s.location_id = l.id
          order by (i.archived_at is null) desc, s.qty desc, i.name
          limit 1) as holds
      from locations l left join locations p on p.id = l.parent_id
      where l.id = any(${`{${ids.join(",")}}`}::uuid[])
    `),
  );
  const places = new Map(rows.map((row) => [row.id, row]));
  // The nearest archived place at or above each one: an archived box archives
  // every compartment in it for this purpose, and the sentence names the box.
  const archivedAt = new Map(
    rowsOf<{ leaf: string; name: string }>(
      await tx.execute(sql`
        with recursive up as (
          select l.id as leaf, l.id, l.parent_id, l.name, l.archived_at, 0 as depth
            from locations l where l.id = any(${`{${ids.join(",")}}`}::uuid[])
          union all
          select u.leaf, p.id, p.parent_id, p.name, p.archived_at, u.depth + 1
            from locations p join up u on p.id = u.parent_id
        )
        select distinct on (leaf) leaf, name
          from up where archived_at is not null order by leaf, depth
      `),
    ).map((row) => [row.leaf, row.name]),
  );
  const issues: RunIssue[] = [];
  const taken = new Set<string>();
  for (const index of toCreate) {
    const line = lines[index];
    const placement = line?.data.placement;
    if (!line || !placement) continue;
    const place = places.get(placement.locationId);
    if (!place) {
      issues.push({ index, code: "place_gone", place: placement.locationId });
      continue;
    }
    const archivedName = archivedAt.get(place.id);
    if (archivedName !== undefined) {
      issues.push({ index, code: "archived", place: archivedName });
      continue;
    }
    // A space on a map: a compartment, or a bin that has a spot on a drawer's grid.
    if (
      isGridSpace(
        {
          kind: place.kind,
          rowIdx: place.row_idx === null ? null : Number(place.row_idx),
        },
        place.parent_kind === null
          ? null
          : {
              kind: place.parent_kind,
              gridRows:
                place.parent_grid_rows === null
                  ? null
                  : Number(place.parent_grid_rows),
              gridCols:
                place.parent_grid_cols === null
                  ? null
                  : Number(place.parent_grid_cols),
            },
      )
    ) {
      if (place.holds !== null && !line.share) {
        issues.push({
          index,
          code: "now_used",
          place: place.name,
          holds: place.holds,
        });
        continue;
      }
      if (taken.has(place.id) && !line.share) {
        issues.push({ index, code: "twice", place: place.name });
        continue;
      }
      taken.add(place.id);
    }
  }
  return issues;
}

/** The constraint of a foreign-key violation, raw or already turned into a ConflictError. */
function fkConstraintOf(error: unknown): string | null {
  if (error instanceof ConflictError) {
    const constraint = error.details?.constraint;
    return typeof constraint === "string" ? constraint : null;
  }
  const info = pgErrorInfo(error);
  return info?.code === PG_FOREIGN_KEY_VIOLATION && info.constraint
    ? info.constraint
    : null;
}

/**
 * Step 7's refusals: the place went (or an ancestor was archived) between the
 * check and the insert. Anything else is not the run's to explain.
 */
export async function refusalFor(
  tx: Database,
  index: number,
  line: ParsedLine,
  error: unknown,
): Promise<ConflictError | null> {
  const locationId = line.data.placement?.locationId;
  if (!locationId) return null;
  if (error instanceof NotFoundError && error.details?.locationId) {
    return new ConflictError(REFUSED, {
      details: {
        lines: [
          { index, code: "place_gone", place: locationId } satisfies RunIssue,
        ],
      },
    });
  }
  if (error instanceof ConflictError && error.details?.archivedId) {
    const [archived] = rowsOf<{ name: string }>(
      await tx.execute(
        sql`select name from locations where id = ${String(error.details.archivedId)}::uuid`,
      ),
    );
    return new ConflictError(REFUSED, {
      details: {
        lines: [
          {
            index,
            code: "archived",
            place: archived?.name ?? "",
          } satisfies RunIssue,
        ],
      },
    });
  }
  // The compartment was deleted (a merge or a resize) after the check: the
  // stock or movement row names a place that is no longer there.
  const constraint = fkConstraintOf(error);
  if (constraint && /^stock(_movements)?_location_id_/.test(constraint)) {
    return new ConflictError(REFUSED, {
      details: {
        lines: [
          { index, code: "place_gone", place: locationId } satisfies RunIssue,
        ],
      },
    });
  }
  return null;
}

/**
 * Makes a run of items in one transaction. A line whose item is already there
 * (the same kind, name, size and material) is answered "existing" and is
 * neither made nor placed, so the same request sent twice, at once or one
 * after the other, makes each item once. A place that changed since the owner
 * chose it refuses the whole run (`ConflictError`, details `{ lines:
 * RunIssue[] }`) with nothing written. Quantities go in only as stock
 * movements (0 means "lives here, empty"). Never written: `labelQty`,
 * `minQty`, tags, brand, unit, supplier links and photos. Nothing prints.
 *
 * Not caught: another writer that is not a run (the item form, "Put something
 * here") filling a compartment between the check and the commit. The
 * compartment is then shared, and both items show in it. Nor is a merged
 * compartment that is split again between the owner's tap and Add: the line
 * goes in the single cell the compartment's id still names.
 */
export async function createRun(
  db: Database,
  input: unknown,
  actor: string,
): Promise<{ lines: RunLineResult[] }> {
  const lines = parseRun(input);
  const ids = await transaction(async (tx) => {
    // One run at a time: an identical request waits here, then finds every line.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext('bindex.item-runs'))`,
    );
    const existing = await existingByName(tx, lines);
    const toCreate = lines.flatMap((_, i) => (existing.has(i) ? [] : [i]));
    const issues = await placeIssues(tx, lines, toCreate);
    if (issues.length > 0) {
      throw new ConflictError(REFUSED, { details: { lines: issues } });
    }
    const made = new Map<number, string>();
    for (const index of toCreate) {
      const line = lines[index] as ParsedLine;
      try {
        made.set(index, (await insertItem(tx, line.data, actor)).id);
      } catch (error) {
        throw (await refusalFor(tx, index, line, error)) ?? error;
      }
    }
    return lines.map((_, i) => ({
      id: (existing.get(i) ?? made.get(i)) as string,
      created: made.has(i),
    }));
  }, db).catch((error) => {
    throw translateServiceError(error);
  });

  const summaries = new Map(
    (
      await getItemSummaries(
        db,
        ids.map((entry) => entry.id),
      )
    ).map((summary) => [summary.id, summary]),
  );
  return {
    lines: ids.map((entry, index) => ({
      index,
      status: entry.created ? "created" : "existing",
      item: summaries.get(entry.id) as ItemSummary,
    })),
  };
}

// --- The run's screens -------------------------------------------------------------

/** A place in the form the run's screens use. */
type RunPlace = {
  id: string;
  code: string | null;
  name: string;
  path: string;
  /** A place with a map (an organiser box's compartments, a drawer's bins), where each line is placed by a tap. False for a plain place. */
  isBox: boolean;
};

/** The page of a place, as `placeHref` writes it. */
const placePage = (place: { code: string | null; id: string }) =>
  `/places/${place.code ?? place.id}`;

/**
 * The place a run goes in: a place with a map (an organiser box, or a drawer,
 * shelf or other place with a Gridfinity grid) or a plain place that can take
 * new items. A compartment is its box, and a bin with a spot on a grid is its
 * drawer. Null for an unknown, archived or nested-in-archived place.
 */
async function runPlace(
  db: Database,
  idOrCode: string | null | undefined,
): Promise<RunPlace | null> {
  const found = await findPlaceForNewItem(db, idOrCode);
  if (!found) return null;
  let place = await getLocation(db, found.id);
  const parent = place?.parentId ? await getLocation(db, place.parentId) : null;
  if (place && isGridSpace(place, parent)) {
    const owner = place.parentId
      ? await findPlaceForNewItem(db, place.parentId)
      : null;
    place = owner ? await getLocation(db, owner.id) : null;
  }
  if (!place) return null;
  return {
    id: place.id,
    code: place.code,
    name: place.name,
    path: place.pathText,
    isBox: hasMap(place),
  };
}

export type RunSetup = {
  place: RunPlace | null;
  /** Every place with a map and every plain place, by path (a compartment, and a bin with a spot on a grid, is chosen on its place's map, so it is left out), for the place Select ("No place yet" is the screen's own). */
  places: PlaceOption[];
  /** The place's page, else /inventory. */
  backHref: string;
};

/**
 * What the run's first page needs: the place named in the address (kept only
 * when it is a box or a plain place; a compartment's place is its box), the
 * places a run can go in, and where Back leads.
 */
export async function runSetup(
  db: Database,
  params: RunParams,
): Promise<RunSetup> {
  const place = await runPlace(db, params.place);
  const places = flattenPlaces(await getTree(db)).filter(
    (option) => !isMapSpace(option),
  );
  return {
    place,
    places,
    backHref: place ? placePage(place) : "/inventory",
  };
}

export type RunGrid = {
  /** The split the grid is for: the one asked for, else the default of 4.10, with every part filled in. */
  split: RunSplit;
  ownSplits: { threads: string[] };
  /** The kind's items that sit in a cell of this split. */
  existing: RunExisting[];
  /** Name, split and column of every one of the kind's items that sits in a cell, in any split. */
  siblings: Sibling[];
  /** The box where most of the kind's items have their main place. */
  suggestedPlaceId: string | null;
};

const THREAD_KINDS: readonly RunKindId[] = ["machine-screw", "nut", "washer"];

/**
 * What the which-step needs for one kind: the split to open on, which of the
 * variants of that split the owner has, the names the owner's items go by and
 * the threads they have. It writes nothing, and returns only the split's items
 * and a list of name, split and column, never whole items.
 */
export async function runGrid(
  db: Database,
  input: { kind: RunKindId; split?: RunSplit; placeId?: string | null },
): Promise<RunGrid> {
  const { kind } = input;
  // The type says so, but a caller outside the type system (a service call from
  // an adapter) could pass a kind a run does not offer, whose tables do not exist.
  if (!(RUN_KIND_IDS as readonly string[]).includes(kind)) {
    throw new ValidationError("A run does not offer that kind of part");
  }
  const facts = factsOfKind(await categoryFacts(db, {}), kind);
  const read = facts.map((fact) => {
    const reading = readPartMemo(fact);
    const place = reading ? tablePlace(reading) : null;
    return {
      fact,
      reading,
      place: place && isTablePlace(place) ? place : null,
    };
  });
  const inCells = read.flatMap((entry) =>
    entry.place ? [{ ...entry, place: entry.place }] : [],
  );
  const boxes = await mainBoxes(
    db,
    inCells.map((entry) => entry.fact.id),
  );
  const withBox = inCells.map((entry) => ({
    name: entry.fact.name,
    split: entry.place.split,
    colKey: entry.place.colKey,
    boxId: boxes.get(entry.fact.id)?.boxId ?? null,
    boxName: boxes.get(entry.fact.id)?.boxName ?? null,
  }));

  let placeBoxId: string | null = null;
  if (input.placeId) {
    const chosen = await getLocation(db, input.placeId);
    if (chosen && hasMap(chosen)) placeBoxId = chosen.id;
  }
  const split = normaliseSplit(
    kind,
    input.split ?? chooseSplit(kind, withBox, placeBoxId),
  );
  const tableKey = tableKeyOf(kind, split);

  const threads = new Set<string>();
  if (THREAD_KINDS.includes(kind)) {
    for (const { reading } of read) {
      if (reading && "thread" in reading && reading.thread) {
        threads.add(reading.thread);
      }
    }
  }
  return {
    split,
    ownSplits: {
      threads: [...threads].sort(
        (a, b) => Number(a.slice(1)) - Number(b.slice(1)),
      ),
    },
    existing: inCells
      .filter((entry) => entry.place.tableKey === tableKey)
      .map((entry) => ({
        key: variantKey(entry.place),
        rowKey: entry.place.rowKey,
        colKey: entry.place.colKey,
        code: entry.fact.code,
        quantity: entry.fact.quantity,
        name: entry.fact.name,
      })),
    siblings: withBox.map(({ name, split: s, colKey }) => ({
      name,
      split: s,
      colKey,
    })),
    suggestedPlaceId: suggestBox(withBox),
  };
}

/** The items of a code list, in the order given: unknown codes and repeats are left out, at most 48. */
async function summariesOf(
  db: Database,
  codes: readonly string[],
): Promise<ItemSummary[]> {
  const resolved = await Promise.all(
    codes.slice(0, MAX_RUN_LINES).map((code) => resolveItemId(db, code)),
  );
  const ids: string[] = [];
  for (const id of resolved) if (id && !ids.includes(id)) ids.push(id);
  const found = new Map(
    (await getItemSummaries(db, ids)).map((summary) => [summary.id, summary]),
  );
  return ids.flatMap((id) => {
    const summary = found.get(id);
    return summary ? [summary] : [];
  });
}

/**
 * What the done page shows: the items of the codes in the address, in that
 * order (codes that match nothing are left out), and the place. Reads only.
 */
export async function runDone(
  db: Database,
  input: { added: string[]; had: string[]; place: string | null },
): Promise<{
  added: ItemSummary[];
  had: ItemSummary[];
  place: { code: string | null; name: string; href: string } | null;
}> {
  const found = await findPlaceForNewItem(db, input.place);
  const place = found ? await getLocation(db, found.id) : null;
  return {
    added: await summariesOf(db, input.added),
    had: await summariesOf(db, input.had),
    place: place
      ? { code: place.code, name: place.name, href: placePage(place) }
      : null,
  };
}
