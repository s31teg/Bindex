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
import { items, locations, photos } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { resetEnvCache } from "@/server/env";
import {
  HEIC_HELP,
  MAX_PHOTO_BYTES,
  UNSUPPORTED_TYPE_MESSAGE,
} from "@/server/services/media";
import {
  heicBytes,
  makeJpeg,
  makeMediaDir,
  makePlainPhoto,
  makeQrPng,
  textBytes,
} from "@/server/services/media.fixtures";
import { resetData, setupTestDb } from "../../../../../test/helpers/db";
import {
  makeItem,
  makeLocation,
  makeUser,
} from "../../../../../test/helpers/factories";

// `connection()` only works inside a Next.js request.
vi.mock("next/server", () => ({ connection: async () => {} }));

const holder = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@/server/db/client", () => ({ getDb: () => holder.db }));

import { POST } from "./route";

const t = setupTestDb();
let mediaDir: string;
let writeToken: string;
let readToken: string;
let sessionCookie: string;

const URL_ = "https://bindex.example.com/api/v1/photos";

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
  writeToken = (
    await createApiToken(t.db, user.id, { name: "uploader", scopes: ["write"] })
  ).token;
  readToken = (
    await createApiToken(t.db, user.id, { name: "viewer", scopes: ["read"] })
  ).token;
  sessionCookie = `${SESSION_COOKIE_NAME}=${(await createSession(t.db, user.id)).token}`;
});

type Part = { name: string; value: string | Uint8Array; filename?: string };

/** A multipart body as bytes, so Content-Length can be set or left out as a test needs. */
async function multipart(parts: Part[]) {
  const form = new FormData();
  for (const part of parts) {
    if (typeof part.value === "string") form.append(part.name, part.value);
    else
      form.append(
        part.name,
        new Blob([new Uint8Array(part.value)], {
          type: "application/octet-stream",
        }),
        part.filename ?? "photo.jpg",
      );
  }
  const response = new Response(form);
  return {
    body: new Uint8Array(await response.arrayBuffer()),
    contentType: response.headers.get("content-type") ?? "",
  };
}

async function upload(
  parts: Part[],
  headers: Record<string, string> = { authorization: `Bearer ${writeToken}` },
  options: { contentLength?: boolean } = {},
) {
  const { body, contentType } = await multipart(parts);
  const all: Record<string, string> = {
    "content-type": contentType,
    ...headers,
  };
  if (options.contentLength !== false)
    all["content-length"] = String(body.byteLength);
  return POST(new Request(URL_, { method: "POST", headers: all, body }));
}

const file = (bytes: Uint8Array, name = "photo.jpg"): Part => ({
  name: "file",
  value: bytes,
  filename: name,
});

describe("POST /api/v1/photos", () => {
  it("stores a photo and answers with its id, URLs, size and decoded codes", async () => {
    const text = "https://bindex.example.com/I/K7M2QX";
    const response = await upload([file(await makeQrPng(text), "pack.png")]);
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(Object.keys(body).sort()).toEqual(
      ["decoded", "height", "id", "thumbUrl", "url", "width"].sort(),
    );
    expect(body.url).toBe(`/media/${body.id}/full.jpg`);
    expect(body.thumbUrl).toBe(`/media/${body.id}/thumb.webp`);
    expect(body.width).toBeGreaterThan(0);
    expect(body.height).toBeGreaterThan(0);
    expect(body.decoded).toEqual([{ format: "QRCode", text }]);
    expect(await t.db.select().from(photos)).toHaveLength(1);
  });

  it("ignores the uploaded file name entirely", async () => {
    const response = await upload([
      file(await makeJpeg(), "../../../etc/passwd"),
    ]);
    expect(response.status).toBe(201);
    const [row] = await t.db.select().from(photos);
    expect(row?.storageKey).toMatch(
      /^[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{64}\.jpg$/,
    );
  });

  it("attaches to an item with kind and itemId", async () => {
    const item = await makeItem(t.db);
    const response = await upload([
      file(await makeJpeg()),
      { name: "kind", value: "packaging" },
      { name: "itemId", value: item.id },
    ]);
    expect(response.status).toBe(201);
    const { id } = await response.json();
    const [row] = await t.db.select().from(photos).where(eq(photos.id, id));
    expect(row?.kind).toBe("packaging");
    expect(row?.itemId).toBe(item.id);
    const [updated] = await t.db
      .select()
      .from(items)
      .where(eq(items.id, item.id));
    expect(updated?.primaryPhotoId).toBe(id);
  });

  it("returns 200 and the same id for a photo uploaded twice", async () => {
    const bytes = await makeJpeg({ width: 300, height: 200 });
    const first = await upload([file(bytes)]);
    const second = await upload([file(bytes)]);
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect((await second.json()).id).toBe((await first.json()).id);
    expect(await t.db.select().from(photos)).toHaveLength(1);
  });

  it("treats blank optional fields as absent", async () => {
    const response = await upload([
      file(await makeJpeg()),
      { name: "kind", value: "" },
      { name: "itemId", value: "" },
    ]);
    expect(response.status).toBe(201);
  });

  it("accepts a signed-in same-origin session", async () => {
    const response = await upload([file(await makeJpeg())], {
      cookie: sessionCookie,
      origin: "https://bindex.example.com",
      host: "bindex.example.com",
    });
    expect(response.status).toBe(201);
  });
});

describe("authentication and scope", () => {
  it("answers 401 with no credentials, and stores nothing", async () => {
    const response = await upload([file(await makeJpeg())], {});
    expect(response.status).toBe(401);
    expect((await response.json()).error.code).toBe("unauthorised");
    expect(await t.db.select().from(photos)).toHaveLength(0);
  });

  it("answers 401 for an invalid token", async () => {
    const response = await upload([file(await makeJpeg())], {
      authorization:
        "Bearer bdx_00000000_notarealtokennotarealtokennotarealtoken123",
    });
    expect(response.status).toBe(401);
  });

  it("answers 401 for an unknown session cookie", async () => {
    const response = await upload([file(await makeJpeg())], {
      cookie: `${SESSION_COOKIE_NAME}=${"a".repeat(43)}`,
      origin: "https://bindex.example.com",
      host: "bindex.example.com",
    });
    expect(response.status).toBe(401);
  });

  it("answers 403 for a token without the write scope", async () => {
    const response = await upload([file(await makeJpeg())], {
      authorization: `Bearer ${readToken}`,
    });
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("forbidden");
    expect(await t.db.select().from(photos)).toHaveLength(0);
  });

  it("answers 403 for a cross-origin session upload", async () => {
    const response = await upload([file(await makeJpeg())], {
      cookie: sessionCookie,
      origin: "https://attacker.example.net",
      host: "bindex.example.com",
    });
    expect(response.status).toBe(403);
  });

  it("does not read the body of an unauthenticated request", async () => {
    let pulled = false;
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          pulled = true;
          controller.close();
        },
      },
      { highWaterMark: 0 },
    );
    const response = await POST(
      new Request(URL_, {
        method: "POST",
        headers: { "content-type": "multipart/form-data; boundary=x" },
        body,
        duplex: "half",
      } as RequestInit),
    );
    expect(response.status).toBe(401);
    expect(pulled).toBe(false);
  });
});

describe("size limits", () => {
  it("refuses by Content-Length before reading the body", async () => {
    let pulled = false;
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          pulled = true;
          controller.enqueue(new Uint8Array(10));
          controller.close();
        },
      },
      { highWaterMark: 0 },
    );
    const response = await POST(
      new Request(URL_, {
        method: "POST",
        headers: {
          authorization: `Bearer ${writeToken}`,
          "content-type": "multipart/form-data; boundary=x",
          "content-length": String(MAX_PHOTO_BYTES + 1024 * 1024),
        },
        body,
        duplex: "half",
      } as RequestInit),
    );
    expect(response.status).toBe(413);
    expect((await response.json()).error.code).toBe("validation_error");
    expect(pulled).toBe(false);
  });

  it("stops reading a body that is larger than it said, or that has no Content-Length", async () => {
    const chunk = new Uint8Array(1024 * 1024);
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent >= 40) return controller.close();
        sent += 1;
        controller.enqueue(chunk);
      },
    });
    const response = await POST(
      new Request(URL_, {
        method: "POST",
        headers: {
          authorization: `Bearer ${writeToken}`,
          "content-type": "multipart/form-data; boundary=x",
        },
        body,
        duplex: "half",
      } as RequestInit),
    );
    expect(response.status).toBe(413);
    // It gave up near the limit instead of consuming all 40 MB.
    expect(sent).toBeLessThan(20);
  });

  it("rejects a file over 15 MB by its real size", async () => {
    const big = new Uint8Array(MAX_PHOTO_BYTES + 1);
    big.set([0xff, 0xd8, 0xff]);
    // The declared length is small, so only the real size can catch it.
    const { body, contentType } = await multipart([file(big)]);
    const response = await POST(
      new Request(URL_, {
        method: "POST",
        headers: {
          authorization: `Bearer ${writeToken}`,
          "content-type": contentType,
          "content-length": "1000",
        },
        body,
      }),
    );
    expect(response.status).toBe(413);
    expect(await t.db.select().from(photos)).toHaveLength(0);
  });

  it("accepts a request with no Content-Length when it is within the limit", async () => {
    const response = await upload([file(await makeJpeg())], undefined, {
      contentLength: false,
    });
    expect(response.status).toBe(201);
  });

  it("rejects a malformed Content-Length", async () => {
    const { body, contentType } = await multipart([file(await makeJpeg())]);
    for (const value of ["lots", "-5"]) {
      const response = await POST(
        new Request(URL_, {
          method: "POST",
          headers: {
            authorization: `Bearer ${writeToken}`,
            "content-type": contentType,
            "content-length": value,
          },
          body,
        }),
      );
      expect(response.status, value).toBe(400);
    }
  });
});

describe("bad input", () => {
  it("rejects a text file renamed .jpg with 400 and the reason", async () => {
    const response = await upload([file(textBytes(), "photo.jpg")]);
    expect(response.status).toBe(400);
    const { error } = await response.json();
    expect(error.code).toBe("validation_error");
    expect(error.message).toBe(UNSUPPORTED_TYPE_MESSAGE);
  });

  it("rejects HEIC with the iPhone instructions", async () => {
    const response = await upload([file(heicBytes(), "IMG_0001.HEIC")]);
    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toBe(HEIC_HELP);
  });

  it("rejects a request with no file field", async () => {
    const response = await upload([{ name: "kind", value: "item" }]);
    expect(response.status).toBe(400);
  });

  it("rejects a text value where the file should be", async () => {
    const response = await upload([{ name: "file", value: "not a file" }]);
    expect(response.status).toBe(400);
  });

  it("rejects a body that is not multipart", async () => {
    const response = await POST(
      new Request(URL_, {
        method: "POST",
        headers: {
          authorization: `Bearer ${writeToken}`,
          "content-type": "application/json",
        },
        body: "{}",
      }),
    );
    expect(response.status).toBe(400);
  });

  it("rejects a garbled multipart body", async () => {
    const response = await POST(
      new Request(URL_, {
        method: "POST",
        headers: {
          authorization: `Bearer ${writeToken}`,
          "content-type": "multipart/form-data; boundary=zzz",
        },
        body: "this is not multipart",
      }),
    );
    expect(response.status).toBe(400);
  });

  it("rejects an invalid kind or id, and an unknown item", async () => {
    const bytes = await makeJpeg();
    const badKind = await upload([
      file(bytes),
      { name: "kind", value: "selfie" },
    ]);
    expect(badKind.status).toBe(400);
    expect((await badKind.json()).error.details.issues[0].path).toBe("kind");

    const badId = await upload([
      file(bytes),
      { name: "itemId", value: "not-a-uuid" },
    ]);
    expect(badId.status).toBe(400);

    const unknown = await upload([
      file(bytes),
      { name: "locationId", value: "00000000-0000-4000-8000-000000000000" },
    ]);
    expect(unknown.status).toBe(404);
    expect(await t.db.select().from(photos)).toHaveLength(0);
  });

  it("writes only under MEDIA_DIR", async () => {
    await upload([file(await makeJpeg())]);
    const [row] = await t.db.select().from(photos);
    const stored = await readFile(path.join(mediaDir, row?.storageKey ?? ""));
    expect(stored[0]).toBe(0xff);
  });
});

describe("replace=true: a place's photo", () => {
  const replace = { name: "replace", value: "true" };

  it("makes the photo the place's photo, answers replacedPhotoId and deletes the old row", async () => {
    const bin = await makeLocation(t.db, { name: "Bin 4", kind: "box" });
    const first = await upload([
      file(await makePlainPhoto(320, 240)),
      { name: "locationId", value: bin.id },
      replace,
    ]);
    expect(first.status).toBe(201);
    const firstBody = await first.json();
    expect(firstBody.replacedPhotoId).toBeNull();
    expect(Object.keys(firstBody).sort()).toEqual(
      [
        "decoded",
        "height",
        "id",
        "replacedPhotoId",
        "thumbUrl",
        "url",
        "width",
      ].sort(),
    );
    const [placed] = await t.db
      .select()
      .from(locations)
      .where(eq(locations.id, bin.id));
    expect(placed?.photoId).toBe(firstBody.id);

    const second = await upload([
      file(await makePlainPhoto(330, 240)),
      { name: "locationId", value: bin.id },
      replace,
    ]);
    expect(second.status).toBe(201);
    const secondBody = await second.json();
    expect(secondBody.replacedPhotoId).toBe(firstBody.id);
    const [after] = await t.db
      .select()
      .from(locations)
      .where(eq(locations.id, bin.id));
    expect(after?.photoId).toBe(secondBody.id);
    const rows = await t.db.select().from(photos);
    expect(rows.map((row) => row.id)).toEqual([secondBody.id]);
  });

  it("is 400 without a locationId, with an itemId or an intakeId, or with another kind", async () => {
    const bytes = await makeJpeg();
    const item = await makeItem(t.db);
    const bin = await makeLocation(t.db, { name: "Bin 4", kind: "box" });
    const bare = await upload([file(bytes), replace]);
    expect(bare.status).toBe(400);
    expect((await bare.json()).error.message).toBe(
      "replace takes a locationId and nothing else",
    );
    const withItem = await upload([
      file(bytes),
      replace,
      { name: "locationId", value: bin.id },
      { name: "itemId", value: item.id },
    ]);
    expect(withItem.status).toBe(400);
    const onlyItem = await upload([
      file(bytes),
      replace,
      { name: "itemId", value: item.id },
    ]);
    expect(onlyItem.status).toBe(400);
    const otherKind = await upload([
      file(bytes),
      replace,
      { name: "locationId", value: bin.id },
      { name: "kind", value: "packaging" },
    ]);
    expect(otherKind.status).toBe(400);
    const notTrue = await upload([
      file(bytes),
      { name: "replace", value: "yes" },
      { name: "locationId", value: bin.id },
    ]);
    expect(notTrue.status).toBe(400);
    expect(await t.db.select().from(photos)).toHaveLength(0);
  });

  it("answers 400 for a compartment, naming the box, and stores nothing", async () => {
    const box = await makeLocation(t.db, {
      name: "Box 01",
      kind: "box",
      gridRows: 1,
      gridCols: 1,
    });
    const cell = await makeLocation(t.db, {
      name: "A1",
      kind: "compartment",
      parentId: box.id,
      rowIdx: 0,
      colIdx: 0,
    });
    const response = await upload([
      file(await makeJpeg()),
      replace,
      { name: "locationId", value: cell.id },
    ]);
    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toBe(
      "A compartment has no photo of its own. Give its box one.",
    );
    expect(await t.db.select().from(photos)).toHaveLength(0);
  });

  it("answers 409 for an archived place", async () => {
    const bin = await makeLocation(t.db, {
      name: "Bin 4",
      kind: "box",
      archivedAt: new Date(),
    });
    const response = await upload([
      file(await makeJpeg()),
      replace,
      { name: "locationId", value: bin.id },
    ]);
    expect(response.status).toBe(409);
    expect((await response.json()).error.message).toBe(
      "Unarchive Bin 4 to change its photo or list.",
    );
  });

  it("is refused to a read token, and stores nothing", async () => {
    const bin = await makeLocation(t.db, { name: "Bin 4", kind: "box" });
    const response = await upload(
      [file(await makeJpeg()), replace, { name: "locationId", value: bin.id }],
      { authorization: `Bearer ${readToken}` },
    );
    expect(response.status).toBe(403);
    expect(await t.db.select().from(photos)).toHaveLength(0);
  });

  it("without replace, still only attaches: a place's pointer is set only while it has none", async () => {
    const bin = await makeLocation(t.db, { name: "Bin 4", kind: "box" });
    const one = await (
      await upload([
        file(await makePlainPhoto(320, 240)),
        { name: "locationId", value: bin.id },
      ])
    ).json();
    const two = await (
      await upload([
        file(await makePlainPhoto(330, 240)),
        { name: "locationId", value: bin.id },
      ])
    ).json();
    expect(two.replacedPhotoId).toBeUndefined();
    const [placed] = await t.db
      .select()
      .from(locations)
      .where(eq(locations.id, bin.id));
    expect(placed?.photoId).toBe(one.id);
    expect(await t.db.select().from(photos)).toHaveLength(2);
  });

  it("without replace, a photo that belongs to a place only is not read for codes either", async () => {
    const drawer = await makeLocation(t.db, {
      name: "Drawer 3",
      kind: "drawer",
    });
    const response = await upload([
      file(await makeQrPng("MADE-UP-QR-TEXT"), "drawer.png"),
      { name: "kind", value: "location" },
      { name: "locationId", value: drawer.id },
    ]);
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.decoded).toEqual([]);
    const [row] = await t.db
      .select()
      .from(photos)
      .where(eq(photos.id, body.id));
    expect(row?.decoded).toEqual([]);
    // It became the place's photo, which is why its codes must not be kept.
    const [placed] = await t.db
      .select()
      .from(locations)
      .where(eq(locations.id, drawer.id));
    expect(placed?.photoId).toBe(body.id);
  });

  it("a photo that names an item as well as a place is still read for codes", async () => {
    const drawer = await makeLocation(t.db, {
      name: "Drawer 3",
      kind: "drawer",
    });
    const item = await makeItem(t.db, { name: "Wing nut" });
    const text = "MADE-UP-PACKET-TEXT";
    const response = await upload([
      file(await makeQrPng(text), "packet.png"),
      { name: "itemId", value: item.id },
      { name: "locationId", value: drawer.id },
    ]);
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.decoded).toEqual([{ format: "QRCode", text }]);
  });
});
