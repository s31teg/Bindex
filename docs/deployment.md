# Deployment

How to run Bindex for real: what the Compose stack contains, how to reach it over HTTPS, how to back it up and restore it, how to update it, and how to move it to another machine. For a first run, the [README](../README.md#quick-start) is shorter.

All addresses here are placeholders. `bindex.example.com` stands for your own host name and `192.0.2.10` for your own machine's address.

- [What runs](#what-runs)
- [First start](#first-start)
- [Deploying with Portainer](#deploying-with-portainer)
- [Public address and HTTPS](#public-address-and-https)
- [Behind a reverse proxy](#behind-a-reverse-proxy)
- [The tunnel profile](#the-tunnel-profile)
- [Sign-in off](#sign-in-off)
- [Backups](#backups)
- [Restoring](#restoring)
- [Updating](#updating)
- [Lost password](#lost-password)
- [Moving to another machine](#moving-to-another-machine)
- [Logs, health and housekeeping](#logs-health-and-housekeeping)

## What runs

`docker-compose.yml` defines these services, in one Compose project named `bindex`.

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

The backup profile also writes to `./backups`, a folder next to `docker-compose.yml` on the host.

Ports: only `app` publishes one. It is host port 3060 on every interface by default; change it with `BINDEX_PORT` in `.env`, which may also be `address:port`. Behind a reverse proxy on the same machine bind it to the loopback address, `BINDEX_PORT=127.0.0.1:3060`, so that the proxy is the only way in. There is no TLS in the stack. If you want HTTPS you put something in front, see below.

## First start

```sh
cp .env.example .env
# edit .env: set POSTGRES_PASSWORD (openssl rand -hex 24 makes a good one)
docker compose up -d
docker compose logs app
```

The first `up` builds the image, which takes a few minutes. On Portainer, see [Deploying with Portainer](#deploying-with-portainer) instead.

Compose refuses to start while `POSTGRES_PASSWORD` is empty. `openssl rand -hex 24` makes an easy password: letters and digits need no quoting. A password of your own may use any characters except a single quote and a line break, because the password is kept out of the database connection URL (Compose passes it to the app in `PGPASSWORD`). Put it in single quotes in `.env`, which Compose takes exactly as typed:

```
POSTGRES_PASSWORD='p@ss/w:rd#1 $x'
```

Without quotes, a `#` after a space starts a comment, `$` starts a variable and spaces at the ends are dropped.

**Choose the password before the first start.** PostgreSQL reads `POSTGRES_PASSWORD` only when it first creates the `db-data` volume. Changing it in `.env` later does not change the database's password, and `migrate` then fails with `the password was refused`. There are three ways out: put the original password back in `.env`; change it in the database, with `docker compose exec db psql -U bindex -c '\password bindex'` and then put the same password in `.env`; or, on a new install with no data, remove the volume with `docker compose down -v` (this deletes the database) and start again.

The `\password` command is typed in a terminal: `psql` asks for the new password twice and does not show it. Nothing is quoted, so every character of the password reaches the database as typed, and the password does not land in your shell history. The new password must still be one that `.env` can hold: no single quote and no line break.

While no account exists, the app prints a one-time setup code to its log. Open `http://<machine address>:3060/setup`, enter the code, and create the owner account. The code works once and expires after an hour. Each start of the app prints a new code, and so does `docker compose exec app node dist/cli.cjs setup-code` (see [the CLI](cli.md#setup-code)). **A new code replaces the one before it**, so only the newest works. If the log shows several boxes, use the last; if you ran `setup-code` after that, use the code it printed. Setup works only while no account exists.

Check that the stack is healthy:

```sh
docker compose ps
curl http://127.0.0.1:3060/api/health
```

`/api/health` answers 200 with `"db":"up"` when the app can reach the database. When it cannot, it answers 503 with `"status":"degraded"` and `"db":"down"`, and the container shows as unhealthy. When a setting in `.env` is invalid (for example `PUBLIC_BASE_URL` is not an address) it answers 503 with `"status":"misconfigured"` and `"db":"unknown"`: the database was not tried, and `docker compose logs app` names the setting and what is wrong with it.

## Deploying with Portainer

This is how to run Bindex as a Portainer stack that Portainer builds from this repository. Two facts below come from Portainer's own stack form and from error messages seen when deploying Bindex; the rest is what the Compose file does. What nobody has tried yet is listed at the end of this section.

**Create the stack.** Add a stack whose source is a Git repository, and fill in:

| Field | Value |
|---|---|
| Repository URL | `https://github.com/s31teg/Bindex.git` |
| Repository reference | `refs/heads/main` |
| Compose path | `docker-compose.yml`, which is the file's name and what Portainer asks for by default |

**Set the variables in the stack's form.** The repository has no `.env` (it is git-ignored and holds your secrets), so every value that is not a default goes in the form's environment variables:

| Variable | When | What |
|---|---|---|
| `POSTGRES_PASSWORD` | Always. Required: the stack does not start without it. | The database password. Use `openssl rand -hex 24`: letters and digits only. The quoting rules in [First start](#first-start) are for a `.env` file; nobody has checked how Portainer's form passes a `$`, a quote or a space on. |
| `BINDEX_PORT` | When port 3060 is taken on that host: Docker then refuses to start `app` with "port is already allocated". | A free host port, for example `3070`, or `address:port`. Behind a proxy on the same host use `127.0.0.1:3060`. See [Behind a reverse proxy](#behind-a-reverse-proxy). |
| `PUBLIC_BASE_URL` | Behind a tunnel or proxy, or whenever labels will carry a host name. | The final `https://` address, for example `https://bindex.example.com`. It is printed in every label's QR code, so settle it before printing in bulk. See [Public address and HTTPS](#public-address-and-https). |
| `TRUSTED_PROXY_HOPS` | Behind a tunnel or proxy. | How many proxies sit in front of the app; the table in [Behind a reverse proxy](#behind-a-reverse-proxy) says which number. Leave it at `0` (unset) when the app is reached directly. Never `1` while the port is published to the network. |
| `TZ` | Optional. | The time zone of the app container, for example `Europe/London`. The default is `UTC`. |
| `ANTHROPIC_API_KEY` | Optional. | Lets Bindex read a packaging photo, and a place's photo when you press Read the photo. Without it you type the fields, and a place's list, yourself. |
| `BINDEX_SIGN_IN` | Optional. For a server the internet can reach with nothing in front of it. | `always`: keeps sign-in on whatever Settings > Account says. Any other value stops Bindex working, with the reason in the log, and no value turns sign-in off. See [Sign-in off](#sign-in-off). |
| `BINDEX_ACCESS_TEAM_DOMAIN` and `BINDEX_ACCESS_AUD` | Optional. Only to turn sign-in off behind Cloudflare Access. Set both or neither. | Your team domain, such as `example-team.cloudflareaccess.com`, and the Audience (AUD) tag of the Access application in front of Bindex. See [Sign-in off](#sign-in-off). |

Leave the others out. The Compose file sets `DATABASE_URL`, `PGPASSWORD` (from `POSTGRES_PASSWORD`) and `MEDIA_DIR` itself. `BACKUP_KEEP`, `TUNNEL_TOKEN`, `DB_WAIT_SECONDS`, `LOG_LEVEL` and `BINDEX_VISION_MODEL` matter only for the profile or setting they belong to (see [`.env.example`](../.env.example)), and each has a default.

**Deploy.** The first deploy builds the image on that host, from the repository's `Dockerfile`: it installs the packages and builds the app. That takes a few minutes and needs a good amount of free memory on the host. The Bindex image is built there, never pulled from a registry. When the stack is up, `migrate` has exited with code 0 and `app` is running.

**Find the setup code.** While no account exists, the app prints a one-time setup code to its log, in a box headed "BINDEX FIRST-RUN SETUP". Read the log of the `app` container, then open `http://<address of the host>:3060/setup` (use your `BINDEX_PORT`) and enter the code. [First start](#first-start) says how long the code lasts and why only the newest works.

**Update.** Migrations only go forward, so take a backup first (see [Backups](#backups); the `backup` profile has not been tried in Portainer, see the end of this section). Then use Portainer's "Pull and redeploy" for the stack. Portainer does not rebuild an image that already exists unless the Compose file says so: its own stack form says to include `pull_policy: build` in the Compose file to enable rebuilding an image that is already present on Docker standalone environments. The `app` service in `docker-compose.yml` says it, so a redeploy builds the new code, and `migrate` then applies any new migrations before the new `app` starts. When nothing in the repository changed, the build is answered from Docker's cache.

**The printer.** The host that runs the stack must be able to reach the printer's address on TCP port 9100. Enter the printer's own network address in Bindex, not `127.0.0.1` (that is the container itself). See [printing](printing.md#set-up-the-printer).

**Profiles.** A Compose profile is turned on in the command line with `--profile`, and Portainer's form has no such flag. Compose also reads the variable `COMPOSE_PROFILES` (for example `backup`, or `backup,tunnel`), so the way to turn a profile on from Portainer should be to add that variable among the stack's environment variables. Nobody has tried this: the `backup` and `tunnel` profiles cannot be relied on from Portainer yet.

**Not tried.** Nobody has run this project's `backup` profile in Portainer. Its bind mounts are relative to the repository folder (`./backups` and `./scripts/backup.sh`), and a Portainer Git stack keeps that folder inside Portainer's own data, so expect it to need absolute paths, and a backup folder of your own outside Portainer's data. The `tunnel` profile has not been tried in Portainer either: it needs `TUNNEL_TOKEN`, `PUBLIC_BASE_URL`, `TRUSTED_PROXY_HOPS=1` and `BINDEX_PORT=127.0.0.1:3060` in the form, as in [the tunnel profile](#the-tunnel-profile). The `docker compose` commands in the other sections assume a shell in the folder that holds `docker-compose.yml`; for a Portainer stack nobody has worked out the equivalents (restoring, resetting a password, the command-line tool).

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
- Not cache Bindex's answers. Nothing needs it, and a response that sets or deletes the session cookie always has a `Cache-Control` that contains `private` or `no-store`, so a cache which honours the header never keeps it; a cache that ignores `Cache-Control` could still hand one visitor's page to another.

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

   `TRUSTED_PROXY_HOPS=1` is right because cloudflared appends the client's address to `X-Forwarded-For`. It is safe only together with `BINDEX_PORT=127.0.0.1:3060` (or with the published port removed from `docker-compose.yml`): `cloudflared` reaches `app:3000` on the Compose network and does not need the published port, but the `app` service publishes it on every interface by default, and anyone on your network could then reach the app directly with a forged header.
4. Start it: `docker compose --profile tunnel up -d`

Compose reads `.env` when it creates a container, so a later change to `.env` does nothing until you run `docker compose --profile tunnel up -d` again, which recreates the containers whose settings changed.

This makes Bindex reachable from the whole internet. Protection is the login, the rate limit and the scoped tokens (only while sign-in is on; set `BINDEX_SIGN_IN=always` when you use this profile without Access). If that is more than you want, put Cloudflare Access (or any other access control) in front of the host name, or use a tailnet instead. Claude on the web and in the phone app can only reach a server that is on the public internet over HTTPS, but see [MCP](mcp.md#claudeai-on-the-web-and-on-a-phone) for what is and is not built.

Cloudflare Access in front of the host name also blocks Claude Code, Claude Desktop and scripts: Access answers them with its HTML sign-in page, so they report "Unexpected content type: text/html" and Bindex never sees the request. Either give `/mcp` (and `/api/v1`, if scripts use it) its own Access application with a Bypass policy, so that the Bindex token is the only gate on those paths, or keep Access on them and send a service token's `CF-Access-Client-Id` and `CF-Access-Client-Secret` headers. Do not turn on Cloudflare's "Managed OAuth" for Bindex: it checks its own token and does not validate Access tokens. These steps follow Cloudflare's documentation as it stood in November 2026. The project has not run them against a Cloudflare account. The steps and the client commands are in [MCP](mcp.md#behind-a-sign-in-proxy). In the browser, a page that stays open after Access ends its session shows "Sign in again" with a Reload button.

## Sign-in off

Settings > Account has a switch that stops Bindex asking for its password. It needs the password to turn off and to turn on, and it is on for every new instance. There are two kinds of off, and which one a server can have depends on `.env`. [SECURITY.md](../SECURITY.md#when-sign-in-is-off) says exactly who gets in and what is not protected against; this section says how to set it up.

**Behind Cloudflare Access.** This is what the switch is for when Bindex is reached through the tunnel. Bindex checks the signed token that Access adds to every request it lets through (the `Cf-Access-Jwt-Assertion` header, the one Cloudflare's documentation recommends over the `CF_Authorization` cookie), so it does not rely on a header that anyone could write. Two values go in `.env`:

1. In Cloudflare Zero Trust, open the Access application that covers Bindex's address and copy its **Application Audience (AUD) tag**: 64 hexadecimal characters, shown in the application's settings.
2. Find your **team domain**: your team name followed by `.cloudflareaccess.com`, shown in Zero Trust under Settings. To check it, open `https://example-team.cloudflareaccess.com/cdn-cgi/access/certs` with your own team name in a browser: it should answer with a list of keys (`"keys"`).
3. In `.env`, set both and restart the stack with `docker compose up -d` (a change to `.env` does nothing until the containers are recreated):

   ```
   BINDEX_ACCESS_TEAM_DOMAIN=example-team.cloudflareaccess.com
   BINDEX_ACCESS_AUD=<the 64 characters of the AUD tag>
   ```

   Set both or neither: with only one, or a value of another shape, Bindex stops working and says why in the log (`docker compose logs app`). Nothing in these two variables turns sign-in off by itself.
4. Make sure Access covers every path Bindex serves except those you bypass for Claude and scripts (`/mcp`, `/api/v1`; see [MCP](mcp.md#behind-a-sign-in-proxy)). In particular `/enter`, `/login` and the pages stay behind Access. A bypassed path carries no token, so Bindex asks for its password there, which is safe but not what you want.
5. Open Settings > Account **through the tunnel** and press Turn off sign-in. The card first says "Cloudflare Access is set up for this Bindex" with your team domain. Bindex checks the Access token of that very page when you press the button; from your home network, or with the variables missing, it refuses and says why.

Bindex then fetches Cloudflare's public signing keys from `https://<team domain>/cdn-cgi/access/certs` (at most once an hour, and again when a token names a key it has not seen) and checks the token of every browser it lets in: the signature (RS256), your team as issuer, your application's AUD tag, and the token's times, with a minute's leeway. Cloudflare's documentation says the keys rotate about every six weeks and that the previous key stays valid for seven days; Bindex needs nothing from you when they do. The app container must be able to reach `https://<team domain>` over HTTPS. If it cannot, Bindex asks for its password and logs `Could not fetch Cloudflare Access's signing keys`.

**What to check afterwards.**

- `docker compose exec app node dist/cli.cjs sign-in status` says `Sign-in off since <date>, behind Cloudflare Access (<team domain>)` and lists the addresses. The same line, longer, is in `docker compose logs app` at every start while sign-in is off.
- A browser that has never opened Bindex, at the tunnel's address, lands on the page it asked for with no password. This is the test that the token check really passes. If it shows the sign-in page, Account says why: "This page did not carry a valid Cloudflare Access token" means the team domain or the AUD tag is not the one of the application that covers that address, or Access does not cover the path; the log names a failed key fetch.
- A device on your network that opens Bindex at its port directly (`http://192.0.2.10:3060`, when the port is published) shows the sign-in page, because that request carries no token. Binding the port to this machine (`BINDEX_PORT=127.0.0.1:3060`, as the tunnel profile already asks) is still recommended: it keeps even the sign-in page off your network.
- Account lists the addresses at which Bindex opens. Every `Host` and `X-Forwarded-Host` value of a request must be on the list. When you turn sign-in off, the page's own address is ticked for you, unless it is a local name such as `127.0.0.1`, which the dialog leaves unticked. If a browser still gets the sign-in page and Account says "This address ... still asks for the password", use "Open here without a password" from that address. Which names the tunnel sends to Bindex has not been observed.

**Access keeps its own sign-in.** Bindex's own session lasts 90 days from last use; Access's lasts 24 hours by default. Turning Bindex's sign-in off does not change Access: a label scanned with the iPhone's Camera opens in Safari, which has its own Access and Bindex cookies, separate from Bindex on the Home Screen, and asks for Access again when its session ends. Set the Access application's session duration (up to one month) for fewer interruptions. A page that stays open after Access ends its session still shows "Sign in again". Removing someone from your Access policy stops them at Cloudflare; their browser's Bindex session lasts until you sign it out under Settings > Account (Bindex checks the token when a browser first gets in, not on every request).

**Not tried.** The token check follows Cloudflare's documentation "Validate JWTs" (updated 17 November 2026): the header, the keys address and the claims are taken from it. It has not been run against a Cloudflare account, a real Access token or a real tunnel. The tests sign tokens with keys they generate and give the key store a stand-in for the key address, and nothing was fetched from Cloudflare.

**On a home network.** Leave both Access variables unset. This is reasonable only if you would hand everyone on the network your unlocked phone: guests on the Wi-Fi, every smart device. The addresses you tick do not keep any of them out: anything that can reach Bindex's port can name them. Requests that come through a Cloudflare tunnel keep asking for the password. The dialog says all of this in the same words.

**Never on the open internet.** A tunnel without Access, a forwarded port or a public IP address: keep sign-in on, and set `BINDEX_SIGN_IN=always`. Then the switch is locked ("Sign-in always needed"), and a start with the variable set deletes a leftover off setting and signs every browser out.

**Behind your own reverse proxy.** Make the proxy pass the original `Host` (as [the reverse-proxy section](#behind-a-reverse-proxy) already asks). Never tick a name your proxy writes on every request, such as `127.0.0.1`, `localhost` or `app`: every request through the proxy, including one from a website that points its own name at your server, would then carry an open name. The dialog leaves those names unticked and warns.

**If the Access settings change.** After you set, remove or change `BINDEX_ACCESS_TEAM_DOMAIN` or `BINDEX_ACCESS_AUD` while sign-in is off, nothing opens without a password until you turn sign-in on and off again (Account says "Sign-in off, but closed"). Turning sign-in off again signs the other browsers out, as turning it on does. Changing an environment variable can close the door, never open it.

**Locked out.** With sign-in off you can still use Bindex, but you cannot turn sign-in back on without the password. From the server, `docker compose exec app node dist/cli.cjs sign-in on` turns it on and signs every browser out; it needs no password because whoever can run it already controls the server ([the CLI](cli.md#sign-in-on)).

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

The backups contain your inventory and your photos, and the database holds password hashes and hashed API tokens, so the script writes every file readable by its owner only (mode 600), and at the start of each run it sets mode 600 on the dumps and archives already in the folder, so files written before that rule are covered too. The service runs as root, so on a Linux host the files belong to root; on Docker Desktop they belong to you. If `./backups` does not exist, Docker creates it, owned by root and open to everyone on some systems. Create it yourself first, with `mkdir -m 700 backups`, so that only you can list it. To read the files as yourself, to copy them to another machine or to restore from them, take them over on Linux with `sudo chown -R "$USER" backups`. They stay private whoever owns them: do not loosen their mode, and keep the copies somewhere only you can reach.

## Restoring

This replaces the current data with a backup. Do it on the machine that runs Bindex, in the folder with `docker-compose.yml`. Replace `<timestamp>` with the one in the file names you want.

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

4. **Start everything.** `up` builds the image from the code in this folder (answered from the cache when nothing changed), then the `migrate` service runs and brings the database up to the current version if the backup was made by an older release.

   ```sh
   docker compose up -d
   docker compose logs migrate
   ```

5. **Check.** Sign in, open an item with a photo, and open Stock check or the inventory to see your data. A backup from the same release restores completely, including accounts and API tokens. Run `docker compose exec app node dist/cli.cjs sign-in status` too: a backup carries the sign-in switch, so if it says sign-in is off and others can reach the restored server, run `sign-in on` first.

A backup made by a newer release than the code you are running cannot be restored into it: migrations only go forward. Update the code first.

## Updating

```sh
git pull
docker compose up -d
```

The `app` service says `pull_policy: build`, so `up` always builds the image from the code you pulled, with no `--build` needed. When nothing changed, the build is answered from Docker's cache and is quick. Then `migrate` runs (it applies any new migrations and exits) and the new `app` starts. The image `bindex:latest` is built on your machine and never pulled from a registry. Take a backup first (`docker compose --profile backup run --rm -e BACKUP_ONCE=1 backup`), because migrations only go forward, and the way back from a bad update is a restore. Afterwards:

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

A page that was open during the update (a browser tab, or Bindex added to an iPhone's Home Screen) is from the old build, and its buttons no longer work, because the new server does not know its actions. Bindex tells you: the page says "Bindex was updated" with a Reload button, the first time a button is pressed or the page comes back to the front. A page brought to the front asks the server at once, unless it asked less than 15 seconds ago, or less than 3 seconds ago when that answer was unclear (for example while the new version was still starting). It never reloads by itself, so anything typed and not yet saved is usually still there until you press Reload; on a few screens the error page replaces the page first. A page that is never brought to the front and never pressed stays as it was, which does no harm. Pages you open or reload after the update are new.

The commit history says what changed. Labels you printed keep working across updates, because the QR address and the short codes do not change.

Updating the PostgreSQL major version (the image is `postgres:17-alpine`) is not a plain image bump: a data directory is tied to its major version. Dump with a backup, change the image, and restore into the new empty volume.

## Lost password

There is one owner account. Reset its password from the machine that runs Bindex; whoever can run this already controls the server:

```sh
docker compose exec app node dist/cli.cjs reset-password <username>
```

It asks for the new password twice, signs the account out everywhere and leaves API tokens alone. It also retires the "known browser" cookies, so the next sign-in from each browser counts as one from an unknown browser (see [SECURITY.md](../SECURITY.md#who-can-use-it)). [The CLI page](cli.md) has the details, including how to pipe the password in. With sign-in off you can still use Bindex, but not turn sign-in back on without the password; run `docker compose exec app node dist/cli.cjs sign-in on`.

## Moving to another machine

1. On the old machine, make a backup (see above) and copy `backups/db-<timestamp>.dump` and `backups/media-<timestamp>.tar.gz` away. Copy `.env` too, or its values.
2. On the new machine, install Docker, clone the repository and put the `.env` there. Keep the **same `PUBLIC_BASE_URL`**. Labels carry that address, so it must keep reaching the app. If the address was a host name, point it to the new machine; if it was an IP address, give the new machine the same address or plan to reprint labels.
3. Create the containers and both volumes without starting the app, then start only the database and wait until it is ready. Creating them through Compose gives the `bindex_media` volume Compose's own labels, so `docker compose down -v` removes it later and Compose has nothing to warn about. This also builds the image, which takes a few minutes:

   ```sh
   docker compose up --no-start --build
   docker compose up -d --wait db
   ```

   Then follow [Restoring](#restoring) from step 2 to its end, with the dump and archive you copied. The `dropdb` and `createdb` lines work on a fresh database as they are, and the last step starts the stack on the image you just built.
4. Run `docker compose exec app node dist/cli.cjs sign-in status`. A backup carries the sign-in switch, and the address list that goes with it; if it says sign-in is off and others can reach the new server, run `sign-in on` first. If the Access variables changed, a setting that was off behind Access reads as closed.
5. Check that the printer is reachable from the new machine (Settings > Printer > Test connection). It is the new machine that connects to it now, so a firewall rule may need to move.
6. API tokens come across with the database. If the address changed, point Claude's configuration (see [MCP](mcp.md#2-connect-a-client)) at the new one.

## Logs, health and housekeeping

- `docker compose logs -f app` follows the application log. `LOG_LEVEL` (`debug`, `info`, `warn`, `error`) sets how much it says.
- The `app` container has a health check on `/api/health`. `docker compose ps` shows it.
- The app runs a clean-up pass a minute after start and then every hour: it deletes expired sessions, marks interrupted photo readings, discards add-from-photo drafts untouched for 30 days, removes photo files that nothing refers to, cancels labels that have waited in the tray for more than 7 days, and logs an error if the stock table ever disagrees with the stock history. `docker compose exec app node dist/cli.cjs housekeeping` runs it on demand. See [the CLI](cli.md#housekeeping).
- The app sends nothing to the internet by itself except: the packaging photos you ask it to read, and a place's photo when you press Read the photo, if you set `ANTHROPIC_API_KEY` (to the Anthropic API); and the requests for the supplier's pages when you add a store link (to the store host only). The printer is contacted on your own network. See [SECURITY.md](../SECURITY.md).
