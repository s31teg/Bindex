# Deployment

How to run Bindex for real: what the Compose stack contains, how to reach it over HTTPS, how to back it up and restore it, how to update it, and how to move it to another machine. For a first run, the [README](../README.md#quick-start) is shorter.

All addresses here are placeholders. `bindex.example.com` stands for your own host name and `192.0.2.10` for your own machine's address.

- [What runs](#what-runs)
- [First start](#first-start)
- [Public address and HTTPS](#public-address-and-https)
- [Behind a reverse proxy](#behind-a-reverse-proxy)
- [The tunnel profile](#the-tunnel-profile)
- [Backups](#backups)
- [Restoring](#restoring)
- [Updating](#updating)
- [Lost password](#lost-password)
- [Moving to another machine](#moving-to-another-machine)
- [Logs, health and housekeeping](#logs-health-and-housekeeping)

## What runs

`compose.yaml` defines these services, in one Compose project named `bindex`.

| Service | Image | Runs | What it does |
|---|---|---|---|
| `db` | `postgres:17-alpine` | Always | The only datastore. Not published to the host: only the other containers reach it. |
| `migrate` | `bindex:latest`, the image `app` builds | Once per start, then exits | Applies the SQL migrations (`node dist/migrate.cjs`), waiting up to 60 seconds for the database (`DB_WAIT_SECONDS`, which Compose passes on). `app` starts only after it has succeeded. |
| `app` | built from the `Dockerfile` (`node:26-slim`, Next.js standalone output) | Always | The web app, the REST API (`/api/v1`), the MCP endpoint (`/mcp`), label rendering, the printer driver, and an in-process hourly housekeeping timer. Publishes container port 3000 on host port 3060. |
| `backup` | `postgres:17-alpine` | Only with `--profile backup` | A database dump and a media archive at start and every night. See [Backups](#backups). |
| `tunnel` | `cloudflare/cloudflared` | Only with `--profile tunnel` | A Cloudflare tunnel to the app. See [the tunnel profile](#the-tunnel-profile). |

There is deliberately **no worker container**. Printing is a short TCP write. Reading a photo runs inside the app, detached from the request that started it. Housekeeping is a timer in the app, guarded by a database lock. A failed label waits in a tray for you to retry it, and is never retried on a timer. [Architecture](architecture.md#why-there-is-no-worker) has the reasoning.

**Run exactly one `app` container.** The per-printer lock and the login rate limits are kept in memory, so two replicas would each have their own. Do not scale `app`.

Volumes:

| Volume | Holds | Mounted at |
|---|---|---|
| `db-data` | The PostgreSQL data directory | `/var/lib/postgresql/data` in `db` |
| `media` | Uploaded photos (normalised, metadata stripped) | `/data/media` in `app`, read-only in `backup` |

The backup profile also writes to `./backups`, a folder next to `compose.yaml` on the host.

Ports: only `app` publishes one. It is host port 3060 on every interface by default; change it with `BINDEX_PORT` in `.env`, which may also be `address:port`. Behind a reverse proxy on the same machine bind it to the loopback address, `BINDEX_PORT=127.0.0.1:3060`, so that the proxy is the only way in. There is no TLS in the stack. If you want HTTPS you put something in front, see below.

## First start

```sh
cp .env.example .env
# edit .env: set POSTGRES_PASSWORD (openssl rand -hex 24 makes a good one)
docker compose up -d --build
docker compose logs app
```

Compose refuses to start while `POSTGRES_PASSWORD` is empty. `openssl rand -hex 24` makes an easy password: letters and digits need no quoting. A password of your own may use any characters except a single quote and a line break, because the password is kept out of the database connection URL (Compose passes it to the app in `PGPASSWORD`). Put it in single quotes in `.env`, which Compose takes exactly as typed:

```
POSTGRES_PASSWORD='p@ss/w:rd#1 $x'
```

Without quotes, a `#` after a space starts a comment, `$` starts a variable and spaces at the ends are dropped.

**Choose the password before the first start.** PostgreSQL reads `POSTGRES_PASSWORD` only when it first creates the `db-data` volume. Changing it in `.env` later does not change the database's password, and `migrate` then fails with `the password was refused`. There are three ways out: put the original password back in `.env`; change it in the database, with `docker compose exec db psql -U bindex -c "ALTER USER bindex PASSWORD '...'"` (a single quote in the new password is written twice) and then the same value in `.env`; or, on a new install with no data, remove the volume with `docker compose down -v` (this deletes the database) and start again.

While no account exists, the app prints a one-time setup code to its log. Open `http://<machine address>:3060/setup`, enter the code, and create the owner account. The code works once and expires after an hour. Each start of the app prints a new code, and so does `docker compose exec app node dist/cli.cjs setup-code` (see [the CLI](cli.md#setup-code)). **A new code replaces the one before it**, so only the newest works. If the log shows several boxes, use the last; if you ran `setup-code` after that, use the code it printed. Setup works only while no account exists.

Check that the stack is healthy:

```sh
docker compose ps
curl http://127.0.0.1:3060/api/health
```

`/api/health` answers 200 with `"db":"up"` when the app can reach the database. When it cannot, it answers 503 with `"status":"degraded"` and `"db":"down"`, and the container shows as unhealthy. When a setting in `.env` is invalid (for example `PUBLIC_BASE_URL` is not an address) it answers 503 with `"status":"misconfigured"` and `"db":"unknown"`: the database was not tried, and `docker compose logs app` names the setting and what is wrong with it.

## Public address and HTTPS

Two things depend on how Bindex is reached.

**The public address.** Every label's QR code contains an address, which is `PUBLIC_BASE_URL` (or the value saved in Settings > Label settings, which wins when both exist), an origin with no trailing slash and no path, for example `https://bindex.example.com`. It is printed on paper, so **settle it before printing labels in bulk**. Changing it later does not change labels already printed. Choose an address that will keep working: a host name you control, not an IP address that may change. A short address keeps the QR code small; a long one is printed at a smaller module size and scans less well.

**HTTPS.** Browsers give camera access only to a secure page. Bindex serves plain HTTP, so on its own the live scanner in the Scan tab does not work from a phone (it works on `localhost`): the live camera needs an https address on a phone. Everything else works over plain HTTP on your home network, and so do the other ways to scan: in the Scan tab, take a photo of a label (if the photo holds several labels, Bindex lists them and you choose; it never guesses) or type its six-character code, and the iPhone's own Camera app opens a label's link whatever the address. With HTTPS the live scanner outlines every code it sees, takes the one in the square by itself, and leaves several to you to tap. The ways to get HTTPS at home:

1. **A reverse proxy with a certificate** on the same machine or the network, see [below](#behind-a-reverse-proxy). This needs a host name and a certificate. A public domain with a DNS record that points to your LAN address, and a certificate issued by DNS challenge, works without opening anything to the internet.
2. **The Cloudflare tunnel profile**, which gives the app a public HTTPS host name without opening a port. See [the tunnel profile](#the-tunnel-profile).
3. **A tailnet.** Tailscale can serve a local port over HTTPS with a certificate for the machine's tailnet name (see Tailscale's documentation for `tailscale serve` and HTTPS certificates). The phone must be on the tailnet to scan a label, and the label's QR code then carries the tailnet name.

Set `PUBLIC_BASE_URL` in `.env` to the final `https://` address, or set it in the app. A label's QR code opens that address whatever network the phone is on, so the phone must be able to reach it.

## Behind a reverse proxy

The proxy forwards requests to `127.0.0.1:3060` (or to `app:3000` if it runs in the same Compose network). Caddy needs two lines, and does the rest, including the certificate:

```
bindex.example.com {
    reverse_proxy 127.0.0.1:3060
}
```

Set `BINDEX_PORT=127.0.0.1:3060` in `.env` first, so that nothing can reach the app around the proxy, and run `docker compose up -d` so the app is recreated with it (a change to `.env` does nothing until the containers are recreated). Check with `docker compose ps` that the port shows `127.0.0.1:3060->3000/tcp`. (A proxy in the same Compose network reaches `app:3000` and needs no published port at all.)

Whatever proxy you use must:

- **Pass the original `Host`, or set `X-Forwarded-Host`.** The app compares the browser's `Origin` with the host to refuse cross-site writes and for the MCP endpoint's origin check. A proxy that rewrites `Host` to an internal name makes saves fail with 403.
- **Set `X-Forwarded-Proto: https`.** The app serves HTTP, so this header is how it knows the request was secure. Without it the session cookie is not marked `Secure`.
- **Append the client's address to `X-Forwarded-For`.** Login throttling by address keys on it.
- Allow request bodies of at least 15 MB, for photo uploads (many proxies default to 1 MB).

Then set **`TRUSTED_PROXY_HOPS`** in `.env` to the number of proxies between the client and the app, and run `docker compose up -d` again. The app believes the entry that many places from the right of `X-Forwarded-For`; anything further left was written by the client and is ignored.

| Setup | Value |
|---|---|
| The app reached directly (the default), with no proxy in front | `0` |
| One proxy that appends to `X-Forwarded-For`, and the port bound to loopback (`BINDEX_PORT=127.0.0.1:3060`) | `1` |
| Two proxies in a chain, for example a tunnel in front of a proxy | `2` |

The default is `0`, which ignores the header: when the app is reached directly a client can send any `X-Forwarded-For` it likes, and believing it would let that client pick its own throttling key, or use someone else's to lock them out. So **never set `1` while the port is published to the network**: anyone could then reach the app around the proxy. Setting it too low (`0` behind a proxy) leaves sign-in limited per user name only, which is safe but cannot tell clients apart. Setting it too high lets a client choose its own address. It affects only the throttling of sign-in and first-run setup attempts; there is no other use of the client address. See [SECURITY.md](../SECURITY.md#who-can-use-it) for what the limits are.

## The tunnel profile

The `tunnel` profile runs `cloudflared` beside the app and exposes it as a public host name on Cloudflare, with HTTPS, without opening a port on your router.

1. In Cloudflare's dashboard, create a tunnel and copy its token.
2. In the tunnel's configuration, add a public host name (for example `bindex.example.com`) whose service is `http://app:3000`. The container shares the Compose network with the app, so it reaches it by that name.
3. In `.env`, set all four of these **before** you start the profile:

   ```
   TUNNEL_TOKEN=<the tunnel's token>
   PUBLIC_BASE_URL=https://bindex.example.com
   TRUSTED_PROXY_HOPS=1
   BINDEX_PORT=127.0.0.1:3060
   ```

   `TRUSTED_PROXY_HOPS=1` is right because cloudflared appends the client's address to `X-Forwarded-For`. It is safe only together with `BINDEX_PORT=127.0.0.1:3060` (or with the published port removed from `compose.yaml`): `cloudflared` reaches `app:3000` on the Compose network and does not need the published port, but the `app` service publishes it on every interface by default, and anyone on your network could then reach the app directly with a forged header.
4. Start it: `docker compose --profile tunnel up -d`

Compose reads `.env` when it creates a container, so a later change to `.env` does nothing until you run `docker compose --profile tunnel up -d` again, which recreates the containers whose settings changed.

This makes Bindex reachable from the whole internet. Protection is the login, the rate limit and the scoped tokens. If that is more than you want, put Cloudflare Access (or any other access control) in front of the host name, or use a tailnet instead. Claude on the web and in the phone app can only reach a server that is on the public internet over HTTPS, but see [MCP](mcp.md#claudeai-on-the-web-and-on-a-phone) for what is and is not built.

## Backups

Start the backup service with its profile:

```sh
docker compose --profile backup up -d
```

It runs one backup at start-up and then one every night at 02:00 UTC. Each run writes two files into `./backups`:

| File | Contents |
|---|---|
| `db-<timestamp>.dump` | A `pg_dump` in custom format, the whole database |
| `media-<timestamp>.tar.gz` | An archive of the photo volume |

A run keeps the newest 14 of each kind and deletes older ones (`BACKUP_KEEP` in `.env`, default 14). A file is written under a temporary name and renamed only when complete, so a failed run never leaves something that looks like a backup. Check it with `docker compose logs backup`, which says `backup <timestamp> done` after each run. For one extra backup now:

```sh
docker compose --profile backup run --rm -e BACKUP_ONCE=1 backup
```

**A backup on the same disk is not a backup of the disk.** Copy `./backups` somewhere else on a schedule: another machine, a NAS, an encrypted cloud folder. `scripts/backup.sh` is the script the service runs, if you would rather call it from your own tooling.

The backups contain your inventory and your photos, and the database holds password hashes and hashed API tokens, so the script writes every file readable by its owner only (mode 600). The service runs as root, so on a Linux host the files belong to root; on Docker Desktop they belong to you. If `./backups` does not exist, Docker creates it, owned by root and open to everyone on some systems. Create it yourself first, with `mkdir -m 700 backups`, so that only you can list it. To read the files as yourself, to copy them to another machine or to restore from them, take them over on Linux with `sudo chown -R "$USER" backups`. They stay private whoever owns them: do not loosen their mode, and keep the copies somewhere only you can reach.

## Restoring

This replaces the current data with a backup. Do it on the machine that runs Bindex, in the folder with `compose.yaml`. Replace `<timestamp>` with the one in the file names you want.

1. **Stop the app,** so nothing writes while you restore. Leave the database running.

   ```sh
   docker compose stop app
   ```

2. **Restore the database** into a fresh, empty one:

   ```sh
   docker compose exec db dropdb -U bindex --force bindex
   docker compose exec db createdb -U bindex bindex
   docker compose exec -T db pg_restore -U bindex -d bindex --no-owner < backups/db-<timestamp>.dump
   ```

   `-T` is needed so that Compose reads the file from your shell instead of a terminal. On Linux the backup files belong to root and are private, so take them over first with `sudo chown -R "$USER" backups` (see [Backups](#backups)), or your shell cannot read the dump.

3. **Restore the photos.** The volume is named `bindex_media` (check with `docker volume ls`). Extract the archive into it with a throw-away container. It uses the `postgres:17-alpine` image that the stack already has:

   ```sh
   docker run --rm -v bindex_media:/data/media -v "$PWD/backups:/backups:ro" postgres:17-alpine \
     tar -xzf /backups/media-<timestamp>.tar.gz -C /data/media
   ```

   On a fresh volume this is all that is needed. On a volume that already holds photos it adds and overwrites, and leaves files the archive does not have. They are harmless: the housekeeping job removes files no row refers to.

4. **Start everything.** The `migrate` service runs first and brings the database up to the current version if the backup was made by an older release.

   ```sh
   docker compose up -d
   docker compose logs migrate
   ```

5. **Check.** Sign in, open an item with a photo, and open Stock check or the inventory to see your data. A backup from the same release restores completely, including accounts and API tokens.

A backup made by a newer release than the code you are running cannot be restored into it: migrations only go forward. Update the code first.

## Updating

```sh
git pull
docker compose up -d --build
```

`--build` rebuilds the image from the code you pulled, runs `migrate` (it applies any new migrations and exits) and then starts the new `app`. A plain `docker compose up -d` never rebuilds: it reuses the image you have, and builds one only when there is none. Take a backup first (`docker compose --profile backup run --rm -e BACKUP_ONCE=1 backup`), because migrations only go forward, and the way back from a bad update is a restore. Afterwards:

```sh
docker compose ps
docker compose logs migrate
```

`migrate` should have exited with code 0. If it failed, `app` does not start, and the log says why. The log says whether the update changed the database. After an update that brought new migrations, its last line is:

```
[migrate] <time> applied 1 migration(s)
```

When there was nothing new, it is:

```
[migrate] <time> nothing to apply: the database is up to date
```

The commit history says what changed. Labels you printed keep working across updates, because the QR address and the short codes do not change.

Updating the PostgreSQL major version (the image is `postgres:17-alpine`) is not a plain image bump: a data directory is tied to its major version. Dump with a backup, change the image, and restore into the new empty volume.

## Lost password

There is one owner account. Reset its password from the machine that runs Bindex; whoever can run this already controls the server:

```sh
docker compose exec app node dist/cli.cjs reset-password <username>
```

It asks for the new password twice, signs the account out everywhere and leaves API tokens alone. It also retires the "known browser" cookies, so the next sign-in from each browser counts as one from an unknown browser (see [SECURITY.md](../SECURITY.md#who-can-use-it)). [The CLI page](cli.md) has the details, including how to pipe the password in.

## Moving to another machine

1. On the old machine, make a backup (see above) and copy `backups/db-<timestamp>.dump` and `backups/media-<timestamp>.tar.gz` away. Copy `.env` too, or its values.
2. On the new machine, install Docker, clone the repository and put the `.env` there. Keep the **same `PUBLIC_BASE_URL`**. Labels carry that address, so it must keep reaching the app. If the address was a host name, point it to the new machine; if it was an IP address, give the new machine the same address or plan to reprint labels.
3. Create the containers and both volumes without starting the app, then start only the database and wait until it is ready. Creating them through Compose gives the `bindex_media` volume Compose's own labels, so `docker compose down -v` removes it later and Compose has nothing to warn about. This also builds the image, which takes a few minutes:

   ```sh
   docker compose up --no-start --build
   docker compose up -d --wait db
   ```

   Then follow [Restoring](#restoring) from step 2 to its end, with the dump and archive you copied. The `dropdb` and `createdb` lines work on a fresh database as they are, and the last step starts the stack on the image you just built.
4. Check that the printer is reachable from the new machine (Settings > Printer > Test connection). It is the new machine that connects to it now, so a firewall rule may need to move.
5. API tokens come across with the database. If the address changed, point Claude's configuration (see [MCP](mcp.md#2-connect-a-client)) at the new one.

## Logs, health and housekeeping

- `docker compose logs -f app` follows the application log. `LOG_LEVEL` (`debug`, `info`, `warn`, `error`) sets how much it says.
- The `app` container has a health check on `/api/health`. `docker compose ps` shows it.
- The app runs a clean-up pass a minute after start and then every hour: it deletes expired sessions, marks interrupted photo readings, discards add-from-photo drafts untouched for 30 days, removes photo files that nothing refers to, cancels labels that have waited in the tray for more than 7 days, and logs an error if the stock table ever disagrees with the stock history. `docker compose exec app node dist/cli.cjs housekeeping` runs it on demand. See [the CLI](cli.md#housekeeping).
- The app sends nothing to the internet by itself except: the packaging photos you ask it to read, if you set `ANTHROPIC_API_KEY` (to the Anthropic API); and the requests for the supplier's pages when you add a store link (to the store host only). The printer is contacted on your own network. See [SECURITY.md](../SECURITY.md).
