import { readdirSync, readFileSync, statSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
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
import { looseContents } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { resetEnvCache } from "@/server/env";
import { createApiFixtures } from "@/server/http/test-harness";
import { createLocation } from "@/server/services/locations";
import { storePlacePhoto } from "@/server/services/loose-contents";
import { makeMediaDir, makePlainPhoto } from "@/server/services/media.fixtures";
import { getSetting } from "@/server/services/settings";
import {
  resetData,
  setupTestDb,
} from "../../../../../../../../test/helpers/db";
import { makeUser } from "../../../../../../../../test/helpers/factories";
import * as read from "./route";

vi.mock("next/server", () => ({ connection: async () => {} }));
const holder = vi.hoisted(() => ({
  db: undefined as unknown,
  client: undefined as unknown,
}));
vi.mock("@/server/db/client", () => ({ getDb: () => holder.db }));
// The route calls the service as it is; the test gives the service a fake
// model (the service's own `deps`), never the network.
vi.mock("@/server/services/loose-reading", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server/services/loose-reading")>();
  return {
    ...actual,
    readPlacePhoto: (db: Database, id: string) =>
      actual.readPlacePhoto(db, id, {
        vision: {
          client: holder.client as never,
          env: {},
          log: () => {},
        },
      }),
  };
});

const t = setupTestDb();
let api: Awaited<ReturnType<typeof createApiFixtures>>;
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
  holder.db = t.db as Database;
  holder.client = undefined;
  api = await createApiFixtures(t.db, (await makeUser(t.db)).id);
});

function fakeModel(answer: () => Promise<unknown>) {
  const create = vi.fn(async () => answer());
  holder.client = { beta: { messages: { create } } };
  return create;
}

const ok = (things: string[], photo = "ok") => ({
  stop_reason: "end_turn",
  stop_details: null,
  content: [{ type: "text", text: JSON.stringify({ things, photo }) }],
});

const press = (idOrCode: string, as: "write" | "read" | "none" = "write") =>
  api.call(read.POST, {
    method: "POST",
    path: `/locations/${idOrCode}/loose-contents/read`,
    params: { idOrCode },
    as,
  });

async function binWithPhoto() {
  const bin = await createLocation(t.db, { name: "Bin 4", kind: "box" });
  const stored = await storePlacePhoto(t.db, {
    locationId: bin.id,
    bytes: await makePlainPhoto(320, 240),
  });
  return { bin, stored };
}

describe("POST /locations/{idOrCode}/loose-contents/read", () => {
  it("reads the photo and answers the contents with the waiting suggestion", async () => {
    const { bin, stored } = await binWithPhoto();
    const create = fakeModel(async () => ok(["Power bank", "USB sticks"]));
    const answer = await press(bin.code as string);
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({
      locationId: bin.id,
      lines: [],
      suggestion: {
        names: ["Power bank", "USB sticks"],
        note: null,
        photoId: stored.id,
      },
      reading: null,
    });
    expect(create).toHaveBeenCalledTimes(1);
    // The suggestion is not the list: a GET of it never shows it as a line.
    const [row] = await t.db
      .select()
      .from(looseContents)
      .where(eq(looseContents.locationId, bin.id));
    expect(row?.lines).toEqual([]);
  });

  it("needs the write scope: 401 without credentials, 403 to a read token, and no model call", async () => {
    const { bin } = await binWithPhoto();
    const create = fakeModel(async () => ok([]));
    expect((await press(bin.id, "none")).status).toBe(401);
    const refused = await press(bin.id, "read");
    expect(refused.status).toBe(403);
    expect(refused.body.error.details).toEqual({ requiredScope: "write" });
    expect(create).not.toHaveBeenCalled();
  });

  it("answers 400 when the place has no photo, and calls no model", async () => {
    const bin = await createLocation(t.db, { name: "Bin 4", kind: "box" });
    const create = fakeModel(async () => ok([]));
    const answer = await press(bin.id);
    expect(answer.status).toBe(400);
    expect(answer.body.error.message).toBe("Take a photo of Bin 4 first.");
    expect(create).not.toHaveBeenCalled();
  });

  it("answers 404 for an unknown place", async () => {
    expect((await press("ZZZZZZ")).status).toBe(404);
  });

  it("answers 503 with details.reason api when the model fails, and 503 credit: true when the account has no credit", async () => {
    const { bin } = await binWithPhoto();
    fakeModel(async () => {
      throw Anthropic.APIError.generate(
        500,
        { type: "error", error: { type: "api_error", message: "boom" } },
        undefined,
        new Headers(),
      );
    });
    const failed = await press(bin.id);
    expect(failed.status).toBe(503);
    expect(failed.body.error.code).toBe("unavailable");
    expect(failed.body.error.details).toEqual({ reason: "api" });
    expect(await getSetting(t.db, "visionCreditProblemAt")).toBeUndefined();

    fakeModel(async () => {
      throw Anthropic.APIError.generate(
        400,
        {
          type: "error",
          error: {
            type: "invalid_request_error",
            message:
              "Your credit balance is too low to access the Anthropic API.",
          },
        },
        undefined,
        new Headers(),
      );
    });
    const credit = await press(bin.id);
    expect(credit.status).toBe(503);
    expect(credit.body.error.details).toEqual({ reason: "api", credit: true });
    expect(credit.body.error.message).toBe(
      'Anthropic refused the request. It said: "Your credit balance is too low to access the Anthropic API." Press Read again, or type the list.',
    );
    expect(await getSetting(t.db, "visionCreditProblemAt")).toBeDefined();
  });

  it("answers 503 disabled when there is no key and no client", async () => {
    const { bin } = await binWithPhoto();
    const answer = await press(bin.id);
    expect(answer.status).toBe(503);
    expect(answer.body.error.details).toEqual({ reason: "disabled" });
  });

  it("answers 409 with details.reason reading while another reading holds the claim, without a model call", async () => {
    const { bin } = await binWithPhoto();
    await t.db.insert(looseContents).values({
      locationId: bin.id,
      readingStartedAt: sql`now()` as unknown as Date,
    });
    const create = fakeModel(async () => ok(["Power bank"]));
    const answer = await press(bin.id);
    expect(answer.status).toBe(409);
    expect(answer.body.error.details).toEqual({ reason: "reading" });
    expect(create).not.toHaveBeenCalled();
  });
});

// --- Nothing else starts a reading ---------------------------------------------------

const SRC = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../../../..",
);

function sourceFiles(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) sourceFiles(full, found);
    else if (/\.(ts|tsx)$/.test(entry) && !/\.test\.tsx?$/.test(entry)) {
      found.push(full);
    }
  }
  return found;
}

describe("nothing but this route starts a reading", () => {
  it("is the only caller of readPlacePhoto, and readLooseContents is called only by the service", () => {
    const callers = (name: string) =>
      sourceFiles(SRC)
        .filter((file) =>
          new RegExp(`\\b${name}\\b`).test(readFileSync(file, "utf8")),
        )
        .map((file) => path.relative(SRC, file).replaceAll(path.sep, "/"))
        .sort();
    expect(callers("readPlacePhoto")).toEqual([
      "app/api/v1/locations/[idOrCode]/loose-contents/read/route.ts",
      "server/services/loose-reading.ts",
    ]);
    expect(callers("readLooseContents")).toEqual([
      "server/services/loose-reading.ts",
      "server/services/vision.ts",
    ]);
  });

  it("is not called by any MCP tool, server action or page: the route's path appears only in the route and, later, the card's fetch", () => {
    const mentions = sourceFiles(SRC)
      .filter((file) =>
        readFileSync(file, "utf8").includes("loose-contents/read"),
      )
      .map((file) => path.relative(SRC, file).replaceAll(path.sep, "/"));
    for (const file of mentions) {
      expect(file.startsWith("server/mcp/"), file).toBe(false);
      expect(file.endsWith("actions.ts"), file).toBe(false);
      expect(file.endsWith("page.tsx"), file).toBe(false);
    }
  });

  // The checks above follow names. These follow the ways round a name: a
  // namespace import, a file that moves a photo through the packaging reader,
  // a path built from pieces or named in a new client file, an MCP tool.

  const importsOf = (file: string, from: RegExp) =>
    [
      ...readFileSync(file, "utf8").matchAll(
        /import[^;]*?from\s+["']([^"']+)["']/g,
      ),
    ]
      .filter((m) => from.test(m[1] ?? ""))
      .map((m) => m[0].replace(/\s+/g, " "));
  const relative = (file: string) =>
    path.relative(SRC, file).replaceAll(path.sep, "/");

  it("imports the place-photo reader only in the read route, and the page loader takes visionState alone", () => {
    for (const file of sourceFiles(SRC)) {
      const imports = importsOf(file, /loose-reading$/);
      if (imports.length === 0) continue;
      const name = relative(file);
      if (
        name === "app/api/v1/locations/[idOrCode]/loose-contents/read/route.ts"
      ) {
        expect(imports, name).toEqual([
          'import { readPlacePhoto } from "@/server/services/loose-reading"',
        ]);
      } else {
        // Anything else gets the card's state ("off", "on", "no-credit"), which asks nothing.
        expect(name, name).toBe("app/(app)/places/_data.ts");
        expect(imports, name).toEqual([
          'import { visionState } from "@/server/services/loose-reading"',
        ]);
      }
    }
    // Nobody else names the module in any other way (a dynamic import, a re-export).
    const mentioning = sourceFiles(SRC)
      .filter((file) => /loose-reading/.test(readFileSync(file, "utf8")))
      .map(relative)
      .filter((file) => !file.startsWith("server/services/loose-reading"))
      .sort();
    expect(mentioning).toEqual([
      "app/(app)/places/_data.ts",
      "app/api/v1/locations/[idOrCode]/loose-contents/read/route.ts",
    ]);
  });

  it("sends a photo through the packaging reader only from the intake and the reader itself", () => {
    const callers = sourceFiles(SRC)
      .filter((file) => /\breadPackaging\b/.test(readFileSync(file, "utf8")))
      .map(relative)
      .sort();
    expect(callers).toEqual([
      "server/services/intake.ts",
      "server/services/vision.ts",
    ]);
  });

  it("names the read route's path only in the route, the service that describes it and the card's controller", () => {
    const named = sourceFiles(SRC)
      .filter((file) =>
        /loose-contents\/(read|\$\{)|loose-contents\/["'`]\s*\+/.test(
          readFileSync(file, "utf8"),
        ),
      )
      .map(relative)
      .sort();
    expect(named).toEqual([
      "app/api/v1/locations/[idOrCode]/loose-contents/read/route.ts",
      "components/places/loose-controller.ts",
      "server/services/loose-reading.ts",
    ]);
  });

  it("gives no MCP file the vision reader or the place-photo reader", () => {
    for (const file of sourceFiles(path.join(SRC, "server/mcp"))) {
      const text = readFileSync(file, "utf8");
      expect(
        importsOf(file, /services\/vision$|\/vision$|loose-reading$/),
        relative(file),
      ).toEqual([]);
      expect(text, relative(file)).not.toMatch(
        /readPlacePhoto|readLooseContents|readPackaging/,
      );
    }
  });
});
