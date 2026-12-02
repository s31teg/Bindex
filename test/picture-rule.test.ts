import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The one rule (design-spec amendment 48): no screen decides a part's picture
 * except through `itemDrawing` (src/lib/picture-choice/choice.ts), which
 * honours the owner's choice. This reads every source file under src, without
 * its comments, and holds the few places that may reach Bindex's own rule, the
 * picture component, and the direction of the imports. It reads the files that
 * are present, so a file added later (the suggestion, the sheet, the field) is
 * held to it the moment it lands.
 */

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(ROOT, "src");

function sourceFiles(dir: string, withTests: boolean): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path, withTests);
    if (!/\.(ts|tsx)$/.test(entry.name)) return [];
    const isTest = /\.test\.tsx?$/.test(entry.name);
    return isTest && !withTests ? [] : [path];
  });
}

/** `//` and block comments removed; a `//` after a colon (a URL) is kept. */
function withoutComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const rel = (file: string) => relative(ROOT, file).split(sep).join("/");

const files = sourceFiles(SRC, false).map((file) => ({
  path: rel(file),
  code: withoutComments(readFileSync(file, "utf8")),
}));

/** The files that may call Bindex's own rule: it, its engine's callers named by the contract. */
const OWN_RULE_CALLERS = [
  /^src\/lib\/part-picture\//,
  /^src\/lib\/picture-choice\/choice\.ts$/,
  /^src\/lib\/picture-choice\/suggest\.ts$/,
  /^src\/components\/run\/run-model\.ts$/,
];

const callsOf = (code: string, names: string): string[] =>
  [...code.matchAll(new RegExp(`\\b(${names})\\s*\\(`, "g"))].map((m) => m[1]);

const importsOf = (code: string, names: string): string[] =>
  [
    ...code.matchAll(
      new RegExp(
        `\\bimport\\s*(?:type\\s*)?\\{[^}]*\\b(${names})\\b[^}]*\\}`,
        "g",
      ),
    ),
  ].map((m) => m[1]);

describe("the scanner", () => {
  it("drops comments and keeps code and URLs", () => {
    const text = [
      "const a = partDrawing(x); // partDrawing(y)",
      "/* todayDrawing(z) */ const b = 1;",
      'const url = "http://example.com/partDrawing(";',
      "/**",
      " * newDrawing(w)",
      " */",
    ].join("\n");
    const code = withoutComments(text);
    expect(callsOf(code, "partDrawing|todayDrawing|newDrawing")).toEqual([
      "partDrawing",
      "partDrawing",
    ]);
    expect(code).toContain("http://example.com");
  });

  it("sees a call, an import and nothing in a longer name", () => {
    expect(callsOf("partDrawing ( x )", "partDrawing")).toEqual([
      "partDrawing",
    ]);
    expect(callsOf("itemDrawing(x); mypartDrawing(x)", "partDrawing")).toEqual(
      [],
    );
    expect(
      importsOf(
        'import { a, partDrawing as p } from "@/lib/part-picture";',
        "partDrawing|todayDrawing",
      ),
    ).toEqual(["partDrawing"]);
    expect(
      importsOf(
        'import type { PictureDrawing } from "@/lib/part-picture";',
        "partDrawing|todayDrawing",
      ),
    ).toEqual([]);
  });

  it("has files to check", () => {
    expect(files.length).toBeGreaterThan(100);
    expect(files.map((f) => f.path)).toContain(
      "src/lib/picture-choice/choice.ts",
    );
  });
});

describe("one rule for a part's picture", () => {
  it("only the rule itself, the suggestion and Add a run's samples call partDrawing, todayDrawing or newDrawing", () => {
    const offenders = files
      .filter((f) => !OWN_RULE_CALLERS.some((ok) => ok.test(f.path)))
      .flatMap((f) => [
        ...callsOf(f.code, "partDrawing|todayDrawing|newDrawing").map(
          (name) => `${f.path} calls ${name}`,
        ),
        ...importsOf(f.code, "partDrawing|todayDrawing|newDrawing").map(
          (name) => `${f.path} imports ${name}`,
        ),
      ]);
    expect(offenders).toEqual([]);
  });

  it("run-model.ts calls partDrawing only", () => {
    const run = files.find((f) => f.path === "src/components/run/run-model.ts");
    expect(run).toBeDefined();
    expect(callsOf(run?.code ?? "", "todayDrawing|newDrawing")).toEqual([]);
  });

  it("choice.ts calls partDrawing and nothing deeper, so the rule has one door", () => {
    const choice = files.find(
      (f) => f.path === "src/lib/picture-choice/choice.ts",
    );
    expect(choice).toBeDefined();
    expect(callsOf(choice?.code ?? "", "todayDrawing|newDrawing")).toEqual([]);
  });

  it("only part-picture.tsx imports PartPictureView", () => {
    const offenders = files
      .filter(
        (f) =>
          f.path !== "src/components/part-picture.tsx" &&
          f.path !== "src/components/part-picture-view.tsx",
      )
      .filter(
        (f) =>
          importsOf(f.code, "PartPictureView").length > 0 ||
          /from\s*["'][^"']*part-picture-view["']/.test(f.code),
      )
      .map((f) => f.path);
    expect(offenders).toEqual([]);
  });

  it("DrawingPicture is used only by part-picture.tsx and the Choose picture components", () => {
    const offenders = files
      .filter(
        (f) =>
          f.path !== "src/components/part-picture.tsx" &&
          !f.path.startsWith("src/components/picture-choice/"),
      )
      .filter((f) => /\bDrawingPicture\b/.test(f.code))
      .map((f) => f.path);
    expect(offenders).toEqual([]);
  });

  it("nothing under src/lib/part-picture imports from src/lib/picture-choice", () => {
    const offenders = sourceFiles(join(SRC, "lib", "part-picture"), true)
      .filter((file) =>
        /["'][^"']*picture-choice[^"']*["']/.test(
          withoutComments(readFileSync(file, "utf8")),
        ),
      )
      .map(rel);
    expect(offenders).toEqual([]);
  });
});
