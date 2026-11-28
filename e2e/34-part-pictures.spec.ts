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
