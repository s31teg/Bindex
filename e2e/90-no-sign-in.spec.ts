import { createServer, request as httpRequest } from "node:http";
import { chromium } from "@playwright/test";
import { Client } from "pg";
import {
  cell,
  createBox,
  createItem,
  createPlace,
  ensurePrinter,
  tag,
} from "./support/data";
import { e2eEnv, OWNER_USERNAME } from "./support/env";
import { fakePrinter } from "./support/printer-control";
import { expect, forgetSession, test } from "./support/test";

/**
 * Flow 90: sign-in off, on a home network (the e2e server has neither Access
 * variable). The switch with its dialog, a browser that gets a session without
 * the password, the addresses that do not, the changes that still need the
 * password, the stock-check confirm, and turning sign-in on again. Access mode
 * is not driven here: the e2e server cannot reach Cloudflare, and the route
 * tests cover it with locally generated keys.
 *
 * The instance is left as it was found, sign-in needed, whatever happens.
 */

// Only the "phone" project runs this file; the explicit skip keeps it that way.
test.skip(
  ({ isMobile }) => !isMobile,
  "the switch is checked once, at the phone's size",
);

const PASSWORD_MISSING =
  "Enter your password: sign-in is off, so this change needs it.";

async function withDatabase<T>(
  work: (client: Client) => Promise<T>,
): Promise<T> {
  const url = process.env.E2E_DATABASE_URL;
  if (!url) throw new Error("E2E_DATABASE_URL is not set.");
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

test.afterAll(async () => {
  await withDatabase((client) =>
    client.query("delete from app_settings where key = 'signInOff'"),
  );
  forgetSession();
});

test("sign-in off: the switch, who gets in, what still asks, and on again", async ({
  app,
  page,
  browser,
  baseURL,
}) => {
  const id = tag();
  const password = e2eEnv("E2E_OWNER_PASSWORD");
  const origin = new URL(baseURL as string);
  const port = origin.port;

  // Arrange, while sign-in is still needed: a part, a place and a printer.
  await app.signIn("/settings/account");
  const box = await createBox(app.api, {
    name: `Open box ${id}`,
    rows: 2,
    cols: 2,
  });
  const item = await createItem(app.api, {
    name: `Open magnet ${id}`,
    spec: "6 x 3 mm",
    placement: { locationId: cell(box, "A1").id, quantity: 12 },
  });
  const room = await createPlace(app.api, {
    kind: "room",
    name: `Open room ${id}`,
  });
  await ensurePrinter(app.api, Number(e2eEnv("E2E_PRINTER_PORT")));

  // 1. The card, the dialog with its callout, a wrong and then the right password.
  await app.visit("/settings/account");
  await expect(page.getByText("Sign-in needed", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Turn off sign-in" }).click();
  const dialog = page.getByRole("dialog", { name: "Turn off sign-in?" });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByText(
      "This is for a home network where you trust every device.",
    ),
  ).toBeVisible();
  // 127.0.0.1 is a local name: unticked until the owner ticks it.
  const local = dialog.getByRole("checkbox", { name: /127\.0\.0\.1/ });
  await expect(local).not.toBeChecked();
  await dialog.getByLabel("Your password").fill("not the password");
  await dialog.getByRole("button", { name: "Turn off sign-in" }).click();
  await expect(dialog.getByText("Wrong password.")).toBeVisible();
  await local.check();
  await dialog.getByLabel("Your password").fill(password);
  await dialog.getByRole("button", { name: "Turn off sign-in" }).click();
  await expect(page.getByText("Sign-in off", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Forget 127.0.0.1" }),
  ).toBeVisible();
  // Sign out is gone from this page while it is off (the other browsers listed
  // keep their own "Sign out <name>" buttons, so the exact name is asked for).
  await expect(
    page.getByRole("button", { name: "Sign out", exact: true }),
  ).toHaveCount(0);
  const device = (await page.context().cookies()).find(
    (cookie) => cookie.name === "bindex_device",
  );
  expect(
    device,
    "the correct password gives this browser a device cookie",
  ).toBeDefined();

  // 2. A new browser opens a part's address and lands on it, without the password.
  const fresh = await browser.newContext({ baseURL: baseURL as string });
  const visitor = await fresh.newPage();
  const landed = await visitor.goto(`/I/${item.code.toUpperCase()}`);
  await expect(
    visitor.getByRole("heading", { name: `Open magnet ${id}`, level: 1 }),
  ).toBeVisible();
  await expect(visitor.getByRole("heading", { name: "Sign in" })).toHaveCount(
    0,
  );
  const cookies = await fresh.cookies();
  expect(cookies.map((cookie) => cookie.name)).toContain("bindex_session");
  expect(cookies.map((cookie) => cookie.name)).not.toContain("bindex_device");
  expect(landed?.headers()["x-frame-options"]).toBe("DENY");

  // 3. /enter's own answer: no frames, no caching.
  const entered = await fresh.request.get("/enter", { maxRedirects: 0 });
  expect(entered.status()).toBe(303);
  expect(entered.headers()["x-frame-options"]).toBe("DENY");
  expect(entered.headers()["content-security-policy"]).toContain(
    "frame-ancestors 'none'",
  );
  expect(entered.headers()["cache-control"]).toBe("no-store");

  // 3b. A browser that does not keep the cookie is not sent round in a circle:
  // it ends on the sign-in form after one session row.
  const sessionRows = () =>
    withDatabase(async (client) =>
      Number(
        (await client.query("select count(*) from sessions")).rows[0].count,
      ),
    );

  // (a) A client that never sends a cookie back, following each redirect by hand.
  {
    const rowsBefore = await sessionRows();
    let url = `${origin.origin}/inventory`;
    let enterRequests = 0;
    let html = "";
    for (let step = 1; ; step++) {
      expect(step, "the chain must stop").toBeLessThan(12);
      if (new URL(url).pathname === "/enter") enterRequests++;
      const answer = await fetch(url, {
        redirect: "manual",
        headers: { accept: "text/html" },
      });
      const location = answer.headers.get("location");
      if (location) {
        url = new URL(location, url).toString();
        continue;
      }
      html = await answer.text();
      // A page that sends the browser on does so by a meta refresh.
      const refresh =
        /http-equiv="refresh"[^>]*content="\d+;url=([^"]+)"/i.exec(html);
      if (refresh) {
        url = new URL(refresh[1] as string, url).toString();
        continue;
      }
      break;
    }
    expect(enterRequests).toBeLessThanOrEqual(2);
    expect(new URL(url).pathname).toBe("/login");
    expect(new URL(url).searchParams.get("entered")).toBe("0");
    expect(html).toContain("Sign in");
    expect(html).toContain('name="password"');
    expect(html).not.toMatch(/\/enter(?![a-z])/);
    expect(await sessionRows()).toBe(rowsBefore + 1);
  }

  // (b) A real browser in which every Set-Cookie is removed. A small relay on
  // this machine strips the header, so the browser never holds a cookie.
  {
    const rowsBefore = await sessionRows();
    const counts = { enter: 0, login: 0 };
    const relay = createServer((incoming, outgoing) => {
      const path = new URL(incoming.url ?? "/", "http://relay").pathname;
      if (path === "/enter") counts.enter++;
      if (path === "/login") counts.login++;
      const upstream = httpRequest(
        {
          host: origin.hostname,
          port: Number(port),
          path: incoming.url,
          method: incoming.method,
          headers: incoming.headers,
        },
        (answer) => {
          const headers = { ...answer.headers };
          delete headers["set-cookie"];
          outgoing.writeHead(answer.statusCode ?? 502, headers);
          answer.pipe(outgoing);
        },
      );
      upstream.on("error", () => {
        outgoing.statusCode = 502;
        outgoing.end();
      });
      incoming.pipe(upstream);
    });
    await new Promise<void>((done) => relay.listen(0, "127.0.0.1", done));
    const relayPort = (relay.address() as { port: number }).port;
    const dropper = await browser.newContext();
    try {
      const dropperPage = await dropper.newPage();
      await dropperPage.goto(`http://127.0.0.1:${relayPort}/inventory`);
      await expect(
        dropperPage.getByRole("heading", { name: "Sign in" }),
      ).toBeVisible();
      // Quiet: nothing more is asked for while the form stays.
      const settled = { ...counts };
      await dropperPage.waitForTimeout(2000);
      expect(counts).toEqual(settled);
      expect(counts.enter).toBeLessThanOrEqual(2);
      expect(counts.enter).toBeGreaterThanOrEqual(1);
      expect(await dropper.cookies()).toHaveLength(0);
      expect(await sessionRows()).toBe(rowsBefore + 1);
    } finally {
      await dropper.close();
      await new Promise<void>((done) => relay.close(() => done()));
    }
  }

  // 4. In that browser: More says so, a picture is served, and the changes that
  // need the password ask for it.
  await visitor.goto("/more");
  await expect(
    visitor.getByText("Sign-in is off", { exact: true }),
  ).toBeVisible();
  await expect(
    visitor.getByRole("button", { name: "Sign out", exact: true }),
  ).toHaveCount(0);
  const picture = await fresh.request.get(
    "/api/v1/part-pictures?v=2&type=shcs&thread=M3&length=8&material=black&size=64x64&ratio=2&scheme=dark",
  );
  expect(picture.status()).toBe(200);

  await visitor.goto("/settings/api");
  await visitor.getByRole("button", { name: "New token" }).first().click();
  const tokenDialog = visitor.getByRole("dialog", { name: "New token" });
  await tokenDialog.getByLabel("Name").fill(`Open token ${id}`);
  await expect(
    tokenDialog.getByText(
      "Sign-in is off, so making a token needs your password.",
    ),
  ).toBeVisible();
  await tokenDialog.getByRole("button", { name: "Create token" }).click();
  await expect(tokenDialog.getByText(PASSWORD_MISSING)).toBeVisible();
  await tokenDialog.getByLabel("Your password").fill(password);
  await tokenDialog.getByRole("button", { name: "Create token" }).click();
  await expect(
    visitor.getByRole("dialog", { name: "Copy your token" }),
  ).toBeVisible();
  await visitor.getByRole("button", { name: "Done" }).click();

  await visitor.goto("/settings/printer");
  await visitor.getByText("Advanced", { exact: true }).click();
  await visitor.getByLabel("ZPL").fill("~HS");
  const connectionsBefore = (await fakePrinter.snapshot()).connections;
  await expect(
    visitor.getByText(
      "Sign-in is off, so sending raw commands to the printer needs your password.",
    ),
  ).toBeVisible();
  await visitor.getByRole("button", { name: "Send", exact: true }).click();
  await expect(visitor.getByText(PASSWORD_MISSING).first()).toBeVisible();
  expect((await fakePrinter.snapshot()).connections).toBe(connectionsBefore);
  // The error sits under the field once; the result line does not repeat it
  // (and "Not saved" would be the wrong verb for a command that was not sent).
  await expect(visitor.getByText(PASSWORD_MISSING)).toHaveCount(1);
  await expect(visitor.getByText("Not saved.")).toHaveCount(0);

  // 5. Another name for the same server is not an open address: the sign-in
  // page, no session, no notice; with a known device, a notice naming it.
  const stranger = await browser.newContext();
  const strangerPage = await stranger.newPage();
  await strangerPage.goto(`http://localhost:${port}/inventory`);
  await expect(
    strangerPage.getByRole("heading", { name: "Sign in" }),
  ).toBeVisible();
  await expect(
    strangerPage.getByText("Sign-in is off for this Bindex"),
  ).toHaveCount(0);
  expect((await stranger.cookies()).map((c) => c.name)).not.toContain(
    "bindex_session",
  );
  // The owner signs in with the password at this address, which does not open
  // by itself: that browser would be asked for the password after signing out,
  // so Account and More keep Sign out for it.
  await strangerPage.getByLabel("Username").fill(OWNER_USERNAME);
  await strangerPage.getByLabel("Password").fill(password);
  await strangerPage.getByRole("button", { name: "Sign in" }).click();
  await strangerPage.waitForURL((url) => !url.pathname.startsWith("/login"));
  await strangerPage.goto(`http://localhost:${port}/more`);
  await expect(
    strangerPage.getByRole("button", { name: "Sign out", exact: true }),
  ).toBeVisible();
  await expect(
    strangerPage.getByText("Sign-in is off", { exact: true }),
  ).toHaveCount(0);
  await strangerPage.goto(`http://localhost:${port}/settings/account`);
  await expect(
    strangerPage.getByText(
      "This address, localhost, still asks for the password.",
    ),
  ).toBeVisible();
  await expect(
    strangerPage.getByRole("button", { name: "Sign out", exact: true }),
  ).toBeVisible();
  await stranger.close();

  const known = await browser.newContext();
  await known.addCookies([
    {
      name: "bindex_device",
      value: device?.value ?? "",
      domain: "localhost",
      path: "/",
    },
  ]);
  const knownPage = await known.newPage();
  await knownPage.goto(`http://localhost:${port}/inventory`);
  await expect(
    knownPage.getByText("this address is new to it: localhost"),
  ).toBeVisible();
  await known.close();

  // 6. A website that points a name of its own at this server gets no session.
  const rebinding = await chromium.launch({
    channel: "chrome",
    args: ["--host-resolver-rules=MAP evil.example 127.0.0.1"],
  });
  try {
    const evil = await rebinding.newContext();
    const evilPage = await evil.newPage();
    await evilPage.goto(`http://evil.example:${port}/inventory`);
    await expect(
      evilPage.getByRole("heading", { name: "Sign in" }),
    ).toBeVisible();
    expect(await evil.cookies()).toHaveLength(0);
    await evil.close();
  } finally {
    await rebinding.close();
  }

  // 7. A request that came through Cloudflare (it carries Cf-Ray) keeps asking.
  const cloud = await browser.newContext({
    extraHTTPHeaders: { "Cf-Ray": "e2e" },
  });
  const cloudPage = await cloud.newPage();
  await cloudPage.goto(`${origin.origin}/inventory`);
  await expect(
    cloudPage.getByRole("heading", { name: "Sign in" }),
  ).toBeVisible();
  expect((await cloud.cookies()).map((c) => c.name)).not.toContain(
    "bindex_session",
  );
  await cloud.close();
  const cloudKnown = await browser.newContext({
    extraHTTPHeaders: { "Cf-Ray": "e2e" },
  });
  await cloudKnown.addCookies([
    {
      name: "bindex_device",
      value: device?.value ?? "",
      domain: origin.hostname,
      path: "/",
    },
  ]);
  const cloudKnownPage = await cloudKnown.newPage();
  await cloudKnownPage.goto(`${origin.origin}/inventory`);
  await expect(
    cloudKnownPage.getByText(
      "a page that comes through Cloudflare asks for the password",
    ),
  ).toBeVisible();
  await cloudKnown.close();

  // 8. A stock check does not start from a link opened outside Bindex.
  const checks = () =>
    withDatabase(async (client) =>
      Number(
        (
          await client.query(
            "select count(*) from stock_checks where scope_location_id = $1",
            [room.id],
          )
        ).rows[0].count,
      ),
    );
  const start = `/check/start?place=${room.code}`;
  for (const site of ["cross-site", "same-site"]) {
    const answer = await fresh.request.get(start, {
      headers: { "sec-fetch-site": site },
    });
    expect(await answer.text(), site).toContain("Start a stock check?");
  }
  await visitor.goto(`/login?next=${encodeURIComponent(start)}`);
  await expect(
    visitor.getByRole("heading", { name: "Start a stock check?" }),
  ).toBeVisible();
  const second = await browser.newContext({ baseURL: baseURL as string });
  const secondPage = await second.newPage();
  await secondPage.goto(start);
  await expect(
    secondPage.getByRole("heading", { name: "Start a stock check?" }),
  ).toBeVisible();
  expect(await checks()).toBe(0);
  await secondPage.getByRole("button", { name: "Start the check" }).click();
  await expect(secondPage).toHaveURL(/\/check\/[0-9a-f-]{36}$/);
  expect(await checks()).toBe(1);
  // From the place's own page the link starts one at once (abandon this one first).
  await withDatabase((client) =>
    client.query(
      "update stock_checks set status = 'abandoned' where scope_location_id = $1",
      [room.id],
    ),
  );
  await secondPage.goto(`/places/${room.code}`);
  await secondPage.getByRole("link", { name: "Start stock check" }).click();
  await expect(secondPage).toHaveURL(/\/check\/[0-9a-f-]{36}$/);
  expect(await checks()).toBe(2);
  await second.close();

  // 8b. A place that is archived is refused with the words, never offered for confirmation, and starts nothing.
  await withDatabase((client) =>
    client.query("update locations set archived_at = now() where id = $1", [
      room.id,
    ]),
  );
  const archived = await (
    await fresh.request.get(start, {
      headers: { "sec-fetch-site": "cross-site" },
    })
  ).text();
  expect(archived).toContain("Could not start the check");
  expect(archived).toContain("is archived, so its stock cannot be checked");
  expect(archived).not.toContain("Start a stock check?");
  expect(archived).not.toContain("Start the check");
  expect(await checks()).toBe(2);
  await withDatabase((client) =>
    client.query("update locations set archived_at = null where id = $1", [
      room.id,
    ]),
  );

  // 9. A server action that arrives from another origin is refused by Next.
  await visitor.goto("/settings/account");
  // The browser will not send a forged Origin itself, so the request is sent on
  // by the test with one, and what the server answers is handed back.
  let refused: number | null = null;
  await visitor.route("**/*", async (route) => {
    const request = route.request();
    if (request.method() !== "POST") {
      await route.continue();
      return;
    }
    const response = await route.fetch({
      headers: { ...request.headers(), origin: "http://evil.example" },
    });
    refused = response.status();
    await route.fulfill({ response });
  });
  await visitor.getByRole("button", { name: "Forget 127.0.0.1" }).click();
  await expect.poll(() => refused).not.toBeNull();
  expect(refused).toBeGreaterThanOrEqual(400);
  await visitor.unroute("**/*");
  await visitor.reload();
  await expect(
    visitor.getByRole("button", { name: "Forget 127.0.0.1" }),
  ).toBeVisible();

  // 10. Turn sign-in on: the other browsers are signed out, this one stays.
  await app.visit("/settings/account");
  await page.getByRole("button", { name: "Turn on sign-in" }).click();
  const turnOn = page.getByRole("dialog", { name: "Turn on sign-in?" });
  await turnOn.getByLabel("Your password").fill(password);
  await turnOn.getByRole("button", { name: "Turn on sign-in" }).click();
  const toast = page.getByText(
    /^Sign-in is on\. Signed out \d+ other browsers?\.$/,
  );
  await expect(toast).toBeVisible();
  const signedOut = Number(
    /Signed out (\d+)/.exec((await toast.textContent()) ?? "")?.[1],
  );
  // The step 2 browser and the step 8 one, at least (earlier specs may have left more).
  expect(signedOut).toBeGreaterThanOrEqual(2);
  await expect(page.getByText("Sign-in needed", { exact: true })).toBeVisible();
  // The button that opened the dialog is gone; focus lands on the card's lead
  // line, not on the page's top.
  await expect(page.locator("[data-sign-in-lead]")).toBeFocused();
  await visitor.goto("/inventory");
  await expect(visitor.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await fresh.close();
  expect(OWNER_USERNAME).toBeTruthy();
});
