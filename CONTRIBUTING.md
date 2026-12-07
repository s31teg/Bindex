# Contributing

Thanks for looking. Bindex is a small, self-hosted project with one maintainer, and bug reports, fixes and ideas are welcome. This page says how to set it up, what must pass before a change is ready, and what a good change looks like.

For anything bigger than a small fix, open an issue first and say what you want to do, so that we do not both build it.

To report a security problem, see [SECURITY.md](SECURITY.md) and do not open a public issue.

## Set up

You need Node.js 26 or newer, npm, and (to run the app, not to run most tests) a PostgreSQL 14 or newer server. The tests run on an in-memory PostgreSQL (PGlite) and need no server.

```sh
git clone https://github.com/s31teg/Bindex.git
cd Bindex
npm ci
cp .env.example .env.local
```

At the time of writing, `npm ci` reports four moderate advisories. All four come through `drizzle-kit`, the development tool that generates migrations, and the old esbuild inside it ([GHSA-67mh-4wv8-2f99](https://github.com/advisories/GHSA-67mh-4wv8-2f99), about esbuild's development server, which Bindex never starts). `npm audit --omit=dev` reports none, and the Docker image holds only the production output.

Edit `.env.local`:

```
DATABASE_URL=postgres://bindex:your-password@127.0.0.1:5432/bindex
MEDIA_DIR=./.data/media
```

Create the database, apply the migrations and start the app:

```sh
createdb bindex          # or any way you like to make an empty database
npm run db:migrate
npm run dev
```

Open <http://localhost:3000>. While there is no account the app prints a one-time setup code to the terminal; `/setup` asks for it. To fill an empty database with sample data and an account for trying things out:

```sh
npm run build:scripts
printf '%s' 'a demo passphrase' | DATABASE_URL=postgres://... node dist/cli.cjs seed-demo --with-user demo
```

Use a throw-away database for that. See [docs/cli.md](docs/cli.md).

`AGENTS.md` notes that this Next.js version differs from older ones. If you are about to use a Next.js API you have not used on this version (the request proxy, Cache Components, route handlers, server actions, `after`, instrumentation, fonts, metadata), read the matching guide in `node_modules/next/dist/docs/` first.

## Checks that must pass

```sh
npm run check
```

This runs Biome (lint and format check), the type check (`next typegen && tsc --noEmit`) and the unit tests (Vitest). It must pass before a change is called done. `npm run format` fixes formatting.

Two more things CI checks, which you should check as well:

```sh
npm run build          # with no DATABASE_URL set: the build must not need a database
npm run build:scripts  # the bundled migration runner and CLI
```

A change to the picture engine (`src/lib/part-picture/` or `src/server/part-pictures/`) gets a third: `sh scripts/check-pictures.sh origin/main` draws a fixed set of sample pictures (2092, covering all fourteen built-in types) from the base and from your tree and fails when a picture moved without a higher `PICTURE_VERSION`. GitHub runs it too (`.github/workflows/pictures.yml`). See "The pixel guard" in [docs/architecture.md](docs/architecture.md#the-pixel-guard-no-picture-changes-by-accident).

### Database tests on a real PostgreSQL

By default the database tests run on PGlite. With `TEST_DATABASE_URL` set they run on that server instead. Run the suite both ways when you touch SQL, migrations, locking or anything PostgreSQL-specific:

```sh
TEST_DATABASE_URL=postgres://bindex@127.0.0.1:5432/bindex_test npm run test
```

The suite creates and drops its own databases on that server from a migrated template, so give it a user that may create databases. CI runs the suite against a PostgreSQL service, so a difference between PGlite and PostgreSQL shows up there.

Some tests run only against a real server and are skipped when `TEST_DATABASE_URL` is not set. They are:

- `scripts/migrate.test.ts`, the block "against a real server": the runner on a database that does not exist, on an empty migrations folder, the real entry point (`scripts/migrate.ts`) applying every migration to a new database and then reporting that there was nothing to apply, and the count of only the missing migrations after an older release. The counting and its two log lines (`applied N migration(s)` and `nothing to apply`) are also tested on the in-memory database, and so is the connection from a URL without a password (the password comes from `PGPASSWORD`, as Compose sets it up), so a fresh clone checks them too.
- `src/server/db/spec-norm.test.ts`, "still agrees with normaliseSpec()" on a database with `LC_CTYPE 'C'`, which PGlite cannot create.
- `src/server/services/stock.test.ts`, three tests that need two connections working at once: "survives opposite moves of one item running at once (no deadlock)", "an undo of a transfer and moves in both directions do not deadlock" and "an archive and a receive racing never leave stock in an archived place". PGlite has one connection.
- `src/server/jobs/housekeeping.test.ts`, "a second runner skips while the first holds the lock", for the same reason.

Everything else in the database tests runs on both. `test/helpers/db.test.ts` asserts which of the two a run used. Two other switches, not `TEST_DATABASE_URL`, turn on the other skipped tests: `BINDEX_LIVE_STORE_TEST=1` (see below) and `BINDEX_BUILD_TEST=1`, which builds the app and checks the request gate in the production build (`src/proxy.build.test.ts`).

### End-to-end tests

The end-to-end suite drives the real production build in Google Chrome against a real PostgreSQL and a simulated Zebra printer. It does not build the app and does not download a browser. It uses the Chrome that is installed, and needs **Google Chrome** itself, not Chromium: the scanner test (`e2e/17-scan-camera.spec.ts`) starts it with a video file as a fake camera. Regenerating that clip (`node e2e/fixtures/make-scan-video.mjs`) also needs ffmpeg, but running the suite does not.

```sh
npm run build
E2E_DATABASE_URL=postgres://bindex@127.0.0.1:5432/bindex_e2e npm run e2e
```

**The database is wiped on every run, so its name must end in `_e2e`.** The suite refuses any other name. Specs are in `e2e/`, the phone project runs at an iPhone-sized 390 x 844 screen and the desktop project at 1440 x 900. A failure keeps a trace and a screenshot in `test-results/` and an HTML report in `playwright-report/`.

### The WebKit run of the Back and Take out specs

Back is meant to agree with the browser's back, and an iPhone's browser is WebKit, so the Back specs (flow 62) can also be run in Playwright's WebKit build. `playwright.webkit.config.ts` runs `e2e/01-first-run.spec.ts` (it makes the account, as it does in the whole suite), every `e2e/62-back*.spec.ts` and the phone file of the Take out flow, `e2e/63-take-out-sheet.spec.ts` (the sheet that asks how many, the number held when a press lands on a button that says it cannot act, the green pop-up and its Undo: the sheet is used on an iPhone, so its flow is run in the engine of one; the flow's desktop twin is not part of this run). Neither `npm run e2e` nor CI uses it: the suite GitHub runs is Chrome's, unchanged. It needs a WebKit build that Playwright has installed (`npx playwright install webkit`). This project's Playwright may expect a newer build than the one you have, so the configuration starts the build you name:

```sh
npm run build
PLAYWRIGHT_WEBKIT_PATH=<the pw_run.sh of the installed WebKit build> \
E2E_DATABASE_URL=postgres://bindex@127.0.0.1:5432/bindex_e2e \
npx playwright test -c playwright.webkit.config.ts
```

`pw_run.sh` is in the build's folder in Playwright's browser cache (`ms-playwright/webkit-<number>/`). Without `PLAYWRIGHT_WEBKIT_PATH` the configuration stops with one sentence. The phone project runs at 390 x 844 with touch, the desktop project at 1440 x 900 for the `desktop` files; `isMobile` stays off because the WebKit runner does not support it. `e2e/62-archived-place.spec.ts` is not part of this run.

Three things to know when you write a Back spec:

- WebKit reports a request that a navigation cut off ("... due to access control checks") as an uncaught page error as well as a console error, and the page catches the failure itself. The WebKit run, and only it, does not count that one message when it follows a navigation the test made. The pattern is `WEBKIT_CUT_OFF` in `test/helpers/webkit-noise.ts`, with the reasons; every other page error still fails the test, and each forgiven message is recorded as an annotation of type `webkit-cut-off` (count them with `--reporter=json`).
- A real pointer click within half a second of a Back, Cancel, Save or Delete that went back is swallowed on purpose (the restored page is drawn under the finger); a click made with a key never is. A spec that clicks right after one uses `pressUntil` in `e2e/support/back.ts`, which presses again until what the press should do shows, and never a fixed wait.
- Wait for the Back to be the final, hydrated link before pressing it (`hydratedBack`, `hydratedClose`): a press before then is a plain link, a full page load, which is right but is not what the spec measures.

What Playwright cannot show in either engine: a restore from the browser's back-forward cache, an iPhone's swipe, and iOS itself.

### The pictures of the README

The pictures in `docs/screenshots` (the screens, the labels and the preview of the insert generator) are made by one spec, `e2e/80-readme-pictures.spec.ts`, from the sample data of `design/screens.md`. It uses the same stack as the suite (the production build, the throw-away database, the fake printer, a clip played as the camera) and writes the files only when asked, so a normal `npm run e2e` never changes one:

```sh
npm run build
E2E_DATABASE_URL=postgres://bindex@127.0.0.1:5432/bindex_e2e README_PICTURES=1 npx playwright test e2e/80-readme-pictures.spec.ts --project=phone
```

It wipes that database like the suite does, takes about a minute, and rewrites every file in `docs/screenshots`. Look at the pictures before you commit them. `README_PICTURES_ONLY=item-phone.png,hero.png` makes only those files, and `README_PICTURES_DIR=some/folder` writes somewhere else. **A change to a screen that the README shows renews its picture in the same change.** A test checks that the README uses exactly the names in `test/helpers/readme-pictures.ts` and that the spec's text names each of them, and the spec itself fails unless it writes every one of them. The run needs an empty database, so run it on its own: it stops with a message when it finds data.

### The live store test

`src/server/services/store/live.test.ts` checks that the store has not changed its pages in a way that breaks the lookup. It is skipped unless you ask for it, because it talks to the real store (the default `storeHost`): it makes a small number of paced requests (one at a time, a pause before each, the sitemap and a few product pages, never more than twelve) and never runs in CI. Run it after you change `src/server/services/store/`, and now and then to see whether the store moved:

```sh
BINDEX_LIVE_STORE_TEST=1 npx vitest run src/server/services/store/live.test.ts
```

It uses PGlite like the other database tests, so it needs no server (set `TEST_DATABASE_URL` to use a real one). Do not add a test that contacts a real web site to the normal suite: those use saved pages in `test/fixtures/store/` and a stand-in for the network.

## How the code is layered

[docs/architecture.md](docs/architecture.md) is the contract: the layout, the data model and the boundaries. Read it before a change that crosses a layer. [docs/migrations.md](docs/migrations.md) covers the schema's SQL helpers, triggers and rules. In short, and without repeating it:

- Only services in `src/server/services` and `src/server/printing` touch the database. UI code never imports `src/server/db`.
- Route handlers, server actions and MCP tools are thin adapters: validate with zod, authenticate, call a service, serialise.
- Every file under `src/server` starts with `import "server-only";`. `src/lib` is shared with the browser and imports no Node built-ins and nothing from `@/server` (a test enforces it).
- Quantities change only by inserting stock movements. Never write `stock` directly (except a zero-quantity "lives here" row), and never write the generated `spec_norm` and `search` columns.
- Configuration comes from environment variables, documented in `.env.example`. A test keeps that file and `src/server/env.ts` in step.

Dependencies are pinned. Do not add, remove or upgrade a package as part of a feature. If one is truly needed, say so in the issue or pull request.

The design system is in `design/`: `tokens.json`, `design-spec.md`, `screens.md` and `label-spec.json`. Use the components in `src/components/ui` rather than restyling by hand. Interactive targets are at least 44 x 44 px and body text in inputs is 16 px.

## The schema has one owner

The database schema is `src/server/db/schema.ts` plus the numbered SQL files and journal in `drizzle/`. Two people who each generate "the next migration" get the same number and snapshots that name the same parent, and Git cannot merge that. So at any time **one person edits the schema**.

- Do not edit `schema.ts` or run `npm run db:generate` as part of a feature unless you are that person. Ask for the change in an issue, or work against the schema as it is.
- Land schema changes one after another. A second author rebases onto the first, deletes their generated migration and snapshot, and generates it again.
- A migration that has been applied anywhere other than a throw-away database is never edited. Add a new one.

To add a migration, as the schema's owner:

1. Edit `src/server/db/schema.ts`.
2. Run `npm run db:generate`. It writes the next numbered SQL file and a snapshot in `drizzle/`. Read the SQL.
3. For behaviour the schema cannot express (a function, a trigger, a view), make a hand-written migration instead: `npm run db:generate -- --custom --name=<short_name>`, and separate its statements with `--> statement-breakpoint`.
4. Run `npm run db:generate` again. It must say "No schema changes".
5. Add or update a test. `test/migrations-journal.test.ts` fails when the journal, the SQL files and the snapshots disagree.
6. Run the database tests on a real PostgreSQL too (see above), and run `npm run db:migrate` against a scratch database.

## Tests

Every new behaviour gets a test, next to the code as `*.test.ts` (or `.test.tsx` for rendering). Database tests call `setupTestDb()` from `test/helpers/db.ts`, which also asserts that the `stock_drift` view is empty after each test. `test/helpers/fake-zebra.ts` is a fake Zebra printer for anything that prints. A bug fix gets a test that fails without the fix.

## Commits and pull requests

- Keep a change focused: one idea per pull request, and no unrelated clean-up or reformatting along with it.
- Write the commit message as you would explain it to the next person: a short subject in the imperative mood ("Fold label text to ASCII until the glyph test passes"), then, when it is not obvious, a few lines on why.
- A pull request says what changed and why, and how you checked it. Include a screenshot of any screen you changed, phone width and desktop.
- CI runs lint, the type check, the tests (against PostgreSQL), the build, the end-to-end suite, the Docker build with a Compose smoke test, and a secret scan. All must pass. A separate workflow, `pictures.yml`, runs the pixel guard when the picture engine changes (see above). The secret scan (gitleaks-action) scans the commits of a push, from the first commit of the push to the last, so the very first push to an empty repository must be a single commit: with several, the first is a root commit with no parent and the job fails. Later pushes are not affected.
- Update the docs when behaviour changes: the README, `docs/` and, for a new variable, `.env.example`. Do not describe something the code does not do.
- **The repository is public.** Never commit a secret, a real host name, an IP address, a token or any personal data. Examples and fixtures use placeholders: `bindex.example.com`, `store.example.com`, `192.0.2.10`. `.env` is git-ignored and must stay so. A barcode printed on a real packet names a real product, so every barcode in a test, a fixture or a document is made up: an EAN-13 that begins `501234567`, a UPC-A that begins `01234567`, or the EAN-8 `12345670`, with a correct check digit (`test/made-up-barcodes.test.ts` fails for any other number that passes the check digit).
- Be kind in reviews and issues.

By contributing you agree that your contribution is licensed under the project's [MIT licence](LICENSE).
