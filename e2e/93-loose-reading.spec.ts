import { type ChildProcess, spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { Client } from "pg";
import {
  freePort,
  serverEnvironment,
  stopServer,
  waitFor,
} from "./support/app-server";
import { createPlace, tag } from "./support/data";
import { drawnDrawer, putDrawnPhoto } from "./support/drawn";
import { e2eEnv, PUBLIC_BASE_URL } from "./support/env";
import { type App, expect, test } from "./support/test";
import { alert, toast } from "./support/ui";

/**
 * Flow 93: Read the photo, end to end, against a fake model. No code of the
 * app is changed for this: a second app server is started on 127.0.0.1, on the
 * same database and media folder as the suite's own, with a placeholder key and
 * ANTHROPIC_BASE_URL pointing at a fake of the Messages API that this spec
 * starts too (the SDK takes the address from that variable, and the reader
 * passes none). The fake counts every request it gets and answers by mode, so
 * the spec can say exactly how many readings were asked for, and nothing can
 * reach the real Anthropic API from here.
 *
 * Both are stopped in afterAll by their process (the server) and by closing
 * (the fake), also when a test failed. The first server, which the specs
 * share, has no key; this one has, so its cards show "Read the photo".
 */

test.describe.configure({ mode: "serial" });

type Mode = "ok" | "slow" | "credit";

/** What the fake model answers for a reading: four names the owner may keep, and one that looks like a card number. */
const READING = {
  things: [
    "Power bank",
    "USB sticks",
    "0000 1111 2222 3333",
    "Card wallet",
    "SD card",
  ],
  photo: "ok",
};

const CREDIT_ALERT =
  'Anthropic refused the request. It said: "Your credit balance is too low to access the Anthropic API." Press Read again, or type the list.';
const NO_CREDIT_LINE =
  "The last reading found no credit on the Anthropic account behind this server's API key. Type the list, or read again once credit is added.";
const READ_SENTENCE =
  "Read the photo sends it to Anthropic, and Claude suggests names for what it shows. Nothing is saved until you press Save list.";

type Fake = {
  server: Server;
  port: number;
  mode: Mode;
  /** The POSTs to /v1/messages, with their parsed bodies. */
  messages: unknown[];
  /** Anything else that arrived: there should be nothing. */
  others: string[];
};

function startFake(): Promise<Fake> {
  const fake: Fake = {
    server: createServer(),
    port: 0,
    mode: "ok",
    messages: [],
    others: [],
  };
  fake.server.on(
    "request",
    async (req: IncomingMessage, res: ServerResponse) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const url = req.url ?? "";
      if (req.method !== "POST" || !url.startsWith("/v1/messages")) {
        fake.others.push(`${req.method} ${url}`);
        res.writeHead(404, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            type: "error",
            error: { type: "not_found_error", message: "not found" },
          }),
        );
        return;
      }
      let body: unknown = null;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        body = null;
      }
      fake.messages.push(body);
      const mode = fake.mode;
      if (mode === "credit") {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            type: "error",
            error: {
              type: "invalid_request_error",
              message:
                "Your credit balance is too low to access the Anthropic API.",
            },
          }),
        );
        return;
      }
      const answer = JSON.stringify({
        id: "msg_fake",
        type: "message",
        role: "assistant",
        model: "claude-opus-5-5",
        content: [{ type: "text", text: JSON.stringify(READING) }],
        stop_reason: "end_turn",
        stop_details: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      });
      const send = () => {
        if (res.destroyed) return;
        res.writeHead(200, { "content-type": "application/json" });
        res.end(answer);
      };
      if (mode === "slow") setTimeout(send, 3000);
      else send();
    },
  );
  return new Promise((resolveFake, reject) => {
    fake.server.once("error", reject);
    fake.server.listen(0, "127.0.0.1", () => {
      fake.port = (fake.server.address() as AddressInfo).port;
      resolveFake(fake);
    });
  });
}

let fake: Fake | undefined;
let second: { child: ChildProcess; url: string; log: string[] } | undefined;
let scratch: string | undefined;

test.beforeAll(async () => {
  fake = await startFake();
  scratch = await mkdtemp(join(tmpdir(), "bindex-93-"));
});

/**
 * Starts the second app server, once, and waits for it. It is started by the
 * first test after the owner has signed in, never before: a server that starts
 * while no account exists makes a new one-time setup code, which would replace
 * the one the suite's own server printed and the sign-in of a run of this spec
 * on its own relies on. In the whole suite the owner has existed since flow 1.
 */
async function ensureSecond(): Promise<void> {
  if (second) return;
  test.setTimeout(180_000);
  const databaseUrl = process.env.E2E_DATABASE_URL;
  if (!databaseUrl) throw new Error("E2E_DATABASE_URL is not set.");
  const port = await freePort();
  const log: string[] = [];
  const child = spawn(process.execPath, ["server.js"], {
    cwd: e2eEnv("E2E_APP_DIR"),
    env: serverEnvironment({
      PORT: String(port),
      DATABASE_URL: databaseUrl,
      MEDIA_DIR: e2eEnv("E2E_MEDIA_DIR"),
      PUBLIC_BASE_URL,
      ANTHROPIC_API_KEY: "placeholder-not-a-key",
      ANTHROPIC_BASE_URL: `http://127.0.0.1:${model().port}`,
    }),
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.on("data", (chunk: Buffer) => log.push(chunk.toString()));
  child.stderr?.on("data", (chunk: Buffer) => log.push(chunk.toString()));
  const url = `http://127.0.0.1:${port}`;
  second = { child, url, log };
  await waitFor(
    "the second app server to answer /api/health",
    async () => {
      try {
        const response = await fetch(`${url}/api/health`);
        return response.ok ? true : undefined;
      } catch {
        return undefined;
      }
    },
    { server: child, serverLog: log },
  );
}

test.afterAll(async () => {
  // Stopped by their own process, also when a test failed.
  await stopServer(second?.child);
  await new Promise<void>((done) => {
    if (!fake) return done();
    fake.server.closeAllConnections();
    fake.server.close(() => done());
  });
  // A reading that found no credit leaves a note in the settings: take it away, as a good reading would.
  const url = process.env.E2E_DATABASE_URL;
  if (url) {
    const client = new Client({ connectionString: url });
    try {
      await client.connect();
      await client.query(
        "delete from app_settings where key = 'visionCreditProblemAt'",
      );
    } catch {
      // The database is wiped by the next run in any case.
    } finally {
      await client.end().catch(() => {});
    }
  }
  if (scratch) await rm(scratch, { recursive: true, force: true });
});

const at = (path: string) => `${second?.url}${path}`;
function model(): Fake {
  if (!fake) throw new Error("the fake model is not running");
  return fake;
}

/** A place with a drawn photo (made through the suite's own server) and no list. */
async function arrangePlace(app: App, baseURL: string) {
  await app.signIn("/inventory");
  await ensureSecond();
  const id = tag();
  const place = await createPlace(app.api, {
    kind: "drawer",
    name: `Photo drawer ${id}`,
  });
  await putDrawnPhoto(app.page, baseURL, place.id);
  return place;
}

const card = (page: Page) => page.locator("#loose:visible");

const readButton = (page: Page) =>
  card(page).getByRole("button", { name: "Read the photo" });

/** Waits for the fake to have received `count` messages in all, then a moment more for one that should not come. */
async function requestsAre(count: number): Promise<void> {
  await expect.poll(() => model().messages.length).toBe(count);
}

test("a photo is never read by itself: a page, a reload and a retake send nothing", async ({
  app,
  page,
  baseURL,
}) => {
  const place = await arrangePlace(app, String(baseURL));
  const before = model().messages.length;
  await app.visit(at(`/places/${place.code}`));
  // This server has a key: the button and its sentence are on the card, and nobody presses them.
  await expect(readButton(page)).toBeVisible();
  await expect(card(page).getByText(READ_SENTENCE)).toBeVisible();
  await page.reload();
  await app.hydrated();
  await expect(readButton(page)).toBeVisible();
  // Retake the photo through the card: nothing is read.
  const file = await drawnDrawer(scratch as string, { variant: 2 });
  const chooser = page.waitForEvent("filechooser");
  await card(page).getByRole("button", { name: "Retake photo" }).click();
  await (await chooser).setFiles(file);
  await expect(toast(page, `Photo of ${place.name} replaced.`)).toBeVisible();
  await expect(readButton(page)).toBeVisible();
  await app.visit(at("/inventory"));
  await app.visit(at(`/places/${place.code}`));
  await page.waitForTimeout(1500);
  expect(model().messages.length).toBe(before);
  expect(model().others).toEqual([]);
});

test("Read the photo makes one request and a checklist of four, with the card number left out", async ({
  app,
  page,
  baseURL,
}) => {
  const place = await arrangePlace(app, String(baseURL));
  model().mode = "ok";
  const before = model().messages.length;
  await app.visit(at(`/places/${place.code}`));
  await readButton(page).click();
  const sheet = page.getByRole("dialog", { name: `What is in ${place.name}` });
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByText(
      "Claude suggested 4 things from the photo. Untick anything wrong or private: only ticked things are saved.",
    ),
  ).toBeVisible();
  await requestsAre(before + 1);
  // What was sent: the one photo and the fixed request, nothing of the inventory.
  const sent = model().messages.at(-1) as {
    messages: { content: { type: string; text?: string }[] }[];
  };
  const blocks = sent.messages[0]?.content ?? [];
  expect(blocks.map((block) => block.type)).toEqual(["image", "text"]);
  expect(blocks[1]?.text).toBe("List the things you can see in this photo.");
  const everything = JSON.stringify(sent);
  expect(everything).not.toContain(place.name);
  expect(everything).not.toContain(String(place.code));
  // Four rows, all ticked and captioned New; the number that looked like a card is not there.
  await expect(sheet.getByRole("checkbox")).toHaveCount(4);
  for (const name of ["Power bank", "USB sticks", "Card wallet", "SD card"]) {
    await expect(
      sheet.getByRole("checkbox", { name: new RegExp(`^${name}`) }),
    ).toBeChecked();
  }
  await expect(sheet.getByText("New", { exact: true })).toHaveCount(4);
  await expect(page.locator("body")).not.toContainText("0000 1111");
  // One click leaves a name out; Save list keeps the other three.
  await sheet.getByRole("checkbox", { name: /^Card wallet/ }).uncheck();
  await sheet.getByRole("button", { name: "Save list" }).click();
  await expect(toast(page, `Saved the list of ${place.name}.`)).toBeVisible();
  const saved = await page.request.get(
    at(`/api/v1/locations/${place.id}/loose-contents`),
  );
  expect(saved.ok()).toBe(true);
  const contents = (await saved.json()) as {
    lines: string[];
    suggestion: unknown;
  };
  expect(contents.lines).toEqual(["Power bank", "USB sticks", "SD card"]);
  expect(contents.suggestion).toBeNull();
  expect(model().messages.length).toBe(before + 1);
});

test("a reading started and left keeps its suggestion, and costs one request", async ({
  app,
  page,
  baseURL,
}) => {
  const place = await arrangePlace(app, String(baseURL));
  model().mode = "slow";
  const before = model().messages.length;
  await app.visit(at(`/places/${place.code}`));
  await readButton(page).click();
  await expect(page.getByText("Reading the photo…")).toBeVisible();
  await requestsAre(before + 1);
  // Away at once (a locked phone does the same): the server goes on reading.
  await app.visit(at("/inventory"));
  await page.waitForTimeout(4000);
  await app.visit(at(`/places/${place.code}`));
  await expect(
    card(page).getByText(
      /^Claude suggested 4 things from this photo on \d{1,2} \w+ \d{4}\. Nothing is saved yet\.$/,
    ),
  ).toBeVisible();
  await expect(
    card(page).getByRole("button", { name: "Review the suggestion" }),
  ).toBeVisible();
  expect(model().messages.length).toBe(before + 1);
  model().mode = "ok";
});

test("two presses at once are one reading: the second is told it is being read", async ({
  app,
  page,
  baseURL,
}) => {
  const place = await arrangePlace(app, String(baseURL));
  model().mode = "slow";
  const before = model().messages.length;
  const post = () =>
    page.request.post(at(`/api/v1/locations/${place.id}/loose-contents/read`), {
      headers: { origin: String(second?.url) },
    });
  const [first, other] = await Promise.all([post(), post()]);
  const statuses = [first.status(), other.status()].sort();
  expect(statuses).toEqual([200, 409]);
  const refused = first.status() === 409 ? first : other;
  const body = (await refused.json()) as {
    error: { details?: { reason?: string } };
  };
  expect(body.error.details?.reason).toBe("reading");
  expect(model().messages.length).toBe(before + 1);
  model().mode = "ok";
});

test("no credit: the card says so, leads with Type a list, and a good reading takes it back", async ({
  app,
  page,
  baseURL,
}) => {
  const place = await arrangePlace(app, String(baseURL));
  model().mode = "credit";
  const before = model().messages.length;
  app.allowConsoleError(/status of 503/);
  await app.visit(at(`/places/${place.code}`));
  await readButton(page).click();
  await expect(alert(page, CREDIT_ALERT)).toBeVisible();
  await requestsAre(before + 1);
  // The next visit knows: the no-credit line, "Type a list" first, Read after it; the card is quiet
  // because Add here is the page's primary.
  await app.visit(at(`/places/${place.code}`));
  await expect(card(page).getByText(NO_CREDIT_LINE)).toBeVisible();
  await expect(card(page).getByText(READ_SENTENCE)).toBeVisible();
  const typeButton = card(page).getByRole("button", { name: "Type a list" });
  await expect(typeButton).not.toHaveClass(/\bbg-accent\b/);
  await expect(readButton(page)).not.toHaveClass(/\bbg-accent\b/);
  const [typeAt, readAt] = await Promise.all([
    typeButton.boundingBox(),
    readButton(page).boundingBox(),
  ]);
  if (!typeAt || !readAt) throw new Error("no boxes");
  expect(
    typeAt.y < readAt.y || (typeAt.y === readAt.y && typeAt.x < readAt.x),
  ).toBe(true);
  await expect(
    page.getByRole("button", { name: "Add here", exact: true }),
  ).toHaveClass(/\bbg-accent\b/);
  // Credit is added: a reading that works clears the note.
  model().mode = "ok";
  await readButton(page).click();
  const sheet = page.getByRole("dialog", { name: `What is in ${place.name}` });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await expect(sheet).toBeHidden();
  await app.visit(at(`/places/${place.code}`));
  await expect(card(page).getByText(NO_CREDIT_LINE)).toHaveCount(0);
  expect(model().messages.length).toBe(before + 2);
  // The fake was asked only for readings, and by nothing else.
  expect(model().others).toEqual([]);
});

test("an answer lost on its way: the card looks at the server, finds the suggestion, and no second reading is paid for", async ({
  app,
  page,
  baseURL,
}) => {
  const place = await arrangePlace(app, String(baseURL));
  model().mode = "ok";
  const before = model().messages.length;
  app.allowConsoleError(/ERR_CONNECTION_RESET/);
  // The press reaches the server and the server reads and keeps the suggestion;
  // the answer never reaches the page (the connection is reset on its way).
  await page.route("**/loose-contents/read", async (route) => {
    await route.fetch();
    await route.abort("connectionreset");
  });
  await app.visit(at(`/places/${place.code}`));
  await readButton(page).click();
  await requestsAre(before + 1);
  // The card shows what the server holds: the waiting suggestion, not "Read again".
  await expect(
    card(page).getByText(
      /^Claude suggested 4 things from this photo on \d{1,2} \w+ \d{4}\. Nothing is saved yet\.$/,
    ),
  ).toBeVisible();
  await expect(
    card(page).getByRole("button", { name: "Review the suggestion" }),
  ).toBeVisible();
  await expect(
    card(page).getByRole("button", { name: "Read again" }),
  ).toHaveCount(0);
  await page.waitForTimeout(1000);
  expect(model().messages.length).toBe(before + 1);
  await page.unroute("**/loose-contents/read");
});

test("a page opened while a reading runs elsewhere shows the suggestion when it is ready, without a reload", async ({
  app,
  page,
  baseURL,
}) => {
  const place = await arrangePlace(app, String(baseURL));
  model().mode = "slow";
  const before = model().messages.length;
  // Another tab started the reading (here: the API); this page opens while it runs.
  const other = page.request.post(
    at(`/api/v1/locations/${place.id}/loose-contents/read`),
    { headers: { origin: String(second?.url) } },
  );
  await requestsAre(before + 1);
  await app.visit(at(`/places/${place.code}`));
  await expect(page.getByText("Reading the photo…")).toBeVisible();
  // The reading ends a few seconds later; the page looks again by itself.
  await expect(
    card(page).getByText(
      /^Claude suggested 4 things from this photo on \d{1,2} \w+ \d{4}\. Nothing is saved yet\.$/,
    ),
  ).toBeVisible({ timeout: 25_000 });
  expect((await other).ok()).toBe(true);
  expect(model().messages.length).toBe(before + 1);
  model().mode = "ok";
});
