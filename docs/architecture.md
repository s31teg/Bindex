# Architecture

Bindex is one Next.js application backed by PostgreSQL. This page records how it is put together and why.

## Services

| Service | Image | Role |
|---|---|---|
| `app` | this repository (`node:26-slim`, Next.js standalone output) | Web UI, REST API (`/api/v1`), MCP endpoint (`/mcp`), label rendering, the ZPL printer driver and the hourly housekeeping timer. Published on host port 3060 (container port 3000) |
| `db` | `postgres:17-alpine` | The only datastore |
| `migrate` | same image as `app` | One-shot: `node dist/migrate.cjs` applies the SQL migrations, then exits. `app` starts only after it succeeds |
| `backup` (profile `backup`) | `postgres:17-alpine` | Nightly `pg_dump` and an archive of the media volume |
| `tunnel` (profile `tunnel`) | `cloudflare/cloudflared` | Optional public HTTPS hostname |

Running it is covered in [deployment.md](deployment.md).

### Front end and back end

Both live in the one Next.js application, as two layers with a hard boundary:

- **Front end**: `src/app/**` pages and `src/components/**`: React Server Components for reads, Client Components only where interaction needs them, server actions for writes and for the few reads a client component starts after the page has loaded (below).
- **Back end**: `src/server/**`: every module imports `server-only`. Domain services own all database access and all side effects (files, printer sockets, outbound HTTP). Server actions, REST route handlers and MCP tools are thin adapters that validate input, authenticate, call a service and serialise the result.

Some server actions read. They are the reads that only an interaction can start, so there is no page render for them to ride on: the label block when the part-label sheet is opened (`loadLabelBlockAction`), the search and the box map in "Put something here" (`searchItemsToPlace`, `loadBoxMap`), the names of the codes in a scanned photo for the chooser (`nameCodes`), and the store "Find" (`lookUpProduct` on a draft, `findStoreLinkAction` and `findStoreTextAction` on an item). A route handler would do the same work with a second set of authentication and serialisation, and a Server Component cannot answer a click. A read action follows the rules of every adapter (zod, `requireUser`, a service) and two more:

- It does not call `refresh()` or `revalidatePath()`, because nothing changed and the page behind it should not be rendered again. Next renders the page again, and sends it with the answer, when an action refreshes, revalidates or sets a cookie. This is why `src/proxy.ts` does not re-issue the session cookie on a server action call: its `Set-Cookie` counted as the action having set one, and every read cost a render of the whole page (and an error page when that render failed). e2e/32-label-sheet-saves.spec.ts holds this against the production build.
- It may write only what the same read on a page would write (the label block gives an item its short code if it has none), and it says so in its comment.

A separately deployed API service was considered and rejected: for one household it adds an internal HTTP hop, duplicated authentication, two images and a second owner of the printer socket, and buys nothing the module boundary does not already give. `src/server` is the seam along which it could be extracted.

### Why there is no worker

A worker earns its place when work must outlive the request that started it for minutes, run on a schedule that matters, or use enough CPU to starve the web process. Nothing here does:

- **Printing** is a sub-second TCP write. A failed print is recorded and shown in a "waiting" tray with Retry; it never reprints by itself hours later when the printer is switched back on.
- **Reading a packaging photo** with a vision model takes several seconds, so it runs detached from the request: the request returns at once, the result is written to the intake draft, and the screen polls. Locking the phone does not lose it. If the container restarts mid-read, the draft is marked interrupted and can be re-run.
- **Housekeeping** (expired sessions, interrupted readings, abandoned drafts, orphaned files, stale print jobs, a stock-drift check) is idempotent. It runs from one in-process timer, a minute after start and then hourly, guarded by a Postgres advisory lock (`scripts/cli.ts housekeeping` runs it on demand).
- **Backups** run in their own small container, so a wedged app is still backed up.

The single container also keeps the per-printer lock and login rate limiting trivially correct. The app must therefore run as **one replica**.

A worker becomes worthwhile if scheduled store price or stock checks, notifications, or long batch imports are added. Background tasks are plain functions in `src/server/jobs` taking `(db, payload)`, so moving them into a `worker` service started from the same image is a contained change.

### A page that is out of date or signed out

A page, or the iPhone home-screen app, that stays open across an update holds the old build's server-action ids. Its buttons fail, because the new server has never heard of those ids, and each of the 41 client files that call an action shows its own "Could not reach Bindex" for it. The same thing happens when a sign-in proxy in front of Bindex ends its own session (Cloudflare Access does, often daily): every request from the open page is redirected to another origin and fails the same way. The home-screen app has no reload button, so the owner would have to force-quit it. `FreshnessNotice` (`src/components/freshness/`, mounted once in the root layout, so it covers the app, the sign-in pages and `/i`) says what is wrong and offers Reload.

- **Fetch is observed, the call sites are not edited.** Every action call goes through the one `window.fetch`, and the call sites each have their own catch. `observeFetch` wraps `fetch`, returns exactly what the original returns, and never reads a body. It reports two things: a response with the header `x-nextjs-action-not-found: 1` (what the server answers to an action id it does not know, see `action-handler.js` in Next), and a same-origin request that rejects (a network failure, which is also what a redirect to another origin looks like). A request the caller aborted is not a failure. Navigations need nothing: Next compares build ids and does a full page load by itself.
- **The header is pinned.** `ACTION_NOT_FOUND_HEADER` is a constant of this repository, because the browser bundle should not load Next's internals. `src/components/freshness/observe-fetch.test.ts` imports Next's own `NEXT_ACTION_NOT_FOUND_HEADER` and fails if the two differ, so an upgrade of Next cannot break the notice silently. `src/proxy.ts` pins the `next-action` header in the same spirit.
- **The build id.** `next.config.ts` gives each build one id (`process.env.BINDEX_BUILD_ID`, made once with a random UUID and exposed to both bundles through the config's `env` option; a value already in the environment is kept). A page holds the id of the build it came from. `GET /api/health` reports the id of the running build as `build` (null where there is none, as in the unit tests; a development server has an id, which changes each time it is restarted, so a page open across a restart shows the update notice), and an unset id turns the update check off.
- **The health check.** On the page becoming visible, on `pageshow` from the back/forward cache, on the browser coming online and after a failed request, one check at a time and never sooner than 15 seconds after the start of the last one, the page asks `/api/health` once, with `cache: "no-store"` and `redirect: "manual"`. A redirect (an opaque one, or a 3xx) means something in front of Bindex answers: "signed out". Bindex never redirects `/api/health`, which is public. A different build id: "updated". The same id: "current". Anything else, including an error or a missing id, is "unknown" and shows nothing, and the next check is then allowed 3 seconds after the start of that one instead of 15 (`UNKNOWN_CHECK_INTERVAL_MS`), so a page brought to the front just after an update, while the server was down for a moment or slow to answer, is not left waiting, and a burst of failed requests still starts at most one check every 3 seconds. The check uses the browser's own `fetch`, not the observed one, so a failed check does not start another.
- **What the notice shows and when.** One dialog, "Bindex was updated" or "Sign in again", with Reload and Not now. Reload calls `location.reload()`; the page never reloads by itself, because what is typed and unsaved would be lost. A refused action shows "updated" at once. After Not now it comes back only when another action is refused, at most every 30 seconds; "signed out" comes back on a later check that still says so, at most every 60 seconds, and a check that says "current" clears it (the person signed in again in another tab). The rules are a small state machine with an injected clock (`notice-machine.ts`). The notice is in the root layout and does not read the request, so no route changes from static or partial prerender.
- **Error pages.** `error.tsx` of `(app)`, `(auth)` and `i`, and `global-error.tsx`, show the "Bindex was updated" words and Reload for an unrecognised action (`unstable_isUnrecognizedActionError`), and what they showed before for every other error. A button whose screen does not catch the failure (the "−1" quick amount on an item page is one) ends here: the error page replaces the page with this update screen, and the "updated" dialog does not open over it, so the words and the Reload button show once. The update screen records that it is on the page (`update-screens.ts`) and the dialog leaves "updated" out while one is there (`shownNotice` in `notice-machine.ts`); if the dialog was already open when the update screen appeared it closes. "Sign in again" is not affected.
- **Not covered.** A page that is never brought to the front and never pressed stays as it is, which harms nothing. A request that fails for a reason that is not an update or a sign-out (the network is down) shows only its own "Could not reach Bindex": the check finds nothing wrong and the notice stays away.

`e2e/60-update-notice.spec.ts` covers the wiring against the production build.

## Stack

| Concern | Choice | Notes |
|---|---|---|
| Framework | Next.js 16 (App Router, `output: "standalone"`, Cache Components) | `proxy.ts` gates sessions |
| Language, lint | TypeScript 5 on Node 26, Biome | |
| Styling | Tailwind CSS 4, tokens in `src/app/globals.css` | Fonts are vendored and loaded with `next/font/local`, so image builds need no network font fetch |
| Database | PostgreSQL 14 or newer (17 in Compose), Drizzle ORM, `pg` | SQL migrations in `drizzle/`, applied by `scripts/migrate.ts` |
| Validation | zod 4 | One schema set for actions, REST and MCP |
| Images | sharp | Auto-rotate, strip metadata (including GPS), thumbnails |
| Barcodes | zxing-wasm (server), barcode-detector ponyfill (browser), self-hosted `.wasm` | No CDN at runtime |
| QR rendering | qrcode | On-screen preview and browser print |
| MCP | `@modelcontextprotocol/server` 2 (Streamable HTTP, stateless) | Bearer API tokens |
| Vision (optional) | `@anthropic-ai/sdk` | Only when `ANTHROPIC_API_KEY` is set |
| Auth | Node `crypto` only | argon2id (scrypt where Node lacks it), no auth library |
| Tests | Vitest on PGlite, or on a real Postgres via `TEST_DATABASE_URL`; Playwright end-to-end suite (`e2e/`) | A fake Zebra TCP server (`test/helpers/fake-zebra.ts`) stands in for the printer |

## Source layout

```
src/
  proxy.ts               request gate: no session cookie, redirect to /login (public paths in lib/auth-paths.ts)
  instrumentation.ts     runs server/boot.ts once per server process
  app/
    (auth)/              login, setup, sign-out
    (app)/               the signed-in UI (routes below)
    i/[code]/            what a label opens: an item page, with edit and movements (a place code redirects to its place page)
    media/[photoId]/[variant]/   photo files, authenticated
    api/health/          liveness
    api/v1/              REST, one folder per resource
    mcp/                 MCP endpoint
    dev/ui/              component gallery; 404 in production
    fonts/               vendored Archivo and Martian Mono with their licences
  components/
    ui/                  design-system components (buttons, fields, sheets, chips ...)
    ...                  feature components: account, inventory, intake, places,
                         printing, scan, stock-check, plus the shell (sidebar,
                         tab bar, top bar)
  server/                every file starts with import "server-only"
    db/                  schema.ts, client (pool, transaction), types
    auth/                passwords, sessions, API tokens, guards, rate limits, first-run setup, client address
    services/            items, stock, locations, codes, suppliers, intake, media, vision,
                         stock-checks, availability, settings, health, store/ (supplier adapter)
    printing/            zpl.ts (ZPL builders), zebra-client.ts (TCP), zebra-parsers.ts,
                         printers.ts (printer rows, status, formats), status.ts, jobs.ts (print jobs)
    http/                the route() wrapper, strict zod parsing, views, CSV, errors for REST
    mcp/                 server.ts, handler.ts (auth, origin, rate limit), tools/ (read, write, print)
    part-pictures/       the picture engine: models, renderer, queue, disk and memory cache (see "Pictures of parts")
    jobs/                housekeeping.ts, scheduler.ts
    actions.ts           runAction(): the server-action wrapper
    env.ts, errors.ts, boot.ts
  lib/                   shared with the browser: labels/ (templates, fitting, QR, SVG),
                         part-picture/ (dimension tables, what to draw, picture addresses),
                         spec, codes, grid, domain constants, stock state, URL cleaning
drizzle/                 SQL migrations and snapshots
scripts/                 migrate.ts and cli.ts (bundled to dist/ by npm run build:scripts), backup.sh
design/                  tokens, recipes, screens, label spec, brand files
e2e/                     Playwright suite
test/                    shared test helpers, fake printer, repository-wide tests
public/                  icons, logo files, the scanner's .wasm
docs/                    this directory
site/                    a static site, not part of the app (see below)
```

### The insert generator site (`site/`)

`site/` is a small static site that GitHub Pages serves: a page where anyone types the dimensions of their own organiser-box bin and label and downloads a printable "scoop insert" as STL or 3MF. It is separate from the app: nothing under `src/` imports it, the runtime stage of the Docker image does not copy it, and the app never serves it.

- **No dependency.** Plain JavaScript modules with JSDoc types, no build step, no package, no CDN, no font from another site. Everything runs in the visitor's browser and no request leaves it. Addresses are relative, because a project site is served under `/<repository>/`.
- **`site/insert/`** holds one module per job: `params.js` (the sixteen values, their limits and the check that refuses a combination with a plain sentence saying what to change), `geometry.js` (the mesh), `stl.js` and `threemf.js` (the two file writers; the 3MF zip is written by hand, stored, with a CRC-32), and the page's own modules. The modules import nothing but each other, so they also run in Node.
- **The mesh** is a sweep of cross-sections along X. At any x the section is one polygon in the Y-Z plane with a fixed number of points in a fixed order; sections are taken wherever something changes, with two at the same x where the shape jumps (the label pocket's side walls). Neighbouring sections are joined, the two ends are ear-clipped, points that coincide are welded, and the result is one closed, outward-facing surface.
- **How the geometry is tested.** `test/insert-params.test.ts`, `test/insert-geometry.test.ts` and `test/insert-files.test.ts` import the site's modules directly and run with `npm run check`. At the default dimensions the generated shape is compared with the figures of the original design (volume, area, centre of mass, bounding box) and with a reference mesh of it (`test/fixtures/scoop-insert-reference-mesh.json`, coordinates only, both ways within 0.05 mm). A sweep of more than 300 sets the checker accepts must each give a closed mesh (every edge used once in each direction, no zero-area triangle, no repeated point, positive volume) whose volume agrees within 0.2 % with a second calculation written from the description of the shape that reads the raw values and shares no code with the mesh (`test/helpers/reference-volume.ts`), whose box is exactly the insert's, and whose left and right halves have the same volume. The hand-picked sets, 80 of the random ones and further sets at the limits that keep the shape from folding are also searched for faces that cross (a test helper looks for triangle pairs that pass through each other: a mesh can pair up every edge and still fold over itself), and the first 40 sets are compared with their mirror image point for point. The STL and 3MF writers are read back from their bytes; the zip's CRC-32 is recomputed with Node's own, and `unzip` lists and tests the 3MF when the machine has it.
- **The page and its publishing.** `site/index.html` is a short landing page; `site/insert/index.html` with `page.js`, `viewer.js` (a small WebGL viewer), `address.js` and `insert.css` is the generator. `.github/workflows/pages.yml` publishes the folder with GitHub Pages. [site.md](site.md) covers the layout, the one setting to switch on, running it locally and the tests.
- **What has not been checked.** Nobody on the project has printed a generated file or sliced one; [site.md](site.md) says what a slicer's command line was used for.

## Routes and screens

Signed-in screens. The phone has five tabs (Inventory, Places, Scan, Check, More); the desktop has a sidebar (Inventory, Places, Stock check, Labels, Reorder, Settings).

| Path | Screen |
|---|---|
| `/` | Redirects to `/inventory` |
| `/inventory` | Search as you type and filter the parts and tools by tab (`?filter=`) and by size (`?size=M3`, one metric thread at a time; the size chips are made from what is in the inventory). On desktop a table with a detail panel (`?item=`). Add item starts at the top bar or the header's + |
| `/inventory/new` | Add an item by hand |
| `/add`, `/add/[id]` | Add from a packaging photo: take photos, read, check, choose the place, save (and print). `?place=<code or id>` says where the new item will live: the draft starts with it, and Back goes to the place's page |
| `/i/[code]` | An item: stock, quick take-out and add, move, undo, reorder block, label |
| `/i/[code]/edit`, `/i/[code]/movements` | Edit it; its full stock history |
| `/places`, `/places/[code]` | The place tree; a box with its compartment map, a cabinet with its drawers, or a plain place |
| `/scan` | Live camera scanner with Look up, Take out and Count modes: every code in view is outlined, the square in the middle decides which one is taken by itself, and a tap on a marker takes that code. Without a secure (https) address a phone cannot open the live camera, so there is a photo of a label (several labels in it are listed to choose from) and a typed code |
| `/check`, `/check/start`, `/check/[id]`, `/check/[id]/review` | Stock checks: list, start (refused with a pointer to the open check when it overlaps one), count, review what Finish will change (the stock now → the quantity Finish sets, with a muted "N taken out since you counted M" line when stock moved after the count) and finish |
| `/labels`, `/labels/print` | The waiting tray and print history; the browser print page |
| `/reorder` | What is low or out ("Low and out"), or every item with a store link ("All with a link"), with pack sizes, store links and a copyable list |
| `/more` | The phone's overflow: Labels, Reorder, the settings sections (Printer, Label settings, API & MCP, Account), sign out |
| `/settings/printer`, `/settings/labels`, `/settings/api`, `/settings/account` | Printer control panel; the public address and default copies; API tokens and the MCP connection; password and devices |
| `/login`, `/setup` | Sign in; claim a fresh instance with the setup code |

Public, or authenticating themselves:

| Path | Notes |
|---|---|
| `/I/<code>` | What a label's QR code opens. Rewritten to `/i/<code>` (the code is upper case in the QR). Needs a session |
| `/api/health` | Liveness, configuration and database state, and the id of the running build (`build`), no session |
| `/mcp` | MCP over Streamable HTTP, `POST` only, bearer token |
| `/api/v1/**` | REST, bearer token or session cookie. The resources are items, stock, availability, locations, codes, stock-checks, intakes, photos, supplier-links, labels, print-jobs, printers, settings, tokens and export. [api.md](api.md) lists every endpoint |
| `/media/<photoId>/full.jpg`, `/thumb.webp` | Photo files. A session or a `read` token |
| `/manifest.webmanifest`, icons | Web app manifest for "Add to Home Screen" |

Every screen is also a designed page in `design/screens.md`. [mcp.md](mcp.md) lists the MCP tools and [cli.md](cli.md) the admin command-line tool.

## Data model

One adjacency tree of **locations** covers organiser boxes and garage furniture alike. A box has a grid (`grid_rows`, `grid_cols`) and its compartments are child locations carrying `row_idx`, `col_idx` and optional spans for merged cells; a cabinet has drawers; anything can nest.

**Items** are either consumable `part`s or individual `tool`s. Where an item lives and how many are there is a **stock** row per `(item, location)`. A row with quantity 0 means "this is its home, and it is empty".

Quantities change only through **stock movements**, an append-only ledger:

- an `AFTER INSERT` trigger adds each movement's `delta` to the matching stock row in the same transaction;
- `stock.qty >= 0` is a check constraint, so an overdraw aborts the movement;
- `UPDATE` and `DELETE` on the ledger raise, so corrections are new rows;
- a `stock_drift` view lists any row whose quantity differs from the sum of its movements. Tests assert it is empty and housekeeping logs it.

**Stock state is the item's, not the place's.** An item is `out` at a total of 0, `low` at or below its minimum and `ok` otherwise (`stockState` in `src/lib/stock-state.ts`), and the total is the quantity in every place. A screen about one place shows the quantity held there (`qty`) but judges the item on its total (`totalQty`): `getBoxGrid` and `getContents` return both and a `state` taken from the total, and the counts of `getTree` (`lowOrOutCount`, `outCount`) count items low or out on their total, not on the part held inside the subtree. So a compartment with 0 of a part that is in stock elsewhere shows 0 and no OUT.

Every item and location has a six-character **short code** (Crockford base32, no I, L, O or U), allocated in the transaction that creates it. The code is the identifier in URLs and in the label's QR code. A **spec** such as `M3 x 8` is stored in display form (`M3×8`) by `formatSpec` in `src/lib/spec.ts` whoever writes it; searches compare the normalised `spec_norm`. The **size** the Inventory size filter offers is the metric thread a spec starts with (`M3` for `M3×8`, `M30` is never `M3`): `threadSize` and `THREAD_SIZE_PATTERN` in the same file state the rule, `searchItems` takes `size` and applies it in SQL on `spec_norm`, and `countsBySize` gives the sizes with their counts from the same query, so the list, its total, the chips and Load more agree. The REST API and the MCP tools do not take `size` yet.

| Table | Purpose |
|---|---|
| `users`, `sessions`, `api_tokens` | The owner account, browser sessions, and scoped tokens for REST and MCP |
| `locations` | The place tree, including box grids and compartments |
| `items` | Parts and tools: name, spec (stored in display form, `M3×8`), generated `spec_norm` and `search` columns, material, category, brand, tags, unit, minimum quantity, bag quantity (`label_qty`) |
| `supplier_links` | Where to reorder: supplier, product name, product code, pack size, price, cleaned URL |
| `stock`, `stock_movements` | Quantity on hand per location, and the ledger behind it |
| `stock_checks`, `stock_check_lines` | Stock-check sessions: each line keeps the quantity expected when the check started (a snapshot) and the count. The review shows the stock now and the quantity Finish will set, which is the count plus the movements recorded after the line was counted; "Matches" counts the stock as it is now, not the snapshot |
| `photos`, `intakes` | Stored images, and "add from a packaging photo" drafts |
| `public_codes` | Short code to item or location |
| `printers`, `printer_formats`, `label_print_jobs` | Printer settings, formats installed on each printer, print history and the waiting tray |
| `store_products` | The product index: one row per product page of the supplier's sitemap (handle, address, host), with the page's title and, once a lookup has seen it, the product code the page carries. A trigram index on the handle makes matching a name to a page one query |
| `app_settings` | Non-secret settings: the public base URL, the store host, the hashed first-run setup code |

## Flows

**A request.** `proxy.ts` redirects a request with no plausible session cookie to `/login` (REST and MCP answer 401 themselves). A page or action then validates the session against the database (`requireUserOrRedirect`, `requireUser`); a route handler calls `authenticateRequest` with the scope it needs, which accepts a bearer token or a session cookie plus a same-origin check. The adapter validates input with zod, calls a service with the database and the actor (`user:<id>` or `token:<id>`), and serialises the result. Services throw the typed errors in `src/server/errors.ts`, which adapters map to HTTP statuses, action results or MCP tool errors.

**A stock change.** Take out, add, set a count, move and undo are all services in `services/stock.ts`. Each runs in one transaction, inserts `stock_movements` rows (a move is two legs sharing a `transfer_id`; an undo is the reversing rows), and the trigger updates `stock`. A client-supplied idempotency key is stored on the movement, so a repeat writes nothing. A stock check (`services/stock-checks.ts`) snapshots the expected quantities, records counts on its own lines without touching stock, and on commit writes one `count` movement per counted line whose stock is not already right. A count describes the place when it was made, so the quantity a commit sets is the counted number plus the movements recorded after that line was counted (`commitQty`, which the review shows beforehand). Two open checks cannot cover the same stock: a place that contains, or sits inside, an open check's scope is refused.

**The parts-list check.** `services/availability.ts` (`checkAvailability`, used by `POST /availability` and the MCP tool `check_availability` alike, so both give the same line) resolves each line to one item by `itemId`, then `productCode`, then a product code written in the query, then an exact spec, then a text search; its principle is that a line which is not sure is `ambiguous` or `missing`, never `ok` or `short`. Sizes are hard evidence and words are strict. A query's sizes are read as dimension groups (`6×3 mm`, `M3×5×4`, `1/4-20×1`): the first dimension is the part's size, a unit belongs to every dimension of its group and must be the item's, `#6` is a gauge that only `#6-32` or `6-32` carries, and a line that hits an item only on a later dimension is `other_dimension`. Every describing word of the query must be a whole word of the item's name, material, category, brand, tags or the letters of its spec (singular and plural and `heat-set` and `heatset` are one word; no substrings, no typos; neutral words such as `pcs` and `of` are ignored, and `a`, `x` and the number words only where they are function words); a word that does not fit makes the line `different_description`, with the item as a candidate (one letter off ranks first). Several items that fit equally are `several_matches` unless the whole query is the short code or the product code of one of them; an item that search did not rank is a tie. A bare integer up to 99 that opens a line is a count, with two exceptions: when it is a later dimension or the thread pitch of the one item the line resolves to, the line is ambiguous, and an item that writes another number of its own before the word that follows is not an answer (`12 point socket` is not the `6 point` socket). A product code in the query resolves the line only when the rest of the line fits the coded item. [api.md](api.md#post-availability-read) has the rules and every reason in full, and `availability-corpus.test.ts` (a fixture of about three thousand lines against several small inventories) pins them.

**Adding from a photo.** `/add` creates an **intake** draft (the `createDraft` action takes an optional `locationId`: when `/add` or the "Put something here" sheet was opened from a place, the draft starts with that place as its `locationId`; a place that does not exist or is archived is left out, and so is one inside an archived place). A place stored in a draft that is deleted or archived later is read as no place (`currentDraft` in `services/intake.ts`), so Save answers "choose where it lives". Photos go to `POST /api/v1/photos` (a route handler, outside the proxy matcher so the upload is not buffered); `services/media.ts` re-orients, strips metadata, makes a full and a thumbnail image and decodes any barcodes (zxing-wasm). Starting a reading marks the draft `running` and returns. In the background the service reads the packaging with the vision model when `ANTHROPIC_API_KEY` is set (`services/vision.ts`), matches a store product through the supplier adapter (`services/store/`, below), and writes what it found into the draft where the draft is still empty. Every code the photos offer is tried, not only the reading's: the reading's product code, a code inside the printed product name, and a code in a decoded barcode, each in canonical form; a barcode that is a store link (up to three) is looked up first. The reading's prompt tells the model to join a product name that wraps over two printed lines, and to report the code from the end of the name when it is printed twice (`Model: B-AB012` and `... - AB012`). The name the draft is given is the bag's own words: `nameFromProductLine` (`src/lib/product-code.ts`) takes the size, the pack count, the product code and what joins them out of the printed product line (only the part the label can print: everything from the first character in a script such as Chinese is left out), keeps the printed words and their case, and keeps the name word for word when `partNameFits` (`src/lib/labels/fit.ts`, which asks the label code on a new printer's glyph ratio) says it prints whole: with a size on the second line and the third when no material is known, with no size on the first line. A longer name is shortened only by these steps, in this order, each accepted only if what is left fits and still names the thing, keeps the word the line is about and drops no model, number or qualifier: what follows a comma, " for ", " with " or " - "; the material when known and printed; the reading's own name when it uses only printed words in their printed order and is not a material alone, a size or a count; then, for a line that ends in its noun, describing words at the front. When none of them gives a name the whole cleaned line is the name and the label cuts it with its warning: a name is never cut down to its last words. A part number at the end of a line is the shop's code only after a separator, a bracket, a pack count or a `Model:` label. `suggestionsFrom` suggests that name for the reading's `productName`, or for the matched variant's name when nothing was read, and the reading's own short name only when the line leaves no name; the size is the reading's, else the one in the line (`specFromProductLine`: a size, or a designation such as a bearing's `608ZZ`). Suggestions fill empty fields only. The screen polls the draft. A reading that fails ends as `error` with a message that says why, chosen by the SDK's error class (`describeApiError` in `services/vision.ts`: a key not accepted, a billing problem, an unknown model, a spend limit, a busy or troubled service, no connection, a timeout) and, where Anthropic gave a reason, quoting it; the wording of that reason is shown and never branched on, and the reply's token limit is 4000 because the default model thinks before it answers and the thinking counts. One `[vision] request failed:` line in the server log carries the status, type, error code, request id and reason (never the key or a header). A reading found `running` after three minutes is reported as interrupted. The owner checks the fields, chooses a place and commits: `commitIntake` creates the item, its stock and movement, supplier link and photos in one transaction. A person can also add an item by hand (`/inventory/new`), which uses the same `createItem`. Without a key or a network the photo is kept with the draft, not read, and the draft is plain manual entry, except that the owner can type the code printed on the bag (once the draft has a Name, or when the store index has met that code before), the printed line, its name or a product link into the Supplier card's **Find** field (the `lookUpProduct` action, and `POST /api/v1/intakes/{id}/lookup`), and a match found that way (or a variant chosen from the list) also fills an EMPTY name and an EMPTY spec from the variant's wording, as a reading would (`storeMatchPatch` in `services/intake.ts`, built on `nameAndSpecToFill` in `src/lib/product-code.ts`; the by-hand form calls the same function in the browser and fills its Name and Spec fields), and never replaces what was typed: a code on its own still cannot find a product on a fresh install, because the store's product list has names, not codes, and the answer says so. The same typed lookup is in the item page's store-link form (`findStoreLinkAction`, which only fills the form: nothing is saved until Save). The by-hand and edit forms have it too, in their Store link card (`findStoreTextAction` in the item page's actions file: the typed text plus the form's current, unsaved name and spec as hints, the same answer as `findStoreLinkAction`, nothing saved). A `choose` answer carries `pages`, the number of store pages it came from, so the screen can say "These store products fit" for several pages and "The page lists several variants" for one. A photo that is refused because the same photo is already held answers `409` with `details.itemId` (an item holds it) or `details.intakeId` (a live draft does); the client links to the item first.

**The store lookup.** `services/store/` is the supplier adapter, and the one place that talks to the store. What differs from one store to the next lives in `adapter.ts` (the sitemap, what a product handle is, which variant is a bundle); the rest works through it. Every request goes through `safeFetch` (https only, the store host and its siblings, size and time limits; [SECURITY.md](../SECURITY.md) has the rules).

1. *The product index.* The handles of every product come from the store's sitemap (the store's own search is client-rendered and disallowed in its `robots.txt`) and are kept in `store_products`. The index is refreshed when a lookup finds it empty or older than a week, shares one fetch between concurrent lookups, and after a failure is not tried again for five minutes. A failed refresh never fails the lookup: it carries on with the index it has.
2. *Candidates.* A part's name is turned into a handle-like slug, without its pack size and its product code. A handle is scored by the mean of whole-string trigram similarity and strict word similarity (so the short handle `hex-nut` fits `m3-carbon-steel-hex-nut`), the better of the name with and without its size words, plus a small bonus when the handle names the part's thread as a whole word (`m3` does not match `m2-5`). The part's threads are read from the printed name, else from the spec, and a handle writes `M2.5` as `m2-5` and `M1.6` as `m1-6` (a handle such as `m2-m3-...` names two threads). A handle that names another thread as a whole word and not the part's ranks below every handle that names the part's thread or none; M6 is not found on the M2, M3 and M5 pages. A name that is only sizes, a pack size and a code has no words to rank by, so it ranks by the thread alone: handles that name it score 0.5 and the others 0. A handle whose page was earlier confirmed to carry one of the codes scores 1 and stays first. The best three are fetched, or up to six when a code is known and none of the first three carries it, stopping at the first page that does. With a code known, once the best three pages lack it, the pages that name the part's thread are tried before the rest, within the same budget of six. Only the first three are ever offered as choices.
3. *Canonical codes.* A product code is compared in a canonical form (`src/lib/product-code.ts`, and its SQL twin in `code-sql.ts`): upper case, with a leading single letter and a hyphen dropped when a shop code follows, so the bag's `B-AB012` is the store's `AB012`. The same form is used for the index, the variants of a page and an item's supplier links in the availability check. *Reading a code out of a name* (`src/lib/product-code.ts`): a code is two or three capitals and a number, and it must close the name or follow a separator. A hyphen glued to the code counts as a separator only after whitespace, a closing bracket or a pack token (`M3 Aluminum Rod End Ball Joint (12PCS)-PJ001` gives `PJ001`, `Foo 10PCS-AB012` gives `AB012`); a hyphen glued to a word or a size (`GT2-AB012`, `M3-AB012`) is refused, and so is `DIN912 M3x10`.
4. *Choosing the variant* (`chooseVariant`, in this order): the variant id in a pasted address; the variant that carries one of the codes (a code that contradicts the page is not overridden by a size); with no code, the one variant whose title names the part's size, narrowed by the pack size, or whose title holds a designation such as a bearing's `6202ZZ` whole; a page with a single variant, unless a size was given and the title names a different one. When two pages fit by size, the owner chooses. A proposal carries the variant's own image, falling back to the product's. *The order of choices:* when the answer is `choose`, pages that have a variant whose title names the wanted spec (compared normalised) come before pages that have none, and on each page the variants that name it come first, then the rest, each in page order. Nothing else is sorted.
5. *The bundle rule.* The store ends a page's variant list with "Add All To Cart - <code>", one variant that puts every size in the basket. The adapter marks it as a bundle and the page parser drops it, so it is never offered. *The name rule:* a variant title stands alone as the product name only when it begins with the product name and either contains the product name again or is a full printed name. A full printed name has a describing word (three letters or more, letters only, not `PCS`) plus a code with a size or a pack size, or a size with a pack size (`M2.5x5x0.5 Stainless Steel Flat Washer (100PCS) - AC001`). A title that is only a designation, a size, a pack size and a code keeps `<product name> - <variant title>` (`Steel Deep Groove Ball Bearings - 6202ZZ (2PCS) - EA039`), and `Add All To Cart - ZH083` is still never offered.
6. *Typed lookup* (`find.ts`, `findStoreProduct`). Typed text is an address (looked up as a pasted link), a code, a printed line or a plain name. It is read against the draft's name, spec and pack size: a code alone takes its name from the draft, a size or pack size in the text beats the draft's. The text itself is never sent to the store; it is matched against the local index, and only product pages are fetched. A code with no name to search by is `name_needed`, unless the index already knows a page that carries it. The answer is a `ProductMatch` like a reading's: `matched`, `choose` or `none` with a reason (`name_needed`, `no_candidates`, `index_empty`, `store_unreachable`, `no_data`).

`src/server/services/store/live.test.ts` is an opt-in test against the real store, for noticing that the store changed its pages (see [CONTRIBUTING.md](../CONTRIBUTING.md#the-live-store-test)).

**Scanning.** The scan screen (`src/components/scan`) reads the camera on the main thread with the same decoder as before (zxing-wasm through the `barcode-detector` ponyfill, loaded from this app; the Content-Security-Policy allows WebAssembly and no worker). Every reading cuts the largest centred square of the video, scales it to at most 960 px and asks the decoder for every code with its corner points. The rest is pure, tested arithmetic, kept out of the component: `geometry.ts` maps a point from the decoded frame to the video to the screen (the video is drawn `object-fit: cover`, so the picture is scaled by the larger ratio and the overflow is cut evenly) and decides what is in the square; `sighting.ts` sorts one reading (a code is *in the square* when the centre of its outline is inside the square as drawn; a Bindex label counts before any other kind of code; exactly one candidate is the target) and holds the two-readings rule; `markers.ts` keeps each code's marker for half a second after it was last read, sizes its tap target (at least 44 x 44 px) and writes the caption; `pace.ts` sets the pause between readings from how long the last one took (at least a third of it, and at most about eight readings a second). The square is the only thing that takes a code by itself: one code in it, agreed by two readings in a row, goes through the same `handleText` as ever (Look up, Take out and Count are unchanged, with the repeat filter and the pause while a sheet is open). Several codes in the square take nothing; a tap on any marker takes that code. A photo (`decodePhoto`) is decided by `photo-choice.ts`: one Bindex label is taken; several different ones are listed in a sheet with the name the ordinary lookup gives them (`nameCodes`, one lookup per code, at most twelve, changing nothing), because the photo already holds what the person wants, so one tap is cheaper than a retake that may not help.

**A print.** A "Print label" action, `POST /api/v1/labels/print` or the `print_label` tool calls `printLabels` in `printing/jobs.ts` with targets and an actor.

1. `labelDataFor` reads the item or place, allocates its short code if it has none, requires the public base URL, and builds the label text (`lib/labels/data.ts`) and the QR payload.
2. `fitLabel` (`lib/labels/fit.ts`) picks the size tier and shortens lines, using the printer's text-width ratio and ASCII-fold setting.
3. With stored formats on, `ensureFormats` checks that the formats the batch needs are on the printer and current, reading its directory at most every ten minutes, and installs missing or out-of-date ones. If the printer will not say what it holds, the batch is printed as whole labels.
4. Each label becomes a `label_print_jobs` row holding its exact ZPL, in status `pending` (`buildRecallJob` for a stored format, `buildInlineJob` for a whole label).
5. The batch goes to the printer in one write through `zebra-client.ts`, one conversation at a time per printer address. A clean write marks the rows `sent`; any failure marks them `failed` with a message that names the address.
6. Nothing retries. A failed or stale `pending` job waits in the tray until `retryJob`, `retryPending` or `cancelJob`. A retry claims the row first, so two retries cannot send it twice. Housekeeping cancels jobs waiting for more than seven days. A label printed from the browser is recorded as `browser`.

Printer actions of the control panel (`testConnection`, `getStatus`, `installFormats`, `verifyFormats`, `removeFormats`, `applyMedia`, `calibrate`, `printTestLabel`, `printGlyphTest`, `sendRaw`) are in `printing/printers.ts` and need the `admin` scope, or a session. [printing.md](printing.md) describes what each sends.

## Labels

A label template is a list of elements positioned in printer dots. The same model produces:

- **inline ZPL**: the whole label in one job;
- a **stored format**: `^DF` saved to the printer's flash (`E:`) once, then recalled with `^XF` and `^FN` field data, so a print job is only the text and the QR payload;
- an **SVG preview** and a **browser print** page at the true size, for use without a Zebra.

There are three templates (part, place, tool) at 35 x 15 mm, defined in `src/lib/labels/templates.ts` for 8 dots/mm and scaled for 12 dots/mm. Part and place have three size tiers for their first line and tool has one, so seven formats are stored on a printer: `BXP1A` to `BXP1C`, `BXL1A` to `BXL1C` and `BXT1A`. The format name carries a layout version digit. A label states a quantity only when `items.label_qty` is set.

ZPL does not shrink text to fit, so fitting happens in software: each text element has a ladder of font heights and the first that fits is used. Because a stored format fixes its font sizes, each template is installed in a few size tiers.

The QR code holds the public base URL (the setting in Settings > Label settings when set, otherwise `PUBLIC_BASE_URL`) in upper case followed by `/I/<code>`. Upper case lets the code use QR's alphanumeric mode, which keeps a typical URL at version 2 (25 × 25 modules). At 3 dots per module on a 203 dpi printer that is 9.4 mm square, leaving a proper quiet zone on a 15 mm label.

Because the URL is printed on physical labels, the public base URL should be settled before printing in bulk. Text is folded to upper-case ASCII by default (`M3×5×4` prints as `M3x5x4`) until the printer's glyph test shows it can print the symbols; see [printing.md](printing.md).

## Pictures of parts

A part that Bindex can recognise as a standard fastener shows a small picture of it: a shaded 3D view in the style of a CAD program, lying on the diagonal, with the real thread, the hex socket and drawn edges. The pictures are drawn by Bindex itself, on the server, from the published dimensions of the standards. No supplier's CAD file or picture is used, fetched or referred to, and nothing is sent anywhere. This section describes the engine: what is drawn, how, and how it is served and kept.

**The dimensions are for drawing, not for engineering.** A picture shows the right proportions of a standard part (head diameter and height, socket size and depth, pitch, across-flats and height, inner and outer diameter and thickness). It leaves out tolerances, thread run-outs, fillets and finishes, and the thread is made coarser at small sizes so that it still reads. Do not use a picture, or the tables behind it, to choose, order or inspect a part.

### What is drawn: a decision from what the item holds

`partDrawing` in `src/lib/part-picture/drawing.ts` takes an item's name, spec, material and kind and returns what to draw (type, thread, length, for an insert its outside diameter, and the finish), or `null`. It is a pure function shared by the server and the browser, needs no database and changes nothing stored. The rule is that **no picture is better than a wrong one**:

- **Types.** Button head cap screw (ISO 7380-1: `BHCS`, "button head", or a bare "button" beside a screw word, as in "Button Socket Cap Screw"), socket head cap screw (ISO 4762: `SHCS`, "socket head", "cap screw"), countersunk screw (ISO 10642: `FHCS`, "flat head", "countersunk", `CSK`, or a bare "flat" beside a screw word; a name that says both button and flat is drawn as neither), hex nut (ISO 4032), plain washer (ISO 7089) and heat-set insert ("heat-insert", "heat-set insert", "threaded insert", "insert nut"; "Round Threaded Brass Heat-Insert Nut" is an insert, not a nut). When a name matches the button or flat head phrase, that wins over "socket cap" ("Button Head Socket Cap Screw" is a button head); two different heads at once give no picture.
- **Every word of the name must be understood.** A part is drawn only when each word of its name either names the type or is known to change nothing: a size, a grade (`12.9`), a metal, a finish, and words such as "machine", "metric", "hex", "socket", "full". Plurals read as the singular ("Heat Set Inserts", "Cap Screws"). **A standard's number is a type word, not a neutral one:** `DIN`, `ISO` and `EN` with a number ("DIN 912", "ISO 4762", glued "DIN912") are accepted only when the number is one the picture follows for that type (912 or 4762 for a socket head, 7380 for a button head, 7991 or 10642 for a countersunk head, 934 or 4032 for a nut, 125 or 7089 for a washer; 7380-2, the flanged button head, is refused), because any other number names another part ("Nut DIN 985" is a nyloc nut, "Cap Screw DIN 933" a hex bolt, "Washer DIN 127" a spring washer). A bare three or four digit number is accepted only as the stainless grade 304 or 316. "Hex Head Cap Screw" and "Hex Cap Screw" are hex head bolts and give nothing unless "socket", "allen" or `SHCS` is also there; "Socket Head" and "Allen Head" need a screw word beside them. An unknown word stops the picture: "Nyloc Nut", "Flange Nut", "Wing Nut", "Square Nut", "T Nut", "Thin Hex Nut", "Spring Washer", "Lock Washer", "Fender Washer", "Grub Screw", "Set Screw", "Self Tapping Screw", "Phillips Flat Head Screw" and anything that is not a fastener (a tool, tape, a spring, a bearing, a driver board) give nothing. A tool (`kind` "tool") never has one.
- **Size.** The thread comes from the spec (`M3×8`: thread M3, length 8) and must be one of M2, M2.5, M3, M4, M5, M6, M8 or M10; any other thread, an inch thread or a spec that is not a thread (`608-2RS`) gives nothing. With no spec the whole size is read from the name ("M3 x 8 Socket Head Cap Screws", "Heat set inserts M3x5x4"), so a length or an insert's diameter in the name is drawn, not guessed; a name with two threads in it gives nothing. A coarse pitch written after the thread ("M3-0.5 x 8", "M3x0.5x8") is dropped, and an insert may write its numbers as "M3 x D5 x L4". The length of a countersunk screw is measured from the top of the head (ISO 10642), so the shortest drawn is one and a half times the head height. A screw's length is rounded to half a millimetre and must be 2 to 100 mm; a screw with no length is drawn three diameters long. A nut or washer takes the thread alone. An insert takes `M3×5×4` (thread, outside diameter, length), or the thread alone for a typical diameter and length; `M3×5` could be either and gives nothing.
- **Finish.** The word "black" (black oxide, black zinc) gives the dark finish, "brass" gives brass, and any other metal (steel, stainless, zinc, nickel, chrome...) or no material gives plain steel. Metals count as steel too (stainless, `A2`, `SS304`, zinc, nickel, chrome, "metal", "hardened", a grade or class such as `12.9`, aluminium and titanium, which are drawn as the same plain metal). A material that is not on that short list (nylon, plastic, `N52`) gives no picture, and so does "black" together with "brass".

The tables are in `src/lib/part-picture/dimensions.ts`, each with the standard's number and where it was checked. A value that no standard gives (ISO 7380-1 has no M2 or M2.5; there is no standard for a heat-set insert) is a proportional estimate and its row says `estimate: true`; a test lists exactly which rows are estimates.

### How it is drawn

`src/server/part-pictures/` holds the engine. Nothing in it reads the clock or a random number: the same request draws the same picture.

1. **Models** (`models.ts`). Each part is a list of parametric surface patches: a threaded shank with the ISO thread profile, a hex socket, a button, cylinder or countersunk head, a nut with chamfered corners and a threaded hole, a washer, a knurled insert. `geometry.ts` cuts them into triangles.
2. **Renderer** (`rasterise.ts`). A small software renderer with a depth buffer: a key, a fill and a rim light, a studio-like reflection, edges drawn where the surface changes, a soft ground shadow at the largest sizes, and a box filter down from supersampled buffers. It needs only `sharp`, which Bindex already has, for encoding. A screw lies on the diagonal; a nut, washer or insert stands with its hole toward the viewer.
3. **Settings by size** (`draw.ts`). Sampling, cutting and line weight follow the size in pixels (the size times the device pixel ratio): a small picture has fewer facets, more samples per pixel, thicker lines and a coarser thread (the pitch is scaled so that it is at least about 3 pixels from crest to crest, never more than 3.5 times the true pitch; an M3 x 8 at 40 px is drawn with a thread about 1.8 times the true pitch), a large one has the true thread. The soft shadow is drawn for sizes of 160 CSS pixels and up. Buffers are limited to 2.6 million samples.
4. **Light and dark.** Two renderings per picture. A black part on the dark surface (#17181C) would vanish, so the dark rendering keeps the black finish dark but strengthens the rim light and draws light edges: the body stays black and the outline and highlights carry it against the surface (a test checks that the black part is much darker than steel in the dark scheme, and that its outline is lighter than the surface). Pages pick one with a `<picture>` element and a `(prefers-color-scheme: dark)` source, with no script (`partPictureSet`, below).
5. **Output** is WebP with transparency (lossy colour at quality 90, lossless alpha). Pictures are 600 bytes to 80 kB.

Measured once on the machine the engine was written on (an Apple M4 Pro; a small server will be slower, which is why drawing is queued), drawing and encoding together take 2 to 6 ms at 40 px and at the 44 x 24 strip, 5 to 10 ms at 64 px, 8 to 19 ms at 120 px, 35 to 100 ms at 320 to 360 px, about 130 to 210 ms at 512 px and 170 to 255 ms at 768 px. The knurled insert is the slowest part and the washer the fastest.

### Addresses and the route

`partPictureUrl` and `partPictureSet` (`src/lib/part-picture/url.ts`) build the address; the route checks it with the same lists (`parsePictureQuery`), so the two cannot drift apart:

`/api/v1/part-pictures?v=2&type=bhcs&thread=M3&length=8&material=steel&size=64x64&ratio=2&scheme=dark`

`v` is the drawing version (`PICTURE_VERSION`). Whoever changes how any picture looks raises it, every address changes, browsers ask again and the old files are removed by housekeeping. The route refuses any other `v`, so a stale address is never answered with a new drawing that a browser would then keep for a year. The size is one of a fixed list of CSS pixel sizes (40 x 40, 44 x 24 for a box-map cell, 64, 96, 120, 160 and 256 square), the ratio is 1, 2 or 3, the scheme `light` or `dark`. [api.md](api.md#part-pictures) lists the parameters and the refusals.

The route (`src/app/api/v1/part-pictures/route.ts`) is a thin adapter like the others: authenticate (session or `read` token, `401` otherwise), validate, ask `partPictures().get(request)`, serialise. It answers with `Cache-Control: private, max-age=31536000, immutable` and an `ETag` that is the picture's key, and answers a matching `If-None-Match` with `304` without drawing or reading the disk. No value from a request becomes part of a path: the file name is built from the checked values, tested again against a strict pattern, and the resulting path must lie in the pictures folder.

### Kept, queued and cleared

- **Disk.** Each picture is stored once, as `<MEDIA_DIR>/part-pictures/<key>.webp`, in a folder of its own that the photo clean-up never looks into (`store.ts`). A write goes to a temp file and is renamed, so a reader never sees half a picture. They are included in the media backup; they can all be drawn again, so deleting the folder is harmless.
- **Memory.** A small cache of recently used pictures (24 MB, least recently used out) sits in front of the disk. Two requests for the same new picture at the same time share one drawing.
- **Queue** (`queue.ts`). Drawing is synchronous work, so new pictures are drawn one at a time, and after each the queue yields through a zero-delay timer: every due timer and waiting network event is handled before the next picture starts. A page that asks for thirty new pictures at once does not freeze the server. The tests check that a timer fires between two renders. The line is limited to 200 pictures waiting or running: beyond that a new picture is refused with `503` and `Retry-After`, so one client cannot queue hundreds of thousands of distinct pictures (there are that many valid addresses) and keep everyone else waiting. A picture that is still waiting when its request is cancelled (the browser went away) is not drawn, unless another request wants the same picture.
- **Cap.** At most 3000 pictures are kept. A write that takes the folder over the cap clears the oldest at once, down to about 90% of the cap, so a run of new pictures at the cap does not scan the folder for every one; the count is a hint that the hourly task corrects. If the folder cannot be written (read-only, full) the picture is still served from memory, and the failure is logged once per error code, not once per picture. The housekeeping task `prune-part-pictures` (hourly, with the others in `jobs/housekeeping.ts`) does it too, as well as removing pictures of other drawing versions and stray temp files.

### Where the screens show them

One component, `PartPicture` in `src/components/part-picture.tsx`, takes an item's name, spec, material and kind and the room it has, asks `partDrawing` and `partPictureSet`, and renders a `<picture>` (a dark-scheme source, `srcset` for 1x to 3x, the shown width and height, an empty `alt`) or nothing. It renders on the server; its `<picture>` is one small client component whose only job is to hide a picture that fails to load, so server and client components use it alike. It is used in the phone Inventory row (40 px) and the desktop table's picture column, the list under a box's map and the compartment card, the part's page and the desktop panel (120 and 96 px), the scan result and the stock-check card (48 px), and in the map's cells as a strip, where the cell's own width decides whether it fits (design-spec amendment 30). The map cell needs the part's material and kind, which the place pages read with the item's facts (`src/app/(app)/places/_facts.ts`); the scan and stock-check screens carry them in their plain data. A picture that fails to load (the session ended, the server was busy) is hidden by `PartPictureView`, the small client part of the component, so no broken-image icon shows in its place. The place picker's map shows the strip in its cells exactly as the box page does (its handler reads each item's material and kind, so a black part is black and a nylon nut has none), and so do the rows on the page of a shelf, room, cabinet or drawer (they pass the material, and keep the picture's room in a list where any row has one). The reorder list and the "Put something here" sheet show no pictures, and no label changes.

## Security model

- Bindex is designed for a home network. Put it behind HTTPS before exposing it further; live camera scanning in the browser also requires HTTPS on a phone (a browser gives the camera only to a secure page; `localhost` counts as one). Without it the Scan tab's photo of a label and its typed code work over plain HTTP. [SECURITY.md](../SECURITY.md) has the full model and what is not protected against.
- First run: the app logs a one-time setup code. `/setup` requires it, so nobody else on the network can claim a fresh instance.
- Passwords are hashed with a memory-hard function from Node's `crypto` (argon2id, or scrypt where Node lacks it). Session and API tokens are random; only their SHA-256 is stored.
- Session cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` over HTTPS. Mutating REST requests authenticated by cookie must be same-origin (the API checks `Origin` or `Sec-Fetch-Site` itself); the pages' server actions rely on the `SameSite=Lax` cookie and on Next.js's own check, which compares `Origin` with the host when the header is present.
- Sign-in is limited per user name, and per address only behind a proxy counted by `TRUSTED_PROXY_HOPS` (default 0: `X-Forwarded-For` is ignored). A browser that has signed in before carries a signed `bindex_device` cookie and is held to its own limit, so guessing the user name cannot lock the owner's own browsers out.
- A production build sends a Content-Security-Policy (`next.config.ts`): same-origin sources, with `'unsafe-inline'` for the framework's inline scripts and styles and `'wasm-unsafe-eval'` for the scanner's decoder.
- API tokens carry scopes (`read`, `write`, `print`, `admin`) and authenticate REST and MCP only, never the UI.
- A label's short code is not a secret and grants nothing: `/I/<code>` requires a session.
- Uploaded photos have their metadata stripped and are served only to signed-in users. Part pictures are drawn by the server from fixed tables, need a session or a `read` token too, and take only checked parameters that never form a path.
- Outbound requests for supplier pages go only to an allow-list of hosts, with size and time limits.
- No secret is stored in the repository, the image or the database. Configuration comes from the environment; see `.env.example`.
