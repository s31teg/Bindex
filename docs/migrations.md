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

### Another table: `item_barcodes` (0007)

`0007_item_barcodes.sql` creates `item_barcodes`, the barcodes from an item's packets that the owner paired with it (design-spec amendment 45). It is one `CREATE TABLE`, one foreign key to `items` (`ON DELETE cascade`), a unique index on (`item_id`, `key`) and an index on `key`, and it changes no table that exists. The reasons it is safe to apply to a database that holds data are those of 0005:

- It creates one empty table: no `ALTER` of `items`, no rewrite, no default added to a live table and no backfill. The foreign key takes a `SHARE ROW EXCLUSIVE` lock on `items` for the moment it takes to register, and with no rows in the new table there is nothing to validate; both indexes are built on an empty table.
- The `migrate` service runs before the new app starts (`condition: service_completed_successfully` in `docker-compose.yml`), so no request waits on the lock, and Drizzle's migrator applies every pending migration in one transaction: a failure leaves the database as it was, and with an earlier migration pending too, both land or neither does.
- Every construct exists on PostgreSQL 14 and on PGlite (`gen_random_uuid()` is core from PostgreSQL 13 and every table already uses it).
- There is no backfill on purpose: a migration changes shape, not facts, and a stored photo can show another packet beside the one being added. The barcodes in photos that are already stored are offered when that barcode is scanned and nothing carries it.
- Take a backup first, as `docs/deployment.md` says for every update.

It was checked by hand on PostgreSQL 14.24, as follows. A database was migrated with the `drizzle` folder as it was before 0007 (7 migrations) and filled with the demo data (`seed-demo` of that older tree) and one row each of `photos` and `loose_contents`. This folder's migrate then said "applied 1 migration(s)", between two log lines 17 ms apart. The counts were the same before and after (69 places, 12 items, 12 stock rows, 13 stock movements, 3 supplier links, 1 photo, 1 loose contents, 81 public codes), `relfilenode` of `items`, `stock`, `stock_movements`, `photos`, `locations` and `supplier_links` was the same (no rewrite), and `item_barcodes` existed and was empty. An insert with the source `scan` was accepted and one with the source `shop` was refused by `item_barcodes_source_check`; deleting an item that had no stock history took its barcode with it. The older folder's migrate then said "nothing to apply: the database is up to date" and exited 0. No test repeats the by-hand run; `src/server/db/item-barcodes-schema.test.ts` holds the table's checks, indexes and cascade, on PGlite and on a real server.

What an older image does on the upgraded database:

- Its `migrate` says "nothing to apply" and exits 0, and the app starts; `/api/health` answers and the item list (`GET /api/v1/items`) works.
- It never reads the table. A scan of a barcode finds nothing, as before; the item page shows no Barcodes card; REST and MCP answers have no `barcodes`.
- Deleting an item that never held stock still works: the cascade is in the database.
- An open draft whose `intakes.prefill` carries `barcodes` or `barcodeChoices` is read without them (the draft reader takes only the fields it knows); saved there, it remembers no barcode and drops the two fields. Nothing fails.
- Nothing needs undoing before going back, and nothing is lost going forward again: every remembered barcode is where it was.

### A nullable column: `items.picture_choice` (0008)

`0008_item_picture_choice.sql` adds `items.picture_choice`, the owner's chosen picture of a part (design-spec amendment 48): one `ALTER TABLE … ADD COLUMN` of type `jsonb`, nullable, no default, no check, no index. It follows "Adding a column to a live table": PostgreSQL changes only the catalogue (no rewrite), every row reads null, and null means "Bindex decides", which is what every part did before. No row and no picture changes. Every construct exists on PostgreSQL 14 and on PGlite. Take a backup first, as `docs/deployment.md` says for every update.

It was checked by hand on PostgreSQL 14.24, as follows. A database was migrated with the `drizzle` folder as it was before 0008 (8 migrations) and filled with the demo data (`seed-demo` of that older tree: the newer tree's `seed-demo` names `picture_choice` and cannot run before 0008) and one row each of `photos` and `loose_contents`. This folder's migrate then said "applied 1 migration(s)", between two log lines 7 ms apart. The counts were the same before and after (69 places, 12 items, 12 stock rows, 13 stock movements, 3 supplier links, 1 photo, 1 loose contents, 81 public codes), `relfilenode` of `items`, `stock`, `stock_movements` and `photos` was the same (no rewrite), and `items.picture_choice` existed as a nullable `jsonb` with no default, null in all 12 rows. An update setting `{"source":"none"}` on one item was accepted (`jsonb` shows it as `{"source": "none"}`), and setting it back to null left 12 rows null. The older folder's migrate then said "nothing to apply: the database is up to date" and exited 0. No test repeats the by-hand run; `src/server/services/items.test.ts` holds the column's round trip on PGlite and on a real server.

What an older image does on the upgraded database:

- Its `migrate` says "nothing to apply" and exits 0, and the app starts; every read and write names its columns (`findItem` selects the table as the older schema knows it, the searches list their columns), so the column is never read or written.
- A part with a chosen picture shows the picture Bindex decides, everywhere; one with a chosen "no picture" shows Bindex's picture again. Editing the part there keeps the choice, because nothing writes the column; it shows again when the newer image runs.
- Making a part a tool there leaves its choice stored; the newer image reads a tool's stored value as no choice everywhere (`findItem`, the searches, a draft), so it never shows one, and clears it the next time the item is saved, including the save that makes the tool a part again (the part starts with no choice, unless that save gives one).
- An open draft whose `intakes.prefill` carries `pictureChoice` is read without it; saved there, the draft drops it. Nothing fails.
- Nothing needs undoing before going back, and nothing is lost going forward again.

## Widening a list of values (0006)

`0006_storage_boxes_and_bags.sql` allows two more kinds of place, `storage_box` and `bag` (design-spec amendment 44). `locations.kind` is text with a check built from `LOCATION_KINDS` (`src/lib/domain.ts`), so a new kind is a new check and no column. The file is two statements:

```sql
ALTER TABLE "locations" DROP CONSTRAINT "locations_kind_check";--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_kind_check" CHECK ("locations"."kind" in ('room', 'cabinet', 'drawer', 'shelf', 'box', 'compartment', 'other', 'storage_box', 'bag'));
```

It is made by appending the kinds to `LOCATION_KINDS`, running `npm run db:generate -- --name=storage_boxes_and_bags`, reading the SQL, running `npx biome format --write drizzle` (drizzle-kit writes `drizzle/meta/_journal.json` and the new snapshot without a final newline, and Biome fails on them) and running `npm run db:generate` again, which must say "No schema changes". `src/server/db/schema.ts` does not change: it builds the check from the list. Add the next widened list the same way.

It is safe to apply to a database that holds data, for these reasons:

- The new list contains the old one, so every existing row passes the new check, and it does not need `NOT VALID` (that is for a check that existing rows could fail, as "Adding a column to a live table" says).
- No column, no default, no rewrite and no backfill. Both statements take an `ACCESS EXCLUSIVE` lock on `locations`, held to the end of the migration's transaction; the second validates every row with one scan of the table, which holds a few hundred or a few thousand rows.
- It was checked by hand on PostgreSQL 14.24, as follows. A database was migrated with the `drizzle` folder as it was before 0006 and filled with the demo data (`seed-demo`) and one row each of `loose_contents` and `photos`. Then this folder's migrate said "applied 1 migration(s)", between two log lines 8 ms apart. The counts were the same before and after (69 places, 12 items, 12 stock rows, 13 stock movements, 1 photo, 1 loose contents), `relfilenode` of `locations` was the same (no rewrite), the check was `convalidated`, an insert of kind `bag` under a room worked and one of kind `sack` was refused by `locations_kind_check`. The older folder's migrate then said "nothing to apply: the database is up to date" and exited 0. An earlier run of the two statements on a database with rows took 5 ms. No test repeats the by-hand run; `src/server/db/constraints.test.ts` holds the check itself, on PGlite and on a real server.
- The `migrate` service runs before the app starts (`condition: service_completed_successfully` in `docker-compose.yml`), so no request waits on the lock, and Drizzle's migrator applies every pending migration in one transaction: between the two statements nobody can write, and a failure leaves the old check in place.
- Both statements exist on PostgreSQL 14 and on PGlite.
- Take a backup first, as `docs/deployment.md` says for every update.

### What an older image does on the upgraded database

Its `migrate` says "nothing to apply" and exits 0, the app starts and `/api/health` answers. Until a storage box or a bag exists nothing differs. Once one exists:

- the Places screen, every place page (on a phone as on a desktop: a place page's Move picker and the desktop tree draw every kind, so every place has the error page, not only the storage box and its bags), every place picker, and scanning or opening a place's code (`/i/<code>`) show the error page "Something went wrong", because the image has no icon for the kind;
- Inventory, items, scanning an item, Labels and stock checks keep working; Inventory still lists a bag, by a line of its list (Loose contents), and names its place as "Box 07 / Bag 1";
- MCP `list_locations` fails as a whole, and `get_location_contents` and `search_parts` fail whenever their answer names a new kind, because outputs are checked against the closed list of kinds;
- `POST /locations` refuses the new kinds (400);
- a storage box's or a bag's 35 × 15 mm label prints its path on the second line (not its description) and nothing on the third.

### The way back

Take a backup, then, before starting the older image, change the two kinds to the one the older image knows:

```sql
UPDATE locations SET kind = 'other' WHERE kind IN ('storage_box', 'bag');
```

The widened check accepts `other`, the older image draws these places as "Place", and nothing else is lost: names, codes, printed labels, photos, lists and stock. Going forward again later needs nothing undone; the places stay "Place" and can be made again as storage boxes and bags (a place's kind never changes).

## The stock ledger

`0002_ledger_trigger_and_drift_view.sql` holds the trigger that keeps `stock` equal to the sum of `stock_movements`:

- The `AFTER INSERT` trigger does an **UPDATE, then INSERT if no row was updated**, in a loop that retries on `unique_violation`. It is not `INSERT ... ON CONFLICT DO UPDATE`: PostgreSQL checks `CHECK (qty >= 0)` against the proposed insert tuple before it looks for a conflict, so an upsert of a negative delta would be rejected even when the row exists and has plenty of stock.
- `UPDATE`, `DELETE` and `TRUNCATE` on `stock_movements` raise. TRUNCATE has a statement-level trigger because it does not fire row triggers. Test code that needs a clean slate uses `resetData()` in `test/helpers/db.ts`, which disables the TRUNCATE guard for the length of one transaction; the application never truncates.
- Every trigger function pins `SET search_path = public, pg_catalog`.
- `stock_drift` lists any `(item, location)` whose quantity differs from its movements. Tests assert it is empty after every test (`setupTestDb`).

## Constraints a service must still enforce

- `locations`: cell indices are non-negative and a compartment must have a parent (database checks). An organiser box counts compartments, one cell each. The same columns serve a second kind of grid: a drawer, shelf or other place with a grid (a bin grid, made by `addGrid` in `src/server/services/bins.ts`) counts its grid and the positions and spans of its children in cells of 21 mm, half a Gridfinity unit, so a 9 × 6 drawer stores 18 × 12. The database cannot tell the two apart: `cellsPerUnit` in `src/lib/grid.ts` decides by kind, and a place's kind never changes. Whether a cell lies inside its box's grid and whether spans overlap are for the locations service to check, and for a bin grid the bins service (`arrangeBins`, which checks every bin inside the grid and no two over one cell after all its changes, under the tree lock; `locations_compartment_cell_uq` is only the last guard and a violation there is answered "That place on the grid is taken now; try again."); so is that `row_idx` and `col_idx` are set together (the database checks that only for compartments: every bin service writes both or neither, and a test reads them back). `height_units` is checked by the database (a box only, 1 to 30). A merge hides compartments with `archived_at` set to the database's `now()`, the same time as the merge's stock movements; nothing else archives a compartment, because a split finds a merge's cells by that time.
- `locations` of kind `storage_box` and `bag` (migration 0006): the database holds only the list of kinds. The services hold the rest. A bag holds no places, and a storage box never goes inside a storage box or a bag (`assertCanContain` in `src/server/services/locations.ts`, for create, `createBox` and move alike). A storage box and a bag never get a grid (`FLAT_KINDS` in `src/server/services/bins.ts` leaves them out) or a height (`locations_height_units_check` allows a height only on `box`). A place's kind never changes. A place created in or moved into a storage box without a given `sort` takes one more than the highest `sort` among that box's places, and a place moved out of a storage box into a place that is not one (or to the top level) takes `sort` 0. A storage box's or a bag's description is the first line of its notes, at most 60 characters when typed in the add sheets.
- `loose_contents` (the loose contents of a place, `src/server/services/loose-contents.ts`): the database holds only the counts (at most 50 `lines`, at most 25 `suggested`), the three notes and `rev >= 0`. The service holds the rest: each line is cleaned (`cleanLooseLine` in `src/lib/loose.ts`) and is 1 to 80 characters; no two lines are equal by `looseKey` (JavaScript lower case after NFKC, never SQL `lower()`, which follows `LC_CTYPE`: the reason `bindex_spec_norm` lower-cases ASCII only); a compartment has no row; an archived place and a place inside an archived one are not changed; and `rev` is bumped under the row's lock by every change of `lines`. A stale `rev` is refused, not merged. The waiting suggestion is never the list: it is not searched and not counted, and it is shown only while `suggested_photo_id` is the place's photo.
- `item_barcodes` (migration 0007, `src/server/services/barcodes.ts`): `key` is `barcodeKey(text).key` from `src/lib/barcode.ts`, computed in TypeScript only and never in SQL (SQL `upper()` follows `LC_CTYPE`, as `lower()` does for `bindex_spec_norm`), and `text` is the reading as `barcodeKey` keeps it. A text `barcodeKey` refuses is never stored. An item has at most 20 rows, counted under the item's row lock (`select … for update` on `items`). An archived item gets no new barcode, but its barcodes may still be removed. A supplier link's `product_code` is never copied into `item_barcodes` or the reverse; the owner may remember a text that is also another item's store code, and the two items then count as carriers side by side. A row is never updated, only added and removed. The database holds only the source list, the lengths (key 4 to 64, text 1 to 200), the unique pair and the cascade.
- `items.picture_choice` (migration 0008, `src/lib/picture-choice/choice.ts`): the database holds any JSON. The services write only SQL NULL or a value `checkPictureChoice` accepts (`{"source":"none"}`, or a drawing the picture route would answer, canonical: on its grid and inside its limits), and every reader takes the column through `readPictureChoice`, which reads anything it cannot check as null (Bindex decides) and never throws. A tool's value is never shown, and saving a part as a tool clears it. No `v`, token or picture size is ever stored in it: those belong to the address.
- `supplier_links.is_primary` defaults to `false`, and at most one link per item may be primary. The suppliers service makes an item's first link primary and moves the flag when asked; it must never rely on the default.
- `api_tokens.scopes` must be a non-empty subset of `read`, `write`, `print`, `admin`.
- `PUBLIC_BASE_URL` and the `publicBaseUrl` setting share one validator, `baseUrlSchema` in `src/lib/base-url.ts`: an http(s) origin with no path.

## Database requirements

PostgreSQL 14 or newer with the `pg_trgm` extension, any UTF-8 encoding and any `LC_CTYPE`. The test suite runs on PGlite and, with `TEST_DATABASE_URL`, on a real server.
