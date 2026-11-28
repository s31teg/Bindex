import { Client } from "pg";
import { describe, expect, it } from "vitest";
import { normaliseSpec } from "@/lib/spec";
import { SPEC_EXAMPLES } from "../../../test/fixtures/spec-examples";
import {
  migrateServerDatabase,
  setupTestDb,
  withDatabase,
} from "../../../test/helpers/db";
import { makeItem } from "../../../test/helpers/factories";

const t = setupTestDb();

describe("items.spec_norm", () => {
  it("agrees with normaliseSpec() for every example", async () => {
    for (const spec of SPEC_EXAMPLES) {
      const item = await makeItem(t.db, { spec });
      expect(item.specNorm, `spec ${JSON.stringify(spec)}`).toBe(
        normaliseSpec(spec),
      );
    }
  });

  it("leaves non-ASCII letters alone, as normaliseSpec() does", async () => {
    const item = await makeItem(t.db, { spec: "Ø6 × 20 MM" });
    expect(item.specNorm).toBe("Ø6x20mm");
    expect(normaliseSpec("Ø6 × 20 MM")).toBe("Ø6x20mm");
  });

  it("is null when spec is null", async () => {
    const item = await makeItem(t.db, { spec: null });
    expect(item.specNorm).toBeNull();
    expect(normaliseSpec(null)).toBeNull();
  });

  it("follows updates to spec", async () => {
    const { items } = await import("./schema");
    const { eq } = await import("drizzle-orm");
    const item = await makeItem(t.db, { spec: "M3x5" });
    const [updated] = await t.db
      .update(items)
      .set({ spec: "M4 × 10" })
      .where(eq(items.id, item.id))
      .returning();
    expect(updated?.specNorm).toBe("m4x10");
  });
});

describe("bindex_spec_norm() on a database with LC_CTYPE 'C'", () => {
  const adminUrl = process.env.TEST_DATABASE_URL?.trim();

  // Needs a real server: PGlite cannot create a database with another locale.
  it.skipIf(!adminUrl)(
    "still agrees with normaliseSpec()",
    async () => {
      const name = `bindex_c_${process.pid}_${Date.now()}`;
      const admin = new Client({ connectionString: adminUrl });
      await admin.connect();
      try {
        await admin.query(
          `CREATE DATABASE "${name}" TEMPLATE template0 ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C'`,
        );
        const url = withDatabase(adminUrl as string, name);
        await migrateServerDatabase(url);
        const client = new Client({ connectionString: url });
        await client.connect();
        try {
          for (const spec of [...SPEC_EXAMPLES, "ÄÖÜ", "Ø6 × 20 MM"]) {
            const { rows } = await client.query(
              "select bindex_spec_norm($1) as norm",
              [spec],
            );
            expect(rows[0].norm, `spec ${JSON.stringify(spec)}`).toBe(
              normaliseSpec(spec),
            );
          }
        } finally {
          await client.end();
        }
      } finally {
        await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
        await admin.end();
      }
    },
    60_000,
  );
});
