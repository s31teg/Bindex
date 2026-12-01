import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * docs/architecture.md (Front end and back end): src/server is the seam along
 * which the back end could be extracted, so nothing in it may import a page,
 * a route or a server action from src/app.
 */

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SERVER = join(ROOT, "src", "server");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
      ? [path]
      : [];
  });
}

describe("src/server", () => {
  it("imports nothing from src/app", () => {
    const offenders = sourceFiles(SERVER).filter((file) =>
      /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["']@\/app\//.test(
        readFileSync(file, "utf8"),
      ),
    );
    expect(offenders.map((file) => relative(ROOT, file))).toEqual([]);
  });
});
