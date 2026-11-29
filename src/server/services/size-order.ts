import "server-only";
import { type SQL, type SQLWrapper, sql } from "drizzle-orm";

/**
 * The order of items that share a name: by size, smallest first, as a person
 * counts ("3x6, 3x8, 3x10 ... 3x50"; "M2, M2.5, M3, M10"), not as letters sort
 * ("3x10" before "3x6").
 *
 * The rule, worked out from `items.spec_norm` (the spec in lower case, with no
 * spaces, and "×", "X" and "*" written "x"; the same text the search matches):
 *
 * 1. A spec is read as a row of tokens, left to right: a fraction ("1/4" is
 *    0.25, so "1/4-20" comes before "5/16-18" and "1/2-13"), a number ("8",
 *    "2.5", ".5") or a run of anything else ("m", "x", "mm", "-", "nema").
 * 2. Two specs are compared token by token. A number comes before a run of
 *    text; numbers go by value (2 < 2.5 < 3 < 10), runs of text by their bytes
 *    ("bt" before "m", "m" before "mm"); the spec that is the start of the
 *    other comes first ("M3" before "M3x8", "3x6" before "3x6x2").
 * 3. So "3x6" < "3x8" < "3x10" < "6x3mm" < "10x3mm" < "bt3x8" < "bt3x10" <
 *    "d5" < "m2" < "m2.5x12" < "m3" < "m3x5x4" < "m3x8" < "m3x10" < "m4x6" <
 *    "m10" < "nema17". A bare number comes before one with a letter in front
 *    of it, and letters group the sizes of one family ("bt…", then "m…").
 * 4. An item with no spec (none, or an empty one) comes after every size.
 * 5. A sign is text ("-5" and "+5" come after every number), only the digits
 *    0 to 9 are numbers (a size in other digits is text, after the Latin
 *    letters), and a fraction with a zero denominator ("1/0") counts as the largest number.
 * 6. Only the first 40 characters count; a number is read to 8 whole digits and
 *    6 decimals. Specs that read alike ("m3x8" and "M3×8", or "1/4" and "0.25")
 *    tie, and the item's id puts them in a fixed order.
 *
 * The key is one text built from the tokens, so that the bytes of the key
 * (`collate "C"`, which no server setting changes) sort as the rule says: a
 * number is "1", its whole part padded to 8 digits and its decimals padded to
 * 6; a run of text is "2", the run and a space (below every other character,
 * so "m" comes before "mm"); no spec is "9". A key is about 15 characters a
 * number. It is worked out for the rows a search keeps, one small expression
 * each, never stored: `items` has a generated `spec_norm`, and the schema is
 * not ours to change here.
 */

/** Fraction, number, other: the three kinds of token, as the groups 1-2, 3 and 4 of one match. */
const TOKENS =
  "([0-9]+)/([0-9]+)|([0-9]*[.][0-9]+|[0-9]+)|((?:(?![.][0-9])[^0-9])+)";

/** How much of a spec is read. */
const READ_CHARS = 40;

/**
 * The SQL of the size key for a `spec_norm` expression (a column or `i.spec_norm`),
 * as text compared in the "C" collation, so a key in a cursor compares the same on every server.
 */
export function sizeKey(specNorm: SQLWrapper): SQL<string> {
  return sql<string>`(coalesce((
    select string_agg(
      case when t.m[4] is not null then '2' || t.m[4] || ' '
           else '1'
             || (case when length(split_part(t.v, '.', 1)) > 8 then '99999999'
                      else lpad(split_part(t.v, '.', 1), 8, '0') end)
             || rpad(split_part(t.v, '.', 2), 6, '0')
      end, '' order by t.n)
    from (
      select r.m, r.n,
             case when r.m[1] is not null
                  then coalesce(round(r.m[1]::numeric / nullif(r.m[2]::numeric, 0), 6)::text, '99999999')
                  else r.m[3] end as v
      from regexp_matches(left(${specNorm}, ${sql.raw(String(READ_CHARS))}), ${sql.raw(`'${TOKENS}'`)}, 'g') with ordinality as r(m, n)
    ) t
  ), '9') collate "C")`;
}

/** A key from a cursor, in the same collation as `sizeKey`. */
export function sizeKeyParam(key: string): SQL {
  return sql`(${key}::text collate "C")`;
}
