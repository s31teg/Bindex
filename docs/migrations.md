# Database migrations and schema notes

This page supplements `docs/architecture.md` (the data model) with the parts of the schema that are easy to break, and with the rules for changing it.

## Who changes the schema

Migrations are numbered files in `drizzle/` plus a journal and one snapshot per file in `drizzle/meta/`. Two people who each run `npm run db:generate` get the same next number and snapshots that both name the same parent. Git cannot merge that mechanically.

- **One owner.** Exactly one person edits `src/server/db/schema.ts` and `drizzle/` at a time. Everyone else asks for the change, or works against the schema as it is.
- **If two changes are in flight,** land them serially: the second author rebases onto the first, deletes their generated migration and snapshot, and runs `npm run db:generate` again so the numbering and `prevId` chain follow on from the merged state.
- `test/migrations-journal.test.ts` fails when the journal, the SQL files and the snapshot chain disagree, which is how a bad merge shows up.
- Migrations that have been applied anywhere other than a throw-away database are never edited; add a new one.
- Run `npm run db:generate` after changing `schema.ts` and it must report "No schema changes" before you commit.
- Hand-written SQL (functions, triggers, views) goes in a migration made with `npm run db:generate -- --custom --name=<name>`; separate statements with `--> statement-breakpoint`. `npm run db:generate` runs drizzle-kit under the `react-server` condition so that `server-only` resolves, and works on any operating system.

## Migration order matters

`0000_extensions_and_functions.sql` runs before the tables on purpose. `items.spec_norm` and `items.search` are generated columns, and a generated column may only call `IMMUTABLE` functions, so the helpers they use must exist first:

- `bindex_spec_norm(text)`: the canonical form of a size specification. It removes whitespace, lower-cases **ASCII letters only**, and maps `×`, `X` and `*` to `x`. It must stay in step with `normaliseSpec()` in `src/lib/spec.ts`. The spec column itself holds the display form (`M3×8`, made by `formatSpec()` in the same file, whoever writes it); `spec_norm` is generated from it. The lower-casing is ASCII-only because PostgreSQL's `lower()` follows the database's `LC_CTYPE` while JavaScript's `toLowerCase()` does not; on a `C`-locale database they disagree on `Ø` and `Ä`. `src/server/db/spec-norm.test.ts` checks the two agree, including on a `C`-locale database when `TEST_DATABASE_URL` is set.
- `bindex_array_text(text[])`: an `IMMUTABLE` wrapper over `array_to_string`, which is only `STABLE`.

## Adding a column to a live table

`0004_location_height_units.sql` adds `locations.height_units`: nullable, no default, so PostgreSQL changes only the catalogue (no rewrite, checked by `relfilenode`), and no backfill, because null means "not recorded". Its check is validated at once, which is safe because every existing row is null. Add later columns the same way; a check that existing rows could fail goes in as `NOT VALID`, then `VALIDATE CONSTRAINT`, in a migration of its own.

## Adding a table to a live database

`0005_loose_contents.sql` creates `loose_contents` (the list of names a place keeps without counting them, design-spec amendment 42) and changes no table that exists. It is safe to apply to a database that holds data, for these reasons:

- It creates one empty table: no `ALTER` of `locations` or `photos`, no rewrite and no backfill. Its two foreign keys (to `locations`, which cascades, and to `photos`, which sets null) take a `SHARE ROW EXCLUSIVE` lock on those two tables only for the moment it takes to register them, and with no rows in the new table there is nothing to validate. `relfilenode` of `locations` and `photos` is the same before and after (checked by hand on PostgreSQL 14; no test does it).
- The `migrate` service runs before the new app starts (`condition: service_completed_successfully` in `docker-compose.yml`), so no request writes while it runs, and Drizzle's migrator applies every pending migration in one transaction: a failure leaves the database as it was.
- An older image ignores the table, so going back is harmless. Take a backup first all the same, as `docs/deployment.md` says.
- Every construct exists on PostgreSQL 14 (see "Database requirements").

There is no index beyond the key and no generated column on purpose. A search reads at most a few hundred rows of at most 50 short lines, and a match must be decided line by line (a place whose "Power drill" and "Bank cards" are on two lines is not a "power bank"), which no index over the whole list can answer. If one is ever needed, an expression index can be added in a migration of its own, on a table that is then still small.

## The stock ledger

`0002_ledger_trigger_and_drift_view.sql` holds the trigger that keeps `stock` equal to the sum of `stock_movements`:

- The `AFTER INSERT` trigger does an **UPDATE, then INSERT if no row was updated**, in a loop that retries on `unique_violation`. It is not `INSERT ... ON CONFLICT DO UPDATE`: PostgreSQL checks `CHECK (qty >= 0)` against the proposed insert tuple before it looks for a conflict, so an upsert of a negative delta would be rejected even when the row exists and has plenty of stock.
- `UPDATE`, `DELETE` and `TRUNCATE` on `stock_movements` raise. TRUNCATE has a statement-level trigger because it does not fire row triggers. Test code that needs a clean slate uses `resetData()` in `test/helpers/db.ts`, which disables the TRUNCATE guard for the length of one transaction; the application never truncates.
- Every trigger function pins `SET search_path = public, pg_catalog`.
- `stock_drift` lists any `(item, location)` whose quantity differs from its movements. Tests assert it is empty after every test (`setupTestDb`).

## Constraints a service must still enforce

- `locations`: cell indices are non-negative and a compartment must have a parent (database checks). An organiser box counts compartments, one cell each. The same columns serve a second kind of grid: a drawer, shelf or other place with a grid (a bin grid, made by `addGrid` in `src/server/services/bins.ts`) counts its grid and the positions and spans of its children in cells of 21 mm, half a Gridfinity unit, so a 9 × 6 drawer stores 18 × 12. The database cannot tell the two apart: `cellsPerUnit` in `src/lib/grid.ts` decides by kind, and a place's kind never changes. Whether a cell lies inside its box's grid and whether spans overlap are for the locations service to check, and for a bin grid the bins service (`arrangeBins`, which checks every bin inside the grid and no two over one cell after all its changes, under the tree lock; `locations_compartment_cell_uq` is only the last guard and a violation there is answered "That place on the grid is taken now; try again."); so is that `row_idx` and `col_idx` are set together (the database checks that only for compartments: every bin service writes both or neither, and a test reads them back). `height_units` is checked by the database (a box only, 1 to 30). A merge hides compartments with `archived_at` set to the database's `now()`, the same time as the merge's stock movements; nothing else archives a compartment, because a split finds a merge's cells by that time.
- `loose_contents` (the loose contents of a place, `src/server/services/loose-contents.ts`): the database holds only the counts (at most 50 `lines`, at most 25 `suggested`), the three notes and `rev >= 0`. The service holds the rest: each line is cleaned (`cleanLooseLine` in `src/lib/loose.ts`) and is 1 to 80 characters; no two lines are equal by `looseKey` (JavaScript lower case after NFKC, never SQL `lower()`, which follows `LC_CTYPE`: the reason `bindex_spec_norm` lower-cases ASCII only); a compartment has no row; an archived place and a place inside an archived one are not changed; and `rev` is bumped under the row's lock by every change of `lines`. A stale `rev` is refused, not merged. The waiting suggestion is never the list: it is not searched and not counted, and it is shown only while `suggested_photo_id` is the place's photo.
- `supplier_links.is_primary` defaults to `false`, and at most one link per item may be primary. The suppliers service makes an item's first link primary and moves the flag when asked; it must never rely on the default.
- `api_tokens.scopes` must be a non-empty subset of `read`, `write`, `print`, `admin`.
- `PUBLIC_BASE_URL` and the `publicBaseUrl` setting share one validator, `baseUrlSchema` in `src/lib/base-url.ts`: an http(s) origin with no path.

## Database requirements

PostgreSQL 14 or newer with the `pg_trgm` extension, any UTF-8 encoding and any `LC_CTYPE`. The test suite runs on PGlite and, with `TEST_DATABASE_URL`, on a real server.
