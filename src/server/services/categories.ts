import "server-only";
import { sql } from "drizzle-orm";
import { NO_CATEGORY } from "@/lib/category";
import {
  type CategoryFact,
  type CategoryIndex,
  categoryIndex,
} from "@/lib/category-chips";
import { TABLE_MEMBERS_MAX, type TableMember } from "@/lib/variant-table";
import type { Database } from "@/server/db/types";
import { ValidationError } from "@/server/errors";
import { categoryFacts, getItemSummaries } from "./items";
import { isUuid, rowsOf } from "./stock";

/**
 * What a category view is made of: the facts of every item that matches the
 * search (one statement), the index over them, and, for the items drawn as
 * table cells, their summaries with the box of their main place. Categories
 * are read, never stored: nothing here writes.
 */

/**
 * The facts of every active item that matches the query, and the index of
 * their categories. When `chosen` is a typed category that none of those
 * facts holds (a search hid all its items), `chosenLabel` is the spelling the
 * owner typed, found with one more statement without the search; it is null
 * when no item holds the key at all.
 */
export async function loadCategories(
  db: Database,
  input: { query?: string; chosen?: string | null },
): Promise<{
  facts: CategoryFact[];
  index: CategoryIndex;
  chosenLabel: string | null;
}> {
  const facts = await categoryFacts(db, { query: input.query });
  const index = categoryIndex(facts);
  let chosenLabel: string | null = null;
  const chosen = input.chosen ?? null;
  if (
    chosen !== null &&
    chosen !== NO_CATEGORY &&
    input.query &&
    index.label(chosen) === null
  ) {
    const everything = categoryIndex(await categoryFacts(db, {}));
    chosenLabel = everything.label(chosen);
  }
  return { facts, index, chosenLabel };
}

/**
 * A bin, in SQL, for `l` (the place) and `p` (its parent): a box with no grid
 * in a drawer, shelf or other place that has one. A bin counts as its drawer
 * in a table of parts, as a compartment counts as its box.
 */
const BIN_SQL = sql`(l.kind = 'box' and l.grid_rows is null and p.grid_rows is not null and p.kind in ('drawer', 'shelf', 'other'))`;

type MainBox = {
  placeName: string;
  placeKind: string;
  boxId: string | null;
  boxName: string | null;
  places: number;
};

/**
 * For each item, its main place (the stock row with the most quantity, ties
 * by location id: the search's own rule), the box that place is or sits in
 * (null when it is in none), and how many places the item has. Items with no
 * stock row are not in the map. One statement.
 */
export async function mainBoxes(
  db: Database,
  ids: readonly string[],
): Promise<Map<string, MainBox>> {
  const valid = [...new Set(ids.filter((id) => isUuid(id)))];
  const result = new Map<string, MainBox>();
  if (valid.length === 0) return result;
  const list = `{${valid.join(",")}}`;
  const rows = rowsOf<{
    item_id: string;
    place_name: string;
    place_kind: string;
    box_id: string | null;
    box_name: string | null;
    places: number | string;
  }>(
    await db.execute(sql`
      with main as (
        select distinct on (s.item_id) s.item_id, s.location_id
        from stock s where s.item_id = any(${list}::uuid[])
        order by s.item_id, s.qty desc, s.location_id
      ),
      counts as (
        select item_id, count(*)::int as places from stock
        where item_id = any(${list}::uuid[]) group by item_id
      )
      select m.item_id, l.name as place_name,
             case when ${BIN_SQL} then 'bin' else l.kind end as place_kind,
             case when l.kind = 'compartment' or (${BIN_SQL}) then p.id when l.kind = 'box' then l.id end as box_id,
             case when l.kind = 'compartment' or (${BIN_SQL}) then p.name when l.kind = 'box' then l.name end as box_name,
             c.places
      from main m join locations l on l.id = m.location_id
      left join locations p on p.id = l.parent_id
      join counts c on c.item_id = m.item_id
    `),
  );
  for (const row of rows) {
    result.set(row.item_id, {
      placeName: row.place_name,
      placeKind: row.place_kind,
      boxId: row.box_id,
      boxName: row.box_name,
      places: Number(row.places),
    });
  }
  return result;
}

/**
 * Table members for these ids (at most `TABLE_MEMBERS_MAX`), in name order:
 * the item summaries and the main place of each with its box and the number
 * of places. Two statements.
 */
export async function tableMembers(
  db: Database,
  ids: readonly string[],
): Promise<TableMember[]> {
  const unique = [...new Set(ids.filter((id) => isUuid(id)))];
  if (unique.length > TABLE_MEMBERS_MAX) {
    throw new ValidationError(
      `At most ${TABLE_MEMBERS_MAX} items can be table members`,
      { details: { count: unique.length } },
    );
  }
  const summaries = await getItemSummaries(db, unique);
  const boxes = await mainBoxes(db, unique);
  return summaries.map((item) => {
    const main = boxes.get(item.id);
    let place: TableMember["place"] = null;
    if (main) {
      if (
        (main.placeKind === "compartment" || main.placeKind === "bin") &&
        main.boxName
      ) {
        place = {
          step: main.placeName,
          box: main.boxName,
          spoken: `${main.boxName} / ${main.placeName}`,
        };
      } else if (main.placeKind === "box") {
        place = {
          step: main.placeName,
          box: main.placeName,
          spoken: main.placeName,
        };
      } else {
        place = { step: main.placeName, box: null, spoken: main.placeName };
      }
    }
    return {
      id: item.id,
      code: item.code,
      kind: item.kind,
      name: item.name,
      spec: item.spec,
      material: item.material,
      pictureChoice: item.pictureChoice,
      quantity: item.quantity,
      minQty: item.minQty,
      state: item.state,
      place,
      placeCount: main?.places ?? 0,
    };
  });
}
