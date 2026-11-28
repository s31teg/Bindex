import { readdirSync, readFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * src/lib is shared by server and client code. A Node built-in import there
 * makes the client bundler ship a polyfill (importing node:crypto alone added
 * about 130 kB gzipped), and nothing else would notice, so this is checked here.
 */

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const LIB = join(ROOT, "src", "lib");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
      ? [path]
      : [];
  });
}

const BUILTINS = new Set(
  builtinModules.map((name) => name.replace(/^node:/, "")),
);

/** Every module specifier a file imports, requires or loads dynamically. */
function specifiers(text: string): string[] {
  const pattern =
    /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["']([^"']+)["']/g;
  return [...text.matchAll(pattern)].map((match) => match[1]);
}

function isNodeBuiltin(specifier: string): boolean {
  if (specifier.startsWith("node:")) return true;
  return BUILTINS.has(specifier.split("/")[0]);
}

function isServerOnly(specifier: string): boolean {
  return specifier === "server-only" || specifier.startsWith("@/server");
}

describe("the import scanner", () => {
  it("recognises bare and prefixed built-ins, and leaves packages alone", () => {
    const sample = [
      'import { randomBytes } from "node:crypto";',
      'import { webcrypto } from "crypto";',
      'const fs = require("fs/promises");',
      'const lazy = await import("path");',
      'import { z } from "zod";',
      'import { x } from "@/lib/spec";',
    ].join("\n");
    expect(specifiers(sample).filter(isNodeBuiltin)).toEqual([
      "node:crypto",
      "crypto",
      "fs/promises",
      "path",
    ]);
    expect(isServerOnly("@/server/db/client")).toBe(true);
    expect(isServerOnly("@/lib/spec")).toBe(false);
  });
});

describe("src/lib", () => {
  const files = sourceFiles(LIB);

  it("has files to check", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const file of files) {
    it(`${relative(ROOT, file)} is safe to import from the browser`, () => {
      const imported = specifiers(readFileSync(file, "utf8"));
      expect(imported.filter(isNodeBuiltin), "Node built-ins").toEqual([]);
      expect(imported.filter(isServerOnly), "server-only code").toEqual([]);
    });
  }
});
