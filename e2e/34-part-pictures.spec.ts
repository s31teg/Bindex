import { e2eEnv } from "./support/env";
import { expect, test } from "./support/test";

/**
 * The part-picture route on the production build: a signed-in session gets a
 * WebP with the long cache header, a caller with nothing gets 401 JSON, a
 * matching If-None-Match gets 304, and a bad parameter gets the standard
 * error. (The screens that show the pictures are covered by their own specs.)
 */
const QUERY =
  "v=2&type=shcs&thread=M3&length=8&material=black&size=64x64&ratio=2&scheme=dark";

test("part pictures: a session gets a WebP, a stranger gets 401, a bad address gets 400", async ({
  app,
  page,
  playwright,
}) => {
  await app.signIn("/inventory");

  const first = await page.request.get(`/api/v1/part-pictures?${QUERY}`);
  expect(first.status()).toBe(200);
  expect(first.headers()["content-type"]).toBe("image/webp");
  expect(first.headers()["cache-control"]).toBe(
    "private, max-age=31536000, immutable",
  );
  const bytes = await first.body();
  expect(bytes.subarray(0, 4).toString()).toBe("RIFF");
  expect(bytes.subarray(8, 12).toString()).toBe("WEBP");
  expect(bytes.length).toBeGreaterThan(500);
  const etag = first.headers().etag;
  expect(etag).toMatch(/^"v2_shcs_M3_8_-_black_64x64_r2_dark"$/);

  // The second request is the stored picture: the same bytes.
  const second = await page.request.get(`/api/v1/part-pictures?${QUERY}`);
  expect((await second.body()).equals(bytes)).toBe(true);

  const conditional = await page.request.get(`/api/v1/part-pictures?${QUERY}`, {
    headers: { "if-none-match": etag as string },
  });
  expect(conditional.status()).toBe(304);

  const bad = await page.request.get(
    `/api/v1/part-pictures?${QUERY.replace("thread=M3", "thread=M7")}`,
  );
  expect(bad.status()).toBe(400);
  expect((await bad.json()).error.code).toBe("validation_error");

  // One request for each type added for plain parts: a WebP of its own, with
  // no thread in the address of a part that has none.
  const NEW_TYPES: [string, string, string][] = [
    ["dowel", "type=dowel&length=16&od=3&material=steel", "dowel_-_16_3_steel"],
    [
      "magnet",
      "type=magnet&length=3&od=10&material=steel",
      "magnet_-_3_10_steel",
    ],
    [
      "plunger",
      "type=plunger&length=4&od=3&material=steel",
      "plunger_-_4_3_steel",
    ],
    [
      "btbhcs",
      "type=btbhcs&length=8&od=3&material=black",
      "btbhcs_-_8_3_black",
    ],
    [
      "btshcs",
      "type=btshcs&length=12&od=2.5&material=steel",
      "btshcs_-_12_2.5_steel",
    ],
    [
      "squarenut",
      "type=squarenut&thread=M3&material=brass",
      "squarenut_M3_-_-_brass",
    ],
    [
      "nylocnut",
      "type=nylocnut&thread=M3&material=steel",
      "nylocnut_M3_-_-_steel",
    ],
    [
      "washerdim",
      "type=washerdim&thread=M3&length=0.5&od=6&material=steel",
      "washerdim_M3_0.5_6_steel",
    ],
  ];
  for (const [type, query, key] of NEW_TYPES) {
    const answer = await page.request.get(
      `/api/v1/part-pictures?v=2&${query}&size=40x40&ratio=2&scheme=light`,
    );
    expect(answer.status(), type).toBe(200);
    expect(answer.headers()["content-type"], type).toBe("image/webp");
    expect(answer.headers().etag, type).toBe(`"v2_${key}_40x40_r2_light"`);
    const body = await answer.body();
    expect(body.subarray(0, 4).toString(), type).toBe("RIFF");
    expect(body.subarray(8, 12).toString(), type).toBe("WEBP");
    expect(body.length, type).toBeGreaterThan(300);
  }
  // A plunger of a size that is not in the table and a dowel with a thread are refused.
  const noPlunger = await page.request.get(
    "/api/v1/part-pictures?v=2&type=plunger&od=6&length=7&material=steel&size=40x40&ratio=1&scheme=light",
  );
  expect(noPlunger.status()).toBe(400);
  const threaded = await page.request.get(
    "/api/v1/part-pictures?v=2&type=dowel&thread=M3&od=3&length=16&material=steel&size=40x40&ratio=1&scheme=light",
  );
  expect(threaded.status()).toBe(400);
  // A nylon-insert nut of M2 has no DIN 985 numbers here: refused.
  const noNyloc = await page.request.get(
    "/api/v1/part-pictures?v=2&type=nylocnut&thread=M2&material=steel&size=40x40&ratio=1&scheme=light",
  );
  expect(noNyloc.status()).toBe(400);

  const stranger = await playwright.request.newContext({
    baseURL: e2eEnv("E2E_APP_URL"),
  });
  try {
    const refused = await stranger.get(`/api/v1/part-pictures?${QUERY}`);
    expect(refused.status()).toBe(401);
    expect((await refused.json()).error.code).toBe("unauthorised");
  } finally {
    await stranger.dispose();
  }
});
