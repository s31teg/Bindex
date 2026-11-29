# Admin command-line tool

`dist/cli.cjs` is a small admin tool bundled into the image next to the app. It talks to the same database as the app, through the same services, and needs no other setup.

```sh
docker compose exec app node dist/cli.cjs --help
docker compose exec app node dist/cli.cjs <command> [options]
```

Outside Docker, build it with `npm run build:scripts` (this also builds `dist/migrate.cjs`) and run it with `DATABASE_URL` set:

```sh
DATABASE_URL=postgres://... node dist/cli.cjs --help
```

Every command prints what it did and exits with:

| Status | Meaning |
|---|---|
| 0 | It worked |
| 1 | It failed (the message says why and nothing was half-done) |
| 2 | The command line was not understood |

## Passwords come from standard input

A password given as an argument would end up in the shell history and in the process list, so no command accepts one that way. Where a command needs a password it reads it from standard input:

- **Piped:** the whole input, minus one trailing newline, is the password. With `docker compose exec` add `-T` so that Compose does not allocate a terminal.

  ```sh
  printf '%s' 'a long passphrase' | docker compose exec -T app node dist/cli.cjs reset-password alice
  ```

  Read it from a file or a secret store rather than typing it in a shell, so it stays out of your history: `docker compose exec -T app node dist/cli.cjs reset-password alice < passphrase.txt`.

- **Interactive:** from a terminal the tool asks twice and does not echo what you type.

  ```sh
  docker compose exec app node dist/cli.cjs reset-password alice
  ```

Passwords must be 10 to 200 characters.

## Commands

### `reset-password <username>`

Sets a new password for a user and signs that user out of every browser session. It also retires the "known browser" cookies (`bindex_device`), because they are signed with the password hash; the next sign-in from each browser counts as one from an unknown browser. Use it when the password is lost. It does not ask for the old password: whoever can run it already controls the server. API tokens are not affected; revoke those in Settings if needed.

```
Password changed for "alice". 2 browser session(s) signed out.
```

Fails when no user has that name, or the password is too short or too long. A rejected password is explained under the error line, so you can see what to change:

```
error: The new password is not acceptable
  - Password must be at least 10 characters
```

### `setup-code`

Prints a fresh first-run setup code, valid for an hour, for when the start-up log with the original code is gone or has expired. The running app accepts the new code at once; you do not need to restart it.

```
Setup code: ABCD-1234
Valid until 2026-11-28T10:06:34.000Z. It replaces any earlier code.
Open /setup in your browser and enter it.
```

**A new code replaces the one before it.** The code printed in the start-up log stops working the moment you run this command, and so does an earlier code of the command itself. Each start of the app prints a new code too, so when the log shows several "BINDEX FIRST-RUN SETUP" boxes, the last one is current, unless you ran `setup-code` after it: then the command's code is.

It works only while no account exists. Afterwards it refuses and points to `reset-password`.

### `sign-in on`

Turns sign-in back on and signs every browser out. Use it when sign-in was turned off in Settings > Account (see [Sign-in off](deployment.md#sign-in-off)) and you want the password asked again, or cannot turn it on from the screen. It needs no password: whoever can run it already controls the server. It deletes the setting, so it also clears a setting that is no longer valid, and every browser session ends: the switch on the screen keeps the one browser you are using, but the command line has none to keep.

```
Sign-in is on. Signed out 4 browsers.
```

It says `1 browser` or `0 browsers` when that is the count. When nothing was turned off, it changes nothing and says:

```
Sign-in was already on.
```

Turning sign-in off is not a command: it is done in Settings > Account, with the password. `sign-in off`, `sign-in` alone and any other word are refused with exit status 2. The command prints the error and then the usage text of the whole tool:

```
error: sign-in: use "sign-in on" or "sign-in status". Sign-in is turned off in Settings > Account, with the password.
```

### `sign-in status`

Says whether sign-in is needed, off or kept on by the server's settings. It reads the environment of the process it runs in (`BINDEX_SIGN_IN` and the two `BINDEX_ACCESS_*` variables), so run it with `docker compose exec`, which has the app's environment. It prints one line:

| State | Line |
|---|---|
| Needed (the default) | `Sign-in needed.` |
| Off on a home network | `Sign-in off since 2026-11-29, for a home network. Anything that can reach Bindex gets in without a password at: 192.0.2.10, bindex.example.com.` |
| Off behind Cloudflare Access | `Sign-in off since 2026-11-29, behind Cloudflare Access (example-team.cloudflareaccess.com). A valid Access token gets in without a password at: bindex.example.com.` |
| Off, with no address left | The same line, ending `at: no address.` |
| Turned off, but the Access settings changed since | `Sign-in was turned off, but the Cloudflare Access settings have changed since, so it is needed. Run "sign-in on" to clear it.` |
| Kept on by `BINDEX_SIGN_IN` | `Sign-in always needed (BINDEX_SIGN_IN is set).` |
| The setting could not be read | `Sign-in is needed: the setting could not be read.` |

### `housekeeping`

Runs the hourly clean-up once and prints a line per task. The app runs the same clean-up itself every hour; use this to run it on demand.

```
purge-sessions       ok      removed 0
sweep-extractions    ok      swept 0
discard-intakes      ok      discarded 0
clean-media          ok      orphanFiles 0, tempFiles 0, orphanRows 0
prune-part-pictures  ok      removed 0
cancel-print-jobs    ok      cancelled 0
check-stock-drift    ok      driftRows 0
Housekeeping finished.
```

| Task | What it does |
|---|---|
| `purge-sessions` | Deletes expired browser sessions |
| `sweep-extractions` | Marks packaging-photo readings that stopped answering (a restart mid-read) as interrupted, so the draft can be re-run |
| `discard-intakes` | Discards add-from-photo drafts untouched for 30 days |
| `clean-media` | Removes photo files that no row refers to, interrupted uploads, and photos attached to nothing that were uploaded more than 30 days ago (the age counts from the upload, not from when the photo was detached). A photo that is re-attached meanwhile is kept. The files of a removed photo are deleted by the next run, after the removal has committed. Files younger than an hour are left alone |
| `prune-part-pictures` | Clears the drawn part pictures under `<MEDIA_DIR>/part-pictures` that are drawn again on demand: those of an older drawing version, temp files older than an hour, and the oldest pictures beyond 3000. It reads no database table |
| `cancel-print-jobs` | Cancels labels that have waited or failed for more than 7 days, so the tray does not keep labels nobody will print |
| `check-stock-drift` | Counts rows of the `stock_drift` view and logs an error if there are any. That would be a bug: it never repairs anything |

Each task runs in its own short transaction, so one task's locks are released as soon as it finishes. `clean-media` runs outside a transaction: it commits each photo row it deletes before it removes the files, so a failure can never leave a row pointing at a deleted file. `prune-part-pictures` also deletes files and runs outside a transaction. A failing task is reported and does not stop the others. The command exits 1 when a task failed, when `check-stock-drift` found rows, or when it did not run because another run (the app's own timer, or another process) held the lock; try again in a moment.

### `seed-demo [--force] [--with-user <name>]`

Fills an empty database with demo data, for trying the app or taking screenshots. It creates exactly the sample data of `design/screens.md`, through the same services the app uses, so short codes, the stock ledger and stock all agree:

- places: Office / Shelf A with Box 01 (6 × 4, including the merged E3-F4 compartment), Box 02 (6 × 4) and Box 03 (4 × 3); Garage with the Tool cabinet and its four drawers, and the Wall rack;
- seven parts with their quantities, minimums, homes and supplier links. The M3×5×4 heat-set insert has the short code `7K2Q9X` and the movement history the design shows: counted 116 (25 days ago, the design's "2 Nov"), 20 received (15 days ago, "12 Nov") and 4 used (now, "Today"), which add up to 132;
- five tools in the cabinet's drawers.

A box's or drawer's descriptive name ("Inserts & nuts", "Drivers") is stored as its notes. Supplier links point at `https://store.example.com/...`, never at a real shop. The public base URL setting is set to `https://bindex.example.com` when neither the setting nor `PUBLIC_BASE_URL` is set.

Everything is created in one transaction: if anything fails, nothing is left behind.

| Option | Effect |
|---|---|
| (none) | Refuses to run when the database already has items |
| `--force` | Seeds anyway. Place names must still be unique, so on a database that already has an "Office" the run fails and changes nothing |
| `--with-user <name>` | Also creates an owner account with that name. The password is read from standard input (see above). Refused when any account already exists (as `setup-code` is): Bindex has one owner, so use `reset-password` to regain access to it. **For local demonstrations only**: never use it on a database holding real data, and never with a password you use elsewhere |

An unknown option is reported without repeating it, because it may be a password typed by mistake.

```sh
printf '%s' 'demo passphrase 1' | docker compose exec -T app node dist/cli.cjs seed-demo --with-user demo
```

Seeding the demo data does not print any labels. Because the QR codes on a label contain the public base URL, do not print real labels from demo data.

## Notes

- The tool opens its own database connection from `DATABASE_URL`, and reads the password from `PGPASSWORD` when the URL has none, which is how the Compose file sets up the `app` service; it does not need the app to be healthy, only the database.
- `housekeeping` needs the same `MEDIA_DIR` as the app, which the Compose file already sets for the `app` service. Run it with `docker compose exec`, not `docker compose run`, so that it sees the same volume.
- Sharp (image library) is not bundled: `housekeeping` loads it from the image's `node_modules`. The other commands never load it.
