import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * A page that has begun to stream does not throw "not found" (docs/
 * architecture.md, "A page that has begun to stream"). Under Cache Components
 * the answer is a prerendered first part and a stream, so by the time a page
 * learns that an item, a place, a draft or a stock check does not exist, the
 * placeholder of its Suspense boundary has been sent. `notFound()` there makes
 * the server tell the browser to render that boundary itself; React queues
 * error #419 for it, and whether the browser reports it as an uncaught error
 * depends on the order in which the other pieces of the page arrive. A busy
 * machine is enough. The page returns the screen as a value instead (the
 * components in src/components/status/not-found-screens.tsx).
 *
 * The rule: no file under src calls `notFound()` or imports it, except the
 * files on the short list below, each with its reason. Components outside
 * src/app are scanned too: a server component that threw it inside a page's
 * boundary would bring the error back. The scan reads text with the comments
 * taken out: it sees any call written `notFound(` (through
 * `navigation.notFound(` too) and any import of `notFound`, aliased or not;
 * it cannot see the function passed around under another name.
 */

const ROOT = fileURLToPath(new URL("..", import.meta.url));

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
      ? [path]
      : [];
  });
}

const rel = (path: string) => relative(ROOT, path).split("\\").join("/");

/** Files that may call notFound(), and why that is safe. */
const MAY_CALL_NOT_FOUND: Record<string, string> = {
  "src/app/dev/ui/page.tsx":
    "Development-only UI check. It reads nothing of the request and has no Suspense boundary, so in a production build the 404 is the whole answer and no placeholder has been sent.",
};

const IMPORTS_NOT_FOUND =
  /import\s*\{[^}]*\bnotFound\b[^}]*\}\s*from\s*["']next\/navigation["']/;
const CALLS_NOT_FOUND = /\bnotFound\s*\(/;

/** The text without its comments: a sentence about notFound() is not a call. */
const withoutComments = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("not found in a page that streams", () => {
  const pages = sourceFiles(join(ROOT, "src", "app"));
  const files = sourceFiles(join(ROOT, "src"));

  it("finds the files it scans", () => {
    expect(pages.length).toBeGreaterThan(50);
    expect(files.length).toBeGreaterThan(pages.length + 100);
    for (const path of Object.keys(MAY_CALL_NOT_FOUND)) {
      expect(files.map(rel)).toContain(path);
    }
  });

  it("reads a call as a call and a sentence in a comment as a sentence", () => {
    const calls = (text: string) => CALLS_NOT_FOUND.test(withoutComments(text));
    expect(calls("/** A page returns it instead of notFound(). */\n")).toBe(
      false,
    );
    expect(calls("  // notFound() used to be thrown here\nreturn null;")).toBe(
      false,
    );
    expect(calls("if (!item) notFound(); // gone")).toBe(true);
    expect(calls("navigation.notFound();")).toBe(true);
  });

  it("calls notFound() nowhere under src but on the list, and every file on the list does", () => {
    const callers = files
      .filter((file) => {
        const text = withoutComments(readFileSync(file, "utf8"));
        return IMPORTS_NOT_FOUND.test(text) || CALLS_NOT_FOUND.test(text);
      })
      .map(rel)
      .sort();
    expect(callers).toEqual(Object.keys(MAY_CALL_NOT_FOUND).sort());
  });

  it("gives a reason for every file on the list", () => {
    for (const reason of Object.values(MAY_CALL_NOT_FOUND)) {
      expect(reason.length).toBeGreaterThan(40);
    }
  });

  it("returns the screens where the pages used to throw", () => {
    const returns: Record<string, string[]> = {
      "src/app/i/[code]/page.tsx": ["<ItemNotFoundScreen />"],
      "src/app/i/[code]/edit/page.tsx": ["<ItemNotFoundScreen />"],
      "src/app/i/[code]/movements/page.tsx": ["<ItemNotFoundScreen />"],
      "src/app/(app)/places/[code]/page.tsx": ["<PlaceNotFoundScreen />"],
      "src/app/(app)/places/[code]/bins/page.tsx": ["<PlaceNotFoundScreen />"],
      "src/app/(app)/places/[code]/grid/page.tsx": ["<PlaceNotFoundScreen />"],
      "src/app/(app)/add/[id]/page.tsx": ["<PageNotFoundScreen insideShell />"],
      "src/app/(app)/check/[id]/page.tsx": [
        "<PageNotFoundScreen insideShell />",
      ],
      "src/app/(app)/check/[id]/review/page.tsx": [
        "<PageNotFoundScreen insideShell />",
      ],
    };
    for (const [path, screens] of Object.entries(returns)) {
      const text = readFileSync(join(ROOT, path), "utf8");
      for (const screen of screens) {
        expect(text, `${path} returns ${screen}`).toContain(`return ${screen}`);
      }
    }
  });

  it("shows the same words from the not-found files of the routes and from the pages", () => {
    const shared = readFileSync(
      join(ROOT, "src", "components", "status", "not-found-screens.tsx"),
      "utf8",
    );
    for (const words of [
      "No item or place has this code",
      "No place with that code",
      "There is no page at this address.",
    ]) {
      expect(shared).toContain(words);
      // The words are written once: not in the route files, not in a page.
      for (const file of pages) {
        expect(readFileSync(file, "utf8"), rel(file)).not.toContain(words);
      }
    }
  });
});
