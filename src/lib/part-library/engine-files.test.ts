import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * engine-files.json is the one list of what the library site copies from
 * Bindex: the engine that draws a picture, the design system's
 * components it shares, and this folder. The site's sync script reads it and
 * copies exactly these files. The list is checked here, in Bindex, so that a
 * change that pulls app code into the engine fails here first:
 *
 *  - `files` must be the import closure of `roots`, sorted;
 *  - a file of the closure imports nothing but another file of the closure and
 *    the packages `outsideImports` lists;
 *  - the closure stays inside the folders an engine may live in.
 *
 * When the closure changes (a file is added or an import moves), the first
 * test fails and prints the complete sorted list to paste into `files`.
 */

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const LIST_PATH = "src/lib/part-library/engine-files.json";

type EngineFiles = {
  format: number;
  roots: string[];
  files: string[];
  testHelpers: string[];
  assets: string[];
  extracts: { from: string; start: string; end: string; to: string }[];
  outsideImports: string[];
};

const list = JSON.parse(
  readFileSync(join(ROOT, LIST_PATH), "utf8"),
) as EngineFiles;

/** The folders an engine file may live in. */
const ENGINE_FOLDERS = [
  "src/lib/",
  "src/components/ui/",
  "src/server/part-pictures/",
];

// --- A small import scanner (like test/lib-boundary.test.ts's) ---------------------

/** `import ... from "x"`, `import "x"` and `export ... from "x"`, starting a line (a comment line starts with `*` or `//`). */
const STATEMENT =
  /^[ \t]*(?:import|export)\b(?:[^'";]*?\bfrom\b)?\s*["']([^"']+)["']/gm;
const DYNAMIC = /\bimport\(\s*["']([^"']+)["']\s*\)/g;

/** Every module specifier a file imports, exports from or loads dynamically. */
export function specifiersOf(text: string): string[] {
  const found = [...text.matchAll(STATEMENT)].map((m) => m[1] as string);
  for (const match of text.matchAll(DYNAMIC)) {
    const lineStart = text.lastIndexOf("\n", match.index) + 1;
    const before = text.slice(lineStart, match.index).trim();
    if (before.startsWith("//") || before.startsWith("*")) continue;
    found.push(match[1] as string);
  }
  return found;
}

const EXTENSIONS = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];

/** The file a specifier of `from` names, as a path under the root; null for a package; undefined when it names no file. */
function resolveSpecifier(
  from: string,
  specifier: string,
): string | null | undefined {
  let base: string;
  if (specifier.startsWith("@/")) {
    base = join(ROOT, "src", specifier.slice(2));
  } else if (specifier.startsWith(".")) {
    base = resolve(dirname(join(ROOT, from)), specifier);
  } else {
    return null;
  }
  for (const extension of EXTENSIONS) {
    const path = base + extension;
    if (existsSync(path) && statSync(path).isFile()) {
      return relative(ROOT, path).split("\\").join("/");
    }
  }
  return undefined;
}

type Closure = {
  files: string[];
  /** Package specifiers and the files that import them. */
  packages: Map<string, string[]>;
  /** A specifier that names no file, with the file that imports it. */
  missing: { file: string; specifier: string }[];
};

function closureOf(roots: readonly string[]): Closure {
  const seen = new Set<string>();
  const packages = new Map<string, string[]>();
  const missing: Closure["missing"] = [];
  const queue = [...roots];
  while (queue.length > 0) {
    const file = queue.shift() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    const text = readFileSync(join(ROOT, file), "utf8");
    for (const specifier of specifiersOf(text)) {
      const target = resolveSpecifier(file, specifier);
      if (target === null) {
        packages.set(specifier, [...(packages.get(specifier) ?? []), file]);
      } else if (target === undefined) {
        missing.push({ file, specifier });
      } else {
        queue.push(target);
      }
    }
  }
  return { files: [...seen].sort(), packages, missing };
}

const closure = closureOf(list.roots);

// --- The scanner itself ------------------------------------------------------------

describe("the import scanner", () => {
  it("finds every form of import, and not a comment", () => {
    const text = [
      'import { a } from "@/lib/a";',
      'import type { B } from "./b";',
      "import {",
      "  c,",
      '  d } from "../c";',
      'import "side-effect";',
      'export * from "./e";',
      'export { f } from "./f";',
      "export const g = \"from './not-this'\";",
      "export { h };",
      '// import { z } from "./commented";',
      " * import { y } from './in-a-block-comment';",
      'const lazy = await import("./lazy");',
      '// const never = await import("./never");',
    ].join("\n");
    expect(specifiersOf(text)).toEqual([
      "@/lib/a",
      "./b",
      "../c",
      "side-effect",
      "./e",
      "./f",
      "./lazy",
    ]);
  });
});

// --- The list ----------------------------------------------------------------------

function pasteText(files: readonly string[]): string {
  return [
    `${LIST_PATH}: "files" is not the import closure of "roots", which has changed (a file was added or an import moved).`,
    'Replace the value of "files" with this complete sorted list, review what moved, and commit it with the change:',
    "",
    `  "files": ${JSON.stringify(files, null, 2).replace(/\n/g, "\n  ")},`,
    "",
  ].join("\n");
}

describe("engine-files.json", () => {
  it("is format 1, with its five lists", () => {
    expect(list.format).toBe(1);
    for (const key of [
      "roots",
      "files",
      "testHelpers",
      "assets",
      "extracts",
      "outsideImports",
    ] as const) {
      expect(Array.isArray(list[key]), key).toBe(true);
    }
  });

  it("lists as `files` exactly the import closure of `roots`, sorted", () => {
    if (JSON.stringify(list.files) !== JSON.stringify(closure.files)) {
      throw new Error(pasteText(closure.files));
    }
  });

  it("names no test file, no duplicate and no file that is missing", () => {
    expect(new Set(list.files).size).toBe(list.files.length);
    expect([...list.files].sort()).toEqual(list.files);
    for (const file of [...list.roots, ...list.files]) {
      expect(existsSync(join(ROOT, file)), `${file} exists`).toBe(true);
      expect(file, `${file} is not a test`).not.toMatch(/\.test\.tsx?$/);
    }
    for (const root of list.roots) {
      expect(list.files, `${root} is a file of the list`).toContain(root);
    }
  });

  it("holds the folder of this format, and the picture corpora stay out", () => {
    for (const file of [
      "src/lib/part-library/index.ts",
      "src/lib/part-library/family.ts",
      "src/lib/part-library/checks.ts",
      "src/lib/part-library/start.ts",
    ]) {
      expect(list.files).toContain(file);
    }
    expect(list.files).not.toContain("src/lib/part-picture/golden-corpus.ts");
    expect(list.files).not.toContain(
      "src/lib/part-picture/new-kinds-corpus.ts",
    );
  });

  it("imports nothing outside the closure but the packages it lists", () => {
    const allowed = new Set(list.outsideImports);
    const refused = [...closure.packages]
      .filter(([specifier]) => !allowed.has(specifier))
      .map(
        ([specifier, files]) =>
          `${files[0]} imports "${specifier}", which is not in outsideImports of ${LIST_PATH}. Change the file, or (a package the site has too) add it to the list and to the site.`,
      );
    expect(refused).toEqual([]);
    expect(closure.missing).toEqual([]);
  });

  it("lists no package that nothing imports", () => {
    for (const specifier of list.outsideImports) {
      // react/jsx-runtime is the compiler's own import: no file writes it.
      if (specifier === "react/jsx-runtime") continue;
      expect(closure.packages.has(specifier), `${specifier} is imported`).toBe(
        true,
      );
    }
  });

  it("keeps the closure inside the folders an engine lives in", () => {
    const outside = closure.files.filter(
      (file) => !ENGINE_FOLDERS.some((folder) => file.startsWith(folder)),
    );
    expect(
      outside.map(
        (file) =>
          `${file} is in the engine's closure but outside ${ENGINE_FOLDERS.join(", ")}: an engine file must not import app code.`,
      ),
    ).toEqual([]);
  });

  it("has every test helper, asset and extract the site copies", () => {
    for (const file of [...list.testHelpers, ...list.assets]) {
      expect(existsSync(join(ROOT, file)), file).toBe(true);
    }
    for (const extract of list.extracts) {
      const text = readFileSync(join(ROOT, extract.from), "utf8");
      const start = text.indexOf(extract.start);
      const end = text.indexOf(extract.end);
      expect(
        start,
        `${extract.start} in ${extract.from}`,
      ).toBeGreaterThanOrEqual(0);
      expect(end, `${extract.end} in ${extract.from}`).toBeGreaterThan(start);
    }
  });

  it("copies test helpers that import only the closure and each other", () => {
    const allowed = new Set([...list.files, ...list.testHelpers]);
    for (const helper of list.testHelpers) {
      const text = readFileSync(join(ROOT, helper), "utf8");
      for (const specifier of specifiersOf(text)) {
        const target = resolveSpecifier(helper, specifier);
        if (target === null) {
          expect(
            list.outsideImports,
            `${helper} imports ${specifier}`,
          ).toContain(specifier);
        } else {
          expect(target, `${helper} imports ${specifier}`).toBeDefined();
          expect(allowed.has(target as string), `${helper} -> ${target}`).toBe(
            true,
          );
        }
      }
    }
  });
});

describe("what the message tells the next person", () => {
  it("prints the complete sorted list and says in one sentence what to do", () => {
    const message = pasteText(["src/lib/a.ts", "src/lib/b.ts"]);
    expect(message).toContain('"files": [');
    expect(message).toContain('"src/lib/a.ts"');
    expect(message).toContain(
      'Replace the value of "files" with this complete sorted list',
    );
    expect(message.indexOf("src/lib/a.ts")).toBeLessThan(
      message.indexOf("src/lib/b.ts"),
    );
  });
});
