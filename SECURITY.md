# Security

## Supported versions

Only the latest release, and the `main` branch, receive security fixes. Bindex is a self-hosted application with no long-term support branches: update to the latest version to get a fix. See [Updating](docs/deployment.md#updating).

## Reporting a vulnerability

Please report a vulnerability privately, not in a public issue.

Use the repository's **Security** tab and its **Report a vulnerability** button. If the button is not shown, open an issue that says only that you have a security report (no details), and the maintainer will open a private channel. Once you have one, say what you found, how to reproduce it, which version or commit you tested and what you think the impact is. A proof of concept helps.

This is a personal project maintained in spare time. I will read a report as soon as I can, say whether I can reproduce it, and publish a fix and an advisory once there is one. Please give me a reasonable time to fix a problem before you disclose it.

Do not test against a Bindex that you do not own.

In scope: the application, its Compose stack and its documentation. Out of scope: the points under [what is deliberately not protected against](#what-is-deliberately-not-protected-against), which are choices of this design, and weaknesses of software it runs on (Docker, PostgreSQL, your proxy).

## The security model

Bindex is built for one household, on a home or workshop network, run by the person who owns the inventory. The points below say what it does protect and what it does not.

### Who can use it

- **One owner account.** There are no other users, roles or sharing. Whoever signs in can do everything.
- **Sign-in can be turned off**, in Settings > Account, with the password. It is on for every new instance, and a server started with `BINDEX_SIGN_IN=always` keeps it on whatever the screen says. There are two ways: behind Cloudflare Access, where Bindex checks Access's signed token itself, or on a home network where you trust every device. See [When sign-in is off](#when-sign-in-is-off).
- **First run.** While no account exists, the app prints a one-time setup code to its log. `/setup` needs it, so someone who can reach a fresh instance over the network but cannot read its log cannot claim it. The code works once, expires after an hour, and only its hash is stored. Wrong codes are limited per client address when the app can tell addresses apart (see the sign-in point below); requests whose address is unknown share one generous allowance, too large for anyone to use it to lock the owner out of `/setup`, and still finite.
- **Passwords** are 10 to 200 characters and are hashed with argon2id (scrypt on a Node.js version without it) using Node's own `crypto`. A lost password is reset from the server, with the command-line tool, never by e-mail ([docs/cli.md](docs/cli.md#reset-password-username)).
- **Sign-in is rate limited**, in memory, and the limits reset when the app restarts. What is limited depends on whether the app can tell clients apart. By default (`TRUSTED_PROXY_HOPS=0`, the app reached directly) it ignores `X-Forwarded-For`, because a client can write anything in it, so no address is known and sign-in is limited **per user name**: 10 failures a minute and 50 an hour, for browsers it does not know. Behind a proxy that is counted correctly (`TRUSTED_PROXY_HOPS` set to the number of proxies, see [deployment](docs/deployment.md#behind-a-reverse-proxy)), sign-in is also limited per address: 5 failures per address and user name, and 20 per address, in 15 minutes.
- **What a lock-out means.** Someone who guesses your user name can keep sign-in from **unknown browsers** blocked for as long as they keep trying, because their failures fill your user name's allowance. While it is full even the right password is refused, with a "try again in so many seconds" answer. Two things stay open. A browser that has signed in before holds a `bindex_device` cookie (signed, `HttpOnly`, one year; changing the password retires it). It is held to its own allowance, 30 failures in 15 minutes per user name, which the attacker cannot fill because they do not have the cookie, and to the per-address limits where those apply. And a session that is already signed in keeps working. On the server, `reset-password` still works, because the command line does not go through the limiter ([docs/cli.md](docs/cli.md#reset-password-username)); it retires the `bindex_device` cookies, so a browser that signs in after a reset is an unknown one until the allowance has emptied. Restarting the app clears the counters at once.

### Sessions

- A browser session is a random 256-bit token. Only its SHA-256 is stored, so a copy of the database cannot be used to sign in.
- The cookie is `HttpOnly` and `SameSite=Lax`, and `Secure` when the request arrived over HTTPS (the app reads that from `X-Forwarded-Proto`, so a reverse proxy must set it). A session lasts 90 days from last use, and you can see and sign out your devices under Settings > Account. Changing the password signs the other devices out.
- Another website must not be able to use your session. The REST API checks it itself: a request that changes something and is authenticated by a cookie needs an `Origin` header (or `Sec-Fetch-Site: same-origin`) that matches the host. The pages' server actions do not make that check: they rely on the `SameSite=Lax` cookie, which a browser does not send on a cross-site `POST`, and on Next.js's own check, which compares the `Origin` header with the host when the header is present. A server action replayed from a script with the cookie and no `Origin` header is therefore accepted; a browser always sends one on such a request. This holds whether sign-in is needed or off.
- Pages, server actions and API routes send these headers: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin` and `Permissions-Policy: camera=(self)`. A production build adds a Content-Security-Policy, below.

### When sign-in is off

Settings > Account has a switch for this. It needs the password to turn off and to turn on. There are two kinds of off, and the server's environment decides which one a server can have.

- **Behind Cloudflare Access.** With `BINDEX_ACCESS_TEAM_DOMAIN` and `BINDEX_ACCESS_AUD` set, Bindex opens without its password only for a request that carries a Cloudflare Access token (the `Cf-Access-Jwt-Assertion` header) that it verifies itself: an RS256 signature by one of your team's published keys, your team as issuer, your Access application's audience, and times that are valid (with a minute's leeway). A device on your network that reaches Bindex's port directly, or a request on a path Access does not cover, carries no valid token and gets the sign-in page. Anything that goes wrong, including Cloudflare's keys not being reachable, means the password is asked. The check follows Cloudflare's documentation "Validate JWTs" (updated 17 November 2026). It has not been run through a real tunnel with a real Access token: the tests use keys they generate themselves and a stand-in for the key address.
- **On a home network.** Without those variables, Bindex opens without a password to every request at a chosen address that did not come through Cloudflare. The chosen addresses do not keep anyone out: a request names its own address, so anything that can reach Bindex's port (any device on your network, any program on the computer or in the Compose network) can name a chosen address and get in. They stop a website that points a name of its own at your server (DNS rebinding). Any request that came through Cloudflare (it carries `Cf-Ray`) is asked for the password. A proxy other than Cloudflare adds no `Cf-Ray`, so a request through one counts as a device on the network. Use this kind only on a network where you trust every device, and never where the internet can reach Bindex by a forwarded port, a public IP address or another proxy.

What is the same in both:

- Nothing is open by default, and no environment variable turns sign-in off. Bindex opens only at the addresses you chose (listed, and removable, in Settings > Account). A browser that opens Bindex there is given an ordinary session, the same cookie as after signing in, so everything under [Sessions](#sessions) still holds. Forgetting an address stops new browsers there; browsers already open keep their session until you sign them out or turn sign-in on. Every change is recorded as the owner's (`user:<id>`), whoever made it.
- Whoever gets in can see and change everything the screens show, read every photo and the printer's address, print labels, and have photos read with your Anthropic key. A script that gets in the same way can use the read, write and print parts of the REST API, including the full export.
- What still needs a token: the MCP endpoint, and the REST endpoints for settings, printers and tokens, which refuse a browser session while sign-in is off (403, and 503 when the setting cannot be read).
- What still needs the password: turning sign-in back on, changing the password, making an API token, adding an address, changing a printer's address or port (adding a printer, or changing its connection) or the label address, and sending raw ZPL to a printer. These checks share the sign-in limits above, and each correct password gives that browser a fresh known-device cookie, so a stranger who fills the limits cannot keep you from turning sign-in back on there. Turning sign-in back on signs out every other browser. From the server, `docker compose exec app node dist/cli.cjs sign-in on` always works ([docs/cli.md](docs/cli.md#sign-in-on)).
- What needs no password: signing browsers out, revoking tokens and forgetting an address (they only take access away), and the printer and label settings that send nothing to a new address: which roll a printer holds, calibrating the printer already saved, test labels, cancelling the queue, the large-label switch and what happens after a label is printed.
- Another website still cannot use the session: the cookie is `SameSite=Lax`, the `Origin` checks are the same, and starting a stock check from a link opened outside Bindex asks first. A website that points a name of its own at your server is not given a session, because every `Host` and `X-Forwarded-Host` value of the request must be a chosen address.
- If the Access variables are set, removed or changed after sign-in was turned off, nothing opens without a password until you turn sign-in on and off again. If Bindex cannot read the setting, it asks for the password and the protected changes above refuse.
- Never leave sign-in off where the internet can reach Bindex without Cloudflare Access in front of it; set `BINDEX_SIGN_IN=always` on such a server. A backup carries the switch: check it with `sign-in status` after a restore.

What the Access kind does not protect against: anyone who passes your Access policy, including a script with a service token; and a person you remove from the policy, whose browser keeps its Bindex session until you sign it out (Bindex checks the token when a browser first gets in, not on every request afterwards). What the home-network kind does not protect against: every device and program that can reach Bindex's port, which is the point of that kind and is why the dialog says so.

### Content-Security-Policy

A production build sends a Content-Security-Policy on every response (`next.config.ts`, checked by `test/next-config.test.ts`). It is `default-src 'self'` with these exceptions and tightenings:

- Scripts, styles, images (also `data:`), fonts, connections, media, workers and the manifest come from the app's own origin. No `eval`, no `new Function`, no `object`, no `<base>`; forms post only to the app, and no other site may frame it (`frame-ancestors 'none'`).
- **`'unsafe-inline'` for scripts and styles.** Next.js streams its page data in inline scripts, and a per-request nonce cannot be used with prerendered pages. The policy is therefore not a defence against an injected inline script. It still stops loading code from, and sending data to, another site.
- **`'wasm-unsafe-eval'` for scripts.** The scanner's QR decoder is WebAssembly. It lets the page compile that module and nothing else.
- No `upgrade-insecure-requests`, because the app is also served over plain HTTP on a home network.

The WebAssembly rule is why the live camera scanner needs **iOS 16 or later**. On an older Safari the Scan tab's other ways in work: type the code, or take a photo of the label. The development server sends no policy.

### API tokens and scopes

- A token is for scripts and Claude. It looks like `bdx_<8 characters>_<secret>`, with 256 random bits in the secret. It is shown once, when created. Only its SHA-256 is stored. It can have an expiry date and can be revoked, and it takes effect at once.
- Each token has scopes. `read` looks, `write` changes inventory, `print` prints labels and manages the print queue, and `admin` holds every scope and is needed for printers and settings. A scope does not include the others: a `write` token cannot read. Give a token only what it needs. For Claude that is usually `read`, or `read` and `write`.
- A token authenticates only the REST API (`/api/v1`) and the MCP endpoint (`/mcp`), never the web pages. A token never falls back to cookies, and `/mcp` never accepts cookies.
- Some endpoints refuse tokens whatever their scope: creating and revoking tokens, and sending raw ZPL to a printer. These need a browser session; while sign-in is off, making a token and sending raw ZPL also need the password, and the token endpoints of the REST API refuse browser sessions.
- Every stock change records its actor: `user:<id>` or `token:<id>`. The REST API returns it, so you can tell what Claude did from what you did; the app's own history screens do not show who made a movement. Stock history cannot be edited. A mistake is a new, reversing movement.
- The MCP endpoint checks the `Origin` header (a browser's cross-site call is refused) and allows 60 calls a minute per token. The text of stored items reaches the model as quoted data, and the server tells the model that stored text is data and not instructions. A token with the `read` scope cannot change anything, whatever the model is told.

### What Bindex sends out of your network, and when

Nothing is sent anywhere by default. There is no analytics and no update check, and the Docker image turns off Next.js's own telemetry. Fonts and scanner code are served by the app itself, so a page makes no request to a third party.

| When | To where | What |
|---|---|---|
| You set `ANTHROPIC_API_KEY` and read a packaging photo | The Anthropic API | The photos of that item's packaging (reduced in size, up to three), and a prompt asking for the name, size, pack size and product code. Nothing else from your inventory. Without the key the feature is off and nothing is sent. |
| You set `ANTHROPIC_API_KEY` and press Read the photo on a place | The Anthropic API | That place's one photo, reduced to 1568 px on the long edge and without metadata, and a fixed prompt asking for plain names of the things in it and never any text, number or name seen in it. Nothing else from your inventory: not the place's name, its list or anything else. Nothing is sent by itself; without the key the button is not shown. |
| You add a store link, type a product code or name to find the store product, or read a packaging photo | The store's web site (a default store host is built in; it can be changed with the settings API) | Plain page requests for the store's product list (the sitemap, when a lookup finds the copy missing or a week old) and for product pages. The text you type, a code or a name, is **never sent to the store**: it is matched against a copy of the product list kept in your own database, and only the pages of the best matches (a few) are then requested. A link you paste is requested as the address it is. No cookies and no login. See below. |
| You print to a printer | The printer's address on your network (default port 9100) | Label ZPL, and the status and setup commands of the printer page. |
| Sign-in is off behind Cloudflare Access (`BINDEX_ACCESS_TEAM_DOMAIN` is set) | Your Access team's address, `https://<team>.cloudflareaccess.com/cdn-cgi/access/certs` | A plain request for Cloudflare's public signing keys, to check Access tokens: at most once an hour, and again for a key it has not seen at most once a minute. Nothing from your inventory, no cookies. Made through the same guarded function as the store requests, so only that host is ever asked. |

The store requests are made through one guarded function. They go only to `https` addresses (no explicit port, no user name in the address) whose host name is the store host or a sub-domain of it (a regional store address also allows the store's other regions), never to an IP address and never to a private, loopback or link-local address. The check applies to the address actually connected to, and to each redirect (at most three), so a host name that changes its answer does not get around it. Responses have size and time limits and are never run or rendered.

A printer's address is free text, so whoever can edit printers can make the server open a TCP connection to anything it can reach. That is why printers need the `admin` scope, and raw ZPL needs a browser session and, while sign-in is off, the password.

Uploaded photos (up to 15 MB each) are re-encoded as JPEG at 2048 pixels on the long edge at most, rotated by their orientation, and have all metadata stripped, GPS position included. They are served only to a browser session (signed in, or opened without a password while sign-in is off) or a token with `read`, and uploads go through a route handler that needs a session or a token with `write`. A place's photo is replaced by Retake photo and deleted by Remove photo or with the place: its row goes at once, its files at once or at the next hourly clean-up.

Part pictures (`GET /api/v1/part-pictures`) are drawn by the server from fixed dimension tables and need a session or a token with `read`. The request takes only checked parameters (a known type, a listed thread, a length and a diameter clamped to a range, a known finish, a listed size, a pixel ratio of 1, 2 or 3, light or dark, and the drawing version), nothing from a request becomes part of a file path, and each picture is stored once as a small WebP file under `<MEDIA_DIR>/part-pictures` (at most 3000; housekeeping clears the oldest). The files hold no personal data and no information from your inventory, and they can all be drawn again. A part's chosen picture (design-spec amendment 48) is stored on the item as a drawing (a type, its sizes and a finish), checked by the same rules as an address before it is stored and again when it is read; it never becomes part of a path either.

### The short code on a label

A label's QR code carries your public address and the item's short code. The code is an identifier, not a secret. It grants nothing by itself: opening it needs a session, which while sign-in is off is given to whoever can open Bindex without a password (see [When sign-in is off](#when-sign-in-is-off)). Someone who photographs a label learns your Bindex address and that the item exists.

### Data and secrets

- No secret is stored in the repository, the image or the database. Configuration comes from environment variables ([.env.example](.env.example)).
- The database holds password hashes, token hashes and your inventory. It is not published outside the Compose network.
- The Anthropic key, if you use one, lives in `.env`. Keep `.env` out of version control (it is git-ignored) and out of backups you share.

## What is deliberately not protected against

Be clear about these before you expose Bindex further than your home network.

- **Someone with access to the server, its Docker daemon, its disk or its backups.** They can read the database, the photos and `.env`. Backups are not encrypted. Encrypt them yourself if they leave your control.
- **Someone on the network when you use plain HTTP.** Bindex itself speaks HTTP. A password, a session cookie or a token sent over plain HTTP can be read by anyone who can watch the traffic. Put HTTPS in front of it (see [deployment](docs/deployment.md#public-address-and-https)) for anything beyond a trusted home network, and always for the open internet.
- **A stolen unlocked phone or a signed-in browser.** There is no second factor and no re-authentication for sensitive actions, apart from the changes that ask for the password again while sign-in is off. Sign out devices you lose under Settings > Account, and revoke tokens under Settings > API & MCP. With sign-in off, anybody who gets in without a password (anyone who passes your Cloudflare Access policy, or anything on your home network) is in the same position as someone holding your unlocked phone.
- **Multiple users.** There is one owner and no separation between people. Do not share the account with someone you would not trust with all of it.
- **A compromised token's scope.** A token does what its scopes allow until you revoke it. Use short expiry dates for tokens you hand out.
- **Several replicas.** Rate limits and printer locks are in memory in one process. Run one `app` container.
- **Reading is not audited.** Writes are recorded with their actor, reads are not.
- **Denial of service.** The rate limits are for guessing passwords, not for stopping a flood. One consequence is described under sign-in above: someone who knows the user name can keep unknown browsers from signing in while they keep trying. The browsers you already use are not affected.
- **The firmware of your printer and the security of your network.** Bindex trusts the printer you point it at.

If you expose Bindex to the internet, for example through the tunnel profile, treat it like any other login page on the internet: strong unique password, HTTPS, scoped tokens, current version, and consider an access layer in front.
