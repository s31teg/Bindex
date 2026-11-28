import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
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
import { createApiToken } from "@/server/auth/api-tokens";
import { createSession } from "@/server/auth/sessions";
import { photos } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { resetEnvCache } from "@/server/env";
import { storePhoto } from "@/server/services/media";
import { makeJpeg, makeMediaDir } from "@/server/services/media.fixtures";
import { resetData, setupTestDb } from "../../../../../test/helpers/db";
import { makeUser } from "../../../../../test/helpers/factories";

// `connection()` only works inside a Next.js request.
vi.mock("next/server", () => ({ connection: async () => {} }));

const holder = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@/server/db/client", () => ({ getDb: () => holder.db }));

import { GET } from "./route";

const t = setupTestDb();
let mediaDir: string;
let readToken: string;
let printToken: string;
let adminToken: string;
let sessionCookie: string;
let photoId: string;

const MISSING = "00000000-0000-4000-8000-000000000000";

beforeAll(async () => {
  mediaDir = await makeMediaDir();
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
  adminToken = (
    await createApiToken(t.db, user.id, { name: "admin", scopes: ["admin"] })
  ).token;
  sessionCookie = `${SESSION_COOKIE_NAME}=${(await createSession(t.db, user.id)).token}`;
  const photo = await storePhoto(t.db, {
    bytes: await makeJpeg({ width: 1200, height: 800 }),
  });
  photoId = photo.id;
});

function get(
  id: string,
  variant: string,
  headers: Record<string, string> = { authorization: `Bearer ${readToken}` },
) {
  return GET(
    new Request(`https://bindex.example.com/media/${id}/${variant}`, {
      headers,
    }),
    {
      params: Promise.resolve({ photoId: id, variant }),
    },
  );
}

describe("GET /media/[photoId]/[variant]", () => {
  it("serves the full image with the right headers", async () => {
    const response = await get(photoId, "full.jpg");
    expect(response.status).toBe(200);
    const [row] = await t.db
      .select()
      .from(photos)
      .where(eq(photos.id, photoId));
    const onDisk = await readFile(path.join(mediaDir, row?.storageKey ?? ""));
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(response.headers.get("content-length")).toBe(
      String(onDisk.byteLength),
    );
    expect(response.headers.get("etag")).toBe(`"${photoId}-full"`);
    expect(response.headers.get("cache-control")).toBe("private, no-cache");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-disposition")).toBe(
      `inline; filename="${photoId}.jpg"`,
    );
    expect(Buffer.from(await response.arrayBuffer()).equals(onDisk)).toBe(true);
  });

  it("serves the thumbnail as WebP", async () => {
    const response = await get(photoId, "thumb.webp");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/webp");
    expect(response.headers.get("etag")).toBe(`"${photoId}-thumb"`);
    expect(response.headers.get("content-disposition")).toBe(
      `inline; filename="${photoId}.webp"`,
    );
    const bytes = Buffer.from(await response.arrayBuffer());
    expect(bytes.subarray(0, 4).toString("ascii")).toBe("RIFF");
    expect(String(bytes.byteLength)).toBe(
      response.headers.get("content-length"),
    );
  });

  it("streams the file rather than buffering it", async () => {
    const response = await get(photoId, "full.jpg");
    expect(response.body).toBeInstanceOf(ReadableStream);
    const reader = (response.body as ReadableStream<Uint8Array>).getReader();
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
    }
    expect(String(total)).toBe(response.headers.get("content-length"));
  });

  it("answers a conditional GET with 304 and no body", async () => {
    const etag = `"${photoId}-full"`;
    for (const header of [etag, `W/${etag}`, `"other", ${etag}`, "*"]) {
      const response = await get(photoId, "full.jpg", {
        authorization: `Bearer ${readToken}`,
        "if-none-match": header,
      });
      expect(response.status, header).toBe(304);
      expect(response.headers.get("etag")).toBe(etag);
      expect(response.headers.get("cache-control")).toBe("private, no-cache");
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(await response.text()).toBe("");
    }
  });

  it("serves the full body when If-None-Match does not match, including the other variant's tag", async () => {
    for (const header of ['"nope"', `"${photoId}-thumb"`]) {
      const response = await get(photoId, "full.jpg", {
        authorization: `Bearer ${readToken}`,
        "if-none-match": header,
      });
      expect(response.status, header).toBe(200);
    }
  });

  it("does not answer 304 to an unauthenticated conditional request", async () => {
    const response = await get(photoId, "full.jpg", {
      "if-none-match": `"${photoId}-full"`,
    });
    expect(response.status).toBe(401);
  });

  it("makes the browser revalidate every view and never leaks the upload's hash in the ETag", async () => {
    const response = await get(photoId, "full.jpg");
    expect(response.headers.get("cache-control")).toBe("private, no-cache");
    expect(response.headers.get("cache-control")).not.toMatch(
      /max-age|immutable/,
    );
    const [row] = await t.db
      .select()
      .from(photos)
      .where(eq(photos.id, photoId));
    expect(response.headers.get("etag")).not.toContain(row?.sha256 ?? "x");
  });

  it("accepts a signed-in session, a read token and an admin token", async () => {
    expect(
      (await get(photoId, "full.jpg", { cookie: sessionCookie })).status,
    ).toBe(200);
    expect(
      (await get(photoId, "full.jpg", { authorization: `Bearer ${readToken}` }))
        .status,
    ).toBe(200);
    expect(
      (
        await get(photoId, "full.jpg", {
          authorization: `Bearer ${adminToken}`,
        })
      ).status,
    ).toBe(200);
  });
});

describe("access control", () => {
  it("answers 401 with no credentials", async () => {
    const response = await get(photoId, "full.jpg", {});
    expect(response.status).toBe(401);
    expect(response.headers.get("content-type")).toMatch(/json/);
    expect((await response.json()).error.code).toBe("unauthorised");
  });

  it("answers 401 for an invalid token and an unknown session", async () => {
    expect(
      (
        await get(photoId, "full.jpg", {
          authorization:
            "Bearer bdx_00000000_wrongwrongwrongwrongwrongwrongwrongwrong1",
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await get(photoId, "full.jpg", {
          cookie: `${SESSION_COOKIE_NAME}=${"b".repeat(43)}`,
        })
      ).status,
    ).toBe(401);
  });

  it("answers 403 for a token without the read scope", async () => {
    const response = await get(photoId, "full.jpg", {
      authorization: `Bearer ${printToken}`,
    });
    expect(response.status).toBe(403);
  });

  it("gives an unauthenticated caller the same answer whether or not the id exists", async () => {
    const known = await get(photoId, "full.jpg", {});
    const unknown = await get(MISSING, "full.jpg", {});
    const garbage = await get("../../etc/passwd", "nonsense", {});
    const bodies = await Promise.all(
      [known, unknown, garbage].map((r) => r.text()),
    );
    expect([known.status, unknown.status, garbage.status]).toEqual([
      401, 401, 401,
    ]);
    expect(new Set(bodies).size).toBe(1);
  });
});

describe("not found", () => {
  it("answers 404 for an unknown id", async () => {
    const response = await get(MISSING, "full.jpg");
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("not_found");
  });

  it("answers 404 for a malformed id", async () => {
    expect((await get("not-a-uuid", "full.jpg")).status).toBe(404);
    expect((await get("..%2F..%2Fetc%2Fpasswd", "full.jpg")).status).toBe(404);
  });

  it("answers 404 for any variant other than full.jpg and thumb.webp", async () => {
    for (const variant of [
      "full",
      "thumb",
      "full.png",
      "thumb.jpg",
      "FULL.JPG",
      "__proto__",
      "constructor",
      "../full.jpg",
      "",
    ]) {
      expect((await get(photoId, variant)).status, variant).toBe(404);
    }
  });

  it("answers 404 when the file has gone missing from disk", async () => {
    const [row] = await t.db
      .select()
      .from(photos)
      .where(eq(photos.id, photoId));
    await rm(path.join(mediaDir, row?.storageKey ?? ""));
    expect((await get(photoId, "full.jpg")).status).toBe(404);
    expect((await get(photoId, "thumb.webp")).status).toBe(200);
  });
});
