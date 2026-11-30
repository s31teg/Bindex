import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { SESSION_COOKIE_NAME } from "@/lib/auth-paths";
import {
  PICTURE_PATH,
  PICTURE_VERSION,
  partPictureUrl,
  pictureKey,
  sizeFromKey,
} from "@/lib/part-picture/url";
import { createApiToken } from "@/server/auth/api-tokens";
import { createSession } from "@/server/auth/sessions";
import type { Database } from "@/server/db/types";
import { resetEnvCache } from "@/server/env";
import { partPictures } from "@/server/part-pictures/service";
import { PICTURE_DIR_NAME } from "@/server/part-pictures/store";
import { resetData, setupTestDb } from "../../../../../test/helpers/db";
import { makeUser } from "../../../../../test/helpers/factories";

// `connection()` only works inside a Next.js request.
vi.mock("next/server", () => ({ connection: async () => {} }));
const holder = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@/server/db/client", () => ({ getDb: () => holder.db }));

import { GET } from "./route";

const t = setupTestDb({ checkDrift: false });
let mediaDir: string;
let readToken: string;
let printToken: string;
let sessionCookie: string;

const ORIGIN = "https://bindex.example.com";
const GOOD = `v=${PICTURE_VERSION}&type=bhcs&thread=M3&length=8&material=steel&size=64x64&ratio=1&scheme=light`;

beforeAll(async () => {
  mediaDir = await mkdtemp(path.join(os.tmpdir(), "bindex-picture-route-"));
  process.env.MEDIA_DIR = mediaDir;
  process.env.DATABASE_URL = "postgres://bindex@127.0.0.1:5432/bindex_unused";
  resetEnvCache();
});

afterAll(async () => {
  await rm(mediaDir, { recursive: true, force: true });
});

beforeEach(async () => {
  await resetData(t.db);
  holder.db = t.db as Database;
  const user = await makeUser(t.db);
  readToken = (
    await createApiToken(t.db, user.id, { name: "viewer", scopes: ["read"] })
  ).token;
  printToken = (
    await createApiToken(t.db, user.id, { name: "printer", scopes: ["print"] })
  ).token;
  sessionCookie = `${SESSION_COOKIE_NAME}=${(await createSession(t.db, user.id)).token}`;
});

type As = "read" | "print" | "session" | "none" | "bad";
function get(
  query: string,
  as: As = "read",
  headers: Record<string, string> = {},
) {
  const h: Record<string, string> = { ...headers };
  if (as === "read") h.authorization = `Bearer ${readToken}`;
  if (as === "print") h.authorization = `Bearer ${printToken}`;
  if (as === "bad") h.authorization = "Bearer bdx_not_a_real_token";
  if (as === "session") h.cookie = sessionCookie;
  return GET(new Request(`${ORIGIN}${PICTURE_PATH}?${query}`, { headers: h }), {
    params: Promise.resolve({}),
  });
}

describe("GET /api/v1/part-pictures", () => {
  it("answers 401 with the project's error shape when there is no session and no token", async () => {
    const answer = await get(GOOD, "none");
    expect(answer.status).toBe(401);
    expect(answer.headers.get("cache-control")).toBe("no-store");
    expect(await answer.json()).toMatchObject({
      error: { code: "unauthorised" },
    });
    const wrong = await get(GOOD, "bad");
    expect(wrong.status).toBe(401);
  });

  it("answers 401 even for a bad address, so an unsigned caller learns nothing", async () => {
    const answer = await get("type=../../etc/passwd", "none");
    expect(answer.status).toBe(401);
  });

  it("answers 403 to a token without the read scope", async () => {
    const answer = await get(GOOD, "print");
    expect(answer.status).toBe(403);
    expect(await answer.json()).toMatchObject({ error: { code: "forbidden" } });
  });

  it("answers a WebP with the long-lived cache header to a signed-in session", async () => {
    const answer = await get(GOOD, "session");
    expect(answer.status).toBe(200);
    expect(answer.headers.get("content-type")).toBe("image/webp");
    expect(answer.headers.get("cache-control")).toBe(
      "private, max-age=31536000, immutable",
    );
    expect(answer.headers.get("x-content-type-options")).toBe("nosniff");
    const bytes = Buffer.from(await answer.arrayBuffer());
    expect(answer.headers.get("content-length")).toBe(String(bytes.length));
    const meta = await sharp(bytes).metadata();
    expect(meta).toMatchObject({
      format: "webp",
      width: 64,
      height: 64,
      hasAlpha: true,
    });
  });

  it("answers a token with the read scope, and draws at the size times the ratio", async () => {
    const answer = await get(
      `v=${PICTURE_VERSION}&type=nut&thread=M5&material=brass&size=44x24&ratio=3&scheme=dark`,
    );
    expect(answer.status).toBe(200);
    const meta = await sharp(
      Buffer.from(await answer.arrayBuffer()),
    ).metadata();
    expect([meta.width, meta.height]).toEqual([132, 72]);
  });

  it("answers the address the page builds", async () => {
    const url = partPictureUrl(
      {
        type: "insert",
        thread: "M3",
        length: 4,
        outerDiameter: 5,
        material: "brass",
      },
      {
        size: sizeFromKey("40x40") as NonNullable<
          ReturnType<typeof sizeFromKey>
        >,
        ratio: 2,
        scheme: "dark",
      },
    );
    const answer = await get(url.slice(url.indexOf("?") + 1));
    expect(answer.status).toBe(200);
  });

  it("answers 200 image/webp for type=dowel&length=16&od=3&material=steel&size=40x40&ratio=3&scheme=light", async () => {
    const answer = await get(
      `v=${PICTURE_VERSION}&type=dowel&length=16&od=3&material=steel&size=40x40&ratio=3&scheme=light`,
    );
    expect(answer.status).toBe(200);
    expect(answer.headers.get("content-type")).toBe("image/webp");
    expect(answer.headers.get("etag")).toBe(
      `"v${PICTURE_VERSION}_dowel_-_16_3_steel_40x40_r3_light"`,
    );
    const meta = await sharp(
      Buffer.from(await answer.arrayBuffer()),
    ).metadata();
    expect([meta.format, meta.width, meta.height, meta.hasAlpha]).toEqual([
      "webp",
      120,
      120,
      true,
    ]);
  });

  it("answers 200 image/webp for type=nylocnut&thread=M3&material=steel&size=40x40&ratio=3&scheme=light", async () => {
    const answer = await get(
      `v=${PICTURE_VERSION}&type=nylocnut&thread=M3&material=steel&size=40x40&ratio=3&scheme=light`,
    );
    expect(answer.status).toBe(200);
    expect(answer.headers.get("content-type")).toBe("image/webp");
    expect(answer.headers.get("etag")).toBe(
      `"v${PICTURE_VERSION}_nylocnut_M3_-_-_steel_40x40_r3_light"`,
    );
  });

  it("answers a picture of every other new type", async () => {
    const base = `v=${PICTURE_VERSION}&material=steel&size=40x40&ratio=1&scheme=dark`;
    for (const query of [
      "type=magnet&length=3&od=10",
      "type=plunger&length=4&od=3",
      "type=btbhcs&length=8&od=3",
      "type=btshcs&length=12&od=2.5",
      "type=squarenut&thread=M3",
      "type=nylocnut&thread=M3",
      "type=washerdim&thread=M3&length=0.5&od=6",
    ]) {
      const answer = await get(`${query}&${base}`);
      expect(answer.status, query).toBe(200);
      expect(answer.headers.get("content-type")).toBe("image/webp");
    }
  });

  it("does not draw again for a second request of the same picture", async () => {
    const query = `v=${PICTURE_VERSION}&type=washer&thread=M4&material=steel&size=96x96&ratio=1&scheme=light`;
    const service = partPictures();
    const before = service.drawn;
    const first = await get(query);
    expect(first.status).toBe(200);
    expect(service.drawn).toBe(before + 1);
    const a = Buffer.from(await first.arrayBuffer());
    const second = await get(query, "session");
    const b = Buffer.from(await second.arrayBuffer());
    expect(service.drawn).toBe(before + 1);
    expect(b.equals(a)).toBe(true);
    // a different picture is drawn
    await get(query.replace("scheme=light", "scheme=dark"));
    expect(service.drawn).toBe(before + 2);
  });

  it("answers 304 to a matching If-None-Match without drawing anything", async () => {
    const query = `v=${PICTURE_VERSION}&type=fhcs&thread=M6&length=25&material=black&size=120x120&ratio=2&scheme=dark`;
    const key = "v2_fhcs_M6_25_-_black_120x120_r2_dark".replace(
      "v1",
      `v${PICTURE_VERSION}`,
    );
    const before = partPictures().drawn;
    const answer = await get(query, "read", { "if-none-match": `"${key}"` });
    expect(answer.status).toBe(304);
    expect(await answer.text()).toBe("");
    expect(answer.headers.get("cache-control")).toBe(
      "private, max-age=31536000, immutable",
    );
    expect(partPictures().drawn).toBe(before);
    // but a 304 still needs the caller to sign in
    expect(
      (await get(query, "none", { "if-none-match": `"${key}"` })).status,
    ).toBe(401);
    // and the ETag the answer carries is that key
    const full = await get(query);
    expect(full.headers.get("etag")).toBe(`"${key}"`);
  });

  it("clamps a length to half a millimetre and answers the same picture for every length that clamps to it", async () => {
    const base = `v=${PICTURE_VERSION}&type=shcs&thread=M3&material=steel&size=64x64&ratio=1&scheme=light`;
    const service = partPictures();
    const a = await get(`${base}&length=8.3`);
    const drawn = service.drawn;
    const b = await get(`${base}&length=8.5`);
    expect(a.headers.get("etag")).toBe(b.headers.get("etag"));
    expect(service.drawn).toBe(drawn);
    expect((await get(`${base}&length=500`)).headers.get("etag")).toBe(
      `"${pictureKey({
        drawing: {
          type: "shcs",
          thread: "M3",
          length: 100,
          outerDiameter: null,
          material: "steel",
        },
        size: sizeFromKey("64x64") as NonNullable<
          ReturnType<typeof sizeFromKey>
        >,
        ratio: 1,
        scheme: "light",
      })}"`,
    );
  });

  const BAD: [string, string, string][] = [
    [
      "an old version",
      GOOD.replace(`v=${PICTURE_VERSION}`, `v=${PICTURE_VERSION + 1}`),
      "v",
    ],
    ["no version", GOOD.replace(`v=${PICTURE_VERSION}&`, ""), "v"],
    ["an unknown type", GOOD.replace("type=bhcs", "type=grub"), "type"],
    [
      "a path as a type",
      GOOD.replace("type=bhcs", "type=..%2F..%2Fetc%2Fpasswd"),
      "type",
    ],
    [
      "a type with a slash",
      GOOD.replace("type=bhcs", "type=bhcs%2F..%2Fx"),
      "type",
    ],
    [
      "a thread outside the tables",
      GOOD.replace("thread=M3", "thread=M7"),
      "thread",
    ],
    [
      "a thread that is a path",
      GOOD.replace("thread=M3", "thread=..%2F..%2Fx"),
      "thread",
    ],
    ["a thread of M12", GOOD.replace("thread=M3", "thread=M12"), "thread"],
    [
      "a length that is not a number",
      GOOD.replace("length=8", "length=abc"),
      "length",
    ],
    ["a negative length", GOOD.replace("length=8", "length=-8"), "length"],
    [
      "a length in exponent form",
      GOOD.replace("length=8", "length=1e2"),
      "length",
    ],
    [
      "a length that is a path",
      GOOD.replace("length=8", "length=..%2Fx"),
      "length",
    ],
    ["a screw with no length", GOOD.replace("length=8&", ""), "length"],
    ["an od on a screw", `${GOOD}&od=5`, "od"],
    [
      "an unknown material",
      GOOD.replace("material=steel", "material=gold"),
      "material",
    ],
    [
      "a size that is not listed",
      GOOD.replace("size=64x64", "size=65x65"),
      "size",
    ],
    ["a huge size", GOOD.replace("size=64x64", "size=4000x4000"), "size"],
    [
      "a size that is a path",
      GOOD.replace("size=64x64", "size=64x64%2F..%2Fx"),
      "size",
    ],
    ["a ratio of 4", GOOD.replace("ratio=1", "ratio=4"), "ratio"],
    ["a ratio of 0", GOOD.replace("ratio=1", "ratio=0"), "ratio"],
    ["a ratio of 1.5", GOOD.replace("ratio=1", "ratio=1.5"), "ratio"],
    [
      "an unknown scheme",
      GOOD.replace("scheme=light", "scheme=sepia"),
      "scheme",
    ],
    ["a parameter nobody knows", `${GOOD}&file=..%2Fx`, ""],
    [
      "a plunger size that is not in the table",
      `v=${PICTURE_VERSION}&type=plunger&od=6&length=7&material=steel&size=64x64&ratio=1&scheme=light`,
      "od",
    ],
    [
      "a dowel with a thread",
      `v=${PICTURE_VERSION}&type=dowel&thread=M3&od=3&length=16&material=steel&size=64x64&ratio=1&scheme=light`,
      "thread",
    ],
    [
      "a magnet in black",
      `v=${PICTURE_VERSION}&type=magnet&od=10&length=3&material=black&size=64x64&ratio=1&scheme=light`,
      "material",
    ],
    [
      "a nylon-insert nut of M2",
      `v=${PICTURE_VERSION}&type=nylocnut&thread=M2&material=steel&size=64x64&ratio=1&scheme=light`,
      "thread",
    ],
    [
      "a dowel of a diameter ISO 2338 does not list",
      `v=${PICTURE_VERSION}&type=dowel&od=3.2&length=16&material=steel&size=64x64&ratio=1&scheme=light`,
      "od",
    ],
  ];
  it.each(
    BAD,
  )("refuses %s with a validation error", async (_label, query, field) => {
    const before = partPictures().drawn;
    const answer = await get(query);
    expect(answer.status).toBe(400);
    expect(answer.headers.get("cache-control")).toBe("no-store");
    const body = await answer.json();
    expect(body.error.code).toBe("validation_error");
    expect(typeof body.error.message).toBe("string");
    if (field) expect(body.error.details).toMatchObject({ field });
    expect(partPictures().drawn).toBe(before);
  });

  it("refuses a parameter given twice", async () => {
    const answer = await get(`${GOOD}&type=shcs`);
    expect(answer.status).toBe(400);
  });

  it("refuses an over-long value", async () => {
    const answer = await get(
      GOOD.replace("material=steel", `material=${"a".repeat(200)}`),
    );
    expect(answer.status).toBe(400);
  });

  it("writes only to its own folder under the media folder, whatever was asked", async () => {
    for (const query of BAD.map((b) => b[1])) await get(query);
    await get(`${GOOD}&x=1`);
    expect(await readdir(mediaDir)).toEqual([PICTURE_DIR_NAME]);
    for (const file of await readdir(path.join(mediaDir, PICTURE_DIR_NAME))) {
      expect(file).toMatch(
        /^v\d+_[a-z]+_(?:M[\d.]+|-)_[\d.-]+_[\d.-]+_[a-z]+_\d+x\d+_r\d_(light|dark)\.webp$/,
      );
    }
  });
});
