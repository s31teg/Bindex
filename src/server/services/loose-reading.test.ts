import { rm } from "node:fs/promises";
import Anthropic from "@anthropic-ai/sdk";
import { eq, sql } from "drizzle-orm";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import { makeLocation } from "../../../test/helpers/factories";
import { looseContents } from "../db/schema";
import { resetEnvCache } from "../env";
import {
  type AppError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from "../errors";
import { archiveLocation } from "./locations";
import {
  getLooseContents,
  setPlacePhoto,
  storePlacePhoto,
} from "./loose-contents";
import { readPlacePhoto, visionState } from "./loose-reading";
import { makeMediaDir, makePlainPhoto } from "./media.fixtures";
import { getSetting, setSetting } from "./settings";
import { type VisionClient, VisionError } from "./vision";

const t = setupTestDb();
let mediaDir: string;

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
});

let pictureNumber = 0;
async function picture() {
  pictureNumber += 1;
  return makePlainPhoto(320 + pictureNumber, 240);
}

/** Bin 4 in Drawer 2, holding a drawn photo. */
async function binWithPhoto() {
  const drawer = await makeLocation(t.db, { name: "Drawer 2", kind: "drawer" });
  const bin = await makeLocation(t.db, {
    name: "Bin 4",
    kind: "box",
    parentId: drawer.id,
  });
  const photo = await storePlacePhoto(t.db, {
    locationId: bin.id,
    bytes: await picture(),
  });
  return { drawer, bin, photo };
}

const reply = (things: string[], photo = "ok") => ({
  stop_reason: "end_turn",
  stop_details: null,
  content: [{ type: "text", text: JSON.stringify({ things, photo }) }],
});

function fakeClient(answer: () => Promise<unknown>) {
  const create = vi.fn(async () => answer());
  return {
    client: { beta: { messages: { create } } } as unknown as VisionClient,
    create,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function row(locationId: string) {
  const [found] = await t.db
    .select()
    .from(looseContents)
    .where(eq(looseContents.locationId, locationId));
  return found;
}

async function failure(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    return error as AppError;
  }
  throw new Error("expected a failure");
}

const apiError = (status: number, message: string) =>
  Anthropic.APIError.generate(
    status,
    { type: "error", error: { type: "invalid_request_error", message } },
    undefined,
    new Headers(),
  );

describe("readPlacePhoto", () => {
  it("stores the suggestion with its note and photo, and clears the claim", async () => {
    const { bin, photo } = await binWithPhoto();
    const { client, create } = fakeClient(async () =>
      reply(["Power bank", "USB sticks"]),
    );
    const contents = await readPlacePhoto(t.db, bin.id, {
      vision: { client, env: {}, log: () => {} },
    });
    expect(create).toHaveBeenCalledTimes(1);
    expect(contents.suggestion).toMatchObject({
      names: ["Power bank", "USB sticks"],
      note: null,
      photoId: photo.id,
    });
    expect(contents.reading).toBeNull();
    expect(contents.lines).toEqual([]);
    const stored = await row(bin.id);
    expect(stored?.suggested).toEqual(["Power bank", "USB sticks"]);
    expect(stored?.suggestedPhotoId).toBe(photo.id);
    expect(stored?.readingStartedAt).toBeNull();
    expect(stored?.suggestedAt).not.toBeNull();
    // A suggestion is never the list.
    expect(stored?.lines).toEqual([]);
    expect(stored?.rev).toBe(0);
  });

  it("stores the photo's own note, and an empty suggestion", async () => {
    const { bin } = await binWithPhoto();
    const { client } = fakeClient(async () => reply([], "too_dark"));
    const contents = await readPlacePhoto(t.db, bin.id, {
      vision: { client, env: {}, log: () => {} },
    });
    expect(contents.suggestion).toMatchObject({ names: [], note: "too_dark" });
  });

  it("makes no model call for a second press while the claim is held", async () => {
    const { bin } = await binWithPhoto();
    const gate = deferred<unknown>();
    const { client, create } = fakeClient(() => gate.promise);
    const options = { vision: { client, env: {}, log: () => {} } };
    const first = readPlacePhoto(t.db, bin.id, options);
    await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect((await getLooseContents(t.db, bin.id)).reading).not.toBeNull();

    const second = await failure(readPlacePhoto(t.db, bin.id, options));
    expect(second).toBeInstanceOf(ConflictError);
    expect(second.message).toBe(
      "This photo is already being read. The suggestion appears here when it is ready.",
    );
    expect((second as ConflictError).details).toMatchObject({
      reason: "reading",
    });
    expect(create).toHaveBeenCalledTimes(1);

    gate.resolve(reply(["Power bank"]));
    expect((await first).suggestion?.names).toEqual(["Power bank"]);
  });

  it("takes over a claim older than three minutes", async () => {
    const { bin } = await binWithPhoto();
    await t.db.insert(looseContents).values({
      locationId: bin.id,
      readingStartedAt: sql`now() - interval '4 minutes'` as unknown as Date,
    });
    expect((await getLooseContents(t.db, bin.id)).reading).toBeNull();
    const { client, create } = fakeClient(async () => reply(["Card reader"]));
    const contents = await readPlacePhoto(t.db, bin.id, {
      vision: { client, env: {}, log: () => {} },
    });
    expect(create).toHaveBeenCalledTimes(1);
    expect(contents.suggestion?.names).toEqual(["Card reader"]);
  });

  it("clears the claim and stores nothing when the reading fails, and rethrows", async () => {
    const { bin } = await binWithPhoto();
    const { client } = fakeClient(async () => {
      throw apiError(500, "boom");
    });
    const error = await failure(
      readPlacePhoto(t.db, bin.id, {
        vision: { client, env: {}, log: () => {} },
      }),
    );
    expect(error).toBeInstanceOf(VisionError);
    expect((error as VisionError).reason).toBe("api");
    const stored = await row(bin.id);
    expect(stored?.readingStartedAt).toBeNull();
    expect(stored?.suggested).toBeNull();
    // The claim is free: a new press goes through.
    const ok = fakeClient(async () => reply(["Power bank"]));
    await readPlacePhoto(t.db, bin.id, {
      vision: { client: ok.client, env: {}, log: () => {} },
    });
    expect(ok.create).toHaveBeenCalledTimes(1);
  });

  it("keeps an earlier suggestion's absence: a failed reading does not touch the list", async () => {
    const { bin } = await binWithPhoto();
    const { client } = fakeClient(async () => {
      throw new Error("socket hang up");
    });
    await failure(
      readPlacePhoto(t.db, bin.id, {
        vision: { client, env: {}, log: () => {} },
      }),
    );
    expect((await getLooseContents(t.db, bin.id)).lines).toEqual([]);
  });

  it("remembers a credit failure and forgets it after a reading that works", async () => {
    const { bin } = await binWithPhoto();
    const failing = fakeClient(async () => {
      throw apiError(
        400,
        "Your credit balance is too low to access the Anthropic API.",
      );
    });
    const error = await failure(
      readPlacePhoto(t.db, bin.id, {
        vision: { client: failing.client, env: {}, log: () => {} },
      }),
    );
    expect((error as VisionError).message).toContain("Press Read again");
    expect(error.details).toEqual({ reason: "api", credit: true });
    expect(await getSetting(t.db, "visionCreditProblemAt")).toBeDefined();

    const ok = fakeClient(async () => reply(["Power bank"]));
    await readPlacePhoto(t.db, bin.id, {
      vision: { client: ok.client, env: {}, log: () => {} },
    });
    expect(await getSetting(t.db, "visionCreditProblemAt")).toBeUndefined();
  });

  it("does not remember a failure that is not about credit", async () => {
    const { bin } = await binWithPhoto();
    const failing = fakeClient(async () => {
      throw apiError(401, "bad key");
    });
    const error = await failure(
      readPlacePhoto(t.db, bin.id, {
        vision: { client: failing.client, env: {}, log: () => {} },
      }),
    );
    expect(error.details).toEqual({ reason: "api" });
    expect(await getSetting(t.db, "visionCreditProblemAt")).toBeUndefined();
  });

  it("refuses a place with no photo, naming it, and makes no call", async () => {
    const bin = await makeLocation(t.db, { name: "Bin 4", kind: "box" });
    const { client, create } = fakeClient(async () => reply([]));
    const error = await failure(
      readPlacePhoto(t.db, bin.id, { vision: { client, env: {} } }),
    );
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.message).toBe("Take a photo of Bin 4 first.");
    expect(create).not.toHaveBeenCalled();
    expect(await row(bin.id)).toBeUndefined();
  });

  it("is refused without a key and without an injected client, and leaves no claim", async () => {
    const { bin } = await binWithPhoto();
    const error = await failure(
      readPlacePhoto(t.db, bin.id, { vision: { env: {} } }),
    );
    expect(error).toBeInstanceOf(VisionError);
    expect((error as VisionError).reason).toBe("disabled");
    expect(error.message).toContain("Type the list.");
    expect((await row(bin.id))?.readingStartedAt ?? null).toBeNull();
    const off = fakeClient(async () => reply([]));
    const explicit = await failure(
      readPlacePhoto(t.db, bin.id, {
        vision: { client: off.client, enabled: false },
      }),
    );
    expect((explicit as VisionError).reason).toBe("disabled");
    expect(off.create).not.toHaveBeenCalled();
  });

  it("refuses an unknown place, a compartment and an archived place before any call", async () => {
    const { client, create } = fakeClient(async () => reply([]));
    const options = { vision: { client, env: {} } };
    await expect(
      readPlacePhoto(t.db, "00000000-0000-4000-8000-000000000000", options),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      readPlacePhoto(t.db, "not-an-id", options),
    ).rejects.toBeInstanceOf(NotFoundError);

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
    const compartment = await failure(readPlacePhoto(t.db, cell.id, options));
    expect(compartment).toBeInstanceOf(ValidationError);
    expect(compartment.message).toBe(
      "A compartment has no photo of its own. Give its box one.",
    );

    const { drawer, bin } = await binWithPhoto();
    await archiveLocation(t.db, drawer.id);
    const inside = await failure(readPlacePhoto(t.db, bin.id, options));
    expect(inside).toBeInstanceOf(ConflictError);
    expect(inside.message).toBe(
      "Unarchive Drawer 2 to change its photo or list.",
    );
    expect(create).not.toHaveBeenCalled();
  });

  it("stores the suggestion with the old photo's id when the photo is retaken mid-reading, and does not show it", async () => {
    const { bin, photo } = await binWithPhoto();
    const gate = deferred<unknown>();
    const { client, create } = fakeClient(() => gate.promise);
    const reading = readPlacePhoto(t.db, bin.id, {
      vision: { client, env: {}, log: () => {} },
    });
    await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    // Retake: the new photo becomes the place's, the old row is deleted.
    const next = await storePlacePhoto(t.db, {
      locationId: bin.id,
      bytes: await picture(),
    });
    expect(next.id).not.toBe(photo.id);
    gate.resolve(reply(["Power bank"]));
    const contents = await reading;
    expect(contents.suggestion).toBeNull();
    expect(contents.photo?.id).toBe(next.id);
    // The old photo's row is gone, so there is nothing to point at: the
    // suggestion is not stored, and the claim is free.
    const stored = await row(bin.id);
    expect(stored?.suggested).toBeNull();
    expect(stored?.readingStartedAt).toBeNull();
  });

  it("keeps a suggestion for a photo that still exists but is no longer the place's, unshown", async () => {
    const { bin, photo } = await binWithPhoto();
    const gate = deferred<unknown>();
    const { client, create } = fakeClient(() => gate.promise);
    const reading = readPlacePhoto(t.db, bin.id, {
      vision: { client, env: {}, log: () => {} },
    });
    await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    // Another place's pointer keeps the old row alive while this place moves on.
    const other = await makeLocation(t.db, { name: "Bin 5", kind: "box" });
    await setPlacePhoto(t.db, other.id, photo.id);
    const next = await storePlacePhoto(t.db, {
      locationId: bin.id,
      bytes: await picture(),
    });
    gate.resolve(reply(["Power bank"]));
    const contents = await reading;
    expect(contents.photo?.id).toBe(next.id);
    expect(contents.suggestion).toBeNull();
    // Kept on the row, with the id of the photo that was read.
    const stored = await row(bin.id);
    expect(stored?.suggested).toEqual(["Power bank"]);
    expect(stored?.suggestedPhotoId).toBe(photo.id);
  });

  it("is not given an abort signal: the model call carries only its own timer's", async () => {
    const { bin } = await binWithPhoto();
    const create = vi.fn(
      async (_body: unknown, _options?: { signal?: AbortSignal }) =>
        reply(["Power bank"]),
    );
    const client = {
      beta: { messages: { create } },
    } as unknown as VisionClient;
    await readPlacePhoto(t.db, bin.id, {
      vision: { client, env: {}, log: () => {} },
    });
    const options = create.mock.calls[0]?.[1];
    // The reader's own 60 s timer aborts it; nothing from a request does.
    expect(options?.signal?.aborted).toBe(false);
  });

  it("writes no stock, movement or check line", async () => {
    const { bin } = await binWithPhoto();
    const before = await t.db.execute(sql`
      select (select count(*) from stock) as s,
             (select count(*) from stock_movements) as m,
             (select count(*) from stock_check_lines) as c`);
    const { client } = fakeClient(async () => reply(["Power bank"]));
    await readPlacePhoto(t.db, bin.id, {
      vision: { client, env: {}, log: () => {} },
    });
    const after = await t.db.execute(sql`
      select (select count(*) from stock) as s,
             (select count(*) from stock_movements) as m,
             (select count(*) from stock_check_lines) as c`);
    expect(JSON.stringify(after)).toBe(JSON.stringify(before));
  });
});

describe("visionState", () => {
  const KEY = { ANTHROPIC_API_KEY: "not-a-real-key" };

  it("is off without a key, whatever was remembered", async () => {
    expect(await visionState(t.db, { env: {} })).toBe("off");
    await setSetting(t.db, "visionCreditProblemAt", new Date().toISOString());
    expect(await visionState(t.db, { env: {} })).toBe("off");
  });

  it("is on with a key, no-credit for seven days after a credit failure, and on again after", async () => {
    expect(await visionState(t.db, { env: KEY })).toBe("on");
    const at = new Date("2026-11-03T10:00:00.000Z");
    await setSetting(t.db, "visionCreditProblemAt", at.toISOString());
    const days = (n: number) => new Date(at.getTime() + n * 24 * 3_600_000);
    expect(await visionState(t.db, { env: KEY, now: days(6.9) })).toBe(
      "no-credit",
    );
    expect(await visionState(t.db, { env: KEY, now: days(7.1) })).toBe("on");
  });

  it("reads process.env by default", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(await visionState(t.db)).toBe("off");
    vi.stubEnv("ANTHROPIC_API_KEY", "not-a-real-key");
    expect(await visionState(t.db)).toBe("on");
    vi.unstubAllEnvs();
  });
});
