import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { ApiScope } from "@/lib/domain";
import type { Database } from "@/server/db/types";
import type { RouteHandler } from "@/server/http";
import { createApiFixtures } from "@/server/http/test-harness";
import { setupTestDb } from "../../../../test/helpers/db";
import { makeUser } from "../../../../test/helpers/factories";

vi.mock("next/server", () => ({ connection: async () => {} }));
const holder = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@/server/db/client", () => ({ getDb: () => holder.db }));

/**
 * The API's security contract in one table: every endpoint, the method, and
 * the scope it needs. The tests below check that each answers 401 without
 * credentials and 403 to a token that lacks the scope, and that the table
 * lists exactly the route files that exist, so a new endpoint cannot ship
 * without a scope being chosen on purpose here.
 */
type Need = ApiScope | "session";
const CONTRACT: Record<string, Need> = {
  "availability POST": "read",
  "codes/[code] GET": "read",
  "export GET": "read",
  "intakes GET": "read",
  "intakes POST": "write",
  "intakes/[id] DELETE": "write",
  "intakes/[id] GET": "read",
  "intakes/[id] PATCH": "write",
  "intakes/[id]/commit POST": "write",
  "intakes/[id]/extract POST": "write",
  "intakes/[id]/lookup POST": "write",
  "items GET": "read",
  "items POST": "write",
  "items/[idOrCode] DELETE": "write",
  "items/[idOrCode] GET": "read",
  "items/[idOrCode] PATCH": "write",
  "items/[idOrCode]/archive POST": "write",
  "items/[idOrCode]/barcodes GET": "read",
  "items/[idOrCode]/barcodes POST": "write",
  "items/[idOrCode]/barcodes/[barcodeId] DELETE": "write",
  "items/[idOrCode]/movements GET": "read",
  "items/[idOrCode]/supplier-links POST": "write",
  "items/[idOrCode]/unarchive POST": "write",
  "labels/preview GET": "read",
  "labels/print POST": "print",
  "locations GET": "read",
  "locations POST": "write",
  "locations/[idOrCode] DELETE": "write",
  "locations/[idOrCode] GET": "read",
  "locations/[idOrCode] PATCH": "write",
  "locations/[idOrCode]/archive POST": "write",
  "locations/[idOrCode]/bags POST": "write",
  "locations/[idOrCode]/bags/undo POST": "write",
  "locations/[idOrCode]/bins POST": "write",
  "locations/[idOrCode]/compartments POST": "write",
  "locations/[idOrCode]/contents GET": "read",
  "locations/[idOrCode]/grid DELETE": "write",
  "locations/[idOrCode]/grid POST": "write",
  "locations/[idOrCode]/grid/resize POST": "write",
  "locations/[idOrCode]/loose-contents GET": "read",
  "locations/[idOrCode]/loose-contents PUT": "write",
  "locations/[idOrCode]/loose-contents/read POST": "write",
  "locations/[idOrCode]/loose-contents/suggestion DELETE": "write",
  "locations/[idOrCode]/merge POST": "write",
  "locations/[idOrCode]/move POST": "write",
  "locations/[idOrCode]/photo DELETE": "write",
  "locations/[idOrCode]/resize POST": "write",
  "locations/[idOrCode]/split POST": "write",
  "locations/[idOrCode]/unarchive POST": "write",
  "locations/boxes POST": "write",
  "loose-contents GET": "read",
  "part-pictures GET": "read",
  "print-jobs GET": "print",
  "print-jobs/[id]/cancel POST": "print",
  "print-jobs/[id]/retry POST": "print",
  "print-jobs/retry-pending POST": "print",
  "printers GET": "admin",
  "printers POST": "admin",
  "printers/[id] DELETE": "admin",
  "printers/[id] GET": "admin",
  "printers/[id] PATCH": "admin",
  "printers/[id]/apply-media POST": "admin",
  "printers/[id]/calibrate POST": "admin",
  "printers/[id]/glyph-test POST": "admin",
  "printers/[id]/install-formats POST": "admin",
  "printers/[id]/raw POST": "session",
  "printers/[id]/remove-formats POST": "admin",
  "printers/[id]/status GET": "admin",
  "printers/[id]/status POST": "admin",
  "printers/[id]/test-connection POST": "admin",
  "printers/[id]/test-print POST": "admin",
  "printers/[id]/verify-formats POST": "admin",
  "settings GET": "admin",
  "settings PUT": "admin",
  "stock-checks GET": "read",
  "stock-checks POST": "write",
  "stock-checks/[id] GET": "read",
  "stock-checks/[id]/abandon POST": "write",
  "stock-checks/[id]/commit POST": "write",
  "stock-checks/[id]/lines PUT": "write",
  "stock/adjust POST": "write",
  "stock/assign POST": "write",
  "stock/low GET": "read",
  "stock/move POST": "write",
  "stock/movements/[id]/undo POST": "write",
  "stock/reorder GET": "read",
  "stock/set POST": "write",
  "stock/unassign POST": "write",
  "supplier-links/[id] DELETE": "write",
  "supplier-links/[id] PATCH": "write",
  "tokens GET": "session",
  "tokens POST": "session",
  "tokens/[id] DELETE": "session",
};

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
const ROOT = path.dirname(fileURLToPath(import.meta.url));

/** Route files of the v1 API, relative to this directory, except the photo upload (its own module and tests). */
function routeFiles(dir = ROOT, found: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry !== "photos") routeFiles(full, found);
    } else if (entry === "route.ts") {
      found.push(
        path.relative(ROOT, path.dirname(full)).replaceAll(path.sep, "/"),
      );
    }
  }
  return found.sort();
}

const t = setupTestDb({ checkDrift: false });
let api: Awaited<ReturnType<typeof createApiFixtures>>;

beforeAll(async () => {
  holder.db = t.db as Database;
  api = await createApiFixtures(t.db, (await makeUser(t.db)).id);
});

async function handlersOf(dir: string): Promise<Record<string, RouteHandler>> {
  const module = (await import(
    /* @vite-ignore */ `./${dir}/route.ts`
  )) as Record<string, unknown>;
  const handlers: Record<string, RouteHandler> = {};
  for (const method of METHODS) {
    if (typeof module[method] === "function") {
      handlers[method] = module[method] as RouteHandler;
    }
  }
  // A route file exports handlers and nothing else (Next.js rejects the rest).
  const extra = Object.keys(module).filter(
    (name) => !(METHODS as readonly string[]).includes(name),
  );
  expect(extra, `${dir}/route.ts exports ${extra.join(", ")}`).toEqual([]);
  return handlers;
}

describe("the route table", () => {
  it("lists exactly the endpoints that exist", async () => {
    const actual: string[] = [];
    for (const dir of routeFiles()) {
      for (const method of Object.keys(await handlersOf(dir)))
        actual.push(`${dir} ${method}`);
    }
    expect(actual.sort()).toEqual(Object.keys(CONTRACT).sort());
  });
});

const LACKING: Record<Need, "read" | "write" | "print" | "admin"> = {
  read: "print",
  write: "read",
  print: "read",
  admin: "write",
  session: "admin",
};

describe.each(Object.entries(CONTRACT))("%s needs %s", (key, need) => {
  const [dir, method] = [
    key.slice(0, key.lastIndexOf(" ")),
    key.slice(key.lastIndexOf(" ") + 1),
  ];

  it("answers 401 with no credentials", async () => {
    const handler = (await handlersOf(dir))[method] as RouteHandler;
    const answer = await api.call(handler, {
      method,
      path: `/${dir}`,
      as: "none",
      body: method === "GET" ? undefined : {},
    });
    expect(answer.status).toBe(401);
    expect(answer.body.error.code).toBe("unauthorised");
  });

  it("answers 403 to a token without the scope", async () => {
    const handler = (await handlersOf(dir))[method] as RouteHandler;
    const answer = await api.call(handler, {
      method,
      path: `/${dir}`,
      as: LACKING[need],
      body: method === "GET" ? undefined : {},
    });
    expect(answer.status).toBe(403);
    expect(answer.body.error.code).toBe("forbidden");
    if (need === "session")
      expect(answer.body.error.details).toEqual({ sessionOnly: true });
    else expect(answer.body.error.details).toEqual({ requiredScope: need });
  });
});
