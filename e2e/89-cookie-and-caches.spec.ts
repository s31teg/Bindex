import { statSync } from "node:fs";
import { resolve } from "node:path";
import {
  ALL_VARIANTS,
  fileAddresses,
  forbidsSharedStorage,
  listAddresses,
  MALFORMED_COOKIE_PATHS,
  pageAddresses,
  probe,
  type Row,
  TSV_HEADER,
  tsvLine,
  UNKNOWN_TOKEN,
  violates,
} from "./support/cookie-caches";
import { cell, createBox, createItem, tag } from "./support/data";
import { e2eEnv } from "./support/env";
import { expect, test } from "./support/test";

/**
 * Flow 89: the session cookie and shared caches. The request gate re-issues
 * the session cookie on every request it lets through, and deletes a malformed
 * one; Next answers some of those requests from its prerender cache (the home
 * address "/" is a prerendered redirect that says "s-maxage=31536000"), from
 * public/ or with its own 404. A cache in front of the app that stored such a
 * response with its Set-Cookie header would hand a visitor's token to the next
 * person, or sign them out.
 *
 * The rule: a response that sets or deletes the session cookie is never one a
 * shared cache may store. Its Cache-Control contains "private" or "no-store",
 * or the cookie is not on it. The first test asks for every address the build
 * knows (its prerender and routes manifests, every file under public/, so a
 * page or a file added later is covered without anyone remembering) with a live
 * session, as a plain GET, a HEAD, a query string, a client navigation and a
 * segment prefetch; the pages also with a trailing slash; the files under
 * public/ also as a conditional request (the ETag of a first GET) and a range
 * request; "/" and /inventory also with a well-formed token that is no live
 * session; and a malformed cookie on the public paths. It names the address
 * that breaks the rule and attaches the table of breaks. The scanner's decoder
 * under /wasm/ is public: the gate does not re-issue the cookie there, Next's own
 * Cache-Control for a file from public/ stands, and a signed-in browser does not
 * download it again on a second cold load of /scan. The last test holds the
 * other half of the rule: the sliding session still works, a server action
 * call still gets no cookie, and "/" still ends where it did.
 */

// Only the "phone" project runs this file; the explicit skip keeps it that way.
test.skip(
  ({ isMobile }) => !isMobile,
  "the rule is checked once, at the phone's size",
);

function describeRow(row: Row): string {
  return `${row.variant} ${row.path} (${row.cookie} cookie) -> ${row.status}, Cache-Control: "${row.cacheControl}", session cookie: ${row.sessionCookie}`;
}

test("the rule itself reads Cache-Control the way a shared cache does", () => {
  for (const value of [
    "private, no-store",
    "private, no-cache, no-store, max-age=0, must-revalidate",
    "no-store, max-age=0",
    "no-store",
    "Private",
    'private="set-cookie"',
  ]) {
    expect(forbidsSharedStorage(value), value).toBe(true);
  }
  for (const value of [
    "",
    "s-maxage=31536000",
    "public, max-age=0",
    "public, max-age=0, must-revalidate",
    "public, max-age=31536000, immutable",
    "no-cache",
    "max-age=0, x-private",
  ]) {
    expect(forbidsSharedStorage(value), value).toBe(false);
  }
  const row = (sessionCookie: Row["sessionCookie"], cacheControl: string) =>
    ({ sessionCookie, cacheControl }) as Row;
  expect(violates(row("set", "s-maxage=31536000"))).toBe(true);
  expect(violates(row("delete", ""))).toBe(true);
  expect(violates(row("set", "private, no-store"))).toBe(false);
  expect(violates(row("-", "s-maxage=31536000"))).toBe(false);

  // The table attached to a failing run: a line per answer, as many columns as
  // the header, with the rule's verdict last.
  const answer: Row = {
    path: "/",
    variant: "get",
    cookie: "live",
    status: 307,
    location: "/inventory",
    cacheControl: "s-maxage=31536000",
    sessionCookie: "set",
    vary: "",
    nextjsCache: "HIT",
    nextjsPrerender: "",
  };
  const columns = TSV_HEADER.split("\t").length;
  expect(tsvLine(answer).split("\t")).toHaveLength(columns);
  expect(tsvLine(answer).endsWith("\tVIOLATION")).toBe(true);
  expect(
    tsvLine({ ...answer, cacheControl: "private, no-store" }).endsWith("\tok"),
  ).toBe(true);
});

test("no response that sets or deletes the session cookie may be stored by a shared cache", async ({
  app,
  page,
}) => {
  test.setTimeout(300_000);
  await app.signIn();
  const base = e2eEnv("E2E_APP_URL");

  // A real place and a real item, so the dynamic routes are asked with codes
  // that exist as well as with ids nobody has.
  const made = await createBox(app.api, {
    name: `Cache box ${tag()}`,
    rows: 1,
    cols: 2,
  });
  const item = await createItem(app.api, {
    name: `Cache screw ${tag()}`,
    placement: { locationId: cell(made, "A1").id, quantity: 3 },
  });

  const session = (await page.context().cookies()).find(
    (cookie) => cookie.name === "bindex_session",
  );
  expect(session, "the signed-in browser holds a session cookie").toBeTruthy();
  const live = {
    kind: "live" as const,
    header: `bindex_session=${session?.value}`,
  };
  const malformed = {
    kind: "malformed" as const,
    header: "bindex_session=garbage",
  };
  // A token that is shaped like a session and is nobody's: the gate cannot
  // tell it from a live one, so it re-issues it, and the page then sends the
  // visitor to /login.
  expect(UNKNOWN_TOKEN).toMatch(/^[A-Za-z0-9_-]{43}$/);
  const unknown = {
    kind: "unknown" as const,
    header: `bindex_session=${UNKNOWN_TOKEN}`,
  };

  const addresses = listAddresses({
    placeCode: made.box.code ?? "",
    itemCode: item.code,
  });
  // The list comes from the build: it has the app's pages, the files in
  // public/ and the home address.
  for (const expected of [
    "/",
    "/inventory",
    "/scan",
    "/settings/account",
    "/login",
    "/wasm/zxing_reader.wasm",
    "/icons/icon-192.png",
    "/_not-found",
  ]) {
    expect(addresses, `the list of addresses has ${expected}`).toContain(
      expected,
    );
  }

  const rows: Row[] = [];
  for (const path of addresses) {
    for (const variant of ALL_VARIANTS) {
      rows.push(...(await probe(base, path, variant, live)));
    }
  }
  for (const path of MALFORMED_COOKIE_PATHS) {
    for (const variant of ["get", "rsc"] as const) {
      rows.push(...(await probe(base, path, variant, malformed)));
    }
  }
  // The pages again with a trailing slash, which the gate sees as another path.
  const pages = pageAddresses(addresses);
  for (const path of pages) {
    rows.push(...(await probe(base, path, "slash", live)));
  }
  // The files again as a browser revalidates and resumes them: a conditional
  // request with the ETag of a first GET (a 304 has headers of its own) and a
  // range request (a 206).
  const files = fileAddresses(addresses);
  for (const path of files) {
    for (const variant of ["conditional", "range"] as const) {
      rows.push(...(await probe(base, path, variant, live)));
    }
  }
  // A well-formed token that is no live session, on the home address and on a page.
  for (const path of ["/", "/inventory"]) {
    for (const variant of ALL_VARIANTS) {
      rows.push(...(await probe(base, path, variant, unknown)));
    }
  }

  const breaks = rows.filter(violates);
  if (breaks.length > 0) {
    // The whole table of rule breaks, one row per answer, for a failing run.
    await test.info().attach("rule-breaks.tsv", {
      body: [TSV_HEADER, ...breaks.map(tsvLine)].join("\n"),
      contentType: "text/tab-separated-values",
    });
  }
  const broken = breaks.map(describeRow);
  expect(
    broken,
    `these answers set or delete the session cookie and a shared cache may store them:\n${broken.join("\n")}`,
  ).toEqual([]);

  // The check is not vacuous: it reached both kinds of response, on the
  // addresses that matter most.
  const sets = rows.filter((row) => row.sessionCookie === "set");
  const deletes = rows.filter((row) => row.sessionCookie === "delete");
  expect(sets.length).toBeGreaterThan(100);
  expect(deletes.length).toBeGreaterThan(10);
  for (const [path, variant] of [
    ["/", "get"],
    ["/", "rsc+_rsc"],
    ["/inventory", "segment+_rsc"],
    ["/inventory", "get"],
    ["/media/x.jpg", "get"],
    ["/_not-found", "get"],
  ] as const) {
    expect(
      sets.some((row) => row.path === path && row.variant === variant),
      `${variant} ${path} sets the cookie`,
    ).toBe(true);
  }
  // The new kinds of request were asked and answered: a token that is no
  // session is re-issued like any well-formed one, a file from public/ answers
  // a conditional request with a 304 and a range with a 206, and a page asked
  // with a trailing slash is answered (Next redirects it before the gate sees
  // it, so no cookie is on that answer today; the rule is checked all the same).
  // The icon routes send no ETag, so a conditional request has nothing to ask
  // about there and a range request gets the whole file.
  expect(
    rows.some(
      (row) =>
        row.cookie === "unknown" &&
        row.path === "/" &&
        row.sessionCookie === "set",
    ),
    "a well-formed token that is no session is re-issued on /",
  ).toBe(true);
  for (const [variant, status] of [
    ["conditional", 304],
    ["range", 206],
  ] as const) {
    const answered = rows.filter(
      (row) => row.variant === variant && row.status === status,
    );
    expect(
      answered.length,
      `${variant} requests for files answered ${status}`,
    ).toBeGreaterThan(0);
    for (const path of ["/icons/icon-192.png", "/wasm/zxing_reader.wasm"]) {
      expect(
        answered.some((row) => row.path === path),
        `${variant} ${path} answered ${status}`,
      ).toBe(true);
    }
  }
  expect(
    rows.filter((row) => row.variant === "slash").length,
    "pages were asked with a trailing slash",
  ).toBeGreaterThan(20);
  expect(
    deletes.some((row) => row.path === "/login" && row.variant === "get"),
    "a malformed cookie is deleted on /login",
  ).toBe(true);
  expect(
    deletes.some((row) => row.path === "/inventory" && row.status === 307),
    "a malformed cookie is deleted on the redirect to /login",
  ).toBe(true);
});

/** The session cookie lines in a response (a probe's way of asking "was it touched?"). */
function sessionLines(response: Response): string[] {
  return response.headers
    .getSetCookie()
    .filter((line) => line.startsWith("bindex_session="));
}

test("the scanner's decoder is a public file: the gate does not re-issue the cookie there and the browser may keep it", async ({
  app,
  page,
}) => {
  await app.signIn();
  const base = e2eEnv("E2E_APP_URL");
  const session = (await page.context().cookies()).find(
    (cookie) => cookie.name === "bindex_session",
  );
  expect(session).toBeTruthy();
  const live = { cookie: `bindex_session=${session?.value}` };
  const decoder = `${base}/wasm/zxing_reader.wasm`;
  const size = statSync(
    resolve(__dirname, "..", "public", "wasm", "zxing_reader.wasm"),
  ).size;

  // With a live session: the file, no cookie touched, and the header Next
  // itself gives a file from public/ (the browser keeps it and asks again
  // with the ETag).
  const first = await fetch(decoder, { headers: live });
  expect(first.status).toBe(200);
  expect(sessionLines(first), "a live session is not re-issued here").toEqual(
    [],
  );
  expect(first.headers.get("cache-control")).toBe("public, max-age=0");
  expect(forbidsSharedStorage(first.headers.get("cache-control") ?? "")).toBe(
    false,
  );
  const etag = first.headers.get("etag");
  expect(etag, "Next gives the file an ETag").toBeTruthy();
  expect((await first.arrayBuffer()).byteLength).toBe(size);

  // Asked again with the ETag it answers 304, still without the cookie.
  // (A conditional fetch() adds "Cache-Control: no-cache" to the request,
  // which makes Next's file server answer 200; "force-cache" leaves it out.)
  const again = await fetch(decoder, {
    headers: { ...live, "if-none-match": etag ?? "" },
    cache: "force-cache",
  });
  expect(again.status).toBe(304);
  expect(sessionLines(again)).toEqual([]);

  // It is public: no cookie at all still gets the file, and so does the licence.
  const stranger = await fetch(decoder);
  expect(stranger.status).toBe(200);
  expect(sessionLines(stranger)).toEqual([]);
  expect((await stranger.arrayBuffer()).byteLength).toBe(size);
  const licence = await fetch(`${base}/wasm/LICENSE`);
  expect(licence.status).toBe(200);
  expect(sessionLines(licence)).toEqual([]);

  // A malformed cookie is still deleted there, and the deletion is private.
  const garbage = await fetch(decoder, {
    headers: { cookie: "bindex_session=garbage" },
  });
  expect(garbage.status).toBe(200);
  expect(
    garbage.headers
      .getSetCookie()
      .some((line) => line.startsWith("bindex_session=;")),
  ).toBe(true);
  expect(garbage.headers.get("cache-control")).toBe("private, no-store");

  // The neighbours of the folder are not public: they still go to /login.
  for (const path of ["/wasm", "/wasmx/zxing_reader.wasm"]) {
    const response = await fetch(`${base}${path}`, { redirect: "manual" });
    expect(response.status, path).toBe(307);
    expect(response.headers.get("location"), path).toContain("/login");
  }
});

test("a signed-in browser does not download the scanner's decoder again on its second cold load of /scan", async ({
  app,
  page,
  context,
}) => {
  await app.signIn();

  // What the browser did with each request for the decoder: the size on the
  // wire (headers and body) tells a download (about 410,000 bytes, gzipped)
  // from a revalidation (a few hundred bytes: a 304, or the cache's own copy).
  async function wireSizeOfDecoder(target: typeof page): Promise<number> {
    const cdp = await context.newCDPSession(target);
    await cdp.send("Network.enable");
    const decoder = new Set<string>();
    const done = new Promise<number>((resolveSize, reject) => {
      const timer = setTimeout(
        () => reject(new Error("the page never asked for the decoder")),
        30_000,
      );
      cdp.on("Network.responseReceived", (event) => {
        if (
          new URL(event.response.url).pathname === "/wasm/zxing_reader.wasm"
        ) {
          decoder.add(event.requestId);
        }
      });
      cdp.on("Network.loadingFinished", (event) => {
        if (!decoder.has(event.requestId)) return;
        clearTimeout(timer);
        resolveSize(event.encodedDataLength);
      });
    });
    await target.goto("/scan", { waitUntil: "load" });
    return done;
  }

  const firstLoad = await wireSizeOfDecoder(page);
  expect(firstLoad, "the first load downloads the decoder").toBeGreaterThan(
    300_000,
  );

  // A new page in the same browser context is a cold load of /scan with the
  // first one's HTTP cache.
  const second = await context.newPage();
  const secondLoad = await wireSizeOfDecoder(second);
  expect(
    secondLoad,
    "the second load asks the server whether the file changed and gets no body",
  ).toBeLessThan(20_000);
  await second.close();
});

test("the session still slides, a server action gets no cookie, and the home address still goes to the inventory", async ({
  app,
  page,
  browser,
}) => {
  await app.signIn();
  const base = e2eEnv("E2E_APP_URL");
  const session = (await page.context().cookies()).find(
    (cookie) => cookie.name === "bindex_session",
  );
  expect(session).toBeTruthy();
  const live = {
    kind: "live" as const,
    header: `bindex_session=${session?.value}`,
  };

  // A page load and a client navigation both re-issue the cookie, with a fresh
  // Max-Age, and say private, no-store.
  for (const variant of ["get", "rsc", "prefetch"] as const) {
    const rows = await probe(base, "/inventory", variant, live);
    if (variant !== "prefetch") {
      // (A bare prefetch carries no segment header and is refused by Next;
      // what it answers is not the point here, only that it follows the rule.)
      expect(
        rows.some((row) => row.status === 200),
        `${variant} /inventory is answered`,
      ).toBe(true);
    }
    for (const row of rows) {
      expect(row.sessionCookie, describeRow(row)).toBe("set");
      expect(row.cacheControl, describeRow(row)).toMatch(/private|no-store/i);
    }
  }
  const header = (
    await fetch(`${base}/inventory`, {
      headers: { cookie: live.header },
      redirect: "manual",
    })
  ).headers
    .getSetCookie()
    .find((line) => line.startsWith("bindex_session="));
  expect(header, "a page load re-issues the cookie").toBeTruthy();
  expect(header).toContain(`Max-Age=${90 * 24 * 60 * 60}`);
  expect(header).toContain("HttpOnly");
  expect(header).toMatch(/SameSite=lax/i);
  expect(header).not.toContain("Secure");

  // A server action call gets no cookie from the gate (a Set-Cookie there makes
  // Next render the page again), and no Cache-Control of the gate's either.
  const action = await fetch(`${base}/inventory`, {
    method: "POST",
    headers: {
      cookie: live.header,
      "next-action": "40".padEnd(42, "0"),
      "content-type": "text/plain;charset=UTF-8",
      origin: base,
    },
    body: "[]",
    redirect: "manual",
  });
  expect(
    action.headers
      .getSetCookie()
      .filter((line) => line.startsWith("bindex_session=")),
    `a server action call answered ${action.status}`,
  ).toEqual([]);

  // "/" ends at /inventory for a signed-in visitor ...
  await app.visit("/");
  expect(new URL(page.url()).pathname).toBe("/inventory");

  // ... and at the sign-in page, remembering "/", for a visitor with no cookie.
  const stranger = await browser.newContext();
  try {
    const visitor = await stranger.newPage();
    await visitor.goto(`${base}/`);
    const landed = new URL(visitor.url());
    expect(landed.pathname).toBe("/login");
    expect(landed.search).toBe("?next=%2F");
  } finally {
    await stranger.close();
  }
});
