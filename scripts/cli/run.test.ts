import { rm } from "node:fs/promises";
import { PassThrough } from "node:stream";
import { count, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createLoginRateLimiter, login } from "@/server/auth/login";
import { verifyPassword } from "@/server/auth/passwords";
import { createSession, listSessions } from "@/server/auth/sessions";
import { completeSetup, isSetupRequired } from "@/server/auth/setup";
import {
  appSettings,
  items,
  locations,
  publicCodes,
  stock,
  stockMovements,
  supplierLinks,
  users,
} from "@/server/db/schema";
import { resetEnvCache } from "@/server/env";
import type { HousekeepingReport } from "@/server/jobs/housekeeping";
import { makeMediaDir } from "@/server/services/media.fixtures";
import { getPublicBaseUrl, getSetting } from "@/server/services/settings";
import { AUD, TEAM } from "../../test/helpers/access";
import { assertNoDrift, resetData, setupTestDb } from "../../test/helpers/db";
import { makeItem, makeUser } from "../../test/helpers/factories";
import {
  accessRow,
  networkRow,
  writeSignInRow,
} from "../../test/helpers/sign-in";
import { type CliIo, readSecret } from "./io";
import { type CliContext, runCli } from "./run";
import { seedDemo } from "./seed-demo";

let mediaDir = "";
const t = setupTestDb();

beforeEach(async () => {
  await resetData(t.db);
});

type Harness = CliContext & { stdout: string[]; stderr: string[] };

function harness(options: { secret?: string; publicBaseUrl?: string } = {}) {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const io: CliIo = {
    out: (text) => void stdout.push(text),
    err: (text) => void stderr.push(text),
    readSecret: async () => {
      if (options.secret === undefined) {
        throw new Error("the command asked for a secret it should not need");
      }
      return options.secret;
    },
  };
  const ctx: Harness = {
    io,
    getDb: () => t.db,
    publicBaseUrl: () => options.publicBaseUrl,
    stdout,
    stderr,
  };
  return ctx;
}

const text = (lines: string[]) => lines.join("");

describe("help and usage", () => {
  it("prints the usage for --help and exits 0, without opening the database", async () => {
    const ctx = harness();
    ctx.getDb = () => {
      throw new Error("the database must not be opened");
    };
    expect(await runCli(["--help"], ctx)).toBe(0);
    expect(text(ctx.stdout)).toContain("reset-password <username>");
    expect(text(ctx.stdout)).toContain("seed-demo");
    expect(await runCli(["seed-demo", "--help"], ctx)).toBe(0);
  });

  it("exits 2 with the usage for no command or an unknown one", async () => {
    const none = harness();
    expect(await runCli([], none)).toBe(2);
    expect(text(none.stderr)).toContain("Usage:");

    const unknown = harness();
    expect(await runCli(["frobnicate"], unknown)).toBe(2);
    expect(text(unknown.stderr)).toContain('Unknown command "frobnicate"');
  });
});

describe("reset-password", () => {
  it("sets the new password, signs out every session and keeps the account", async () => {
    const user = await makeUser(t.db, { username: "alice" });
    const other = await makeUser(t.db, { username: "bob" });
    await createSession(t.db, user.id);
    await createSession(t.db, user.id);
    const bobs = await createSession(t.db, other.id);

    const ctx = harness({ secret: "a brand new passphrase" });
    expect(await runCli(["reset-password", "Alice"], ctx)).toBe(0);
    expect(text(ctx.stdout)).toContain('Password changed for "alice"');
    expect(text(ctx.stdout)).toContain("2 browser session(s) signed out");

    expect(await listSessions(t.db, user.id)).toHaveLength(0);
    expect(await listSessions(t.db, other.id)).toHaveLength(1);
    expect(bobs.userId).toBe(other.id);

    // The new password works, and the old one does not.
    const limiter = createLoginRateLimiter();
    const session = await login(
      t.db,
      { username: "alice", password: "a brand new passphrase" },
      { limiter },
    );
    expect(session.username).toBe("alice");
    await expect(
      login(
        t.db,
        { username: "alice", password: "correct horse battery" },
        { limiter },
      ),
    ).rejects.toThrow(/Invalid username or password/);
  });

  it("fails for an unknown user and writes nothing", async () => {
    const ctx = harness({ secret: "a brand new passphrase" });
    expect(await runCli(["reset-password", "nobody"], ctx)).toBe(1);
    expect(text(ctx.stderr)).toContain('No user is called "nobody"');
  });

  it("fails for a password that is too short and leaves the old one and the sessions", async () => {
    const user = await makeUser(t.db, { username: "alice" });
    await createSession(t.db, user.id);
    const ctx = harness({ secret: "short" });
    expect(await runCli(["reset-password", "alice"], ctx)).toBe(1);
    expect(text(ctx.stderr)).toMatch(/not acceptable|at least/i);
    // The reason is printed under the error line, so the operator knows what to change.
    expect(text(ctx.stderr)).toMatch(
      /not acceptable\n {2}- Password must be at least \d+ characters\n/,
    );
    const [row] = await t.db
      .select({ hash: users.passwordHash })
      .from(users)
      .where(eq(users.id, user.id));
    expect(await verifyPassword("correct horse battery", row?.hash ?? "")).toBe(
      true,
    );
    expect(await listSessions(t.db, user.id)).toHaveLength(1);
  });

  it("refuses a password given as an argument, and a missing username", async () => {
    const extra = harness({ secret: "x" });
    expect(
      await runCli(["reset-password", "alice", "hunter2hunter2"], extra),
    ).toBe(2);
    expect(text(extra.stderr)).toContain("never accepted as arguments");
    expect(text(extra.stderr)).not.toContain("hunter2hunter2");

    const missing = harness({ secret: "x" });
    expect(await runCli(["reset-password"], missing)).toBe(2);
  });

  it("fails when standard input is empty", async () => {
    await makeUser(t.db, { username: "alice" });
    const ctx = harness({ secret: "" });
    expect(await runCli(["reset-password", "alice"], ctx)).toBe(2);
    expect(text(ctx.stderr)).toContain("No password was given");
  });
});

describe("setup-code", () => {
  it("prints a short text with a fresh code, not the start-up box, and stores only its hash", async () => {
    const ctx = harness();
    const now = Date.now();
    expect(await runCli(["setup-code"], ctx)).toBe(0);
    const output = text(ctx.stdout);
    const code = /^Setup code: ([0-9A-Z]{4}-[0-9A-Z]{4})$/m.exec(output)?.[1];
    expect(code).toBeTruthy();
    // The box of the start-up log, and its advice to restart, are not printed.
    expect(output).not.toContain("BINDEX FIRST-RUN SETUP");
    expect(output).not.toContain("=====");
    expect(output).not.toContain("Restart the app");
    expect(output.trim().split("\n")).toHaveLength(3);
    expect(output).toContain("It replaces any earlier code.");
    // The time it is valid until: an hour from now.
    const until = /Valid until (\S+?)\./.exec(output)?.[1];
    const left = new Date(until ?? "").getTime() - now;
    expect(left).toBeGreaterThan(59 * 60_000);
    expect(left).toBeLessThanOrEqual(60 * 60_000 + 5_000);
    const [row] = await t.db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, "setupCode"));
    expect(JSON.stringify(row?.value)).not.toContain(
      code?.replace("-", "") ?? "?",
    );

    // A second call issues a different code.
    const again = harness();
    await runCli(["setup-code"], again);
    expect(text(again.stdout)).not.toContain(code ?? "?");
  });

  it("replaces the earlier code: the first is refused, the newest is accepted", async () => {
    const first = harness();
    await runCli(["setup-code"], first);
    const second = harness();
    await runCli(["setup-code"], second);
    const codeOf = (out: string) =>
      /Setup code: ([0-9A-Z]{4}-[0-9A-Z]{4})/.exec(out)?.[1] ?? "";
    const older = codeOf(text(first.stdout));
    const newer = codeOf(text(second.stdout));
    expect(older).not.toBe(newer);

    const input = { username: "owner", password: "a long passphrase 1" };
    await expect(
      completeSetup(t.db, { ...input, code: older }),
    ).rejects.toThrow(/wrong or has expired/);
    const done = await completeSetup(t.db, { ...input, code: newer });
    expect(done.username).toBe("owner");
  });

  it("refuses when a user exists", async () => {
    await makeUser(t.db);
    const ctx = harness();
    expect(await runCli(["setup-code"], ctx)).toBe(1);
    expect(text(ctx.stderr)).toContain("An account already exists");
    expect(text(ctx.stdout)).toBe("");
    expect(await isSetupRequired(t.db)).toBe(false);
  });
});

describe("seed-demo", () => {
  async function counts() {
    const one = async (query: Promise<{ n: number }[]>) =>
      (await query)[0]?.n ?? 0;
    return {
      items: await one(t.db.select({ n: count() }).from(items)),
      locations: await one(t.db.select({ n: count() }).from(locations)),
      codes: await one(t.db.select({ n: count() }).from(publicCodes)),
      stock: await one(t.db.select({ n: count() }).from(stock)),
      movements: await one(t.db.select({ n: count() }).from(stockMovements)),
      links: await one(t.db.select({ n: count() }).from(supplierLinks)),
      users: await one(t.db.select({ n: count() }).from(users)),
    };
  }

  it("creates the sample data of design/screens.md, with consistent stock", async () => {
    const ctx = harness();
    expect(await runCli(["seed-demo"], ctx)).toBe(0);
    expect(text(ctx.stdout)).toContain("Demo data created");

    const c = await counts();
    // 12 items: seven parts and five tools; every one has a code and a stock row.
    expect(c.items).toBe(12);
    expect(c.stock).toBe(12);
    // Eleven stock rows with movements (the button head screw starts empty and
    // has none); the M3×5×4 insert has three (count, receive, consume).
    expect(c.movements).toBe(13);
    expect(c.links).toBe(3);
    // Places: Office, Shelf A, Box 01 (6x4 = 24 cells, four merged into E3-F4: 21),
    // Box 02 (24), Box 03 (4x3 = 12), Garage, Tool cabinet, 4 drawers, Wall rack.
    expect(c.locations).toBe(
      2 + (1 + 21) + (1 + 24) + (1 + 12) + 1 + 1 + 4 + 1,
    );
    // Every item and every place has a short code.
    expect(c.codes).toBe(c.items + c.locations);
    expect(c.users).toBe(0);
    await assertNoDrift(t.db);

    const rows = await t.db.query.items.findMany();
    expect(rows.filter((row) => row.kind === "part")).toHaveLength(7);
    expect(rows.filter((row) => row.kind === "tool")).toHaveLength(5);
    const stockByName = new Map<string, number>();
    for (const row of await t.db.select().from(stock)) {
      const item = rows.find((candidate) => candidate.id === row.itemId);
      stockByName.set(`${item?.name} ${item?.spec ?? ""}`.trim(), row.qty);
    }
    expect(stockByName.get("Heat-set insert M3×5×4")).toBe(132);
    expect(stockByName.get("Heat-set insert M2×3.5×4")).toBe(20);
    expect(stockByName.get("Socket cap screw M3×23")).toBe(6);
    expect(stockByName.get("Button head screw M3×12")).toBe(0);
    expect(stockByName.get("Hex nut M3")).toBe(210);
    expect(stockByName.get("Disc magnet 6×3 mm")).toBe(38);
    expect(stockByName.get("Ball bearing 608-2RS")).toBe(6);
    const minimums = Object.fromEntries(
      rows
        .filter((row) => row.kind === "part")
        .map((row) => [`${row.name} ${row.spec}`, row.minQty]),
    );
    expect(minimums["Heat-set insert M3×5×4"]).toBe(20);
    expect(minimums["Hex nut M3"]).toBe(50);
    expect(minimums["Ball bearing 608-2RS"]).toBe(4);

    // Supplier links: the right codes and pack sizes, all on the placeholder store.
    const links = await t.db.select().from(supplierLinks);
    expect(
      links.map((link) => `${link.productCode}/${link.packQty}`).sort(),
    ).toEqual(["AA003/10", "AB009/20", "AB012/20"]);
    for (const link of links) {
      expect(link.url.startsWith("https://store.example.com/")).toBe(true);
    }
    expect(
      links.find((link) => link.productCode === "AB012")?.productName,
    ).toBe("Round Threaded Brass Heat-Insert Nut");
    // Every link carries a product name of its own, never the shop's name.
    expect(links.map((link) => link.productName).sort()).toEqual([
      "Hex Socket Cap Screw M3x23",
      "Round Threaded Brass Heat-Insert Nut",
      "Round Threaded Brass Heat-Insert Nut M2",
    ]);
    for (const link of links) {
      expect(link.productName).not.toBe(link.supplier);
    }
  });

  it("places the parts in the right compartments, with the merged E3-F4 compartment in Box 01", async () => {
    await runCli(["seed-demo"], harness());
    const all = await t.db.select().from(locations);
    const byId = new Map(all.map((place) => [place.id, place]));
    const pathOf = (id: string): string => {
      const parts: string[] = [];
      for (
        let at = byId.get(id);
        at;
        at = at.parentId ? byId.get(at.parentId) : undefined
      ) {
        parts.unshift(at.name);
      }
      return parts.join(" / ");
    };
    const homes = new Map<string, string>();
    const itemRows = await t.db.select().from(items);
    for (const row of await t.db.select().from(stock)) {
      const item = itemRows.find((candidate) => candidate.id === row.itemId);
      homes.set(
        `${item?.name} ${item?.spec ?? ""}`.trim(),
        pathOf(row.locationId),
      );
    }
    expect(homes.get("Heat-set insert M3×5×4")).toBe(
      "Office / Shelf A / Box 01 / B2",
    );
    expect(homes.get("Heat-set insert M2×3.5×4")).toBe(
      "Office / Shelf A / Box 01 / B1",
    );
    expect(homes.get("Socket cap screw M3×23")).toBe(
      "Office / Shelf A / Box 02 / A1",
    );
    expect(homes.get("Button head screw M3×12")).toBe(
      "Office / Shelf A / Box 02 / C2",
    );
    expect(homes.get("Hex nut M3")).toBe("Office / Shelf A / Box 01 / D1");
    expect(homes.get("Disc magnet 6×3 mm")).toBe(
      "Office / Shelf A / Box 03 / A1",
    );
    expect(homes.get("Ball bearing 608-2RS")).toBe(
      "Office / Shelf A / Box 03 / C2",
    );
    expect(homes.get("2.5 mm hex driver")).toBe(
      "Garage / Tool cabinet / Drawer 2",
    );
    expect(homes.get("3 mm hex driver")).toBe(
      "Garage / Tool cabinet / Drawer 2",
    );
    expect(homes.get("T10 Torx driver")).toBe(
      "Garage / Tool cabinet / Drawer 2",
    );
    expect(homes.get("Flush cutters")).toBe("Garage / Tool cabinet / Drawer 3");
    expect(homes.get("Digital calipers 150 mm")).toBe(
      "Garage / Tool cabinet / Drawer 4",
    );

    const box = (name: string) => all.find((place) => place.name === name);
    expect([box("Box 01")?.gridRows, box("Box 01")?.gridCols]).toEqual([4, 6]);
    expect([box("Box 02")?.gridRows, box("Box 02")?.gridCols]).toEqual([4, 6]);
    expect([box("Box 03")?.gridRows, box("Box 03")?.gridCols]).toEqual([3, 4]);
    const merged = all.find((place) => place.name === "E3-F4");
    expect(merged?.parentId).toBe(box("Box 01")?.id);
    expect([
      merged?.rowIdx,
      merged?.colIdx,
      merged?.rowSpan,
      merged?.colSpan,
    ]).toEqual([2, 4, 2, 2]);
    // The cells inside the merged rectangle are gone from Box 01 (Box 02 still has its own E3 and F4).
    const box01Cells = all
      .filter((place) => place.parentId === box("Box 01")?.id)
      .map((place) => place.name);
    expect(box01Cells).toContain("E3-F4");
    expect(box01Cells).toHaveLength(21);
    for (const gone of ["E3", "F3", "E4", "F4"]) {
      expect(box01Cells).not.toContain(gone);
    }
    expect(all.some((place) => place.name === "Wall rack")).toBe(true);
    expect(box("Drawer 1")?.notes).toBe("Drivers");
  });

  it("sets the public base URL when it is unset, and keeps one that is set", async () => {
    await runCli(["seed-demo"], harness());
    expect(await getPublicBaseUrl(t.db, { PUBLIC_BASE_URL: undefined })).toBe(
      "https://bindex.example.com",
    );

    await resetData(t.db);
    const withEnv = harness({ publicBaseUrl: "https://inventory.example.org" });
    expect(await runCli(["seed-demo"], withEnv)).toBe(0);
    expect(
      await t.db
        .select()
        .from(appSettings)
        .where(eq(appSettings.key, "publicBaseUrl")),
    ).toHaveLength(0);
    expect(text(withEnv.stdout)).toContain("left as it was");
  });

  it("is refused on a database that already has items, and writes nothing", async () => {
    await makeItem(t.db, { name: "Mine" });
    const ctx = harness();
    expect(await runCli(["seed-demo"], ctx)).toBe(1);
    expect(text(ctx.stderr)).toContain("already has 1 item");
    expect(text(ctx.stderr)).toContain("--force");
    const c = await counts();
    expect(c.items).toBe(1);
    expect(c.locations).toBe(0);
  });

  it("--force seeds next to existing items", async () => {
    await makeItem(t.db, { name: "Mine" });
    expect(await runCli(["seed-demo", "--force"], harness())).toBe(0);
    expect((await counts()).items).toBe(13);
    await assertNoDrift(t.db);
  });

  it("a second run is refused too, and a failure part-way leaves nothing behind", async () => {
    await runCli(["seed-demo"], harness());
    const again = harness();
    expect(await runCli(["seed-demo"], again)).toBe(1);

    // --force on top of the same places fails on the duplicate place names; nothing new remains.
    const before = await counts();
    const forced = harness();
    expect(await runCli(["seed-demo", "--force"], forced)).toBe(1);
    expect(await counts()).toEqual(before);
  });

  it("--with-user creates an owner whose password works; the password comes from standard input", async () => {
    const ctx = harness({ secret: "demo passphrase 1" });
    expect(await runCli(["seed-demo", "--with-user", "Demo"], ctx)).toBe(0);
    expect(text(ctx.stdout)).toContain('owner account "demo"');
    expect(text(ctx.stdout)).not.toContain("demo passphrase 1");
    const [row] = await t.db
      .select()
      .from(users)
      .where(eq(users.username, "demo"));
    expect(
      await verifyPassword("demo passphrase 1", row?.passwordHash ?? ""),
    ).toBe(true);
  });

  it("--with-user=<name> works, and a bad name or password stops before anything is written", async () => {
    expect(
      await runCli(
        ["seed-demo", "--with-user=owner1"],
        harness({ secret: "demo passphrase 1" }),
      ),
    ).toBe(0);
    await resetData(t.db);

    const badName = harness({ secret: "demo passphrase 1" });
    expect(await runCli(["seed-demo", "--with-user", "x"], badName)).toBe(1);
    const badPassword = harness({ secret: "short" });
    expect(
      await runCli(["seed-demo", "--with-user", "demo"], badPassword),
    ).toBe(1);
    expect(await counts()).toMatchObject({ items: 0, locations: 0, users: 0 });
  });

  it("--with-user is refused when any account exists, and points to reset-password", async () => {
    await makeUser(t.db, { username: "owner" });
    const ctx = harness({ secret: "demo passphrase 1" });
    expect(await runCli(["seed-demo", "--with-user", "demo"], ctx)).toBe(1);
    expect(text(ctx.stderr)).toContain("reset-password");
    expect(await counts()).toMatchObject({ items: 0, locations: 0, users: 1 });
    // Not even a user of the same name is needed: any account blocks it.
    const same = harness({ secret: "demo passphrase 1" });
    expect(await runCli(["seed-demo", "--with-user", "owner"], same)).toBe(1);
    expect(await counts()).toMatchObject({ items: 0, users: 1 });
    // Without the option the demo data still goes in next to the owner.
    expect(await runCli(["seed-demo"], harness())).toBe(0);
    expect(await counts()).toMatchObject({ items: 12, users: 1 });
  });

  it("gives the M3×5×4 insert the designed code and movement history", async () => {
    const now = new Date("2026-11-27T14:02:00Z");
    await seedDemo(t.db, { now });
    const [insert] = await t.db
      .select()
      .from(items)
      .where(eq(items.spec, "M3×5×4"));
    expect(insert).toBeDefined();
    const [code] = await t.db
      .select()
      .from(publicCodes)
      .where(eq(publicCodes.itemId, insert?.id ?? ""));
    expect(code?.code).toBe("7K2Q9X");

    const movements = await t.db
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.itemId, insert?.id ?? ""))
      .orderBy(stockMovements.id);
    expect(movements.map((m) => [m.reason, m.delta])).toEqual([
      ["count", 116],
      ["receive", 20],
      ["consume", -4],
    ]);
    expect(
      movements.map((m) => m.createdAt.toISOString().slice(0, 10)),
    ).toEqual(["2026-11-02", "2026-11-12", "2026-11-27"]);
    const [row] = await t.db
      .select()
      .from(stock)
      .where(eq(stock.itemId, insert?.id ?? ""));
    expect(row?.qty).toBe(132);
    await assertNoDrift(t.db);
  });

  it("still gives the designed code when a place drew it by chance", async () => {
    const [place] = await t.db
      .insert(locations)
      .values({ kind: "room", name: "Elsewhere" })
      .returning();
    await t.db
      .insert(publicCodes)
      .values({ code: "7K2Q9X", locationId: place?.id });
    // Seeding with --force next to existing data: the squatter is renamed.
    await seedDemo(t.db, { force: true });
    const [mine] = await t.db
      .select()
      .from(publicCodes)
      .where(eq(publicCodes.code, "7K2Q9X"));
    expect(mine?.itemId).not.toBeNull();
    const [moved] = await t.db
      .select()
      .from(publicCodes)
      .where(eq(publicCodes.locationId, place?.id ?? ""));
    expect(moved?.code).not.toBe("7K2Q9X");
  });

  it("rejects unknown options and a dangling --with-user", async () => {
    expect(await runCli(["seed-demo", "--wat"], harness())).toBe(2);
    expect(await runCli(["seed-demo", "--with-user"], harness())).toBe(2);
  });

  it("does not echo an unknown option: it may be a password", async () => {
    const ctx = harness();
    expect(
      await runCli(["seed-demo", "--with-user", "bob", "hunter2hunter2"], ctx),
    ).toBe(2);
    expect(text(ctx.stderr)).toContain("unknown option");
    expect(text(ctx.stderr)).toContain("never accepted as arguments");
    expect(text(ctx.stderr)).not.toContain("hunter2hunter2");
    expect(text(ctx.stdout)).not.toContain("hunter2hunter2");
  });
});

describe("housekeeping", () => {
  beforeAll(async () => {
    mediaDir = await makeMediaDir();
    process.env.MEDIA_DIR = mediaDir;
    process.env.DATABASE_URL = "postgres://bindex@127.0.0.1:5432/bindex_unused";
    resetEnvCache();
  });
  afterAll(async () => {
    await rm(mediaDir, { recursive: true, force: true });
  });

  it("runs once, prints a line per task and exits 0", async () => {
    const ctx = harness();
    ctx.loadHousekeeping = async () =>
      (await import("@/server/jobs/housekeeping")).runHousekeeping;
    expect(await runCli(["housekeeping"], ctx)).toBe(0);
    const output = text(ctx.stdout);
    for (const name of [
      "purge-sessions",
      "sweep-extractions",
      "discard-intakes",
      "clean-media",
      "cancel-print-jobs",
      "check-stock-drift",
    ]) {
      expect(output).toContain(name);
    }
    expect(output).toContain("Housekeeping finished.");
  });

  it("exits 1 and names the problem when a task failed", async () => {
    const ctx = harness();
    const report: HousekeepingReport = {
      status: "ran",
      startedAt: "",
      finishedAt: "",
      ok: false,
      tasks: [
        {
          name: "purge-sessions",
          status: "ok",
          durationMs: 1,
          counts: { removed: 2 },
        },
        {
          name: "clean-media",
          status: "failed",
          durationMs: 1,
          counts: {},
          error: "disk full",
        },
      ],
    };
    ctx.loadHousekeeping = async () => async () => report;
    expect(await runCli(["housekeeping"], ctx)).toBe(1);
    expect(text(ctx.stdout)).toContain("removed 2");
    expect(text(ctx.stdout)).toContain("FAILED: disk full");
    expect(text(ctx.stdout)).toContain("with problems");
  });

  it("exits 1 when another run holds the lock", async () => {
    const ctx = harness();
    ctx.loadHousekeeping = async () => async () => ({
      status: "skipped",
      startedAt: "",
      finishedAt: "",
      ok: false,
      tasks: [],
    });
    expect(await runCli(["housekeeping"], ctx)).toBe(1);
    expect(text(ctx.stderr)).toContain("did not run");
  });
});

describe("readSecret", () => {
  it("reads piped input to its end and drops one trailing newline", async () => {
    const input = new PassThrough();
    input.end("pass phrase with spaces\n");
    expect(await readSecret(input, () => {}, "Password: ")).toBe(
      "pass phrase with spaces",
    );

    const crlf = new PassThrough();
    crlf.end("secret\r\n");
    expect(await readSecret(crlf, () => {}, "")).toBe("secret");

    const none = new PassThrough();
    none.end("");
    expect(await readSecret(none, () => {}, "")).toBe("");
  });

  function terminal() {
    const input = new PassThrough() as PassThrough & {
      isTTY: boolean;
      raw: boolean[];
      setRawMode: (mode: boolean) => void;
    };
    input.isTTY = true;
    input.raw = [];
    input.setRawMode = (mode) => {
      input.raw.push(mode);
    };
    return input;
  }

  it("on a terminal reads without echo, handles backspace and asks twice", async () => {
    const input = terminal();
    const shown: string[] = [];
    const pending = readSecret(input, (s) => shown.push(s), "Password: ", {
      confirm: true,
    });
    await new Promise((resolve) => setImmediate(resolve));
    input.write("abcx\u007fd\r");
    await new Promise((resolve) => setImmediate(resolve));
    input.write("abcd\r");
    expect(await pending).toBe("abcd");
    expect(shown.join("")).toContain("Password: ");
    expect(shown.join("")).toContain("Type it again: ");
    expect(shown.join("")).not.toContain("abcd");
    expect(input.raw).toEqual([true, false, true, false]);
  });

  it("on a terminal rejects when the two entries differ, and on Ctrl-C", async () => {
    const input = terminal();
    const pending = readSecret(input, () => {}, "P: ", { confirm: true });
    const rejected = expect(pending).rejects.toThrow("do not match");
    await new Promise((resolve) => setImmediate(resolve));
    input.write("one\r");
    await new Promise((resolve) => setImmediate(resolve));
    input.write("two\r");
    await rejected;

    const second = terminal();
    const cancelled = readSecret(second, () => {}, "P: ");
    const expectation = expect(cancelled).rejects.toThrow("Cancelled");
    await new Promise((resolve) => setImmediate(resolve));
    second.write("ab\u0003");
    await expectation;
    expect(second.raw.at(-1)).toBe(false);
  });
});

describe("sign-in", () => {
  const env = <C extends CliContext>(
    ctx: C,
    values: Record<string, string | undefined> = {},
  ): C => {
    ctx.environment = () => values;
    return ctx;
  };

  it("C1: sign-in on while off signs out 4 browsers and deletes the row", async () => {
    const user = await makeUser(t.db);
    await writeSignInRow(t.db, networkRow(user.id));
    for (let i = 0; i < 4; i++) await createSession(t.db, user.id);
    const ctx = env(harness());
    expect(await runCli(["sign-in", "on"], ctx)).toBe(0);
    expect(text(ctx.stdout)).toBe("Sign-in is on. Signed out 4 browsers.\n");
    expect(await getSetting(t.db, "signInOff")).toBeUndefined();
    expect(await listSessions(t.db, user.id)).toHaveLength(0);
  });

  it("C1: one browser and none are said in the singular and with 0", async () => {
    const user = await makeUser(t.db);
    await writeSignInRow(t.db, networkRow(user.id));
    await createSession(t.db, user.id);
    const one = env(harness());
    await runCli(["sign-in", "on"], one);
    expect(text(one.stdout)).toBe("Sign-in is on. Signed out 1 browser.\n");
    await writeSignInRow(t.db, networkRow(user.id));
    const none = env(harness());
    await runCli(["sign-in", "on"], none);
    expect(text(none.stdout)).toBe("Sign-in is on. Signed out 0 browsers.\n");
  });

  it("C2: sign-in on while needed says it was already on and revokes nothing", async () => {
    const user = await makeUser(t.db);
    await createSession(t.db, user.id);
    const ctx = env(harness());
    expect(await runCli(["sign-in", "on"], ctx)).toBe(0);
    expect(text(ctx.stdout)).toBe("Sign-in was already on.\n");
    expect(await listSessions(t.db, user.id)).toHaveLength(1);
  });

  it("C3: sign-in status in needed, off (home network), off (Access), forced and mismatch", async () => {
    const user = await makeUser(t.db);
    const status = async (values: Record<string, string | undefined> = {}) => {
      const ctx = env(harness(), values);
      expect(await runCli(["sign-in", "status"], ctx)).toBe(0);
      return text(ctx.stdout);
    };
    expect(await status()).toBe("Sign-in needed.\n");

    await writeSignInRow(
      t.db,
      networkRow(user.id, ["192.0.2.10", "bindex.local"]),
    );
    expect(await status()).toBe(
      "Sign-in off since 2026-11-29, for a home network. Anything that can reach Bindex gets in without a password at: 192.0.2.10, bindex.local.\n",
    );

    await writeSignInRow(t.db, accessRow(user.id, ["bindex.example.com"]));
    expect(
      await status({ BINDEX_ACCESS_TEAM_DOMAIN: TEAM, BINDEX_ACCESS_AUD: AUD }),
    ).toBe(
      "Sign-in off since 2026-11-29, behind Cloudflare Access (example-team.cloudflareaccess.com). A valid Access token gets in without a password at: bindex.example.com.\n",
    );

    await writeSignInRow(t.db, networkRow(user.id, []));
    expect(await status()).toBe(
      "Sign-in off since 2026-11-29, for a home network. Anything that can reach Bindex gets in without a password at: no address.\n",
    );

    expect(await status({ BINDEX_SIGN_IN: "always" })).toBe(
      "Sign-in always needed (BINDEX_SIGN_IN is set).\n",
    );

    expect(
      await status({ BINDEX_ACCESS_TEAM_DOMAIN: TEAM, BINDEX_ACCESS_AUD: AUD }),
    ).toBe(
      'Sign-in was turned off, but the Cloudflare Access settings have changed since, so it is needed. Run "sign-in on" to clear it.\n',
    );
  });

  it("C3: without an environment in the context, status reads it as empty", async () => {
    const user = await makeUser(t.db);
    await writeSignInRow(t.db, networkRow(user.id));
    const ctx = harness();
    expect(await runCli(["sign-in", "status"], ctx)).toBe(0);
    expect(text(ctx.stdout)).toContain(
      "Sign-in off since 2026-11-29, for a home network.",
    );
  });

  it("C4: sign-in off, sign-in alone and sign-in x are a usage error, exit 2, and change nothing", async () => {
    const user = await makeUser(t.db);
    await writeSignInRow(t.db, networkRow(user.id));
    for (const argv of [
      ["sign-in", "off"],
      ["sign-in"],
      ["sign-in", "x"],
      ["sign-in", "on", "extra"],
    ]) {
      const ctx = env(harness());
      ctx.getDb = () => {
        throw new Error("the database must not be opened for a usage error");
      };
      expect(await runCli(argv, ctx), argv.join(" ")).toBe(2);
      expect(text(ctx.stderr)).toContain(
        'sign-in: use "sign-in on" or "sign-in status". Sign-in is turned off in Settings > Account, with the password.',
      );
    }
    expect(await getSetting(t.db, "signInOff")).toBeDefined();
  });

  it("lists the two commands in the usage", async () => {
    const ctx = harness();
    await runCli(["--help"], ctx);
    expect(text(ctx.stdout)).toContain("sign-in on");
    expect(text(ctx.stdout)).toContain("sign-in status");
  });
});
