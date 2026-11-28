import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Two people (or agents) who each run `npm run db:generate` get the same next
 * migration number and snapshots that both claim the same parent. Git merges
 * that without a conflict in some files and not in others, so the damage shows
 * up later. This checks the structure drizzle-kit relies on, so a bad merge
 * fails here. See docs/migrations.md for who owns schema changes.
 */

const DRIZZLE = fileURLToPath(new URL("../drizzle", import.meta.url));
const NIL = "00000000-0000-0000-0000-000000000000";

type Entry = { idx: number; tag: string; when: number };
const journal = JSON.parse(
  readFileSync(join(DRIZZLE, "meta", "_journal.json"), "utf8"),
) as { entries: Entry[] };
const snapshot = (idx: number) =>
  JSON.parse(
    readFileSync(
      join(DRIZZLE, "meta", `${String(idx).padStart(4, "0")}_snapshot.json`),
      "utf8",
    ),
  ) as { id: string; prevId: string };

describe("drizzle migrations", () => {
  it("numbers journal entries 0, 1, 2 ... with unique, increasing timestamps", () => {
    expect(journal.entries.map((e) => e.idx)).toEqual(
      journal.entries.map((_, i) => i),
    );
    const times = journal.entries.map((e) => e.when);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    expect(new Set(times).size).toBe(times.length);
  });

  it("has a SQL file named <idx>_<name> for every entry, and no other", () => {
    for (const entry of journal.entries) {
      expect(
        entry.tag.startsWith(`${String(entry.idx).padStart(4, "0")}_`),
      ).toBe(true);
      expect(existsSync(join(DRIZZLE, `${entry.tag}.sql`)), entry.tag).toBe(
        true,
      );
    }
    const files = readdirSync(DRIZZLE)
      .filter((name) => name.endsWith(".sql"))
      .map((name) => name.replace(/\.sql$/, ""))
      .sort();
    expect(files).toEqual(journal.entries.map((e) => e.tag).sort());
  });

  it("has snapshots that form one unbroken chain", () => {
    let previous = NIL;
    for (const entry of journal.entries) {
      const current = snapshot(entry.idx);
      expect(current.prevId, `snapshot ${entry.idx}`).toBe(previous);
      previous = current.id;
    }
  });
});
