# REST API v1

Everything Bindex can do is available over a small JSON API under `/api/v1`. The web app, scripts and Claude (through the MCP endpoint, which calls the same services) all use the same rules, so a quantity that cannot go below zero in the app cannot go below zero here either.

All examples use the placeholder host `bindex.example.com` and fake tokens that start with `bdx_`. Replace both with your own. Responses are trimmed to the interesting fields; an ellipsis (`...`) marks fields left out.

- [Authentication](#authentication)
- [Conventions](#conventions)
- [Items](#items)
- [Stock](#stock)
- [Availability](#availability)
- [Locations](#locations)
- [Loose contents](#loose-contents)
- [Stock checks](#stock-checks)
- [Intake from a packaging photo](#intake-from-a-packaging-photo)
- [Photos](#photos)
- [Part pictures](#part-pictures)
- [Labels and printing](#labels-and-printing)
- [Printers](#printers)
- [Settings, tokens and export](#settings-tokens-and-export)
- [Health check](#health-check)

## Authentication

Every endpoint needs credentials. There is no anonymous access to inventory data. Two kinds are accepted.

### API tokens

A token is for scripts and for Claude. It is a long random string that starts with `bdx_`, for example `bdx_1a2b3c4d_EXAMPLEEXAMPLEEXAMPLEEXAMPLEEXAMPLEEXAM`. Only a hash of it is stored, so it is shown once, when you create it, and cannot be recovered. Lose it and you create another.

Create one in the app under Settings > API & MCP, or with the API itself from a signed-in browser session (tokens cannot create tokens; while sign-in is off, the API refuses a browser session here, see [Browser sessions](#browser-sessions), so make it in the app, with your password):

```sh
curl -X POST https://bindex.example.com/api/v1/tokens \
  -H "Cookie: <your session cookie>" \
  -H "Origin: https://bindex.example.com" \
  -H "Content-Type: application/json" \
  -d '{"name": "Claude", "scopes": ["read", "write"], "expiresAt": "2027-01-01T00:00:00Z"}'
```

```json
{
  "id": "3f2c9a64-5b1e-4d7a-9c0e-6a1b2d3c4e5f",
  "name": "Claude",
  "prefix": "1a2b3c4d",
  "scopes": ["read", "write"],
  "lastUsedAt": null,
  "expiresAt": "2027-01-01T00:00:00.000Z",
  "revokedAt": null,
  "createdAt": "2026-11-27T11:51:46.827Z",
  "token": "bdx_1a2b3c4d_EXAMPLEEXAMPLEEXAMPLEEXAMPLEEXAMPLEEXAM"
}
```

Send it on every request:

```sh
curl "https://bindex.example.com/api/v1/items?q=m3" \
  -H "Authorization: Bearer bdx_..."
```

The URL is quoted because a shell such as zsh (the macOS default) refuses an unquoted `?`. Quote every URL that has a query string.

A token that is missing, malformed, unknown, revoked or expired is a `401`. A valid token that lacks the scope the endpoint needs is a `403` and says which one: `"details": {"requiredScope": "write"}`. A token never falls back to cookies.

### Scopes

| Scope | Allows |
|---|---|
| `read` | Everything that only looks: search, items, places, stock, stock checks (reading), label previews, availability checks, the export, photos. |
| `write` | Everything that changes inventory: items, stock movements, places, stock checks, intake drafts, photo uploads. |
| `print` | Printing labels and managing the print queue. |
| `admin` | Everything, including printers and settings. An `admin` token holds every other scope. |

Scopes are separate on purpose: `write` does not include `read`, so a token meant to only add stock cannot also read your inventory. Give a token the scopes it needs. Claude's usual set is `read` and `write`.

Printers are `admin` only because a printer's address decides where the server opens a network connection.

### Browser sessions

A signed-in browser session (the cookie the web app uses) holds every scope. Requests that change something (anything but `GET`, `HEAD` and `OPTIONS`) must also be same-origin: the `Origin` header must match the host, or be absent with `Sec-Fetch-Site: same-origin`. Otherwise the answer is `403`. This is what stops another website from using your session.

**While sign-in is off** (Settings > Account, see [SECURITY.md](../SECURITY.md#when-sign-in-is-off)), every browser that opens Bindex at a chosen address holds a session, so a browser session is refused the endpoints that need the `admin` scope or a session alone (settings, printers, tokens and raw ZPL): the answer is `403` with `"details": {"signInOff": true}` and the message "Sign-in is off, so a browser session cannot use this endpoint. Use an API token.". It is the same `403` when the setting was turned off and the Cloudflare Access settings have changed since (sessions from the off period may still be alive), and `503` (`unavailable`, "Could not check the sign-in setting. Try again.") when the setting cannot be read. A browser session still holds `read`, `write` and `print`, the export included. API tokens are not affected in any state.

### Session-only endpoints

A few endpoints refuse API tokens altogether, whatever their scope, with `403` and `"details": {"sessionOnly": true}`:

| Endpoint | Why |
|---|---|
| `GET /tokens`, `POST /tokens`, `DELETE /tokens/{id}` | A token must not be able to mint or revoke tokens. |
| `POST /printers/{id}/raw` | Writes arbitrary bytes to the printer's address. |

Any valid token gets this answer, a `read` token as much as an `admin` one: a token of another scope would not help. A token that is wrong, expired or revoked is still a `401`.

## Conventions

### Requests

- JSON in, JSON out. Send `Content-Type: application/json` with a body. An empty body counts as `{}`, so endpoints whose fields are all optional work with none.
- **Unknown fields are rejected**, in the body, nested objects and the query string. A misspelt field is a `400`, never a quiet no-op.
- Bodies over 1 MiB are refused with `413`. Photos have their own endpoint.
- An **id** is a UUID. A **code** is the six-character short code printed on a label (Crockford base32, no `I`, `L`, `O` or `U`). Wherever an endpoint says "id or code" it takes either: `/items/Y2SFJW` and `/items/2751225d-...` are the same item. Codes are forgiving: any case, look-alike letters, and a dash in the middle are accepted.
- Quantities are whole numbers. A removal is a negative `delta`.
- Money is in minor units (`priceMinor: 499` with `currency: "EUR"` is 4.99 EUR).
- Dates are ISO 8601 in UTC (`2026-11-27T11:51:46.827Z`). Send dates the same way.
- Answers are never cached (`Cache-Control: no-store`).

### Errors

Every failure has the same body and the status says what kind:

```json
{
  "error": {
    "code": "insufficient_stock",
    "message": "Only 10 in Office / Shelf A / Box 01 / A1",
    "details": {
      "itemId": "2751225d-b72c-414d-a33c-595f8ae86a1a",
      "locationId": "d14112d4-ae00-4505-a847-e91515e7a79e",
      "available": 10,
      "requested": 50
    }
  }
}
```

`details` is present only when there is something useful in it. The `code` is stable; the `message` is for people and may change.

| Status | `code` | Meaning |
|---|---|---|
| 400 | `validation_error` | The request is wrong. For a body or query, `details.issues` lists each problem as `{"path": "placement.locationId", "message": "..."}`. |
| 401 | `unauthorised` | No credentials, or a bad, revoked or expired token. The answer carries `WWW-Authenticate: Bearer`. |
| 403 | `forbidden` | Authenticated but not allowed: a missing scope, a session-only endpoint, a cross-origin session write, or, while sign-in is off, a browser session on an admin or session-only endpoint (`details.signInOff`). |
| 404 | `not_found` | Nothing has that id or code. A malformed id in the path is also a 404. |
| 409 | `conflict` | The request is fine but clashes with the current state: an item with history cannot be deleted, a place that holds stock cannot be archived, a movement was already undone, a stock check is already open. |
| 409 | `insufficient_stock` | A removal would take a place below zero. `details` has `available` and `requested`. |
| 413 | `validation_error` | The body is over 1 MiB (or a photo over 15 MB). |
| 415 | `validation_error` | The body is not sent as JSON. |
| 429 | `rate_limited` | Too many attempts. The `Retry-After` header and `details.retryAfterSeconds` say how many seconds to wait. |
| 500 | `internal_error` | Something unexpected. The message is generic on purpose; the detail is in the server log. |
| 503 | `unavailable` | Something outside Bindex is not usable right now: the printer, the supplier's site, the vision model, or, for a browser session on an admin or session-only endpoint, the sign-in setting that could not be read. |

A `409` with `"details": {"retryable": true}` means two changes collided and nothing was written. Send it again.

### Lists and pagination

A list endpoint answers:

```json
{ "items": [ ... ], "nextCursor": "eyJ0aWVyIjow..." }
```

`nextCursor` is `null` on the last page. Pass it back unchanged as `?cursor=` to get the next page, with the same other parameters. `?limit=` sets the page size; each endpoint has its own default and maximum, below. Cursors are opaque: do not build or edit them, and do not keep one across an upgrade of Bindex (an old one is refused with `400`; start again without it).

Endpoints that return everything at once (the place tree, the printer list) use the same shape with `"nextCursor": null`.

### Idempotency

Networks drop answers. To make a write safe to repeat, send an `Idempotency-Key` header (1 to 128 characters of letters, digits and `. _ ~ : -`). Sending the same key again with the same request writes nothing and returns the original result with status `200` and `"replayed": true`. Using a key for a different request is a `409`.

The key is honoured by the endpoints that write to the stock ledger: `POST /stock/adjust`, `/stock/set`, `/stock/move` and `/stock/movements/{id}/undo`. Other endpoints ignore the header. Choose a fresh key per intended action (a job number, a UUID), not per retry.

```sh
curl -X POST https://bindex.example.com/api/v1/stock/adjust \
  -H "Authorization: Bearer bdx_..." \
  -H "Idempotency-Key: job-7-screws" \
  -H "Content-Type: application/json" \
  -d '{"itemId": "Y2SFJW", "delta": -30, "reason": "consume"}'
```

### Who did it

Every stock movement records its actor: `user:<id>` for the browser session or `token:<id>` for a token. The API returns it: `actor` in an item's `recentMovements` and in `GET /items/{idOrCode}/movements`. The app's own history screens do not show who made a movement. Movements are never edited. A mistake is corrected by a new movement, and `undo` writes the reversing movements for you.

### Specs

A spec (the size of a part, such as a thread, a diameter and a length) is stored in display form whoever writes it: the app, this API or Claude. A true multiplication sign, no spaces around it. `M3 x 8` is stored, and returned, as `M3×8`; `M3 * 5 * 4` becomes `M3×5×4`. A letter `x` counts as a sign only between digits, so `Torx` and `Hex` are left alone. Searches and availability checks are tolerant the other way: `m3x8`, `M3 x 8` and `M3×8` all find the same items. An intake draft keeps the text as typed until it is committed into an item.

## Items

An item is a consumable **part** (screws, inserts) or an individual **tool**. Where it lives and how many are there is its **stock**: one row per place. A place with quantity 0 means "lives here, empty".

### `GET /items` (read)

Search and list items. Without `q` they are in name order, and items that share a name come in the order of their sizes, smallest first (`3×6`, `3×8`, `3×10`; `M2`, `M2.5`, `M3`, `M10`; an item with no size last). With `q` they are ranked: exact short code; exact supplier product code or remembered barcode (see [Barcodes](#barcodes)); exact spec (`M3x5x4` and `M3 x 5 x 4` both match an item stored as `M3×5×4`), full-text match (the last word matches as a prefix), then similar names (tolerates typos).

| Query | Meaning |
|---|---|
| `q` | Search text. |
| `kind` | `part` or `tool`. |
| `locationId` | Only items with stock in this place or anywhere beneath it. A place id or its short code; `404` when no place matches. |
| `state` | `ok`, `low` (above zero and at or below the minimum in force) or `out` (zero in total). |
| `includeArchived` | `true` to include archived items. |
| `limit` | 1 to 100, default 30. |
| `cursor` | From the previous page. |

```sh
curl "https://bindex.example.com/api/v1/items?q=m3%20screw&state=low" \
  -H "Authorization: Bearer bdx_..."
```

```json
{
  "items": [
    {
      "id": "2751225d-b72c-414d-a33c-595f8ae86a1a",
      "code": "Y2SFJW",
      "kind": "part",
      "name": "Hex screw",
      "spec": "M3×8",
      "tags": ["steel"],
      "unit": "pcs",
      "minQty": 20,
      "minQtyInForce": 20,
      "pictureChoice": null,
      "quantity": 7,
      "state": "low",
      "locationId": "d14112d4-ae00-4505-a847-e91515e7a79e",
      "locationPath": "Office / Shelf A / Box 01 / A1",
      "productCode": null,
      "match": "text",
      "archived": false,
      "...": "..."
    }
  ],
  "nextCursor": null
}
```

`locationId` and `locationPath` are the place holding the most of it. `match` says which ranking rule found it (`code`, `product_code`, `barcode`, `spec`, `text`, `similar`), or `null` without a query. `barcode` ranks with `product_code`.

`pictureChoice` is the owner's chosen picture: `null` when Bindex decides from the name, spec, material and kind (every item until one is chosen), `{"source":"none"}` for a part that shows no picture, or `{"source":"drawing","drawing":{"type":"insert","thread":"M2","length":3,"outerDiameter":4,"material":"brass"}}`. The drawing has the fields and limits of [Part pictures](#part-pictures). An answer never says what Bindex itself would draw.

### `POST /items` (write)

Creates an item, gives it a short code and, if `placement` is given, puts it in a place, all in one transaction.

| Field | |
|---|---|
| `kind` | Required. `part` or `tool`. |
| `name` | Required, up to 200 characters. |
| `spec`, `material`, `category`, `brand`, `serialNo`, `notes` | Optional text. `spec` is a size such as `M3×8`. It is stored in display form whoever writes it (see [Specs](#specs)) and matched in a normalised form. |
| `tags` | Optional list of strings. |
| `unit` | Default `pcs`. |
| `minQty` | The item's own minimum. At or below it the item is `low`. `null`: a part follows the default minimum when the owner has set one in Settings > Reorder settings; a tool is then never low. `0`: never low. |
| `labelQty` | Pieces in the bag, printed on the label. Parts only. |
| `pictureChoice` | Optional. `null` (Bindex decides), `{"source":"none"}` or `{"source":"drawing","drawing":{…}}` with `type`, `thread`, `length`, `outerDiameter` and `material`, `null` where the type has none, each exactly as an address of [Part pictures](#part-pictures) would draw it (a length on its 0.5 mm grid and inside its limits, a finish the type is drawn in). Anything else is `400` naming the field (`pictureChoice.drawing.length`) and the nearest value Bindex draws. Parts only: a tool with a chosen picture is `400`. |
| `placement` | `{"locationId": id or code, "quantity": n}`. A quantity above 0 writes an `initial` movement. |
| `supplier` | A supplier link, same fields as [`POST /items/{idOrCode}/supplier-links`](#post-itemsidorcodesupplier-links-write). |

```sh
curl -X POST https://bindex.example.com/api/v1/items \
  -H "Authorization: Bearer bdx_..." -H "Content-Type: application/json" \
  -d '{
    "kind": "part", "name": "Hex screw", "spec": "M3×8", "minQty": 20,
    "placement": {"locationId": "AFKAPV", "quantity": 40},
    "supplier": {"url": "https://store.example.com/products/m3-screw", "supplier": "Example Store", "packQty": 100, "priceMinor": 499, "currency": "EUR"}
  }'
```

`201`:

```json
{
  "id": "2751225d-b72c-414d-a33c-595f8ae86a1a",
  "code": "Y2SFJW",
  "kind": "part",
  "name": "Hex screw",
  "spec": "M3×8",
  "unit": "pcs",
  "minQty": 20,
  "minQtyInForce": 20,
  "pictureChoice": null,
  "quantity": 40,
  "state": "ok",
  "stock": [
    { "locationId": "d14112d4-ae00-4505-a847-e91515e7a79e", "path": "Office / Shelf A / Box 01 / A1", "code": "AFKAPV", "quantity": 40 }
  ],
  "supplierLinks": [
    { "id": "3c20fdd2-89a3-4ed2-ade8-60c79af06e76", "supplier": "Example Store", "url": "https://store.example.com/products/m3-screw", "packQty": 100, "priceMinor": 499, "currency": "EUR", "isPrimary": true, "...": "..." }
  ],
  "photos": [],
  "recentMovements": [ { "id": 1, "delta": 40, "reason": "initial", "actor": "token:00000000-0000-4000-8000-000000000001", "...": "..." } ],
  "...": "..."
}
```

### `GET /items/{idOrCode}` (read)

The full item: everything above plus `stock` (one row per place, most first), `supplierLinks` (primary first), `photos` (ids, primary first), `recentMovements` (the last 10, newest first) and `barcodes` (the barcodes remembered for it, oldest first, each `{ id, text, key, gtin, source, createdAt }`; see [Barcodes](#barcodes)). `404` for an unknown id or code.

```sh
curl https://bindex.example.com/api/v1/items/Y2SFJW -H "Authorization: Bearer bdx_..."
```

Answers as in the create example.

### `PATCH /items/{idOrCode}` (write)

Changes the given fields; those left out stay. `null` clears an optional field. `pictureChoice: null` lets Bindex decide again. Making a part a tool (`kind: "tool"`) clears its chosen picture, and making a tool a part again starts it with none unless the same request gives one. Takes the same fields as create except `placement` and `supplier`. Use the stock endpoints to change quantities.

```sh
curl -X PATCH https://bindex.example.com/api/v1/items/Y2SFJW \
  -H "Authorization: Bearer bdx_..." -H "Content-Type: application/json" \
  -d '{"minQty": 30, "tags": ["steel", "m3"]}'
```

Answers with the full item.

### `POST /items/{idOrCode}/archive` and `/unarchive` (write)

Archiving hides an item from searches and lists (add `includeArchived=true` to see it). Stock and history are untouched. Both answer with the full item; `archivedAt` is set or `null`.

```sh
curl -X POST https://bindex.example.com/api/v1/items/Y2SFJW/archive -H "Authorization: Bearer bdx_..."
```

```json
{ "id": "2751225d-b72c-414d-a33c-595f8ae86a1a", "name": "Hex screw", "archivedAt": "2026-11-27T12:03:10.114Z", "...": "..." }
```

### `DELETE /items/{idOrCode}` (write)

Deletes an item that has never had any stock movement. Anything with history answers `409`: archive it instead.

```sh
curl -X DELETE https://bindex.example.com/api/v1/items/Y2SFJW -H "Authorization: Bearer bdx_..."
```

```json
{ "deleted": true }
```

### `GET /items/{idOrCode}/movements` (read)

The item's ledger, newest first. `limit` 1 to 100 (default 30) and `cursor`.

```sh
curl "https://bindex.example.com/api/v1/items/Y2SFJW/movements?limit=2" -H "Authorization: Bearer bdx_..."
```

```json
{
  "items": [
    {
      "id": 7, "itemId": "2751225d-...", "locationId": "d14112d4-...",
      "delta": -3, "reason": "adjust", "note": null,
      "actor": "token:00000000-0000-4000-8000-000000000001",
      "createdAt": "2026-11-27T11:51:46.784Z",
      "itemName": "Hex screw", "locationPath": "Office / Shelf A / Box 01 / A1",
      "undone": false, "isUndo": false, "...": "..."
    }
  ],
  "nextCursor": "6"
}
```

`reason` is one of `initial`, `receive`, `consume`, `adjust`, `count`, `move`. `undone` is true once an undo was written for it; `isUndo` marks the reversing movement itself.

### `POST /items/{idOrCode}/supplier-links` (write)

Adds a place to reorder from. The item's first link becomes its primary link. The URL is cleaned (tracking parameters removed); a product code and pack size are read from `productName` when not given.

| Field | |
|---|---|
| `url` | Required, an http(s) address. |
| `supplier` | Shop name. |

Every answer that carries `minQty` also carries `minQtyInForce`, the minimum the `state` is judged on: `minQty` when it is set, otherwise for a part the default minimum when one is set, otherwise `null`. It is the default exactly when `minQty` is `null` and `minQtyInForce` is not. It is read only; write `minQty`. The default minimum itself is set in the app (Settings > Reorder settings); the API neither reads nor writes it.
| `productName`, `productCode`, `variantId` | Optional. |
| `packQty` | Pieces per pack, 1 or more. |
| `priceMinor`, `currency` | Price in minor units and a three-letter code. |
| `imageUrl` | Product image address. |
| `isPrimary` | `true` makes this the primary link and demotes the old one. |

```sh
curl -X POST https://bindex.example.com/api/v1/items/Y2SFJW/supplier-links \
  -H "Authorization: Bearer bdx_..." -H "Content-Type: application/json" \
  -d '{"supplier": "Example Store", "url": "https://store.example.com/products/m3-screw", "packQty": 100}'
```

`201`:

```json
{
  "id": "3c20fdd2-89a3-4ed2-ade8-60c79af06e76",
  "itemId": "2751225d-b72c-414d-a33c-595f8ae86a1a",
  "supplier": "Example Store",
  "url": "https://store.example.com/products/m3-screw",
  "packQty": 100, "priceMinor": null, "currency": null, "isPrimary": true,
  "...": "..."
}
```

### `PATCH /supplier-links/{id}` and `DELETE /supplier-links/{id}` (write)

`PATCH` takes the same fields, all optional; `null` clears an optional one. `"isPrimary": false` on the primary link is refused: make another link primary instead. `DELETE` removes the link; if it was the primary, the oldest remaining link takes over.

```sh
curl -X PATCH https://bindex.example.com/api/v1/supplier-links/3c20fdd2-89a3-4ed2-ade8-60c79af06e76 \
  -H "Authorization: Bearer bdx_..." -H "Content-Type: application/json" \
  -d '{"priceMinor": 450, "currency": "eur"}'
```

```json
{ "id": "3c20fdd2-...", "priceMinor": 450, "currency": "EUR", "...": "..." }
```

`DELETE` answers `{ "deleted": true }`.

### Barcodes

An item can carry barcodes: the codes printed on its packets (EAN-13, UPC-A, EAN-8, a GS1 code that carries one of those numbers, or another printed code with at least one digit). Bindex never looks a barcode up anywhere else: it only remembers which of your items a barcode belongs to, so that a scan finds the item. Bindex never copies a barcode into a supplier link's `productCode`, or a `productCode` into an item's barcodes; one text may still be one item's `productCode` and another item's barcode, and then both items carry it.

Two readings are the same barcode when their `key`s are equal. A number of 8, 12, 13 or 14 digits with a correct check digit is a retail number, and its key is the number padded with zeros to 14 digits: `012345678905`, `0012345678905` and `00012345678905` are one barcode. The number after `(01)` in a GS1 code, or after `/01/` in a GS1 Digital Link address, is the same retail number, whatever batch or date follows it. Any other code's key is its text in capitals with its spaces removed: `bx-4417-m3` and `BX-4417-M3` are one barcode, `BX4417M3` is another. Refused: a Bindex label link, a text that reads as a six-character Bindex code, a web address that carries no retail number, words (letters with spaces between them, or no digit at all), and a key under 4 or over 64 characters. One item keeps at most 20 barcodes. One barcode may be on several items; a scan of it then names none of them.

A remembered barcode is an identity, like a supplier product code that one item carries: `GET /items?q=` returns it with `match: "barcode"`, and the scanner's Take out opens its sheet for it.

`GET /items/{idOrCode}/barcodes` (read) answers `{ "barcodes": [...] }`, oldest first. Each is `{ "id", "text", "key", "gtin", "source", "createdAt", "alsoOn" }`: `text` as it was read or typed; `gtin` true for a retail number; `source` is `scan` (chosen in Put away, or carried from Put away into a new item), `photo` (read from the item's photo when it was added), `typed` (typed on its page) or `api`; `alsoOn` lists the other items, not archived, that carry the same barcode, each `{ "id", "code", "name", "spec" }`.

`POST /items/{idOrCode}/barcodes` (write) with `{ "text": "5012345678900" }` remembers it with source `api`: `201` with `{ "barcode": {...}, "added": true }`, or `200` with `"added": false` when the item already has it. `400` when the text cannot be a barcode (the message says why, and `error.details.reason` names the rule), `404` for an unknown item, `409` when the item is archived or already has 20 barcodes. Another item carrying the same barcode is not an error. `POST /items` and `PATCH /items/{idOrCode}` take no `barcodes` field; make the item, then add its barcodes with this call.

```sh
curl -X POST https://bindex.example.com/api/v1/items/Y2SFJW/barcodes \
  -H "Authorization: Bearer bdx_..." -H "Content-Type: application/json" \
  -d '{"text": "5012345678900"}'
```

```json
{
  "barcode": {
    "id": "6f1c4a0e-3f55-4c7e-9a52-1d1f6a2b7c10",
    "text": "5012345678900", "key": "05012345678900", "gtin": true,
    "source": "api", "createdAt": "2026-11-30T09:15:00.000Z", "alsoOn": []
  },
  "added": true
}
```

`DELETE /items/{idOrCode}/barcodes/{barcodeId}` (write) forgets one: `200` with `{ "barcode": {...} }`, the one removed, so a client can put it back; `404` when the item does not carry it. An archived item's barcodes can still be removed. `GET /export` (JSON) carries each item's `barcodes`. Every number in these examples is made up.

## Stock

Quantities change only by writing ledger movements. In these endpoints an item or place may be given as an id or a code.

### `POST /stock/adjust` (write)

Receive, consume or correct by a signed amount. Honours `Idempotency-Key`.

| Field | |
|---|---|
| `itemId` | Required. |
| `locationId` | Where. May be left out only when the item is in exactly one place; otherwise the `400` lists the places to choose from in `details.locations`. |
| `delta` | Required, a non-zero whole number. Negative removes. |
| `reason` | Required: `receive`, `consume` or `adjust`. |
| `note` | Optional, up to 500 characters. |

```sh
curl -X POST https://bindex.example.com/api/v1/stock/adjust \
  -H "Authorization: Bearer bdx_..." -H "Content-Type: application/json" \
  -d '{"itemId": "Y2SFJW", "locationId": "AFKAPV", "delta": -30, "reason": "consume", "note": "job 7"}'
```

`201` (or `200` for a replay):

```json
{
  "movement": { "id": 2, "itemId": "2751225d-...", "locationId": "d14112d4-...", "delta": -30, "reason": "consume", "note": "job 7", "actor": "token:87934d83-...", "createdAt": "2026-11-27T11:51:46.755Z", "...": "..." },
  "quantity": 10,
  "replayed": false
}
```

`quantity` is what is left at that place. Taking more than is there is `409 insufficient_stock`.

### `POST /stock/set` (write)

Sets the quantity at one place to what you counted, by writing one movement for the difference. Honours `Idempotency-Key`.

| Field | |
|---|---|
| `itemId`, `locationId` | Required. |
| `quantity` | Required, 0 or more. |
| `reason` | `adjust` (default) or `count`. |
| `note` | Optional. |

```sh
curl -X POST https://bindex.example.com/api/v1/stock/set \
  -H "Authorization: Bearer bdx_..." -H "Content-Type: application/json" \
  -d '{"itemId": "Y2SFJW", "locationId": "AFKAPV", "quantity": 7}'
```

```json
{ "movement": { "id": 7, "delta": -3, "reason": "adjust", "...": "..." }, "quantity": 7, "difference": -3, "replayed": false }
```

A count that already matches writes nothing: status `200` and `"movement": null`.

### `POST /stock/move` (write)

Moves some of an item from one place to another as two linked movements. Honours `Idempotency-Key`.

| Field | |
|---|---|
| `itemId`, `fromLocationId`, `toLocationId` | Required, and the two places must differ. |
| `quantity` | Required, 1 or more. |
| `removeEmptySource` | When everything moves, delete the emptied source row instead of leaving it at 0. |
| `note` | Optional. |

```sh
curl -X POST https://bindex.example.com/api/v1/stock/move \
  -H "Authorization: Bearer bdx_..." -H "Content-Type: application/json" \
  -d '{"itemId": "Y2SFJW", "fromLocationId": "AFKAPV", "toLocationId": "J88A4J", "quantity": 4}'
```

`201`:

```json
{
  "transferId": "1f2197fa-317b-4bfd-ad35-375c30afc204",
  "quantity": 4,
  "from": { "locationId": "d14112d4-...", "quantity": 6 },
  "to": { "locationId": "214161f2-...", "quantity": 4 },
  "movements": [ { "id": 3, "delta": -4, "reason": "move", "...": "..." }, { "id": 4, "delta": 4, "reason": "move", "...": "..." } ],
  "replayed": false
}
```

### `POST /stock/assign` and `POST /stock/unassign` (write)

`assign` says an item lives at a place, with quantity 0 if it was not there (`201`; `200` if it already lived there). `unassign` removes that empty "lives here" row; it is refused (`409`) while any quantity is left.

```sh
curl -X POST https://bindex.example.com/api/v1/stock/assign \
  -H "Authorization: Bearer bdx_..." -H "Content-Type: application/json" \
  -d '{"itemId": "Y2SFJW", "locationId": "J88A4J"}'
```

```json
{ "itemId": "2751225d-...", "locationId": "214161f2-...", "quantity": 0, "created": true }
```

`unassign` answers `{ "unassigned": true, "itemId": "...", "locationId": "..." }`.

### `POST /stock/movements/{id}/undo` (write)

Reverses a movement with new ones (both legs of a move). Refused with `409` if it was already undone, if the movement is itself an undo, or if reversing it would take a place below zero. Honours `Idempotency-Key`. `{id}` is the movement's number.

```sh
curl -X POST https://bindex.example.com/api/v1/stock/movements/3/undo -H "Authorization: Bearer bdx_..."
```

`201`:

```json
{
  "undone": [3, 4],
  "movements": [
    { "id": 5, "delta": 4, "reason": "move", "note": "Undo of movement #3", "...": "..." },
    { "id": 6, "delta": -4, "reason": "move", "note": "Undo of movement #4", "...": "..." }
  ],
  "replayed": false
}
```

### `GET /stock/low` (read)

Items at or below their minimum in force, worst first. Items with no minimum in force are never listed; with a default minimum set, that is only tools with no minimum of their own. `minQty` is the item's own minimum (`null` when it follows the default) and `minQtyInForce` the number it is judged on. `limit` up to 100 (default 100). There is no next page, so with a default minimum set, which can make more than 100 parts low, the list can stop short: `GET /stock/reorder` has no limit and lists every one of them.

```sh
curl https://bindex.example.com/api/v1/stock/low -H "Authorization: Bearer bdx_..."
```

```json
{
  "items": [ { "itemId": "2751225d-...", "code": "Y2SFJW", "name": "Hex screw", "spec": "M3×8", "unit": "pcs", "quantity": 7, "minQty": 20, "minQtyInForce": 20, "state": "low" } ],
  "nextCursor": null
}
```

### `GET /stock/reorder` (read)

What to buy: the items at or below their minimum in force, with their primary supplier link and the packs to order to get back above the minimum in force. `onlyLow=false` lists every active item. Lines without a supplier link are kept so you can add one. The shortest items come first; items as short as each other are by name, then by size.

```sh
curl https://bindex.example.com/api/v1/stock/reorder -H "Authorization: Bearer bdx_..."
```

```json
{
  "items": [
    {
      "itemId": "2751225d-...", "code": "Y2SFJW", "name": "Hex screw", "quantity": 7, "minQty": 20, "minQtyInForce": 20, "state": "low",
      "supplier": { "supplier": "Example Store", "url": "https://store.example.com/products/m3-screw", "productCode": null, "packQty": 100, "priceMinor": 499, "currency": "EUR" },
      "packQty": 100,
      "packsToBuy": 1
    }
  ],
  "nextCursor": null
}
```

`packsToBuy` is `null` when no pack size is known and `0` when the item is above its minimum in force.

## Availability

### `POST /availability` (read)

"Do I have what this list needs?" Up to 100 lines. It is a `POST` only because the list is a body; it changes nothing, so a `read` token may use it. Each line is matched to an item by `itemId` (a `query` that is nothing but an item's short code is the same, R23), then `productCode`, then a `query` that is nothing but a barcode one or more items carry (resolved as a product code is: one carrier is the item, several are `ambiguous`), then an exact spec found in `query` (`M3 x 5 x 4`, `#6-32 x 1/2`), then a text search on `query`. Lines that match the same item are added up before comparing, so two lines of 60 against 100 on hand are both `short`.

`itemId` is a UUID or the short code printed on the label, in REST and in the MCP tool alike. One that matches nothing is not a `400`: that line falls through to its `productCode` and `query`, and is `missing` (reason `unknown_item_id`) if it has neither.

**The principle: when the check is not sure, the line is `ambiguous` or `missing`, with candidates. It is never `ok` or `short`.** A wrong `ok` sends you to build without the part. So sizes are hard evidence, and words are strict.

**Sizes are exact.** A line resolves to an item (`ok` or `short`) only if that item carries every size the query names. The sizes are the spec token and every other word with a digit (`T20`, `625`, `M5`, `2.5 mm`, `150mm`, `12 V`, `100uF`; a number and its unit count as one size, R10, and a letter suffix is a word, R11: `625ZZ` is the size `625` and the word `ZZ`). An item carries a size through a whole token of its name, spec, material, tags or product codes (`N52`, `A2`): `M3` is carried by `M3×5×4`, not by `M30`, and `2` is not carried by `2.5`. The digits of a product code are not a number: `AB12` is not `AB012`. A spec is compared with its unit: a unit must be the item's, and a different unit is not the same size. `6x3 in`, `6x3 inch`, `6x3"` and `6 x 3 cm` are not `6×3 mm`, `M3x12 inch` is not `M3×12`, `8x300 cm` is not `8×300 mm`, and `1/4-20 x 1 mm` is not `1/4-20×1` (the length of an imperial designation is in inches). A spec without a unit (`M3×12`, `8×300`) is in millimetres, so `8mm x 300mm` still fits `8×300` and `6x3` equals `6×3 mm`. A line that names an `itemId` or a `productCode` field that matches is taken as given: it resolves to that item with no word or size check.

**Dimensions.** Dimensions joined by `x` or `×` form a group wherever the item carries them: `6×3 mm`, `8×300 mm`, `M3×23`, `M3×5×4`, `MGN9×250`, and an imperial designation with its length, `1/4-20×1` (the thread is first, the length is later). The first dimension is the size of the part, the later ones are a thickness or a length. A unit after the group belongs to every dimension of it (`6×3 mm` is 6 mm by 3 mm), and a group with no unit is in millimetres (R22: `8×2` is 8 mm by 2 mm). A group may start with a designation of up to four letters (R12): `MGN9×250` and `HGR15×500` are groups like `M3×12`, with the lettered number as the first dimension. After a designation of letters (`M3×12`, `M3×5×4`, `MGN9×250`) the later dimensions are millimetres, so a line may write them with `mm`: `M3x12mm`, `12mm M3 screw`, `M3 x 23 mm`. A line resolves to an item only when the sizes it names include the item's first dimension, or the whole group written as a spec token. A line whose sizes hit an item only on later dimensions (`3mm magnet` against `6×3 mm`, `300mm rod` against `8×300 mm`, `1/2 screw` against `#6-32×1/2`, `1 inch bolt` against `1/4-20×1`, `4 mm heat set insert` against `M3×5×4`) never resolves to it. It is `ambiguous`, with the item among the candidates, reason `other_dimension` and `size` the size as the line wrote it (`3mm`, `300 mm`, `1/2`, `1 inch`). A line that names the first dimension alone resolves when the words fit and the item is the only one: `8mm rod` is the `8×300 mm` rod, `6mm magnet` is the `6×3 mm` magnet. A single size is unchanged (`5 mm LED`). An item hit only on a later dimension is offered as a candidate only when at least one word of the line fits it; with no word fitting (`4 mm hex driver`) the line stays `missing`, reason `size_not_found`.

**Imperial sizes.** `#6` is a numbered gauge, written `#6`, `No. 6` or `no 6`. It is carried by an item whose designation is `#6-32` or `6-32`, never by a bare `6` or by `6 mm`, and a `#N` in a line never matches a bare `N` (`No. 6 washer` is not the 6 mm washer; `#6 x 3 magnet` is not the `6×3 mm` magnet). The nominal diameter of a fractional designation (the `1/4` of `1/4-20`, also written `1/4 inch` or `1/4` with a closing double quote) is its first dimension, so `1/4 bolt` and `1/4 x 1 bolt` resolve to the only `1/4-20` bolt, and `#6 x 1/2 machine screw` resolves to the `#6-32×1/2` machine screw. The numbers inside a designation or a fraction are still never matched one by one.

**Spec tokens.** A metric spec is letters (up to four) and digits joined by multiplication signs, with an optional unit (`M3x5x4`, `MGN9x250`, `6 x 3 mm`, `6 x 2 ft`). An imperial thread designation is **one token** as well: `#6-32`, `1/4-20` or `6-32`, each with an optional `x length` where the length may be a fraction (`#6-32 x 1/2`, `1/4-20x1`). It is compared with the stored spec after the normal spec normalisation, with the `#` ignored on both sides, so `6-32x1/2` finds `#6-32×1/2`. A designation without a length also matches items whose spec adds one (`1/4-20` finds `1/4-20×1`). The numbers of a designation or of a fraction are never matched one by one: `#2-32` and `1-20` are not `#6-32×1/2` or `1/4-20×1`, and the line is `missing`. A stand-alone letter prefix (`M`, `T`, `H`, `PH`, `PZ`, `TX`, `ST`, `SW`) before a number is joined to it: `M 3` is `M3`, `T 10` is `T10`. A unit on an inner dimension is dropped when the next dimension has the same unit: `8mm x 300mm` is `8 x 300 mm`, and `8mm x 3in` is two units, so neither is dropped and the line names no group.

**Counts are not sizes.** A number written in the query is a count, and so not a size, **only** in these forms: `qty 4`, `(4)`, `(4 pcs)`, `4 pcs`, `4 pieces`, `4 off`, `4 ea`, `4 each`, `pack of 4` (also `bag`, `box` and `set`), a bare integer that opens the line (`8 M3x12 screws`; see R9 below for the ones over 99), `4x` or `4 x` followed by a word or a thread (`4 x M3 washers`, `4x M3 washers`), and `x4`, `x 4` or `× 4` that opens the line or follows a word or a designation ending in letters (`M3 washers x4`, `x4 M3 washer`, `8mm rod x 3`, `608-2RS x 2`, `M3 x 12 screws x4`). A number before `bags`, `packs` or `pairs` is a count too, and so is a pack, bag, box or set "of N" (`M3 hex nuts, pack of 10`, `bag of 50 M3 hex nuts`, `set of 4 6x3 magnets`). The number needed goes in `quantity`. A query that is only a count has nothing to look for and is `missing`. When it is unclear whether a number is a count or a size, **it is a size**: the line then stays unresolved unless the item carries it. That holds for a bare integer that opens the line when a unit follows it, and any unit counts, not only `mm`, `cm`, `m`, `in`, `ft`: `10 uF capacitor`, `22 AWG wire`, `5 V relay`, `3 A fuse`, `90 deg elbow` and `50 W heater` name the sizes `10 uF`, `22 AWG`, `5 V`, `3 A`, `90 deg` and `50 W`, so they are never the `100 uF` capacitor, the `18 AWG` wire, the `12 V` relay, the `5 A` fuse, the `45 deg` elbow or the `24 V 40 W` heater. The units that count here are the ones listed under R10 below. So `pack of 4 mm washers` and `qty 4 mm washer` name the size `4 mm`, and `6 x 4 pcs magnet` is the group `6 x 4` and a word.

**A `x N` after a number is a dimension (R7).** `M3 x 4` (a thread, then `x N`) and `6 x 3 mm` are dimensions, and so is a `x N` after a number that carries a unit or an inch mark: `8mm x 3`, `8 mm x 3`, `6mm x3`, `10 mm × 5`, `8-inch x 3`, `8in x 3`, `1/4" x 2` and `1/4 in x 2` are the groups `8×3 mm`, `8×3 in` and `1/4×2 in`. The unit belongs to every dimension of the group (it may be written in upper case, with a full stop or with a hyphen), and the second number is a size the item must carry. `ft`, `feet`, `foot` and the foot mark are units here too (R13). So `8mm x 3 o-ring` is never the `8×2 mm` O-ring (`missing`, `size_not_found`, `size` `8×3 mm`), `1/4 in x 2 hex bolt` is never the `1/4-20×1` bolt, and `6 mm x 3 magnet`, `6mm x 3 magnet` and `6mm x3 magnet` resolve to the `6×3 mm` disc magnet exactly as `6 x 3 mm magnet` does. A word after the second number stays a word (`8mm x 3 pcs o-ring`). A `x N` straight after a group that already carries its unit or inch mark is one more dimension of that group: `6x3mm x 3 magnet` is `6×3×3 mm` and does not resolve to the `6×3 mm` magnet, and `8x300 mm x 8 rod` and `pine board 2x4" x 2` likewise. The same `x N` after a word is a count: `M3 washers x 4` and `8mm rod x 3` are the washer and the rod, with the quantity left to `quantity`. A line that ends in a size with a unit has no word for `x 4` to follow, so `Digital calipers 150 mm x4` is the group `150 x 4 mm`; put the count in `quantity`.

**Typographic marks (R8).** A phone types curly quotes, and the check reads them as the plain marks before anything else. The double quotes `“` and `”`, the double prime `″` and two apostrophes (`''`, or two `’`) all mean the inch mark `"`; a single `’` or `′` is the plain apostrophe, and after a number it is the foot mark (`6'` is `6 ft`). The multiplication signs `x`, `X`, `×` and `*` between numbers are one sign. A mark after a lone number is a unit as well: `2.5" drill bit` is `2.5 in`, not the 2.5 mm drill bit (`missing`), while `2" hinge` resolves to a `2 in` hinge and `6' USB cable` to a `6 ft` cable; no millimetre item carries a size in inches or feet. A decimal written without its leading zero is still a decimal: `.5 mm shim` and `shim .5` are `0.5`, never `5`. So `1/4-20 x 1” bolt` and `1/4-20 x 1'' bolt` resolve to the `1/4-20×1` bolt like `1/4-20 x 1" bolt`, `1/4” x 2 bolt` does not, `6x3” magnet` is not the `6×3 mm` magnet (inches are not millimetres), and `M3×12`, `M3*12` and `M3X12` read alike.

**A number that opens the line (R9).** A bare integer that opens the line is a count only when (a) it is at most 99, or (b) the token straight after it is a lettered size or a group: a letter or letters followed at once by a digit (`M3`, `M3x12`, `T10`, `GT2`), a dimension group (`6x3`, `8×22×7 mm`), an imperial designation (`1/4-20`, `#6-32`) or a gauge (`#8`). In every other case an integer over 99 is a size the item must carry, even when the line names another size: `4010 fan 24V` resolves only to an item that carries `4010` (never the `5015` blower), `2020 extrusion 400mm` is never the `2040` extrusion, `686 bearing 5x16x5` and `628 bearing 8x22x7` are never the `625` and `608` bearings, `1206 resistor 10 k` is never a plain `10 k` resistor and `14500 battery 3.7 V` is never the `18650` battery. `100 M3 washers`, `200 M3x12 screws` and `150 6x3 magnets` are counts. `200 heat inserts M3` (a plain word follows the number) is read as a size, so the line comes back cautious; write the count as `quantity`. A number that a unit follows is never a count (`12 V relay`, R10). Two cautions narrow (b) and the count up to 99: (b) holds only for an integer up to 999 or a multiple of 100 (`1000 M5 T-nuts`, `200 M3x12 screws`), so `3030 M5 T-nut` and `4040 M5 T-nut` name an extrusion profile, a size the T-nut for `2020` lacks; and an integer in front of a feature word in the singular, `pin`, `way`, `channel`, `port`, `tooth` and the like, is a size and not a count (`2 pin JST XH connector` is never the `3-pin` one, `4 port USB hub` never the `7 port` one, while `2 channel relay module` resolves to the item that says `2 channel`; `10 pins` stays a count).

A bare integer up to 99 that opens a line (`23 screw`, `20 bolt`, `4 insert`, `32 machine screw`) is a count, but it can also be a size. When the line names no other size, resolves to exactly one item, and the integer is a later dimension of that item (the 23 of `M3×23`, the 4 of `M3×5×4`) or its thread pitch (the 20 of `1/4-20`, the 32 of `#6-32`), the line is `ambiguous` instead of `ok`: reason `other_dimension` (`size` `23`) for a later dimension, reason `size_not_carried` (`size` `20`) for a pitch, with the item as the one candidate. If the integer is the item's first dimension (`6 magnets`, `8 rod`) or the line names another size (`12 M3 button head screws`), it stays a count. A one-letter prefix and hyphen in front of a shop's product code (`B-AB012 insert`) is dropped before the words are read, so the letter is not a word. A count in front of a word that an item writes a number before (`12 point socket` against `Socket 10 mm 6 point`) is judged by that item: R14.

**A number and its unit are one size (R10).** A unit written straight after a number, glued, after one space or after a hyphen, is part of that size, in the line and in the item alike, and both the number and the unit must match: `12V` is `12 V`, `100uF` is `100 uF`, `10k` is `10 k`, and `5A`, `40W`, `22AWG`, `500mA`, `90deg` and `90 °` are sizes. So `12 V relay` is never the `5 V 12 A` relay (it carries `5 V` and `12 A`), `24 W heater cartridge` and `40 V heater cartridge` are never the `24 V 40 W` heater, and a glued `12V` finds an item typed `12 V`, and the reverse. The units are the lengths (`mm`, `cm`, `m`, `in`, `inch`, `inches`, `ft`, `feet`, `foot`) and `V`, `A`, `W`, `F` with their prefixes (`kV`, `mV`, `mA`, `Ah`, `mAh`, `kW`, `mW`, `uF`, `µF`, `nF`, `pF`), `ohm`, `ohms`, `Ω`, `kΩ`, `mΩ`, `k`, `AWG`, `ga`, `gauge`, `deg`, `degree`, `degrees`, `°`, `Hz`, `kHz`, `MHz`, `g`, `kg`, `mg`, `ml`, `l`, `rpm`, `psi`, `bar`, `yd`, `oz`, `lb`, `lbs`, `Nm`, `teeth`, `grit`, `min`, `mins`, `minute`, `minutes`, `hr`, `hrs`, `hour`, `hours`, `litre`, `litres`, `liter`, `liters`, `GHz`, `GB`, `MB`, `TB`, `gal`, `gallon`, `gallons` and `tpi`, in upper or lower case. Spellings of one unit are one unit (`uF`, `µF` and `μF`; `ohm`, `ohms` and `Ω`; `deg`, `degree`, `degrees` and `°`; `lb` and `lbs`; `ga` and `gauge`; `min`, `mins`, `minute` and `minutes`; `hr`, `hrs`, `hour` and `hours`; `litre`, `litres`, `liter`, `liters` and `l`; `gal`, `gallon` and `gallons`). So `60 grit sanding disc` is never the `80 grit` disc (`80grit`, `80 grit` and `80-grit` are one size), `5 min epoxy` is never the `30 min` epoxy while `30 minute epoxy` is, `10 litre masonry paint` is never the `5 litre` paint while `5 L masonry paint` and `masonry paint 5l` are, `16 GB SD card` is never the `64 GB` card, `24 tpi hacksaw blade` is never the `18 tpi` blade, and `2.4GHz receiver` is the `2.4 GHz` receiver. As with every unit, a suffix that is a unit is not split off its number (`64GB`, `18tpi`, R11) and one that follows no number is an ordinary word (`grit paper`, `hour glass`). A unit that does not follow a number is an ordinary describing word and stays one: the `A` of `USB A cable`, the `K` of `K-type thermocouple`, the `G` of `G clamp`, the `V` of `V belt`, the `L` of `L bracket`. `VDC`, `volt` and `volts` are the unit `V`, `amp` and `amps` are `A`, `watt` and `watts` are `W` (`24 VDC fan` and `24 volt fan` are never the `12 VDC` fan); `VAC` is a unit of its own. A one-letter unit or `in` that opens a hyphenated word after a number is that word and no unit: `2020 V-slot`, `625 V-groove bearing`, `2020 L-shape` and `5x20 in-line fuse holder` read `Vslot`, `Vgroove`, `Lshape` and `inline`, in the line and in the item alike (`5 mm-thick` keeps its unit). A unit bound to a number is not a describing word of the line and not a word of the item. **A bare number is millimetres or no unit:** an item's size in millimetres or with no unit carries the bare number, a size in any other unit does not. So `hinge 2` is not the `2 in` hinge, `USB C cable 2` is not the `2 m` cable, `clamp 4` is not the `4 in` clamp, `relay 12` is not the `12 V` relay, `100 resistor` is not the `100k` resistor and `bracket 6` is not the `6×8 in` bracket: each comes back `ambiguous` or `missing`, with the item among the candidates, while `2" hinge`, `2 in hinge`, `USB C cable 2 m` and `2m USB C cable` resolve. This holds for a group in another unit too: `6×8 in` carries `6in` and `8in`, not a bare `6`. It does not change imperial thread designations (`1/4 bolt` and `#6 x 1/2 machine screw` resolve as above; a fraction in an inch group, `1/4×36 in`, is still carried bare) and it does not change millimetres (`5 mm LED` and `LED 5` both fit `LED 5 mm`).

**A letter suffix is a word (R11).** A number of two or more digits, with or without up to four letters in front of it, followed at once by one to three letters that are not a unit, is the number and the suffix as a describing word, in the line and in the item alike: `608ZZ`, `608 ZZ` and `608-ZZ` are one thing, and so are `MR105ZZ`, `MGN12H`, `6202ZZ`, `MG996R`, `WS2812B` and `20T`. So `608 bearing` resolves to the only bearing named `608ZZ` (the line says less than the item), `608ZZ bearing`, `608-ZZ bearing` and `608 ZZ bearing` resolve to it, and `608RS bearing` and `608-2RS bearing` do not (a word or a size differs); `MGN12 carriage` resolves to the only `MGN12H` carriage and `MGN12C carriage` does not; `MG996 servo` resolves to the `MG996R` servo and `MG995 servo` does not. Left whole: a token with letters between digits (`2N2222A`, `4k7`, `17HS4401`, a label code such as `7K2Q9X`), a decimal, a suffix that is a unit (R10) or an `x`, and a count word (`pcs`, `pc`, `ea`, `off`). A product code (`AB012`, `B-AB012`) is matched as one token before this rule reads the line, and a query that is nothing but a label code names its item before any rule reads it (R23).

**Mixed numbers, groups in other fields and JST PH.** A mixed-number length (`1-1/4`, as in `#8 x 1-1/4`) is one size: `#8 x 1 wood screw` and `#8 x 1/4 wood screw` are never the `#8 x 1-1/4` wood screw, `#8 x 1-1/4 wood screw` resolves to it. A group of dimensions written in the item's name, tags or a longer spec (`Fan 30mm` with the spec `12 V 0.2 A 30x30x10`, `Prototype PCB 7x9 cm`, `Fuse holder 5x20 mm in-line`) is found when the line gives the group with the same unit rule as for a whole spec (`30x30x10 fan` and `7x9 cm prototype PCB` resolve, `30x30x10 in fan` and `prototype PCB 7x9 mm` do not). The `PH` after `JST` is part of the connector name, not a Phillips size: `JST PH 2 pin` is not `PH2`.

**A designation of up to four letters starts a group (R12).** `MGN9×250` and `HGR15×500` are groups like `M3×12`: the lettered number is the first dimension and a later dimension with no unit is millimetres. So `linear rail 250` and `250mm linear rail` are `ambiguous` (`other_dimension`) against `Linear rail MGN9×250`, while `MGN9 linear rail`, `MGN9 linear rail 250` and `MGN9x250 linear rail` resolve to it.

**Feet are a length unit everywhere (R13).** `ft`, `feet`, `foot` and the foot mark `'` after a number are read wherever a length unit is read. In a group: `6 ft x 2 USB cable` and `6' x 2 USB cable` are the group `6×2 ft` (R7), not two cables, so they do not resolve to a `USB cable 6 ft`; `USB cable 6 ft` resolves and `USB cable x 2` is still a count. On an inner dimension (`6ft x 2ft`). On the length of an imperial designation: `1/4-20 x 1 ft hex bolt` and `1/4-20 x 1' hex bolt` are not the 1 inch bolt, as `1/4-20 x 25 mm` is not.

**A count in front of a word (R14).** A bare integer that opens the line and is taken as a count (R9), or a number word that opens it (`two`), may be followed by a word that a number of the part belongs to: `12 point socket`, `2 flute end mill`, `4 jaw chuck`, `25 turn potentiometer`, `12 bit ADC module`. The number may be a count or a size of the part, so the item decides, by the numbers it writes straight before the same word (in its name, spec, material or tags; singular and plural are one word; a space, a hyphen or nothing between them; not part of a decimal, a fraction, a group or a lettered size). The item stays an answer when it writes none, when one of them is the line's number, or when the line names one of them as a size elsewhere (`4 flute end mill` and `End mill 6 mm 4 flute`; `4 ball bearings 608` and `608 ball bearing`). A number the line itself writes straight before another of its words is no such size: `2 gang 1 way light switch` is not the `Light switch` whose spec is `1 gang 2 way`, because the line's `1` belongs to `way` (`ambiguous`, `size_not_carried`, `2 gang`), and `4 pole 3 way rotary switch` is not the `Rotary switch 3 pole 4 way`. It stays when the word is the last describing word of the line, where the number counts those things (`4 bearings`, `2 fans`, `1 dolly`, `2 fan 24V`). Otherwise it is not an answer when one of its numbers belongs to the word: that number is at most 99 and opens the text, follows only a number, a unit or punctuation, or closes the name or spec together with the word (`3 jaw chuck`, `Socket 10 mm 6 point`, `End mill 6 mm 4 flute`, `4 wheel dolly`; `ADC module 16 bit` against `24 bit ADC`, `Socket wrench 12 point` against `6 point socket`), or the word before it is a describing word of the line (`ADC module 16 bit` against `12 bit ADC module`, `Potentiometer 10 turn` against `25 turn potentiometer`, `End mill 4 flute carbide` against `2 flute end mills`). A number that follows a word the line does not use stays (`NEMA 17 stepper motor` and `2 stepper motors`, `Class 10 SD card` and `2 SD cards`, `PG 7 cable gland` and `5 cable glands`, `Ender 3 bed springs` and `4 bed springs`), and so does one of 100 or more that opens the name (`608 ball bearing` and `4 ball bearings`). When every item that fits is ruled out the line is `ambiguous`, reason `size_not_carried`, `size` the number and the word as the line wrote them (`12 point`), with those items as candidates. When some are ruled out and exactly one stays, the line resolves to it: `4 flute end mill` with a 2 flute and a 4 flute end mill in stock is the 4 flute one. The rule holds on the text path, with a spec token (`4 flute end mill M6x30`) and with a product code found in the text. The same test applies to a size the line writes straight before one of its words anywhere else in the line, where the number can only be a size (`socket 12mm 12 point`, `2mm 2 flute end mill`, `12-point socket 12mm`, `11 speed cassette`): an item whose own number before that word is another one and belongs to it is not an answer, even when the word ends the line. A number of one or two digits glued to a word of four or more letters is the number and the word, as when a space stands between them (`3flute` is `3 flute`, `6point` is `6 point`), unless the word is a unit (`5inch`, `12volts`). The count itself always comes from `quantity`.

**A group whose dimensions carry different units (R15).** `50 mm × 25 m`, `19 mm×20 m`, `10 mm x 33 m` and `6 mm×2 m` are groups in the item and in the line alike. Each dimension is carried with its own unit (the first also bare when it is millimetres), the first is the part's size, and the whole group typed as stored resolves to the item. `50mm duct tape`, `duct tape 50 mm` and `duct tape 50mm x 25m` resolve to the `50 mm × 25 m` tape; `48mm duct tape` and `duct tape 50mm x 50m` do not. A later dimension named with its own unit (`duct tape 25 m`) resolves to the tape that has it and never to a tape of another length; the bare `25` is not `25 m` (R10).

**A range with a unit (R16).** Two plain numbers in ascending order joined by a hyphen or an en dash, with at most one space on each side of the dash and a unit straight after the second (`12-22 mm`, `1.5-13mm`, `6-12 V`, `100-240 V`), are a range, in the line and in the item alike, and not an imperial thread designation. The range is one size (`12-22mm`), and the item also carries each end with the unit (`12mm`, `22mm`). A line that hits the item only on an end resolves only when it names every word of the item's name: `12V DC motor` is the `DC motor` with `6-12 V`, but `22 AWG wire` is never the `Wire stripper 10-22 AWG`. So `hose clamp 12-22 mm` and `12-22mm hose clamp` resolve to the `12-22 mm` clamp, `hose clamp 16-27 mm` and `hose clamp 8-12 mm` do not, `DC motor 6-12 V` and `6-12V DC motor` resolve to the `6-12 V` motor, and `DC motor 12-24V` and `24V DC motor` do not. `Bearing 608 - 8 mm bore` is not a range (not ascending). An imperial designation (`6-32`, `10-24`, `1/4-20 x 1 in`) is unchanged.

**An X that begins a name is a letter (R17).** An `x` is a multiplication or count sign when it stands alone or sits between numbers (`2 x M3`, `6 x 3`, `4x M3 washer`, `x4`). An `X` glued to the front of a name of letters and digits is a letter of that name: `XT60`, `XT30`, `XT90`, `X1C`, `X5SA`. So `2 XT60 connectors`, `4 XT60 connector` and `10 XT30 connectors` are a count and the name, `2 X1C nozzles` is the count 2 and `X1C`, `2 x XT60 connector` and `2x XT60 connector` still work, and `XT90 connector` and `2 XT90 connectors` do not resolve to the `XT60` connector. An `X` glued to letters or to a hyphen and a word is a letter as well: `2 XLR cables` and `2 XH connectors` are a count and a name, and `2 X-axis belts` is never the `Y-axis belt`, `2 XL gloves` is never the `L` gloves and `2 XXL gloves` is not the `XL` ones. A glued `X1` before a word is a name as well, not a count of one: `X1 nozzle` and `Bambu X1 nozzle` are never another nozzle, while `P1S nozzle x1` and `x 1 P1S nozzle` are counts.

**In-line is one word (R18).** `in-line`, `in line` and `inline` are one word wherever the `in` does not follow a number, also in an item's spec. So `5x20 in-line fuse holder`, `inline fuse holder 5x20mm` and `fuse holder 5x20` resolve to a `Fuse holder` with the spec `5x20 mm in-line`, and `6x30 inline fuse holder` does not. This holds also when glass fuses with the spec `5x20 mm` are in stock: when no item whose whole spec is the group fits the words of the line, the items that write the group in a longer spec, a name or a tag are looked at too (`6x3 magnetic cup` is the `Magnetic cup 6x3 mm countersunk` next to a `Disc magnet 6×3 mm`). After a number the `in` is read as in R10 (`5x20 in-line` reads `5x20 inline`).

**A bare fraction is inches (R19).** A bare fraction or mixed number (`1/4`, `3/8`, `1-1/4`) and the same fraction in inches (`1/4 in`, `1/4 inch`, `1/4"`) are one size, in the line and in the item alike. So `1/4 fender washer` resolves to the `1/4 in` fender washer, `1/2 BSP adaptor` to the `1/2"` adaptor and `1/8 drill bit` to the `1/8 in` drill bit, while `3/8 fender washer` and `fender washer 1/4 mm` do not resolve to the `1/4 in` washer. A fraction before `turn` is part of a turn, not inches: `1/4 inch ball valve` is never the `Ball valve 15 mm 1/4 turn`. Whole and decimal numbers stay as R10 says (a bare number is millimetres or no unit).

**A designation written in the name (R20) and one more dimension after it (R21).** An imperial designation that an item writes in its name, its tags or a longer spec (`Hex bolt 3/8-16×2`) is found like one in the spec field: `3/8-16 x 2 bolt` and `3/8-16 x 2" bolt` resolve to it, `3/8-16 x 3 bolt` does not. It is found also when another item has the designation as its spec but does not fit the words: `1/4-20 tap` is the `Tap 1/4-20` and `1/4-20 threaded rod` the rod tagged `1/4-20`, with a `Hex bolt` of spec `1/4-20×1` in stock. A `x N` straight after the length of a designation, with or without an inch mark or a unit, is one more dimension, which the item must carry (R7): `3/8-16 x 2" x 2 bolt`, `3/8-16 x 2 in x 2 bolt` and `3/8-16 x 2 x 2 bolt` are not the `3/8-16×2` bolt; the one item that writes all three dimensions is found.

**A group without a unit is in millimetres (R22).** An item `O-ring` with the spec `8×2` carries 8 mm as its first dimension and 2 mm as a later one. So `8mm o-ring` and `8x2mm o-ring` resolve to it, `10mm o-ring` does not, and `o-ring 2mm` is `ambiguous` (`other_dimension`). This holds for a group in the spec field. In a name or a tag a group without a unit often counts things (`LED matrix 8x8`, `LCD 16x2`, `Perfboard 5x7`), so there it carries its bare numbers only, as a lone bare number in a name does: `8mm LED` is not the `LED matrix 8x8`, while `8x8 LED matrix` is. An item that writes a length with its unit outside the group states its own unit, and its unit-less group then counts something else: `Pin header 2×40 2.54 mm` is two rows of forty pins, so `2mm pin header` is never it. A lone bare number in an item's name stays as it is (`Dowel pin 3`: R10). The gauge `No. 10` in an item is `#10`, as in a line (`#10 x 2 wood screw` is the `Wood screw No. 10 x 2`), and a grade of zeros is a size of its own and never a count: `0000 steel wool` and `steel wool 0` are not the `Steel wool grade 00`.

**A label code as the whole query (R23).** A query that is nothing but an item's short code names that item, as an `itemId` does, in any case and with the dash in the middle: `AB12CD` and `ab12cd` are the item labelled `AB12CD`. The code is read before any word or size of it, so a code of the shape letters, digits, letters is not split. A code among other words is just text, and a query of any other shape is never looked up as a code: `LED 5mm` is not the code `1ED5MM`.

**Words are strict** on every path that starts from a query (not from an `itemId` or a `productCode` field). Every describing word of the query must be a whole word of the item. The item's words are its name, material, category, brand and tags, plus the letter-only tokens of its spec (the `ZZ` of a spec `608-ZZ` or `608ZZ` counts). A unit bound to its number (the `V` of `12 V`) is not a word of the item. A describing word is every token of the query that is not part of a spec token or a size, not a count, not a length unit, not a unit bound to the number before it and not a neutral word, however short: the `T` of `T-nut`, `ZZ`, `UV`, `SS`, the `U` of `U bolt`. Whole word means word against word, case-insensitive. Singular and plural are the same word on both sides (`cutter` fits `Flush cutters`, `nuts` fits `Hex nut`). Words that differ only by a hyphen or a space are the same word (`heatset`, `heat-set` and `heat set`). There is no substring matching: `pin` is not in `tapping`, `ring` is not in `bearing`, `led` is not in `knurled`, `screw` is not in `screwdriver`. A misspelt word is not a fit: `holder` is not `solder`, `nyloc` is not `nylon`. A one-letter typo makes the item a candidate, never a match.

When the sizes point at an item but one or more describing words are not in it, the line is `ambiguous` with that item among the candidates (reason `different_description`). `M3 hex lock nut`, `M3 nyloc hex nut`, `M3 flange hex nut` and `M3 T-nut` are not the plain M3 hex nut; `M3x12 countersunk head screw`, `M3x12 pan head screw` and `M3x12 flat head screw` are not the M3x12 button head screw; `608-ZZ bearing` is not the `608-2RS` bearing; `6x3 mm ceramic disc magnet` is not the N52 disc magnet. A line that says less than the item is not wrong: `M3 nut` resolves to the only M3 nut and `magnet` to the only magnet, and the answer names the item, so the reader can see what was matched. Neutral words are ignored: `thirty`, `forty`, `fifty`, `hundred`, `dozen`, `couple`, `few`, `some`, `several`, `qty`, `quantity`, `about`, `around`, `pcs`, `pc`, `pieces`, `piece`, `each`, `ea`, `the`, `and`, `with`, `for`, `need`, `needs`, `of`, `in`, `to`, `or`, `by`, `on`, `at`, `no` (as in `No. 6-32`). Seven more words are neutral only where they are function words, and describe the part everywhere else (R1, R2: every token, however short): `a` and `an` and the number words `one` to `twenty` when they open the line (`a dozen M3 nuts`, `four M3 washers`), `x` next to a number or before a unit (`1/4 x bolt`, `x M3`), and `pack`, `packs`, `bag`, `bags`, `pair` and `pairs` before `of` or after a number (`a pack of M3 nuts`, `2 bags`). So `X-axis belt` is not the `Y-axis belt`, `USB A cable` is not the `USB C cable`, `USB cable type A` is not the `USB cable` tagged `type C` (an `a` that ends the line is a word, not an article), `AA battery pack` is not the `AA battery` and `tool bag` is not the `Tool box`: each comes back `ambiguous` with the item as a candidate. A number word joined to a word by a hyphen is a size: `two-pin` is `2pin`, which an item `3-pin` does not carry. The length units (`mm`, `cm`, `m`, `in`, `inch`, `inches`, `ft`, `feet`, `foot`) are never words. The other units are words everywhere except straight after their number (R10): the `A` of `USB A cable` is a word, the `V` of `12 V` is part of the size. `off` is a count word only straight after a number (`4 off`, R1); anywhere else it is a word, so `stand-off` and `stand off` are the word `standoff` and `M3 stand-off` resolves to the only M3 standoff. So `eight M3x12 screws` finds the M3x12 screw. When no item has both the sizes and the words, the items that carry the sizes are the candidates; and when at least two sizes are named, the items that fit every word and carry the first size but lack another size come first (`M3 hex nut, need 12` offers the M3 hex nut first, because it has no 12), then the items that carry the sizes under another description.

**Several items fit.** When several items fit every word and size, the line is `ambiguous` (`several_matches`) unless the whole line is the short code, the product code or a remembered barcode of one of them (a barcode that several items carry stays ambiguous). No other match makes one of them better: a spec that equals the whole line does not beat an item that carries the size as its first dimension or in its name, so `M4` is ambiguous between a `Knurled thumb nut` with the spec `M4`, a `Brass spacer` `M4×6` and a `Wing nut M4`. One exception is listed under the known limits: an item whose whole spec is a dimension group, next to items that write the same group in a longer spec. An item that search did not rank counts as a tie too (`a M3 nut` and `M3 nut mm` are still ambiguous between the hex nut and the nut driver). A line with no size is judged against every item whose text holds its longest word, not only the first 20 search hits: `nut brass` and `spring steel` are ambiguous when a Knurled thumb nut and Wing nuts (or a Compression spring and Extension springs) both fit.

**Product codes.** A product code written inside the query is not the same as a `productCode` field. The line resolves to the coded item only when the rest of the line fits it, that is every describing word of the rest is a word of the item and the item carries every size of the rest (`AB012`, `insert AB012`, `B-AB012 insert` and `M3 heat-set insert, brass, AB012` resolve to the heat-set insert coded `AB012`). Otherwise the line is `ambiguous` with the coded item as the candidate: reason `different_description` when a word does not fit (`nut AA003`, `6x3 magnet - AB012`), reason `size_not_carried` when a size does not (`M2 insert AB012`, `M3x8 screw AA003`). A code is matched as a whole token: `AB12` is not `AB012` and `AA3` is not `AA003`, so those lines are not resolved. A one-letter prefix and hyphen in front of a known product code (`B-AB012`) is dropped before the words are read; the same letter and hyphen in front of anything else is a word (`T-nut-M6` has the word `T`, so it is not the hex nut `M6`).

**Known limits**: in these cases the rules above may read a line otherwise than the writer meant. In the first list the answer is cautious: the line comes back `ambiguous` or `missing` although the part may be in stock, and never `ok` for another part.

- A count written in front of a dimension group or of a number (`4x 6x3 magnet`, `8 × 6x3 mm magnets`, `2x 608 bearings`) is read as a spec or a size and comes back `missing` (`size_not_found`). Write the count as `x4` or `(4)` after a word, or put it in `quantity`.
- An opening count over 99 in front of a plain word (`200 heat inserts M3`) is read as a size, so the line comes back `missing`; write `200 M3 heat inserts`, or put the count in `quantity`.
- A designation glued on one side and spaced on the other (`Nema17` against `NEMA 17`) is two different words.
- A unit spelt in a way the list under R10 does not hold: `20T` is not `20 teeth` and `10k` is not `10 kΩ`.
- An area is not a unit of that list (`mm²`, `mm2`, `sq mm`): `2.5mm² twin and earth cable` and `2.5 mm² twin and earth cable` do not resolve to a cable whose spec is `2.5 mm² 50 m`, even though the second is typed as stored; the bare `twin and earth 2.5` does.
- A temperature in `°C` or `°F` is read as a bare number and the word `C` or `F`: a `Thermal fuse` whose spec is `142 °C 10 A` is found by `thermal fuse 142 °C`, `thermal fuse 142°C` and `thermal fuse 142C`, not by `thermal fuse 142°` or `thermal fuse 142 deg`.
- A bare number against a size in another unit (`hinge 2` against a `2 in` hinge, R10) is not carried.
- A comma straight between two digits (`M2,5`, `1,75 mm`) may be a decimal comma, a thousands separator or two numbers. It is read as two sizes, `M2` and `5`, and such a line never resolves to an item that does not write the same digits and comma in its name or spec (the `2,5` inside `12,5` is not the same): `M2,5 pan head screw` is `ambiguous` (`size_not_carried`, `M2,5`) with an `M2×5` screw as the candidate, and `missing` when there is none. An item stored as `M2,5×10` is found by `M2,5x10 machine screw`. Write `M2.5`.
- `0.5` is not `1/2`, and `0.25 inch` is not `1/4`.
- A trailing number (`M3 hex nut - 12`, `M3 hex nut, need 12`) is read as a size the item lacks: the line is `missing`, or `ambiguous` when another item carries it.
- A `x N` straight after a size with a unit (`150 mm x4`) is a dimension, never a count.
- A count in front of a one-letter unit is read as a size (`2 L brackets`, `4 G clamps`), so the line comes back `ambiguous` or `missing`; write the count as `qty 2` or in `quantity`.
- `8mm x 3 pcs o-ring` is read as the group `8×3 mm` with the word `pcs`.
- A bare whole number in an item's name (`Dowel pin 3`) is not a size in millimetres: `3mm dowel pin` does not resolve to it (R22).
- A range written without its unit (`hose clamp 12-22`) is read as a thread designation, which a range does not carry: the line comes back `missing` (R16).
- A bare number against a unit that is never a length (`400 wet and dry paper` against `Wet and dry paper 400 grit`, `sanding disc 60` against a `60 grit` disc) is not carried (R10): the line comes back `missing` with the item as the first candidate. Write `400 grit`.
- A thread designation without a `#` or a fraction that is followed by a unit word (`10-32 NF`) is read as a range of that unit, not as a thread (R16): `10-32 tap` does not find a `Tap` whose spec is `10-32 NF`, while `10-32 NF tap` does.

In the second list the line resolves, to an item the writer may not have meant. The answer always names the matched item, so read it:

- A number up to 99 that opens the line in front of a word the item writes no number before is a count (R9): `60 sanding disc` is sixty discs and resolves to the only sanding disc in stock, also when its spec is `80 grit`. Write `60 grit sanding disc`.
- A number of 100 or more that opens an item's name in front of a word (`300 lumen torch`) is never taken for the part's size: `50 lumen torch` resolves to it as a count (R14).
- An item whose number stands between two words, when the line does not use the word in front of it (`End mill HSS 4 flute coated`), is not ruled out: `2 flute end mills` resolves to it as a count (R14).
- A group without a unit in the spec field is read as millimetres whatever it counts: `8mm LED` resolves to a `LED matrix` whose spec is `8x8`, and `2mm pin header` to a `Pin header` whose spec is `2×40` and which states no pitch (R22). Put the pitch or the unit in the item.
- A sign typed as `×` straight after a unit in an item's name (`Plate 3/8-16 x 2 in×2`) is not read as one more dimension, so `3/8-16 x 2 plate` resolves to that plate; the spaced `x` is read (R21).
- A group of two units typed in the other order (`duct tape 25m x 50mm`) is read as its two sizes, so it resolves to the tape that carries both (R15).
- An item whose whole spec is a dimension group is looked at before the items that write the same group in a longer spec. With three `Glass fuse` items whose specs are `5x20 mm`, `5x20 mm 2 A` and `5x20 mm 10 A`, `5x20 glass fuse` resolves to the first instead of being `several_matches`, and `5x20 glass fuse 2A` is `ambiguous` (`size_not_carried`, `2A`) with the first as the candidate, while `glass fuse 2A` resolves to the 2 A fuse. With the rating in the name (`Glass fuse 2 A`, spec `5x20 mm`) the rules above apply: `5x20 glass fuse` is `several_matches`, and `5x20 glass fuse 2A` and `glass fuse 2A` resolve to the 2 A fuse.

| `status` | Meaning |
|---|---|
| `ok` | One item matched and the stock on hand covers the total needed. |
| `short` | One item matched and the stock does not cover it. `reorder` is set when the item has a supplier link. |
| `ambiguous` | Not one sure item: up to 3 `candidates`. It is a possible match, not a miss. If one is the part, repeat the line with its `itemId`; if not, there is no such part. |
| `missing` | Nothing fits. A line is never matched to an item of another size. `candidates` (up to 3, the same fields as for `ambiguous`) are then the nearest items the text search finds, and **are not matches**: `M3x8 socket cap screw` is `missing` with the M3x23 screw as a candidate ("no M3x8, but there is an M3x23"). `candidates` is empty when nothing is near. |

`candidates` is empty on `ok` and `short` lines.

**Why a line is `ambiguous` or `missing`.** Every such line carries a `reason`, `{ "kind": ..., "size": ... }`; it is `null` on an `ok` or a `short` line. `size` is `null` except for `other_dimension`, `size_not_carried` and `size_not_found`. For `other_dimension` and `size_not_carried` it is the size as the line wrote it (`3mm`, `T20`, `12`). For `size_not_found` from a spec token it is the normalised form, not the text of the line: `M3x8` gives `M3×8`, `8mm x 3` gives `8×3 mm` and `1/4 in x 2` gives `1/4×2 in`.

| `status` | `reason.kind` | Meaning |
|---|---|---|
| `ambiguous` | `several_matches` | More than one item fits equally well: up to 3 candidates (`M3 screw` offers the `M3x12` and the `M3x23` screw). |
| `ambiguous` | `different_description` | The item has the size or spec, but a word of the line is not a word of it: `M3x23 bolt` against `Socket cap screw M3x23`, `T-nut-M6` against `Hex nut M6`, or `6x3 mm ceramic disc magnet` against `Disc magnet 6×3 mm`. One candidate, or the items that carry the sizes, the ones with a word one letter off first. |
| `ambiguous` | `other_dimension` | The item has the size in `size` only as a later dimension of its spec: `3mm magnet` against `Disc magnet 6×3 mm` gives `{"kind": "other_dimension", "size": "3mm"}`, the magnet being the candidate. So does `23 mm socket cap screw` against `Socket cap screw M3×23`; a bare `23 screw` does so only when that screw is the only one the line fits, and with several screws it is `several_matches` or resolves to another. |
| `ambiguous` | `size_not_carried` | The item lacks another size the line names, in `size`: `M3x23 socket cap screw T20` gives `T20`, and `M3 hex nut, need 12` gives `12` with the M3 hex nut first. So does a bare number the item carries only in another unit: `bracket 6` gives `6` with the `6×8 in` bracket first (R10). |
| `missing` | `size_not_found` | No item has the size in `size` (`M3x8 socket cap screw`; also `6x3 in magnet`, a size in another unit). The candidates are the nearest items by name and are not matches. |
| `missing` | `nothing_matches` | No item fits the words, and no size is involved. |
| `missing` | `unknown_item_id` | The `itemId` or short code matches no item, and the line has no `query` or `productCode` to go on. `requestedItemId` holds it. |
| `missing` | `unknown_product_code` | The `productCode` matches no item, and the line has no `query`. |

Each line also carries `requestedItemId`: the `itemId` the request gave, whether or not it matched an item, and `null` when none was given.

| Line field | |
|---|---|
| `itemId`, `productCode`, `query` | At least one. |
| `quantity` | Required, 1 or more. |
| `note` | Optional, echoed back. |

The example below assumes a `Hex bolt` `M6×20` in stock, which the demo data does not hold.

```sh
curl -X POST https://bindex.example.com/api/v1/availability \
  -H "Authorization: Bearer bdx_..." -H "Content-Type: application/json" \
  -d '{"lines": [
        {"query": "M3 x 5 x 4 heat-set insert", "quantity": 8},
        {"query": "M3x23 socket cap screw", "quantity": 10},
        {"query": "M6 x 20 nylon spacer", "quantity": 2},
        {"query": "M3x8 socket cap screw", "quantity": 4}
      ]}'
```

```json
{
  "lines": [
    {
      "index": 0, "query": "M3 x 5 x 4 heat-set insert", "productCode": null, "requestedItemId": null, "note": null, "status": "ok",
      "itemId": "9b1c5a4e-...", "code": "7K2Q9X", "name": "Heat-set insert", "spec": "M3×5×4",
      "have": 132, "need": 8, "totalNeed": 8,
      "locations": [ { "path": "Office / Shelf A / Box 01 / B2", "code": "3QX8WD", "quantity": 132 } ],
      "candidates": [], "reason": null, "reorder": null
    },
    {
      "index": 1, "query": "M3x23 socket cap screw", "productCode": null, "requestedItemId": null, "note": null, "status": "short",
      "itemId": "2751225d-...", "code": "Y2SFJW", "name": "Socket cap screw", "spec": "M3×23",
      "have": 6, "need": 10, "totalNeed": 10,
      "locations": [ { "path": "Office / Shelf A / Box 02 / A1", "code": "AFKAPV", "quantity": 6 } ],
      "candidates": [], "reason": null,
      "reorder": { "url": "https://store.example.com/products/m3-socket-cap-screw", "productCode": "AA003", "packQty": 10, "packsToBuy": 1 }
    },
    {
      "index": 2, "query": "M6 x 20 nylon spacer", "productCode": null, "requestedItemId": null, "note": null, "status": "ambiguous",
      "itemId": null, "code": null, "name": null, "spec": null,
      "have": 0, "need": 2, "totalNeed": 2, "locations": [],
      "candidates": [ { "itemId": "c61d0f02-...", "code": "H4M7TB", "name": "Hex bolt", "spec": "M6×20", "quantity": 12, "path": "Office / Shelf A / Box 02 / B1" } ],
      "reason": { "kind": "different_description", "size": null },
      "reorder": null
    },
    {
      "index": 3, "query": "M3x8 socket cap screw", "productCode": null, "requestedItemId": null, "note": null, "status": "missing",
      "itemId": null, "code": null, "name": null, "spec": null,
      "have": 0, "need": 4, "totalNeed": 4, "locations": [],
      "candidates": [ { "itemId": "2751225d-...", "code": "Y2SFJW", "name": "Socket cap screw", "spec": "M3×23", "quantity": 6, "path": "Office / Shelf A / Box 02 / A1" } ],
      "reason": { "kind": "size_not_found", "size": "M3×8" },
      "reorder": null
    }
  ],
  "summary": { "ok": 1, "short": 1, "missing": 1, "ambiguous": 1, "total": 4 }
}
```

`summary` counts the lines by status: a line that is `ambiguous` because of one close candidate counts there, and a `missing` line counts as missing whether or not it carries candidates. `have` is the total on hand in every place, and `locations` lists every place that holds the item, most first. A body that fails validation answers `400` with `error.details.issues`, as everywhere.

## Locations

One tree of places covers rooms, furniture, organiser boxes and their compartments. A **box** has a grid (`gridRows` by `gridCols`) whose cells are child places of kind `compartment`, named like a spreadsheet: column letter, then row number (`A1`, `B1`, `C2`). Merged cells have a span and a range name (`A3-C4`). A merge **hides** the cells it covers instead of deleting them: a hidden cell is a compartment with `archivedAt` set. It keeps its code, name and history, holds no stock, and is covered by the merged compartment (the one on the map). `GET /locations/{idOrCode}` of a hidden cell carries `mergedInto` (`{ id, code, name }` of the compartment that covers it), and a place's `children` list hidden cells as archived compartments only with `includeArchived=true`. A box's `grid.compartments` leave them out; each merged one carries `mergedFrom`, what a split would bring back (`["D3", "D4", "E3-F4"]`; `null` for a single cell and for a compartment merged before cells were hidden). A **drawer, shelf or other place** can also have a grid: a **Gridfinity grid**, with **bins** (child places of kind `box`, with no grid of their own) placed on it by position and span. **A bin grid counts in cells of 21 mm, half a Gridfinity unit of 42 mm**: its `gridRows` and `gridCols`, and the `rowIdx`, `colIdx`, `rowSpan` and `colSpan` of every bin on it, are cells, so a 9 × 6 drawer is 18 × 12 and a bin 1 unit across and 5 deep spans 10 rows and 2 columns. The routes that name a size or a position for a bin grid (`grid`, `grid/resize`, `bins`) take **units of 42 mm in steps of 0.5**, counted from the back-left corner and 0-based (`col` 0 is column A, `row` 0 is row 1, the back), and answer in units too; everything else keeps the stored cells (the raw fields above, and the tree's), which is why a node says `cellsPerUnit`: 2 for a bin grid, 1 for an organiser box (whose cells are compartments, one each), `null` for a place with no grid. A place's kind never changes, so neither does its `cellsPerUnit`. A bin may have a **height** in Gridfinity units of 7 mm (`heightUnits`, a whole number from 1 to 30, or `null` when it is not recorded); only a box has one. Every tree node and place carries `heightUnits`, and in the tree `cellsPerUnit`. Moving a bin moves no stock: it keeps its stock rows, its code and its history. A place's `kind` is one of `room`, `cabinet`, `drawer`, `shelf`, `box`, `compartment`, `other`, `storage_box` and `bag`. A `storage_box` is a box with no compartments that holds bags of mixed things; it is not an organiser box (`box` with a grid) and not a bin (`box` on a Gridfinity grid), and it never goes inside another storage box or a bag. A `bag` is a place that holds mixed things, with its own label, photo and list; it holds no places. A bag is not a bagged part: that is an item whose `labelQty` is set. The first line of a place's `notes` is its description; on the 35 × 15 mm label of a storage box or a bag it is printed under the name, in place of the path. A place created in or moved into a storage box without a `sort` goes last; one moved out of a storage box into a place that is not one gets `sort` 0.

### `GET /locations` (read)

The whole tree in one answer. Each node carries its subtree's `itemCount` and `totalQty`, and `lowOrOutCount` and `outCount`. The last two count the items in the subtree that are low or out on their **total in all places** against their minimum in force, as Inventory judges them, not on the part of them held inside the subtree: an item with 2 in this box and 40 elsewhere is not low here. Each node also carries the place's `notes` as typed (`null` when it has none; the app shows the first line of it beside the name in its place list), so a client can label a place without asking for it by itself. Archived places are left out unless `includeArchived=true`.

```sh
curl https://bindex.example.com/api/v1/locations -H "Authorization: Bearer bdx_..."
```

```json
{
  "items": [
    {
      "id": "5506f9e9-4ff2-4dfe-b38b-e39c172facb8", "parentId": null, "kind": "box", "name": "Box 01", "code": "19T337",
      "notes": "Screws & Nuts",
      "gridRows": 1, "gridCols": 2, "itemCount": 1, "totalQty": 7, "lowOrOutCount": 1, "outCount": 0, "archived": false,
      "children": [ { "id": "d14112d4-...", "kind": "compartment", "name": "A1", "code": "AFKAPV", "rowIdx": 0, "colIdx": 0, "children": [], "...": "..." } ],
      "...": "..."
    }
  ],
  "nextCursor": null
}
```

### `POST /locations` (write)

Creates a place of any kind except `compartment` (those come from boxes).

| Field | |
|---|---|
| `kind` | Required. |
| `name` | Required. |
| `parentId` | Id or code of the parent; leave out or `null` for the top level. |
| `notes`, `sort` | Optional. `sort` orders siblings. |

```sh
curl -X POST https://bindex.example.com/api/v1/locations \
  -H "Authorization: Bearer bdx_..." -H "Content-Type: application/json" \
  -d '{"kind": "cabinet", "name": "Left cabinet", "parentId": "H7K2MQ"}'
```

`201`:

```json
{ "id": "9b0d8c27-...", "parentId": "e4a1...", "kind": "cabinet", "name": "Left cabinet", "code": "R4T9XW", "archivedAt": null, "...": "..." }
```

### `POST /locations/boxes` (write)

Creates an organiser box and one compartment per cell, each with its own short code, in one transaction. Limits: 1 to 12 rows and 1 to 24 columns.

```sh
curl -X POST https://bindex.example.com/api/v1/locations/boxes \
  -H "Authorization: Bearer bdx_..." -H "Content-Type: application/json" \
  -d '{"name": "Box 01", "rows": 1, "cols": 2}'
```

`201`:

```json
{
  "box": { "id": "5506f9e9-...", "kind": "box", "name": "Box 01", "gridRows": 1, "gridCols": 2, "code": "19T337", "...": "..." },
  "compartments": [
    { "id": "d14112d4-...", "kind": "compartment", "name": "A1", "rowIdx": 0, "colIdx": 0, "code": "AFKAPV", "...": "..." },
    { "id": "214161f2-...", "kind": "compartment", "name": "B1", "rowIdx": 0, "colIdx": 1, "code": "J88A4J", "...": "..." }
  ]
}
```

Fields: `name`, `rows`, `cols` (required), `parentId`, `notes`, `sort`.

### `POST /locations/{idOrCode}/bags` (write)

Adds 1 to 30 bags to a storage box in one transaction, each with its short code. `bags` is a list of `{ "description"?, "name"? }`: a bag with no `name` is `Bag <n>`, numbered from one more than the highest `Bag <n>` among the box's places, archived ones included, and among the names given to the entries before it in the same request (a gap is never filled; a typed `"Bag 9"` makes the next unnamed entry `Bag 10`); `description` (at most 60 characters, one line) becomes the first line of its notes and prints on its label. Answers 201 with `{ "box", "bags", "undo": { "bagIds" } }`; send `undo` to `POST /locations/{idOrCode}/bags/undo` to remove them again.

```json
{ "bags": [ { "description": "USB cables" }, { "description": "Chargers" }, {} ] }
```

400 when the place is not a storage box, for fewer than 1 or more than 30 bags, or a description over 60 characters; 409 when the box is archived or a typed name is taken.

### `POST /locations/{idOrCode}/bags/undo` (write)

Removes bags that `POST /locations/{idOrCode}/bags` made, all or none: `{ "bagIds": [ ... ] }` from its `undo`. Ids that no longer exist are skipped. Refused (409, `details.reason`) once any of them has moved, been archived, holds an item, has a photo, has a list or has a label that was not cancelled. Answers `{ "removed": n }`.

`400` for fewer than 1 or more than 30 ids ("Undo at most 30 bags at a time.") and for an id that is a place but not a bag (`"Tray" is not a bag; only bags that Add bags made can be undone.`). The 409's `details` are `{ "locationId", "reason" }`, and `reason` is one of `moved`, `archived`, `has-place` (a place inside it), `holds-item`, `has-photo`, `has-list` or `has-label`.

### `GET /locations/{idOrCode}` (read)

A place with its `path` (the whole way from the top of the tree, this place last), `ancestors` (the same without this place), `pathText`, its direct `children` and, when it has a grid, its `grid`: for an organiser box every compartment with its span and the items in it, plus any `uncovered` cells and items stocked on the box itself; for a drawer, shelf or other place with a Gridfinity grid, the bins (below). `includeArchived=true` includes archived children.

A box's `grid` carries the box's own `id`, `name` and `code` as well as `rows`, `cols`, its `compartments` (each with its `id`, `name`, `code`, `rowIdx`, `colIdx`, `rowSpan`, `colSpan` and `items`), the `uncovered` cells (`{rowIdx, colIdx}`) and the `items` stocked on the box itself. Archived items are left out of it.

Each item of a compartment (and of the box itself) has `itemId`, `name`, `spec`, `minQty`, `minQtyInForce` and `locationId`, the place that holds it (the compartment, or the box for the box's own items). It has `qty`, the quantity **in that place**, and `totalQty`, the item's total in every place. Its `state` (`ok`, `low` or `out`) is the item's: its `totalQty` against its `minQtyInForce`, as Inventory shows it. A compartment that holds 0 of an item that is in stock elsewhere shows `qty` 0 and `state` `ok`, not `out`.

```sh
curl https://bindex.example.com/api/v1/locations/19T337 -H "Authorization: Bearer bdx_..."
```

```json
{
  "id": "5506f9e9-...", "kind": "box", "name": "Box 01", "code": "19T337",
  "...": "the other columns of the place, left out here: parentId, sort, notes, gridRows, gridCols, rowIdx, colIdx, rowSpan, colSpan, photoId, archivedAt, createdAt, updatedAt",
  "path": [ { "id": "7d0a6c1e-...", "name": "Office", "kind": "room", "code": "6M4K2P" }, { "id": "0c4e9b52-...", "name": "Shelf A", "kind": "shelf", "code": "T8W3NC" }, { "id": "5506f9e9-...", "name": "Box 01", "kind": "box", "code": "19T337" } ],
  "ancestors": [ { "id": "7d0a6c1e-...", "name": "Office", "...": "..." }, { "id": "0c4e9b52-...", "name": "Shelf A", "...": "..." } ],
  "pathText": "Office / Shelf A / Box 01",
  "children": [ { "id": "d14112d4-...", "name": "A1", "code": "AFKAPV", "...": "..." } ],
  "grid": {
    "id": "5506f9e9-...", "name": "Box 01", "code": "19T337",
    "rows": 1, "cols": 2,
    "compartments": [
      { "id": "d14112d4-...", "name": "A1", "code": "AFKAPV", "rowIdx": 0, "colIdx": 0, "rowSpan": 1, "colSpan": 1,
        "items": [ { "itemId": "2751225d-...", "locationId": "d14112d4-...", "name": "Hex screw", "spec": "M3×8", "qty": 7, "totalQty": 7, "minQty": 20, "minQtyInForce": 20, "state": "low" } ] },
      { "id": "214161f2-...", "name": "B1", "code": "J88A4J", "rowIdx": 0, "colIdx": 1, "rowSpan": 1, "colSpan": 1, "items": [] }
    ],
    "uncovered": [],
    "items": []
  }
}
```

For a place with no grid, `grid` is `null`.

A **bin grid's** `grid` is told apart by `gridKind: "bins"` and `cellsPerUnit: 2`. It carries the place's `id`, `name` and `code`; `rows` and `cols` (cells) and `across` and `deep` (units, so 18 × 12 cells is 9 across and 6 deep, and a grid ending in half a unit is 9.5); `bins`, the bins on the grid row by row; `free`, the cells (`{rowIdx, colIdx}`) no bin covers; `freeUnits`, the free space in units of area (4 free cells make 1, so halves are decimals: 26.5); `offGrid`, the bins in the place that have no position (lifted out, or there before the grid); `items`, the items stocked on the place itself; `newBinHeight`, the height a new bin starts with (the newest bin's in this place or, while it has none, in any bin grid; `null` when there is none or it has none recorded); `nextBinNumber`, the number the next bin is named with (one more than the highest "Bin <n>" any child of the place has, a removed bin's too); and, for a reader written for organiser boxes, `compartments: []` and `uncovered: []`, which are always empty here. Each bin has its `id`, `code`, `name`, `parentId`, `archived`, `heightUnits`; its position and size in **cells** (`rowIdx`, `colIdx`, `rowSpan`, `colSpan`; `rowIdx` and `colIdx` are `null` off the grid) and in **units** (`col`, `row`, `across`, `deep`); `place`, the position in words (`A1-A5`, `B2, right half`, `D3-E4, left half of E`; `null` off the grid); `size` (`1×5`, `0.5×1`); and `items`, what is in the bin and in any place inside it (a part in two of them is one entry with the sum). A removed (archived) bin is not listed.

```json
{
  "id": "5d2a...", "name": "Drawer 2", "code": "R4T9XW", "kind": "drawer", "heightUnits": null,
  "grid": {
    "id": "5d2a...", "name": "Drawer 2", "code": "R4T9XW", "gridKind": "bins", "cellsPerUnit": 2,
    "rows": 12, "cols": 18, "across": 9, "deep": 6,
    "bins": [
      { "id": "a1c3...", "code": "Q7M2KD", "name": "Bin 1", "parentId": "5d2a...", "archived": false,
        "rowIdx": 0, "colIdx": 0, "rowSpan": 10, "colSpan": 2, "col": 0, "row": 0, "across": 1, "deep": 5,
        "place": "A1-A5", "size": "1×5", "heightUnits": 6,
        "items": [ { "itemId": "2751...", "name": "2.5 mm hex driver", "spec": null, "qty": 1, "totalQty": 1, "minQty": null, "minQtyInForce": null, "state": "ok" } ] }
    ],
    "free": [ { "rowIdx": 0, "colIdx": 2 }, "..." ], "freeUnits": 49, "offGrid": [], "items": [],
    "newBinHeight": 6, "compartments": [], "uncovered": []
  }
}
```

### `PATCH /locations/{idOrCode}` (write)

Renames a place, edits its notes (`null` clears) or changes its `sort`. For a box it also takes `heightUnits`: a whole number from 1 to 30 (units of 7 mm), or `null` to clear it. A height that is not a whole number from 1 to 30 is `400` (`A height is a whole number of units of 7 mm, 1 to 30.`, in `details.issues`); a place that is not a box is `400` (`Only a bin has a height.`); an archived box is `409`. The height and the other fields are written together or not at all, and a height writes no stock movement and moves nothing. Answers with the place.

```sh
curl -X PATCH https://bindex.example.com/api/v1/locations/19T337 \
  -H "Authorization: Bearer bdx_..." -H "Content-Type: application/json" \
  -d '{"name": "Fasteners box"}'
```

```json
{ "id": "5506f9e9-...", "name": "Fasteners box", "code": "19T337", "...": "..." }
```

### `DELETE /locations/{idOrCode}` (write)

Deletes a place and everything beneath it, but only when nothing in that subtree has a stock row, any stock history or a stock check (the cells a merge hid count: a used one blocks deleting its box). Otherwise `409`. A place's photos and lists of loose contents are deleted with it; they never block a delete. A compartment that covers hidden cells (`A3-B4 covers the hidden cells B3, A4 and B4. Split it first.`) and a hidden cell itself (`B3 is part of A3-B4. Split A3-B4 first`) are refused with `409`. The `message` names what blocks it, the place's own reasons first and then the places inside it, and ends with the next step that works:

- A blocker is described as "it holds stock" (a quantity above 0), "it has an item assigned to it" (a stock row at quantity 0), "it has stock history", "it has a stock check" or, for a bin of a Gridfinity grid, "it has a printed label" (a print that was not cancelled: the printed code must keep opening the bin, so it is archived, never deleted; a drawer holding such a bin is refused the same way). Organiser boxes and other places with a printed label are deleted as before. **A limit:** the guard looks at the bin's parent as it is now. A bin whose label was printed and that was then moved to a plain place, or whose drawer's grid was removed after it was lifted off, is a plain box again and is deleted like any box that never held stock; its printed code then opens nothing. The place itself is not counted among the places inside it: `it has a stock check, and 1 place in it has stock history (Box 05 / A1)`.
- The places inside are listed by path, the first 5, then `; ...`. When they differ, the message names every reason found: `3 places in it hold stock, have stock history or have an item assigned to them (Office / A; Office / B; Office / C)`.
- Only an assigned item blocks it: `Move the item assigned to it to another place first, then it can be deleted.`, with ` Or archive it instead.` added when archiving would work. (There is no "unassign" button in the app. A quantity-0 item is taken off a place by moving it elsewhere: Move on the item page, or the Where field in its edit form. Over the API it is `POST /stock/unassign`.)
- Stock is on hand: `Move the stock out first, then archive it.` For a compartment: `Move the stock out first. A compartment that has been used stays part of its box and can be left empty.`
- Only history or a stock check blocks it: `Archive it instead.` For a compartment: `A compartment that has been used stays part of its box and can be left empty. The whole box can be archived.`, or `... To archive the whole box, empty it first.` when a place in the box holds stock. A place that is archived already: `It is already archived, so it stays out of the way.`

`details` has four fields:

| Field | Meaning |
|---|---|
| `archive` | Boolean. Archiving would work now: the place is not a compartment, is not archived, and has no stock on hand in it or below it. |
| `next` | What will really work: `unassign` (only assigned items block it), `move-stock`, `archive` (history, a stock check or a printed bin label blocks it), `stays` (a used compartment stays part of its box) or `none`. |
| `stockOnHand` | Boolean. Stock is on hand in the place or below it. |
| `locations` | The ids of up to 20 blocking places, the place itself first when it blocks. |

```json
{ "error": { "code": "conflict", "message": "Cannot delete \"Outer\": 1 place in it holds stock and has stock history (Outer / Inner). Move the stock out first, then archive it.", "details": { "archive": false, "next": "move-stock", "stockOnHand": true, "locations": ["5506f9e9-..."] } } }
```

```json
{ "deleted": true, "locationsRemoved": 3 }
```

### `POST /locations/{idOrCode}/move` (write)

Moves a place under another. `{"parentId": <id or code>}`, or `{"parentId": null}` for the top level. A place cannot move inside itself or anything it contains (`409`), and a compartment cannot leave its box (`400`).

```sh
curl -X POST https://bindex.example.com/api/v1/locations/19T337/move \
  -H "Authorization: Bearer bdx_..." -H "Content-Type: application/json" \
  -d '{"parentId": "R4T9XW"}'
```

```json
{ "id": "5506f9e9-...", "parentId": "9b0d8c27-...", "name": "Box 01", "...": "..." }
```

### `POST /locations/{idOrCode}/archive` and `/unarchive` (write)

Archiving hides a place and everything under it from default views. It is refused (`409`) while anything in the subtree holds stock (a quantity above 0; a row at 0 does not count), and for a compartment (`400`: archive its box, which is possible once no place in the box holds stock). The `409` message names the places that hold the stock and ends with a full stop and the next step: `Cannot archive "<name>": <reasons>. Move the stock out first.` For example `Cannot archive "Office": 1 place in it holds stock (Office / Box 01 / B2). Move the stock out first.` A reason is `it holds stock` (when the place itself holds it), `1 place in it holds stock (<path>)` or `N places in it hold stock (<path>; <path>; ...)`, joined with `, and `; at most 5 paths are named. `details.locations` holds the ids of up to 20 places that hold stock, **in the same order as the places the message names**: this place first when it holds stock itself, then the places beneath it sorted by path. Unarchiving needs the parent not to be archived, and a hidden compartment cannot be unarchived (`409`: `B3 is part of A3-B4. Split A3-B4 to bring it back.`). Both answer with the place; `archivedAt` is set or `null`.

### `POST /locations/{boxIdOrCode}/merge` (write)

Merges a rectangle of cells into one compartment: `{"rowIdx", "colIdx", "rowSpan", "colSpan"}`. The top-left compartment survives with its code, takes the rectangle's span and is renamed to the range (a name you typed is kept). The others are **hidden, not deleted**: they keep their codes, names and history, are marked archived at the database's `now()` (the time of the merge's stock movements, which is how a split finds the cells one merge hid) and no longer hold stock. Whatever they held moves into the survivor with ledger moves (reason `move`, note `Merged into A3-B4`), whole, so a part held in two of the cells is one row there; a 0 row ("lives here, empty") moves as a 0 row. Cells that both hold parts are merged like any other. A merged compartment inside the rectangle is hidden with its span, and its own hidden cells stay hidden.

The answer is the merged compartment's fields (as before) plus two:

- `hidden`: the compartments this merge hid, `[{ "id", "code", "name" }]`.
- `undo`: what takes the merge back while nothing in the compartment has changed, `{ "split": { "compartmentId", "placements": [{ "itemId", "cellId", "qty" }] } }`. Per part it says what the top-left compartment held before (to it), what each other cell gave (to that cell) and every 0 home (qty 0, in the cell it was in). Send it to the split below as it is.

Refused with `409` while an open stock check covers the box (its scope is the box, a place above it or one of its compartments, or it has a line on one of them): `A stock check of Shelf A is open and covers Box 01. Finish or abandon it, then merge.` (`details.checkId` is the check). Also `409` for an archived box or a box inside an archived place (`Box 01 is archived. Unarchive it before changing its compartments.`), a merged compartment the rectangle cuts through, a cell with no compartment, a new name that a hidden cell already has, and (very rarely) another change to the box saved at the same moment (`Another change to Box 01 was saved at the same moment. Try again.`, `details.reason` `clock`; nothing was changed); `400` for fewer than two cells, a rectangle outside the grid and a place that is not an organiser box with a grid.

```sh
curl -X POST https://bindex.example.com/api/v1/locations/19T337/merge \
  -H "Authorization: Bearer bdx_..." -H "Content-Type: application/json" \
  -d '{"rowIdx": 0, "colIdx": 0, "rowSpan": 1, "colSpan": 2}'
```

```json
{
  "id": "d14112d4-...", "name": "A1-B1", "rowIdx": 0, "colIdx": 0, "rowSpan": 1, "colSpan": 2, "...": "...",
  "hidden": [ { "id": "7c0e2a51-...", "code": "B7QK2M", "name": "B1" } ],
  "undo": { "split": { "compartmentId": "d14112d4-...", "placements": [
    { "itemId": "3f2b8c1a-...", "cellId": "d14112d4-...", "qty": 20 },
    { "itemId": "9a6d4e07-...", "cellId": "7c0e2a51-...", "qty": 132 }
  ] } }
}
```

### `POST /locations/{compartmentIdOrCode}/split` (write)

Splits a merged compartment. The body may be empty or carry `placements`: `[{ "itemId", "cellId", "qty" }]`, where each part goes. The compartment goes back to the span it had before the latest merge that made it, and the cells that merge hid are unhidden at their own spans, with their own codes and names (a merge over a merged compartment comes back as it was: splitting D3-F4 gives D3, D4 and E3-F4, and splitting E3-F4 then gives its own cells). A cell no compartment covers after that gets a new compartment with a new code. A compartment merged before cells were hidden has none to bring back: it becomes its top-left cell and the others are new, with new codes, as it always did.

What the compartment holds goes to the cells the split brings back (itself and the ones it unhides; never a new cell). With `placements`, each part goes where they say: every part in the compartment must be placed, once per cell, in whole numbers of 0 or more, and a part's quantities must add up to what the compartment holds of it (`400` with `details.reason: "placements"` and the part's name otherwise, and nothing changes: this is also how an undo is refused after a part changed). Without `placements`, each part goes whole to the cell that gave most of it (the top-left cell counts with what it held before the merge), and a part nothing moved stays in the top-left cell. Parts leave with ledger moves (note `Split from A3-B4`) and a 0 placement inserts a 0 row.

The answer:

- `compartments`: everything the split left, row by row (the compartment itself, the cells brought back and the new ones).
- `restored`: the hidden cells it brought back, `[{ "id", "code", "name" }]`.
- `created`: the cells that got a new compartment and a new code, same shape.
- `moved`: the parts that left the compartment, `[{ "itemId", "cellId", "qty" }]`.
- `undo`: `{ "merge": { "rowIdx", "colIdx", "rowSpan", "colSpan" } }`, a merge of the same rectangle.

The same `409` refusals as the merge apply (an open check says `... then split.`), and a hidden cell cannot be split (`409`, naming the compartment that covers it).

```json
{
  "compartments": [ { "name": "A1", "...": "..." }, { "name": "B1", "...": "..." } ],
  "restored": [ { "id": "7c0e2a51-...", "code": "B7QK2M", "name": "B1" } ],
  "created": [],
  "moved": [ { "itemId": "9a6d4e07-...", "cellId": "7c0e2a51-...", "qty": 132 } ],
  "undo": { "merge": { "rowIdx": 0, "colIdx": 0, "rowSpan": 1, "colSpan": 2 } }
}
```

### `POST /locations/{boxIdOrCode}/resize` (write)

Changes an organiser box's grid: `{"rows": 3, "cols": 3}`. A drawer, shelf or other place with a Gridfinity grid is `400` (`Drawer 2 is a bin grid; resize it with POST /locations/{place}/grid/resize.`). Growing adds compartments; shrinking removes those past the edge, but only if none has been used and no merged compartment straddles the edge. A merged compartment counts with the cells it hid: past the new edge it is removed (with them) only when none of them was ever used, and one that straddles the edge is refused (`Split it first`). This route does not ask before it shrinks a grid: the question is a sheet of the app, and a script that shrinks a grid means it.

```json
{
  "box": { "id": "5506f9e9-...", "gridRows": 3, "gridCols": 3, "...": "..." },
  "added": [ { "name": "A2", "...": "..." } ],
  "removed": []
}
```

### `POST /locations/{placeIdOrCode}/grid` (write)

Gives a drawer, shelf or other place a Gridfinity grid. The body is `{"across": 9, "deep": 6}` in units of 42 mm, whole or half (`9.5`): 1 to 24 across and 1 to 12 front to back. Every box already in the place that is not archived and has the footprint of one cell takes one unit (2 × 2 cells), off the grid: a box made in the drawer before its grid would otherwise read, in cells, as a 0.5 × 0.5 bin. `201` with the place (`id`, `code`, `name`, `kind`, `rows` and `cols` in cells, `across` and `deep` in units, `cellsPerUnit: 2`), `arrived` (the ids of the boxes that took one unit) and `undo`, `{ "removeGrid": true }` (`DELETE` below, which works while no bin is on the grid).

Refused with `400`: an organiser box (`Box 01 is an organiser box; change its compartments with Merge or split.`), a room, a cabinet or a plain box (`A grid goes on a drawer, a shelf or another flat place.`), a size outside the limits or a number that is not a multiple of 0.5 (`Positions and sizes are in units of 42 mm, in steps of 0.5.`). `409` for a place that has a grid (`Drawer 2 already has a grid.`), an archived place and a place inside an archived place (`Drawer 2 is archived. Unarchive it first.`).

```sh
curl -X POST https://bindex.example.com/api/v1/locations/R4T9XW/grid \
  -H "Authorization: Bearer bdx_..." -H "Content-Type: application/json" \
  -d '{"across": 9, "deep": 6}'
```

```json
{ "id": "5d2a...", "code": "R4T9XW", "name": "Drawer 2", "kind": "drawer", "rows": 12, "cols": 18, "across": 9, "deep": 6, "cellsPerUnit": 2, "arrived": [], "undo": { "removeGrid": true } }
```

### `DELETE /locations/{placeIdOrCode}/grid` (write)

Takes the grid off a drawer, shelf or other place. `409` while any bin has a position on it (`Lift the bins off the grid first: 12 bins sit on it.`); an organiser box is `400`. The children's spans are left as they are (nothing reads the spans of a box in a plain place, and the next grid keeps them as one unit). The answer is the place (`rows`, `cols`, `across` and `deep` are `null`) and `undo`, `{ "addGrid": { "across": 9, "deep": 6 } }`.

### `POST /locations/{placeIdOrCode}/grid/resize` (write)

Changes a Gridfinity grid's size: `{"across": 10, "deep": 6, "at": {"cols": "left", "rows": "front"}}`, in units, whole or half. `at` says where the change is made (`cols`: `right` or `left`, `rows`: `front` or `back`; each defaults to `right` and `front`). At the right or the front nothing moves. At the left or the back every bin is shifted by the same amount, keeping its name, code and stock, so growing by a unit at the left puts every bin one column to the right. **A change of half a unit is made only at the right or the front**, because units are counted from the back-left corner: at the left or the back it is `400` (`A half unit can be added or removed only at the right or the front. Choose Right, or add a whole unit at the left.`, or `... Choose Front, or add a whole unit at the back.`). Shrinking is `409` while a bin sits in, or straddles, a line that would go (`Cannot shrink to 8 × 6: Bin 8 and Bin 12 sit in column I. Move or lift them out first.`). An organiser box is `400`. The answer is the place, as above, and `undo`: `{ "resizeGrid": { "across", "deep", "at" } }` (send it back to this route as the body), or `null` when the size did not change.

### `POST /locations/{placeIdOrCode}/bins` (write)

Changes the bins of a Gridfinity grid. The body is `{"changes": [...]}` (at most 500), applied in order **in one transaction**: if any change is refused, none is written. A change is an object with an `op` and, depending on it:

| `op` | Fields | What it does |
|---|---|---|
| `add` | `rect`, optional `name`, optional `heightUnits` | Makes a box at `rect`, named `Bin <n>` (one more than the highest number any child of the place uses, archived ones too) or `name`, with a short code. |
| `place` | `binId`, `rect` | Sets the bin's position and size: puts a lifted-out bin back, moves it, or changes its size. |
| `moveTo` | `binId`, `parentId`, optional `rect`, optional `size` | Moves the bin under another place (`null` for the top level). With `rect`, and a target that has a Gridfinity grid, it is placed there at the size of `rect`; without, it is off the grid. A box arriving with a 1 × 1 cell footprint from a place that is not a bin grid takes one unit, unless `size` (`{across, deep}`, units) names the footprint it lands with instead; `size` and `rect` together are `400`. When a move changes the bin's footprint (the arrival rule, a `rect` of another size, a `size`) and the bin was not on a grid, its `undo` carries `size`, the footprint it had, so it goes back as it was. Refused while an open stock check covers the old or the new place. |
| `liftOut` | `binId`, optional `size` | Clears the position; the bin stays in the place with its stock. `size` (`{across, deep}`, units) is the footprint it keeps off the grid; undo answers use it. |
| `remove` | `binId`, optional `size` | Archives the bin (never deletes it) and clears its position; its label still opens it. Refused while it holds stock above 0 (`Bin 1 still holds 2.5 mm hex driver. Put it in another bin first.`) or an open stock check covers it. `size` is the footprint it keeps while removed (undo answers use it). |
| `restore` | `binId`, optional `rect`, optional `ifTaken`, optional `size` | Brings a removed bin back, at `rect` when given; `size` is the footprint it has when it comes back off the grid. Refused while an open stock check covers the drawer (`A stock check of Drawer 2 is open. Finish or abandon it, then put the bin back.`), as a remove is. When those units are taken, `ifTaken: "offGrid"` (the default) leaves it off the grid and says so in `notes`; `"refuse"` is `409`. |
| `delete` | `binId` | Deletes a bin that has no stock row, movement, check line or check, no photo, no list of loose contents, no place inside and no printed label (a cancelled print does not count). It is for the undo of an add; anything else is `409` (`Bin 1 is in use now. Lift it out or remove it instead.`). |
| `setHeight` | `binId`, `heightUnits` | Sets the height (1 to 30) or clears it (`null`). Writes no movement and no position. |

A position is `rect`: `{ "col", "row", "across", "deep" }` in **units of 42 mm** from the back-left corner, 0-based, each a multiple of 0.5 (a bin 1 across and 5 deep at the back-left is `{"col": 0, "row": 0, "across": 1, "deep": 5}`; the right half of unit F3 is `{"col": 5.5, "row": 2, "across": 0.5, "deep": 1}`). Anything else is `400` (`Positions and sizes are in units of 42 mm, in steps of 0.5.`), a rectangle outside the grid is `400` (`A1-A7 does not fit: the grid is 6 units front to back.`), and a bin over another is `409` (`Bin 4 does not fit at D4-E5: Bin 3 is in the way.`); a negative position or a size of 0 is `400` in units (`A position is 0 units or more, in units of 42 mm.`, `A size is more than 0 units, in units of 42 mm.`); a grid one unit across or deep says `1 unit`, not `1 units`. Several changes in one call see each other, and every position that changes is cleared before any is set, so two bins can swap places in one call. `heightUnits` is a whole number from 1 to 30 or `null`. An organiser box is `400` (`Box 01 is an organiser box; change its compartments with Merge or split.`), a place with no grid is `400` (`Drawer 2 has no grid. Add a grid first.`), an archived place is `409`. Two requests at once cannot leave a bin outside the grid or two over one cell: the loser is refused, with `That place on the grid is taken now; try again.` (`409`) if the database's index is what caught it. Every body is a strict object, so a misspelt field is `400`.

The answer is `{ "gridId", "bins", "notes", "undo" }`:

- `bins`: every bin the changes touched, as it is now, in the shape of a bin above (without `items`), cells and units.
- `notes`: things to tell the owner that are not errors, such as `D4-E5 is taken now, so Bin 4 stays off the grid.`
- `undo`: the exact reverse, in the same units, in the order to apply it; **send it back as `changes`** to this route on the same place and the grid, the bins' stock and the ledger are as they were. An undo that cannot be exact is refused rather than made inexact (a removed bin whose old units are now taken: `D4-E5 is taken now, so Bin 4 cannot go back there.`; the undo of an add after the bin was used or labelled: `Bin 1 is in use now. Lift it out or remove it instead.`). A `delete` has no undo (`[]`).

```sh
curl -X POST https://bindex.example.com/api/v1/locations/R4T9XW/bins \
  -H "Authorization: Bearer bdx_..." -H "Content-Type: application/json" \
  -d '{"changes": [{"op": "add", "rect": {"col": 0, "row": 0, "across": 1, "deep": 5}, "heightUnits": 6}]}'
```

```json
{
  "gridId": "5d2a...",
  "bins": [ { "id": "a1c3...", "code": "Q7M2KD", "name": "Bin 1", "rowIdx": 0, "colIdx": 0, "rowSpan": 10, "colSpan": 2, "col": 0, "row": 0, "across": 1, "deep": 5, "place": "A1-A5", "size": "1×5", "heightUnits": 6, "...": "..." } ],
  "notes": [],
  "undo": [ { "op": "delete", "binId": "a1c3..." } ]
}
```

### `POST /locations/{boxIdOrCode}/compartments` (write)

Adds a compartment where a cell has none (for example after one was deleted). `rowIdx` and `colIdx` are required; `rowSpan` and `colSpan` default to 1; `name` and `notes` are optional. `409` if it overlaps another compartment or the box is archived (or inside an archived place). `201` with the new place.

### `GET /locations/{idOrCode}/contents` (read)

What is stored in a place: one row per stock row, with the exact place's path, **from the top of the tree** (`path` is the list of places, root first, and `pathText` is the same as one line). `qty` is the quantity in that place; `totalQty` is the item's total in every place; `state` (`ok`, `low` or `out`) is the item's own, its `totalQty` against its `minQtyInForce`, as Inventory shows it, so a row that holds 0 of an item that is in stock elsewhere is not `out`. `recursive=true` includes everything beneath it (archived places left out unless `includeArchived=true`). The rows are by name, then, for items of one name, by size, then by where the stock is.

```sh
curl "https://bindex.example.com/api/v1/locations/19T337/contents?recursive=true" -H "Authorization: Bearer bdx_..."
```

```json
{
  "items": [
    { "itemId": "2751225d-...", "name": "Hex screw", "spec": "M3×8", "kind": "part", "unit": "pcs", "qty": 7, "totalQty": 7, "minQty": 20, "minQtyInForce": 20, "state": "low",
      "locationId": "d14112d4-...", "pathText": "Office / Shelf A / Box 01 / A1",
      "path": [ { "name": "Office", "...": "..." }, { "name": "Shelf A", "...": "..." }, { "name": "Box 01", "...": "..." }, { "name": "A1", "...": "..." } ] }
  ],
  "nextCursor": null
}
```

### `GET /codes/{code}` (read)

What a label's code points at. This is what a scanner does.

```sh
curl https://bindex.example.com/api/v1/codes/afkapv -H "Authorization: Bearer bdx_..."
```

```json
{ "code": "AFKAPV", "type": "location", "location": { "id": "d14112d4-...", "name": "A1", "pathText": "Office / Shelf A / Box 01 / A1", "path": [ { "name": "Office", "...": "..." }, { "name": "Shelf A", "...": "..." }, { "name": "Box 01", "...": "..." }, { "name": "A1", "...": "..." } ], "...": "..." } }
```

For an item code, `type` is `"item"` and `item` holds the full item. `404` when nothing carries the code.

## Loose contents

Things a place holds that are not counted: one photo and a list of names (design-spec amendment 42). A compartment has none. Loose contents are not stock: no quantity, no movement, no line in a stock check, nothing on a label. The photo is the place's `photoId`: set it with `POST /photos` and `replace=true`, remove it with `DELETE /locations/{idOrCode}/photo`.

### `GET /locations/{idOrCode}/loose-contents` (read)

```json
{ "locationId": "...", "lines": ["Power bank", "USB sticks"], "rev": 3,
  "linesUpdatedAt": "2026-11-03T10:12:00.000Z",
  "photo": { "id": "...", "url": "/media/.../full.jpg", "thumbUrl": "/media/.../thumb.webp", "width": 2048, "height": 1536, "addedAt": "2026-11-03T10:05:00.000Z" },
  "suggestion": null, "reading": null, "editable": true }
```

`suggestion` is `{ "names": [...], "note": null, "photoId": "...", "at": "..." }` while a reading of the current photo waits to be reviewed; `note` is null, `too_dark`, `blurred` or `nothing_seen`. A suggestion is never part of `lines` and never found by a search. `reading` is `{ "startedAt": "..." }` while a reading runs. `editable` is false for a compartment, an archived place and a place inside one.

### `PUT /locations/{idOrCode}/loose-contents` (write)

Body `{ "lines": [...], "rev": 3, "reviewed": "..." }` replaces the list. Each line is cleaned (control characters become spaces, runs of spaces one space, trimmed); empty lines and a line equal to an earlier one, ignoring case, are dropped. At most 50 lines of 80 characters. `rev` is the `rev` the list was read at: when the list changed since, the answer is `409` with `details: { "reason": "loose-changed", "rev": 4, "lines": [...] }` and nothing is saved. `reviewed`, optional, is the `at` of the suggestion the new list was made from; when that suggestion still waits, it is cleared. Answer: the new contents. `400` for a compartment and over a limit; `409` "Unarchive Bin 4 to change its photo or list." for an archived place.

### `POST /locations/{idOrCode}/loose-contents/read` (write)

Sends the place's photo to the Anthropic API and keeps the names Claude suggests as the waiting `suggestion`. Nothing else starts a reading. It needs `ANTHROPIC_API_KEY` and the `write` scope, because it spends the account's credit. What is sent: that one photo, reduced to 1568 px on the long edge, without metadata, and a fixed request for plain names of the things in it, never any text, number or name seen in it; nothing else from the inventory. The call waits for the answer, up to a minute, and answers the contents; the suggestion is kept even when the caller has gone. `400` "Take a photo of Bin 4 first."; `409` with `details.reason` `"reading"` while another reading of the place runs (one less than 3 minutes old); `503` `unavailable` with `details.reason` (`disabled`, `bad_photo`, `refusal`, `timeout`, `api`, `invalid`), and `details.credit: true` when Anthropic said the account has no credit.

### `DELETE /locations/{idOrCode}/loose-contents/suggestion` (write)

Dismisses the waiting suggestion. Answer: the contents.

### `DELETE /locations/{idOrCode}/photo` (write)

Removes the place's photo: the row and its files are deleted, unless the photo is also an item's or a draft's (then it is only detached). The list stays. Answer `{ "removedPhotoId": "..." }`, or `{ "removedPhotoId": null }` when the place had no photo.

### `GET /loose-contents` (read)

Query `q` (1 to 200 characters), `locationId` (an id or code: that place and everything beneath it), `limit` (1 to 50, default 20). The places whose list has a line that matches: every word of `q` in the line, the last as a prefix and a plural also finding its singular, as `GET /items` matches a name (`text`), or a line spelled like `q` (`similar`). Archived places and places inside them are left out. Answer `{ "items": [...], "nextCursor": null }`; each hit is `{ "location": { "id", "code", "name", "kind", "path", "pathText", "shortPath" }, "matched": ["Power bank"], "lineCount": 5, "photo": { "id", "url", "thumbUrl", "addedAt" } | null, "match": "text" | "similar" }`, text before similar, then the best match, then shallower places, then the path.

## Stock checks

A stock check is a counting session over one place and everything inside it. Starting one records what the system expects; counting only writes to the check, so it can be interrupted and resumed; nothing touches stock until you commit. A place cannot have two open checks, and neither can a place and one that contains it or sits inside it: two such checks would count the same stock rows.

### `POST /stock-checks` (write)

```sh
curl -X POST https://bindex.example.com/api/v1/stock-checks \
  -H "Authorization: Bearer bdx_..." -H "Content-Type: application/json" \
  -d '{"scopeLocationId": "19T337", "note": "Spring count"}'
```

`201`. The check has a line for every item kept in the place or beneath it, an empty home (0) included, but none for an archived place beneath the scope, nor for a place under one: such a place holds nothing, because a place is archived only when everything in it is at 0. `scopePath` and each group's `path` are the full path from the top of the tree:

```json
{
  "id": "125b477c-9d78-4502-9154-da01b28d9641",
  "scopeLocationId": "5506f9e9-...", "scopePath": "Office / Shelf A / Box 01",
  "status": "open", "note": "Spring count",
  "startedAt": "2026-11-27T11:51:46.804Z", "committedAt": null,
  "lineCount": 2
}
```

A place that is archived, or inside an archived place, cannot be counted: the answer is `409` with `error.details.reason` `"archived"` and `error.details.id` the archived place (the nearest one, when two are archived). The message names it: `Spare box is archived, so its stock cannot be checked. Unarchive it first.` Nothing is written.

If an open check already covers that place, the answer is `409`. `error.details.checkId` is the open check and `error.details.scopeLocationId` is its scope. The open check is either for the same place (the message says so, and a client can resume it) or for a place that contains it or sits inside it (the message says the places overlap; the client should show that check or ask for it to be finished or abandoned first, not resume it silently as if it were this one).

### `GET /stock-checks` (read)

Checks newest first, each with a `summary` (`total`, `counted`, `uncounted`, `differences`, `changedSinceSnapshot`, `adjusted`, `totalAdded` and `totalRemoved`; the last three are always there and are `0` until the check is committed). `differences` means the same as `progress.differences` in `GET /stock-checks/{id}` below: for an open check, the counted lines that commit would write a movement for. `changedSinceSnapshot` counts lines whose stock moved since the snapshot for an **open** check only; it is `0` for a committed or abandoned check, as in `GET /stock-checks/{id}`. `status` is `open`, `committed` or `abandoned`. A `cursor` is opaque and valid whatever the database's date style. `limit` 1 to 100, default 20, and `cursor`.

### `GET /stock-checks/{id}` (read)

The check with its progress and every line grouped by place.

```json
{
  "id": "125b477c-...", "status": "open", "scopePath": "Office / Shelf A / Box 01",
  "progress": { "total": 2, "counted": 1, "uncounted": 1, "differences": 1, "changedSinceSnapshot": 0 },
  "result": { "adjusted": 0, "totalAdded": 0, "totalRemoved": 0 },
  "groups": [
    {
      "locationId": "d14112d4-...", "path": "Office / Shelf A / Box 01 / A1", "code": "AFKAPV", "kind": "compartment",
      "grid": { "name": "A1", "rowIdx": 0, "colIdx": 0, "rowSpan": 1, "colSpan": 1 },
      "lines": [
        { "itemId": "2751225d-...", "itemCode": "Y2SFJW", "itemName": "Hex screw", "itemSpec": "M3×8", "unit": "pcs",
          "locationId": "d14112d4-...", "expectedQty": 7, "countedQty": 6, "countedAt": "2026-11-27T11:51:46.810Z",
          "currentQty": 7, "changedSinceSnapshot": false, "movedSinceCount": 0, "commitQty": 6 }
      ]
    }
  ],
  "...": "..."
}
```

`expectedQty` is the snapshot taken at the start; `currentQty` is the stock now. A line with `changedSinceSnapshot: true` has had movements since the check began. Commit sets a counted line to `commitQty`, not to `countedQty`, and two fields say what that will be:

| Line field | Meaning |
|---|---|
| `movedSinceCount` | Integer. The sum of the deltas of the stock movements of that item and place created after the line's `countedAt`. `0` when the line is not counted, and always `0` when the check is not open. |
| `commitQty` | Integer or `null`. The quantity commit will set for the line: `max(0, countedQty + movedSinceCount)`. `null` for a line that is not counted, and always `null` when the check is not open. |

A line that is not counted is not touched by commit, unless the commit sets `treatUncountedAsZero`, which sets it to 0.

`progress.differences` (and `summary.differences` in the list) counts the lines commit would write a movement for. For an **open** check that is the number of counted lines whose `commitQty` is not their `currentQty`. For a **committed** check it is `result.adjusted`, and for an **abandoned** check it is `0`. It is no longer "the count differs from the snapshot": a count that matched the stock when it was made, with stock moving only afterwards, is not a difference. `changedSinceSnapshot` is unchanged.

### `PUT /stock-checks/{id}/lines` (write)

Records counts on an open check. `lines` holds 1 to 500 entries. Each names an item and a place (ids or codes) and says one of:

| Entry | Meaning |
|---|---|
| `{"itemId", "locationId", "countedQty": 6}` | You counted 6. |
| `{"itemId", "locationId", "countedQty": null}` | Forget the count. |
| `{"itemId", "locationId", "matches": true}` | The place holds what the system says it holds now. See below. |
| `{"itemId", "locationId", "found": true, "countedQty": 3}` | Something turned up where it was not expected; it is added with expected 0. The place must be inside the check's scope, and neither archived nor inside an archived place (`409` otherwise). |

```sh
curl -X PUT https://bindex.example.com/api/v1/stock-checks/125b477c-9d78-4502-9154-da01b28d9641/lines \
  -H "Authorization: Bearer bdx_..." -H "Content-Type: application/json" \
  -d '{"lines": [{"itemId": "Y2SFJW", "locationId": "AFKAPV", "countedQty": 6}]}'
```

```json
{ "lines": [ { "itemId": "2751225d-...", "locationId": "d14112d4-...", "expectedQty": 7, "countedQty": 6, "countedAt": "2026-11-27T11:51:46.810Z" } ] }
```

`matches: true` counts the line as the stock in that place at this moment (`0` when there is no stock row), read in the same transaction, with `countedAt` now. It is **not** the snapshot taken when the check started, so a movement made after the check started is not undone by the commit: 50 in stock, check started, 5 taken out, `matches`, and the commit leaves 45 and writes no movement. The line's `expectedQty` stays as the snapshot. The answer shows the line as counted at that quantity.

Lines are applied in order, each on its own. If one is refused the answer is the error and the earlier lines stay recorded. A closed check is a `409`.

### `POST /stock-checks/{id}/commit` (write)

Writes the counts to the ledger as `count` movements, one per counted line whose stock is not already right, all or nothing. A count describes the place at the moment it was made, so movements recorded after that moment are kept: the stock of a counted line is set to the counted number **plus the movements recorded after that line was counted** (its `commitQty`, never below 0). A line counted 125 when 129 were on hand, after which 2 were taken out, ends at 123, not 125, and a line counted 5 with nothing moved since ends at 5. `{"treatUncountedAsZero": true}` counts every line you did not count as 0 (a line treated as zero has no count to add movements to, so it is set to exactly 0).

```sh
curl -X POST https://bindex.example.com/api/v1/stock-checks/125b477c-9d78-4502-9154-da01b28d9641/commit \
  -H "Authorization: Bearer bdx_..." -H "Content-Type: application/json" -d '{}'
```

```json
{
  "linesCounted": 1, "adjusted": 1, "unchanged": 0,
  "totalAdded": 0, "totalRemoved": 1,
  "changedSinceSnapshot": []
}
```

`linesCounted` is the number of lines compared (counted lines, plus the uncounted ones when treated as zero), `adjusted` those that needed a movement and `unchanged` those that already matched. `changedSinceSnapshot` lists lines whose stock moved while the check was open, with `expectedQty`, `countedQty` and `stockAtCommit` (the stock found at commit, before the line was set). Committing a closed check is a `409`.

### `POST /stock-checks/{id}/abandon` (write)

Closes an open check without changing stock. Answers with the check header (`status: "abandoned"`). The place can then have a new check.

## Intake from a packaging photo

An intake is a draft item built from photos of its packaging. The flow: create a draft, upload photos to it, ask Bindex to read them, fix up the fields, commit. Everything works without a vision key: barcodes are decoded and a store lookup is tried, and anything not found is left for you to type. The name the draft is given is the bag's own words without the size, the pack count and the product code ("M4x10 BHCS Machine Screw (10PCS) - AA175" gives "BHCS Machine Screw" and the spec `M4x10`), or the reading's own short name when the printed line leaves none; it fills only fields that are still empty. Text in another script after the English line (a Chinese line, say) is left out, because the label cannot print it. Without a key the photos are kept with the draft and are not read. You can type the printed product line (or its name, or the code with a name to search by), and [`POST /intakes/{id}/lookup`](#post-intakesidlookup-write) finds the store product and, when the draft's name or spec is empty, fills it from the variant's wording.

### `POST /intakes` (write)

Starts a draft, optionally with fields already known.

| Draft field | |
|---|---|
| `kind` | `part` or `tool` (default `part`). |
| `name`, `spec`, `material`, `category`, `brand`, `notes` | Text. |
| `quantity`, `minQty`, `labelQty` | Whole numbers. |
| `pictureChoice` | As for items. Kept with the draft and given to the item on commit; a tool's is dropped on commit. A stored value this version cannot read is left out of the draft, as any other field that no longer fits. |
| `locationId` | The place's **id** (not a code). The draft keeps it as its place, so a photo flow can start with the place chosen; a place that does not exist or is archived is not refused when the draft is made. When the draft is read, a place that no longer exists, or is archived, is dropped: `locationId` is `null`, as if none had been chosen, and saving the draft as an item (`POST /intakes/{id}/commit`) answers `400` with the issue `choose where it lives`. The web app's own "Take photo" from a place does the same through its action, which leaves out a place that is not usable instead. |
| `primaryPhotoId` | One of the intake's photos. |
| `supplier` | `{supplier, productName, productCode, variantId, url, packQty, priceMinor, currency, imageUrl}`, every field optional. |
| `barcodes` | Barcodes carried to the draft, remembered for the new item when it is saved (at most 20). |
| `barcodeChoices` | Your own ticks: an object from a barcode (any written form) to `true` (remember it) or `false` (do not), at most 40 entries. A barcode with no entry takes its default: every carried barcode and every retail number the photos show is remembered, any other code (a shop's Code 128, say) is not. A patch replaces the whole object. |

```sh
curl -X POST https://bindex.example.com/api/v1/intakes \
  -H "Authorization: Bearer bdx_..." -H "Content-Type: application/json" \
  -d '{"name": "M3 screws", "quantity": 100}'
```

`201`:

```json
{
  "id": "2088ae42-a69c-4875-a997-30cce7840af1",
  "status": "draft",
  "createdItemId": null,
  "draft": { "kind": "part", "name": "M3 screws", "spec": null, "quantity": 100, "minQty": null, "pictureChoice": null, "locationId": null, "supplier": null, "...": "..." },
  "photos": [],
  "extraction": { "status": "idle", "error": null, "startedAt": null, "result": null },
  "storeProposal": null,
  "...": "..."
}
```

Upload photos with [`POST /photos`](#photos) and `intakeId`. `GET /intakes` (read) lists the open drafts, most recently touched first.

### `GET /intakes/{id}` (read)

The draft, its photos (each with the codes decoded from it), the reading's state and the store proposal. `extraction.status` is `idle`, `running`, `done` or `error`. A reading that has been running for over three minutes is reported as interrupted (`error`) and can be started again.

### `PATCH /intakes/{id}` (write)

Changes draft fields. A top-level field replaces the old value (`barcodeChoices` included: send the whole object); `supplier` merges field by field and `"supplier": null` clears it. A barcode that cannot be one is a `400` with the reason.

```sh
curl -X PATCH https://bindex.example.com/api/v1/intakes/2088ae42-a69c-4875-a997-30cce7840af1 \
  -H "Authorization: Bearer bdx_..." -H "Content-Type: application/json" \
  -d '{"spec": "M3 x 8", "locationId": "d14112d4-ae00-4505-a847-e91515e7a79e", "supplier": {"packQty": 100}}'
```

Answers with the intake, as above.

### `POST /intakes/{id}/extract` (write)

Starts reading the photos and answers **`202` at once**, normally with `extraction.status` `"running"` (a very fast reading may already be `done`). The work continues in the background; poll `GET /intakes/{id}` until it is `done` or `error`. When it finishes, barcodes, the vision reading and the store match are in `extraction.result` (every product code the photos offer is tried: the code the reading gives, a code inside the printed product name, and a code in a decoded barcode, and any of them may pick the variant), and the draft is filled in where it was still empty (a reading never overwrites what you typed). The name is the printed product line without its size, pack count and code, in the printed words and case, and only the part of the line the label can print (everything from the first character in a script such as Chinese is left out). It is kept word for word when the label prints it whole: with a size, on the second line and on the third as well when no material is known; with no size, on the first line, which holds fewer characters. A longer name is shortened in this order, stopping at the first that fits: what follows a comma, " for ", " with " or " - "; the material, when it is known and printed in the name; the reading's own `name`, when it fits and uses only words the line prints; then a leading abbreviation such as BHCS with as many of the last whole words as fit. The reading's own `name` is also used when the line leaves none. The spec is the reading's, else the size in the line (a designation such as a bearing's `608-2RS` when it opens the line or the line has no size). When the reading gives no product line (no reading, or one that printed no product name), the matched store variant's name is used in its place, so a store match found from a barcode fills an empty name and spec from the variant's name in the same way. Every value is checked against the draft's limits first: text that is too long is shortened (the name to 200 characters) and an identifier that does not fit (a variant id, an address) is left out, so one odd value never costs you the rest of the draft. A pack size fills `quantity` (parts only; the kind you chose counts, not just the reading's) but never `labelQty`: the label states a quantity only when you set it, because you bag the part. A vision failure ends as `error` with a message, but the barcodes found are kept. The message says why: it is chosen by the kind of failure Anthropic reported (a key it did not accept, a billing problem with the account, a model the key cannot use, photos that were too large, a spend or rate limit, a service that is having trouble, no connection or a timeout) and, for a refusal of the request, a billing problem, a key that is not allowed, an unknown model or any other error, it quotes the reason Anthropic gave ("It said: ..."), cleaned of control characters and cut at 300 characters. The server log has one line for each failure, `[vision] request failed:` with the status, type, error code, request id and the same reason; it never holds the key or request headers. `400` when the draft has no photos.

```json
{ "id": "2088ae42-...", "extraction": { "status": "running", "startedAt": "2026-11-27T12:10:00.000Z", "error": null, "result": null }, "...": "..." }
```

### `POST /intakes/{id}/lookup` (write)

Finds the store product for a link you pasted, or for text you typed, and puts what it finds in the draft's supplier fields. The body has one of two fields:

| Field | What it is |
|---|---|
| `url` | A supplier product link you pasted. Only the configured store (see `storeHost` in [settings](#get-settings-and-put-settings-admin)) is fetched; any other host is a `400`. An `http://` address on the store is looked up over `https://`. The page is read on its own, without the draft's name or size. |
| `query` | Typed text, 1 to 2000 characters. It may be a product address (looked up as a pasted link, but read with the draft's size and pack size), a product code such as `AB012` or `B-AB012` (the two are one code), a printed product line such as `M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012`, or a plain name. When both fields are sent, `query` wins. |

A `400` when neither is sent (`Send a url or a query`).

**What a match fills.** A `matched` answer replaces the draft's supplier details wholesale, and it also fills the draft's `name` and `spec` when they are empty, from the matched variant's name in the same way a reading does: `M4x10 BHCS Machine Screw (10PCS) - AA175` gives the name `BHCS Machine Screw` and the spec `M4x10` (a name the label cannot print whole is shortened as described above). A name or spec that is already there, typed or read, is never replaced; one that an earlier match filled (it still equals what that match's product line gives) is replaced by the new match's. The draft is read again under a lock after the store answers, so a name or spec set while the lookup ran is kept. A `choose` or `none` answer changes nothing; the owner's pick from a `choose` list is applied the same way in the app (the REST API has no separate call for it: `PATCH` the draft's `supplier` with the chosen variant, and set `name` and `spec` yourself).

**How typed text is read.** The text is read against the draft's name, spec and pack size (`supplier.packQty`), as the hints. A code on its own takes its name from the draft, with the spec added. A printed line or a plain name is the name itself: a code inside it is picked out, and a size or pack size in the text beats the draft's. The text itself is never sent to the store: it is matched against Bindex's own index of the store's product handles, taken from its sitemap, and only the pages of the best-ranked products are then fetched (up to three, or up to six when a code is known and none of the first three carries it). On a page with several variants, the one to propose is chosen in this order: the variant id in a pasted address; the variant that carries a code (compared in canonical form); with no code, the one variant whose title names the part's size (narrowed by the pack size), or whose title holds a designation such as a bearing's `6202ZZ` whole; a page with a single variant. The store's "Add All To Cart" bundle variant is never offered. When nothing picks one variant, the owner chooses.

```sh
curl -X POST https://bindex.example.com/api/v1/intakes/2088ae42-a69c-4875-a997-30cce7840af1/lookup \
  -H "Authorization: Bearer bdx_..." -H "Content-Type: application/json" \
  -d '{"query": "AB012"}'
```

For a draft whose name is `Heat-set insert` and whose spec is `M3×5×4`, the code finds the store page by the name and picks the variant that carries it:

```json
{
  "match": {
    "status": "matched",
    "proposal": { "supplier": "Example Store", "productName": "M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012", "productCode": "AB012", "url": "https://store.example.com/products/heat-insert-nut?id=41692091023420", "packQty": 20, "priceMinor": 499, "currency": "EUR", "available": true, "...": "..." }
  },
  "intake": { "id": "2088ae42-...", "draft": { "supplier": { "supplier": "Example Store", "productCode": "AB012", "packQty": 20, "...": "..." }, "...": "..." }, "...": "..." }
}
```

`match.status` is:

- `matched`: the draft's supplier fields are replaced with what the page knows. A field the page does not know is cleared, so pasting a different product never keeps the code, price or image of the earlier link. The proposal carries the variant's own image when the page names one.
- `choose`: several products or variants fit. `match.choices` lists each page (`url`, `handle`, `productName`, `imageUrl`) with its `variants`; pick one and look up its `url`. The draft is not changed. The order is meaningful: pages that have a variant whose title names the part's size (compared normalised) come before pages that have none, otherwise the pages keep the order of the ranking, and on each page the variants that name the size come first and the rest follow in the page's order. Nothing is sorted by name or price.
- `none`: nothing was found, and the draft is not changed. `match.reason` says why:

| `reason` | Meaning |
|---|---|
| `name_needed` | The text is a code, and the draft has no name to search by. Give the draft a name, or type the product's name too. If the index already knows a page that carries that code, it is found without a name. |
| `no_candidates` | The index has no product that looks like the name. |
| `index_empty` | The product index has not been loaded yet. Try again in a moment. |
| `store_unreachable` | The store could not be reached: none of the product pages could be fetched, or there is no product index yet to match against. |
| `no_data` | The address is a page on the store with no readable product data. `match.url` holds its cleaned address, which can still be kept as a plain link. |

```json
{ "match": { "status": "none", "reason": "name_needed" }, "intake": { "id": "2088ae42-...", "...": "..." } }
```

An address that cannot be looked up is an error and not a `none`: `400` for an address off the store or one that is not a valid address, `404` when the page does not exist, and `503` when the store cannot be reached or answers badly. Typed text, in contrast, answers `none` with `store_unreachable` for a network problem.

### `POST /intakes/{id}/commit` (write)

Turns the finished draft into an item with its photos, stock and supplier link, all or nothing. The ticked barcodes (see `barcodes` and `barcodeChoices` above) are remembered in the same transaction, the carried ones with source `api` and those read from a photo with source `photo`; more than 20 ticked is a `400` ("An item keeps at most 20 barcodes. Untick some before saving.") and nothing is saved. `201` with the full item. A draft that is not ready is a `400` and `error.details.issues` lists each missing or wrong field. A draft that was already saved or discarded is a `409`.

### `DELETE /intakes/{id}` (write)

Discards a draft. Idempotent; answers with the intake (`status: "discarded"`). Its photos are detached and become eligible for removal by housekeeping once they are more than 30 days old, counted from the upload, not from the discard (an old photo can therefore go within the hour; there is no separate detached-at time). A saved draft cannot be discarded (`409`).

## Photos

Photos are handled by their own endpoint because they are uploaded as multipart form data and are larger than a JSON body. They are private: viewing needs a session or a `read` token.

### `POST /photos` (write)

Multipart form data with a `file` field (JPEG, PNG or WebP, up to 15 MB; iPhone HEIC is refused with a message on how to export JPEG) and optional `kind` (`packaging`, `item`, `location`, `other`), `itemId`, `locationId` or `intakeId` to attach it. The server removes metadata (including GPS), rotates by orientation, scales to at most 2048 px and makes a thumbnail. Identical bytes are stored once, and a stored photo is never moved: uploading the same picture for a second item (or place) answers `409` with `error.details` naming the existing attachment (`photoId`, `itemId`, `locationId`, `intakeId`), and the first owner keeps its photo. An intake refuses a picture that already belongs to an item, a place or another open draft in the same way. Uploading it again for the same target is fine.

`replace=true` with `locationId` (and no `itemId` or `intakeId`) makes the photo the place's photo, `photoId` of the place. The photo it replaces is deleted, row and files, unless it is also an item's or a draft's photo, when it is only detached from the place; the place's waiting suggestion (see Loose contents) is cleared. The answer adds `replacedPhotoId`. A photo uploaded for a place only (a `locationId` and no `itemId` or `intakeId`), with or without `replace`, is not read for barcodes or QR codes (a code on a letter or a card in the drawer is not kept): its `decoded` is always `[]`. A compartment is `400` ("A compartment has no photo of its own. Give its box one."), an archived place, or one inside an archived place, `409`. `replace` without a `locationId`, with an `itemId` or `intakeId`, or with a `kind` other than `location` is `400` ("replace takes a locationId and nothing else").

```sh
curl -X POST https://bindex.example.com/api/v1/photos \
  -H "Authorization: Bearer bdx_..." \
  -F "file=@box-label.jpg" -F "intakeId=2088ae42-a69c-4875-a997-30cce7840af1"
```

`201` for a new photo, `200` when the same bytes were already stored:

```json
{
  "id": "7c1d5e2a-8f3b-4a60-9d14-2b6e0f9a1c33",
  "url": "/media/7c1d5e2a-8f3b-4a60-9d14-2b6e0f9a1c33/full.jpg",
  "thumbUrl": "/media/7c1d5e2a-8f3b-4a60-9d14-2b6e0f9a1c33/thumb.webp",
  "width": 1600,
  "height": 1200,
  "decoded": [ { "format": "EAN13", "text": "5012345678962" } ]
}
```

`decoded` lists the barcodes and QR codes found in the picture. The URLs are paths on the same host.

### `GET /media/{photoId}/full.jpg` and `/media/{photoId}/thumb.webp` (read)

The image bytes. A session cookie or a bearer token with the `read` scope is required (`401` without one, `404` for an unknown photo). The response carries an `ETag` and `Cache-Control: private, no-cache`: a client may keep a copy but must revalidate on every view with `If-None-Match`, so a signed-out or deleted photo is never shown from a cache. A revalidation that matches answers `304` with no body.

## Part pictures

Bindex draws a picture of each standard part it can recognise: a screw, nut, washer or heat-set insert, a dowel pin, a round magnet, a smooth ball spring plunger or a self-tapping screw whose head is named (see [architecture.md](architecture.md#pictures-of-parts)). The picture comes from the server, which draws it from the published dimensions of the standard or, where none exists (a magnet, a plunger, a self-tapping screw), from catalogue tables or the size in the name, so the dimensions are for drawing and not for engineering.

### `GET /part-pictures` (read)

One picture, as a WebP image with transparency. A session cookie or a bearer token with the `read` scope is required (`401` without one). All parameters are in the query string and all are checked; unknown parameters are refused.

| Parameter | Meaning |
|---|---|
| `v` | The drawing version, currently `2`. Any other value is refused. The page builds the address, so it always has the right one. |
| `type` | `bhcs` (button head, ISO 7380-1), `shcs` (socket head, ISO 4762), `fhcs` (countersunk, ISO 10642), `nut` (ISO 4032), `washer` (ISO 7089), `insert` (heat-set insert), `squarenut` (square nut, DIN 562 and DIN 557), `washerdim` (a flat washer with its own outside diameter and thickness), `dowel` (parallel pin, ISO 2338), `magnet` (round neodymium magnet), `plunger` (smooth ball spring plunger), `btbhcs` and `btshcs` (a self-tapping screw for plastics with a button head or a low socket cap head) or `nylocnut` (a nylon-insert lock nut, DIN 985). |
| `thread` | `M2`, `M2.5`, `M3`, `M4`, `M5`, `M6`, `M8` or `M10`. Required for `bhcs`, `shcs`, `fhcs`, `nut`, `washer`, `insert`, `squarenut`, `washerdim` and `nylocnut` (for `nylocnut` only `M3`, `M4`, `M5`, `M6`, `M8` or `M10`; `M2` and `M2.5` are refused with `400`). Not allowed, and refused with `400`, for `dowel`, `magnet`, `plunger`, `btbhcs` and `btshcs`, which have no metric thread. |
| `length` | Required for every type but `nut`, `washer`, `squarenut` and `nylocnut`, where it is not allowed. Millimetres. Screws: clamped to 2 to 100 and rounded to half a millimetre. Inserts: 2 to 25. `washerdim`: the thickness, clamped to the thread's range and rounded to 0.1. `dowel`: the length, clamped to the larger of 2 mm and the diameter up to the smaller of 100 mm and 25 diameters, rounded to half a millimetre. `magnet`: the thickness, clamped to 0.5 mm up to the smaller of 20 mm and the diameter, rounded to 0.1. `plunger`: the body length, rounded to 0.1; with `od` it must then be one of the sizes 2x3, 3x4, 4x5 or 5x6 (any other is refused). `btbhcs` and `btshcs`: clamped to 3 to 25 and rounded to half a millimetre. |
| `od` | Required for `insert`, `washerdim`, `dowel`, `magnet`, `plunger`, `btbhcs` and `btshcs`; not allowed for the rest. Millimetres. Inserts: the outside diameter, clamped to the thread plus 0.8 up to three times the thread and rounded to 0.1. `washerdim`: the outside diameter, clamped to the thread's range and rounded to 0.1. `dowel`: the diameter, rounded to 0.1 and then one of 2, 2.5, 3, 4, 5, 6, 8 or 10 (any other value is refused). `magnet`: the diameter, clamped to 2 to 50 and rounded to 0.1. `plunger`: the body diameter, rounded to 0.1 (with `length` it must then be one of the four sizes). `btbhcs` and `btshcs`: the nominal diameter, rounded to 0.1 and then 2, 2.5 or 3 (any other value is refused). |
| `material` | `steel`, `black` or `brass`. `magnet` and `plunger` accept `steel` only, and `btbhcs` and `btshcs` accept `steel` or `black`; any other combination is refused. |
| `size` | One of `40x40`, `44x24`, `64x64`, `96x96`, `120x120`, `160x160`, `256x256`: the size on screen in CSS pixels. `44x24` is the strip in a box map. |
| `ratio` | The device pixel ratio: `1`, `2` or `3`. The picture is drawn at the size times the ratio. |
| `scheme` | `light` (drawn for a white surface) or `dark` (for #17181C). |

```sh
curl "https://bindex.example.com/api/v1/part-pictures?v=2&type=bhcs&thread=M3&length=8&material=steel&size=64x64&ratio=2&scheme=dark" \
  -H "Authorization: Bearer bdx_..." -o screw.webp
```

The answer is `200` with `Content-Type: image/webp`, `Cache-Control: private, max-age=31536000, immutable` and an `ETag`. A request with a matching `If-None-Match` is answered `304` without any drawing. The first request for a picture draws it (a few milliseconds to a few hundred) and stores it; later requests are served from memory or disk. A parameter that is missing, unknown, not in its list or not a plain number is refused with `400` and the standard error body (`validation_error`, `details.field` names the parameter). New pictures are drawn one at a time in a line of at most 200: when it is full the answer is `503` with `Retry-After: 2` and the standard error body, and a picture still waiting when its request is cancelled is not drawn. Ask again shortly; a picture already drawn is never refused.

The address of a dowel pin, magnet, plunger or self-tapping screw has no `thread`: `type=dowel&length=16&od=3&material=steel` (the parameters follow in the order v, type, thread, length, od, material, size, ratio and scheme). The address is built, and a part's type, thread, length and finish are decided, by pure functions in `src/lib/part-picture`: `partDrawing({ name, spec, material, kind })` returns what to draw or `null` (a part that is not recognised gets no picture, never a guess), and `partPictureSet(drawing, { width, height })` returns the displayed size and a `src` and `srcSet` for each colour scheme, for a `<picture>` element. What an item shows is `itemDrawing` in `src/lib/picture-choice/choice.ts`: the owner's chosen picture when the item has one (`pictureChoice`), otherwise `partDrawing`; a tool shows none.

## Labels and printing

### `GET /labels/preview` (read)

The label as the printer would print it. Give exactly one of `itemId` or `locationId` (id or code); `printerId` picks the printer whose resolution is used, the default printer otherwise. `size` is `35x15` (the default) or `50x40` and picks the label: the 50 × 40 mm label has its own layout (the name is its top line), and the answer then has `widthMm` 50 and `heightMm` 40. It needs no setting to preview.

```sh
curl "https://bindex.example.com/api/v1/labels/preview?itemId=Y2SFJW" -H "Authorization: Bearer bdx_..."
```

```json
{
  "svg": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 280 120\">...</svg>",
  "template": "part",
  "size": "35x15",
  "tier": "A",
  "lines": ["M3x8", "HEX SCREW", ""],
  "warnings": [],
  "widthMm": 35, "heightMm": 15, "dpmm": 8
}
```

`advice` is where to stick a bin's 35 × 15 mm label (`Stick it on the bin's label tab, where you see it from above, or on the front wall of a bin 3U or taller.`, or the side-wall sentence for a bin under one unit across) and `null` for every other label. `warnings` says things the owner should know: a line shortened to fit (`Line 1 is too long and was shortened to "..."`), a line that would print blank because ASCII folding leaves nothing printable, a smaller QR code because the address is long, an address too long for the label (then `svg` is `""`), or characters the QR code cannot carry. Printing needs the public address set (see [settings](#get-settings-and-put-settings-admin)), because it is what the QR code points at; without it the answer is a `400` that says so.

### `POST /labels/print` (print)

Prints labels, one job per target. `targets` holds 1 to 200 entries, each an item or a place (id or code) with `copies` (1 to 100, default 1). `printerId` picks a printer; otherwise the default. `size` is `35x15` (the default) or `50x40`, one size for every target of the call. A `50x40` label needs **Print 50 × 40 mm labels too** turned on in Settings, Labels; with it off the answer is a `400` ("50 × 40 mm labels are turned off. Turn them on in Settings, Labels."). A label is only sent to a printer whose roll, as the owner said it in Printer settings, is that size: when none is, or the given `printerId` holds the other roll, the answer is a `409` ("ZD420-203dpi has the 35 × 15 mm roll in, not the 50 × 40 mm roll." with one printer, "No printer has the 50 × 40 mm roll in." otherwise) and nothing is recorded or sent. Bindex never reads the roll from the printer, so on an instance with the setting on, a printer holding the 50 × 40 mm roll refuses its 35 × 15 mm labels with the same `409`. Every job in the answer, in `GET /print-jobs` and in the retry answers has `template` (`part`, `place` or `tool`) and `size`.

```sh
curl -X POST https://bindex.example.com/api/v1/labels/print \
  -H "Authorization: Bearer bdx_..." -H "Content-Type: application/json" \
  -d '{"targets": [{"itemId": "Y2SFJW", "copies": 2}, {"locationId": "AFKAPV"}]}'
```

```json
{
  "ok": true,
  "mode": "stored",
  "printerId": "0c4f8a52-...",
  "warnings": [],
  "jobs": [
    { "id": 41, "status": "sent", "copies": 2, "itemId": "2751225d-...", "template": "part", "size": "35x15", "attempts": 1, "requestedBy": "token:87934d83-...", "sentAt": "2026-11-27T12:20:01.000Z", "error": null, "...": "..." },
    { "id": 42, "status": "sent", "copies": 1, "locationId": "d14112d4-...", "template": "place", "size": "35x15", "...": "..." }
  ]
}
```

`warnings` (an array of strings, empty when there is nothing to say) lists labels that were sent but will not read as the owner expects. Today that is one case: a line that prints blank because the printer's ASCII folding is on and nothing in the line can be printed. Each entry starts with the quoted name of the item or place, for example `"Hex screw": Line 1 has no printable characters with ASCII folding on, so it prints blank. In the printer settings, press “Print character test”; if × ° Ø came out right, turn on “This printer prints × ° Ø correctly”.`, which names the two controls in Settings > Printer. A line that was merely shortened is only reported by the preview. `POST /print-jobs/{id}/retry` and `/print-jobs/retry-pending` answer with the same `warnings` field.

A printer that cannot be reached is **not** an HTTP error: the jobs are recorded with `status: "failed"` and an `error` message, `ok` is `false`, and they wait in the print queue for a retry. Nothing is ever retried by itself, because a retry after a dropped connection could print a label twice. Check `ok`. A target that does not exist, no printer being set up, or no public address are `404` or `400` and nothing is recorded.

To print a storage box and its bags, send one call per size: a printer holds one roll at a time. The app's own sheet does the same, and sends nothing for a size no printer holds.

### `GET /print-jobs` (print)

Print history, newest first. `status` is one status or several separated by commas: `pending`, `sent`, `failed`, `browser`, `cancelled`. `failed,pending` is the waiting queue. `limit` 1 to 200, default 50, and `cursor`.

```sh
curl "https://bindex.example.com/api/v1/print-jobs?status=failed,pending" -H "Authorization: Bearer bdx_..."
```

```json
{
  "items": [ { "id": 43, "status": "failed", "error": "Printer at 192.0.2.10:9100 did not answer", "itemName": "Hex screw", "locationName": null, "printerName": "Bench printer", "attempts": 1, "...": "..." } ],
  "nextCursor": null
}
```

### `POST /print-jobs/{id}/retry` (print)

Sends a failed or waiting label again, rebuilt from the item's current data. Optional body `{"printerId": ...}`. A 50 × 40 mm label is sent again at its size, to a printer that holds that roll (its own printer when it does; otherwise the first that does, the default first), and is refused with the same `409` when none does, or with a `409` while the setting is off; the job is left exactly as it was. A job that was sent, cancelled or printed from the browser is a `409`: print it again from the item. Answers like `POST /labels/print`.

### `POST /print-jobs/retry-pending` (print)

Retries every failed or waiting job of a printer (the default if `printerId` is not given), oldest first, as one write. Answers like `POST /labels/print`; with nothing waiting, `"mode": "none"` and `"jobs": []`. Only the waiting jobs whose size fits the roll the printer holds are taken (with 50 × 40 mm labels off, only the 35 × 15 mm ones); the others stay waiting, and `left` lists them: `"left": [{"size": "50x40", "count": 2}]`, empty when none was left.

### `POST /print-jobs/{id}/cancel` (print)

Drops a failed or waiting job from the queue. A sent job cannot be cancelled (`409`). Answers with the job, `status: "cancelled"`.

## Printers

Everything here needs the `admin` scope, because a printer's host and port decide where this server opens a network connection. Only the owner's browser session can use [`/raw`](#post-printersidraw-session).

A printer is a Zebra-compatible label printer reached over TCP (port 9100 by default).

| Field | |
|---|---|
| `name`, `host` | Required to create. `host` is a host name or IP address with no scheme or port. |
| `port` | 1 to 65535, default 9100. |
| `dpmm` | Dots per millimetre, `8` (203 dpi) or `12` (300 dpi). |
| `labelWidthMm`, `labelHeightMm` | Label size in millimetres. |
| `mediaTracking` | `gap`, `mark` or `continuous`. |
| `darkness` (0 to 30), `speed` (1 to 14) | Or `null` to leave the printer's own setting. |
| `offsetX`, `offsetY` | 0 to 80 dots. |
| `qrYNudge`, `qrMagnification`, `glyphWidthRatio` | Fine layout settings. |
| `asciiFold`, `useStoredFormats` | Booleans. |
| `isDefault` | The first printer is the default. Setting `true` moves the default here; `false` on the default is refused. |

### `GET /printers` and `POST /printers` (admin)

`GET` lists the printers, the default first. `POST` adds one.

```sh
curl -X POST https://bindex.example.com/api/v1/printers \
  -H "Authorization: Bearer bdx_..." -H "Content-Type: application/json" \
  -d '{"name": "Bench printer", "host": "192.0.2.10", "labelWidthMm": 35, "labelHeightMm": 15}'
```

`201`:

```json
{
  "id": "0c4f8a52-6d1e-4b37-8a90-3e5f7c2d1b64",
  "name": "Bench printer", "host": "192.0.2.10", "port": 9100, "dpmm": 8,
  "labelWidthMm": 35, "labelHeightMm": 15, "mediaTracking": "gap",
  "darkness": null, "speed": null, "isDefault": true, "useStoredFormats": true,
  "lastSeenAt": null, "...": "..."
}
```

### `GET`, `PATCH` and `DELETE /printers/{id}` (admin)

`GET` reads one. `PATCH` changes the fields above; those left out stay.

```sh
curl -X PATCH https://bindex.example.com/api/v1/printers/0c4f8a52-6d1e-4b37-8a90-3e5f7c2d1b64 \
  -H "Authorization: Bearer bdx_..." -H "Content-Type: application/json" \
  -d '{"darkness": 20}'
```

`DELETE` removes the printer and its installed-format records (print history stays, with no printer) and answers `{ "deleted": true }`. If it was the default, the oldest remaining printer becomes the default.

### `POST /printers/{id}/test-connection` (admin)

Asks the printer who it is and stores the answer, including its real resolution. An unreachable printer is reported in the result, not as an error.

```json
{ "ok": true, "latencyMs": 12, "model": "ZD421-203dpi", "firmware": "V93.21.34Z", "dpmm": 8, "memoryKb": 65536, "dpmmChanged": false, "warnings": [], "error": null }
```

On failure: `{ "ok": false, "error": "Printer at 192.0.2.10:9100 did not answer", ... }`.

### `GET` or `POST /printers/{id}/status` (admin)

The printer's state in plain English: ready, paused, out of media, head open and so on. An unreachable printer is reported as offline (`reachable: false`), not as an error. The result is stored on the printer.

### `POST /printers/{id}/install-formats` (admin)

Stores the label formats in the printer's flash so a print job is only the text and the QR payload, then reads the directory back to confirm. Optional `{"only": ["BXP1A", ...]}` limits it to some names. `503` if the printer cannot be reached.

```json
{ "formats": [ { "name": "BXP1A", "kind": "part", "tier": "A", "hash": "9f2c..." } ], "verified": true, "bytesFree": 52428800 }
```

### `POST /printers/{id}/verify-formats` (admin)

Compares what the printer holds with what Bindex would install now.

```json
{ "ok": ["BXP1A"], "missing": [], "stale": [], "extra": [], "bytesFree": 52428800 }
```

### `POST /printers/{id}/remove-formats` (admin)

Deletes Bindex's stored formats from the printer, by exact name, never with a wildcard. Other files on the printer are left alone and listed as `extra`.

```json
{ "removed": ["BXP1A"], "extra": [], "directoryAnswered": true }
```

### `POST /printers/{id}/apply-media` (admin)

Sends the label size, tracking mode, speed and darkness. `{"persist": true}` also saves them in the printer.

```json
{ "zpl": "^XA\n^PW280\n^LL120\n...^XZ\n" }
```

### `POST /printers/{id}/calibrate` (admin)

Makes the printer measure its labels and recalibrate its sensors. Answers `{ "sent": true }`.

### `POST /printers/{id}/test-print` and `/glyph-test` (admin)

`test-print` prints the calibration label with the real QR code for your public address. `glyph-test` prints a label showing which special characters the printer's font has. Both are made for the roll this printer holds: with "Print 50 × 40 mm labels too" on and the printer set to the 50 × 40 mm roll (Settings > Printer, Roll in this printer; the API cannot set the roll), they are 50 × 40 mm labels, sent with none of the printer's offsets (`^LH0,0`), like every 50 × 40 mm label; otherwise they are the 35 × 15 mm labels. The roll is read when the request arrives. Optional `{"copies": 1}` (1 to 100). Both answer with the ZPL that was sent and the size it was made for: `{ "zpl": "...", "size": "35x15" }` (`"35x15"` or `"50x40"`).

### `POST /printers/{id}/raw` (session)

Sends ZPL text to the printer as written (up to 5000 characters) and, when the text asks a question (`~HS`, `^HW` and similar), returns the reply. It is the advanced box in the settings screen and **works only for a signed-in browser session**; any API token, even an `admin` one, is refused with `403`.

```json
{ "text": "~HS", "expectReply": true }
```

The body field is `text`. The answer:

```json
{ "reply": "\u0002030,0,0,1234,000,0,0,0,000,0,0,0\u0003\r\n..." }
```

`{"expectReply": true}` forces reading a reply; `false` forces sending without waiting. `reply` is `null` when none was read.

## Settings, tokens and export

### `GET /settings` and `PUT /settings` (admin)

The non-secret settings.

| Field | |
|---|---|
| `publicBaseUrl` | The address encoded into label QR codes: an http(s) origin with no path, for example `https://bindex.example.com`. The stored setting wins over the `PUBLIC_BASE_URL` environment variable. Settle it before printing labels in bulk, because it is printed on paper. |
| `publicBaseUrlSource` | `setting`, `environment` or `null`. Read only. |
| `storeHost` | The supplier store Bindex may fetch product pages from (default `store.bambulab.com`). Regional hosts of the same store are allowed too. It must be a host name under a registered domain, with at least three parts (`store.example.com`); a bare domain or a public suffix such as `co.uk` is refused (`400`), because every `*.` sibling of the host is allowed. |
| `visionEnabled` | Whether packaging photos are read with a vision model (an Anthropic API key is configured). Read only. |

```sh
curl -X PUT https://bindex.example.com/api/v1/settings \
  -H "Authorization: Bearer bdx_..." -H "Content-Type: application/json" \
  -d '{"publicBaseUrl": "https://bindex.example.com"}'
```

```json
{ "publicBaseUrl": "https://bindex.example.com", "publicBaseUrlSource": "setting", "storeHost": "store.example.com", "visionEnabled": false }
```

In a `PUT`, fields left out are unchanged and a field set to `null` removes the stored value, so the default (or the environment variable) applies again. Everything is validated before anything is written.

### `GET /tokens`, `POST /tokens` and `DELETE /tokens/{id}` (session)

Browser session only. `GET` lists your tokens without their secrets: `id`, `name`, `prefix` (the first characters, to tell them apart), `scopes`, `lastUsedAt`, `expiresAt`, `revokedAt`. `POST` creates one (see [Authentication](#api-tokens)); `name` and `scopes` (a non-empty list) are required, `expiresAt` is optional and must be in the future. `DELETE` revokes it at once and answers `{ "revoked": true }`; revoking is permanent and the token then answers `401`.

### `GET /export` (read)

Every item with its stock and supplier links, archived ones included. `format` is `json` (default) or `csv`. Each item in the JSON export carries `pictureChoice`; the CSV does not.

```sh
curl "https://bindex.example.com/api/v1/export?format=json" -H "Authorization: Bearer bdx_..." > bindex.json
```

```json
{
  "exportedAt": "2026-11-27T12:30:00.000Z",
  "count": 1,
  "items": [
    {
      "id": "2751225d-...", "code": "Y2SFJW", "name": "Hex screw", "spec": "M3×8", "quantity": 7, "state": "low",
      "stock": [ { "locationId": "d14112d4-...", "path": "Office / Shelf A / Box 01 / A1", "code": "AFKAPV", "quantity": 7 } ],
      "supplierLinks": [ { "supplier": "Example Store", "url": "https://store.example.com/products/m3-screw", "packQty": 100, "isPrimary": true, "...": "..." } ],
      "...": "..."
    }
  ]
}
```

The CSV (`text/csv`, sent as an attachment) has one row per item and place; an item with no place gets one row with the place columns empty. Columns: `code, name, kind, spec, material, category, brand, unit, tags, min_qty, total_quantity, state, archived, location_code, location_path, location_quantity, supplier, supplier_product_code, supplier_url, pack_qty, price_minor, currency, min_qty_in_force` (the last is the minimum the state is judged on, see Items). Tags are joined with `; ` and the supplier columns describe the primary link. Text cells that start with `=`, `+`, `-` or `@` get a leading apostrophe so a spreadsheet never runs them as a formula.

```csv
code,name,kind,spec,...,location_path,location_quantity,supplier,...
Y2SFJW,Hex screw,part,M3×8,...,Office / Shelf A / Box 01 / A1,7,Example Store,...
```

## Health check

`GET /api/health` needs no credentials and is never cached. It is what the container's health check calls. It answers `200` when the app can reach its database and `503` when it cannot or when a setting is invalid:

| Answer | `status` | `db` | Meaning |
|---|---|---|---|
| 200 | `ok` | `up` | The settings are valid and the database answered. |
| 503 | `degraded` | `down` | The database could not be reached. |
| 503 | `misconfigured` | `unknown` | An environment variable is invalid (or `DATABASE_URL` is missing), so the database was not tried. |

```sh
curl http://127.0.0.1:3060/api/health
```

```json
{ "status": "misconfigured", "version": "0.1.0", "db": "unknown", "build": "2b1f0c6e-0000-4000-8000-000000000000" }
```

`build` is the id of the build that is running: one value for each build of the image, different in the next, or `null` where a build has none. It is how an open page learns that the app was updated since the page loaded; it says nothing else about the app, and it changes only when the image is built again. `version` stays the package version.

The answer never says why. The reason is in the app's log (`docker compose logs app`): `[health] database check failed` for a database that cannot be reached, and `[health] configuration invalid` for a setting, followed by each variable's name and what is wrong with it, never the value. Fix the variables named there in `.env` and run `docker compose up -d` again.

## A short walk through

Create a box, put an item in a compartment, take some out, undo it, count the box and export:

```sh
H='Authorization: Bearer bdx_...'
J='Content-Type: application/json'
API=https://bindex.example.com/api/v1

curl -X POST $API/locations/boxes -H "$H" -H "$J" -d '{"name": "Box 01", "rows": 2, "cols": 3}'
curl -X POST $API/items -H "$H" -H "$J" \
  -d '{"kind": "part", "name": "Hex screw", "spec": "M3×8", "placement": {"locationId": "AFKAPV", "quantity": 40}}'
curl -X POST $API/stock/adjust -H "$H" -H "$J" -H 'Idempotency-Key: job-7' \
  -d '{"itemId": "Y2SFJW", "locationId": "AFKAPV", "delta": -30, "reason": "consume"}'
curl -X POST $API/stock/movements/2/undo -H "$H"
curl -X POST $API/stock-checks -H "$H" -H "$J" -d '{"scopeLocationId": "19T337"}'
curl "$API/export?format=csv" -H "$H"
```

The same flow runs as an automated test in `src/app/api/v1/e2e.test.ts`.
