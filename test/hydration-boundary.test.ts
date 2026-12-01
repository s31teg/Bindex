import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * What the server writes and what the browser writes on hydration must be the
 * same text (docs/architecture.md, "A time or a date on a screen"). The clock
 * is handled by `renderedAt` and `useNow`. This file scans the source that the
 * browser runs: src/lib, src/components, every "use client" file under src,
 * and every file those import (directly or through other files, type-only
 * imports left out), such as the plain modules under src/app that a client
 * component uses. It forbids three things:
 *
 * 1. A read of the clock, the zone or the locale in a file that has no reason
 *    written down below (the text such a read writes can differ between the
 *    server and the browser).
 * 2. A parameter, prop or fallback that defaults to the clock (`now: Date =
 *    new Date()`, `now = Date.now()`, `now ?? new Date()`, `now || new
 *    Date()`, with or without a comment before it), which hides a clock read
 *    in a helper's signature where rule 1 cannot see it in the caller; and an
 *    optional `now` (`now?: Date`), which the other ways of falling back to
 *    the clock need (`if (!now) now = new Date()`).
 * 3. A "use client" file that names `formatMovementWhen`, `formatWhen` or
 *    `formatLooseDate` (a call, an alias or a re-export), which write a time
 *    or a date in the machine's own zone, where no reason is written down; and
 *    a "use client" file that imports, directly or through other files, a
 *    file, other than the four that define them, that names one of them (a
 *    server component such as the movements section).
 *
 * It also forbids the one escape hatch that hides a mismatch instead of fixing
 * it (`suppressHydrationWarning`) and a sort or format in the machine's locale.
 *
 * What it does not do: the helpers that count from "now" take it as an
 * argument, so the type check makes every caller pass a "now", but neither the
 * type check nor this scan can tell whether it is the right one (the server's
 * `renderedAt`, or the browser's clock once hydrated). It reads the text of
 * each file and follows imports by their text: a path built at run time is not
 * followed, and no file outside src is read. In the few files that may read
 * the clock (the list of reasons below), a fallback written through an
 * optional parameter of another name than `now` is not seen.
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

/** `a.localeCompare(b)`: sorted by the machine's own locale, so a Swedish phone and an English server disagree. */
const LOCALE_FREE_COMPARE = /\.localeCompare\(\s*[^,()]*(?:\([^()]*\))?\s*\)/g;
/** `toLocaleDateString()`, `toLocaleString(undefined, …)`: formatted in the machine's own locale. */
const LOCALE_FREE_FORMAT =
  /\.toLocale\w*String\(\s*(?:\)|undefined\b|navigator\b)/g;
const SUPPRESSED = /suppressHydrationWarning/g;
/**
 * A read of the clock, the time zone or the locale: `new Date()`, `Date.now()`,
 * `Intl.…`, `getHours()` and the like, `toLocaleDateString(…)`. Whatever such a
 * read writes into a hydrated component's first render can differ from what the
 * server wrote.
 */
const CLOCK_OR_ZONE_READ =
  /new Date\(\s*\)|Date\.now\(\)|\bIntl\.|\.get(?:Hours|Minutes|Seconds|Day|Date|Month|FullYear|TimezoneOffset)\(|\.to(?:Date|Time)String\(|\.toLocale\w*\(/g;
/**
 * A parameter, destructured prop or fallback that defaults to the clock:
 * `now: Date = new Date()`, `{ now = new Date() }`, `now = Date.now()`,
 * `now = () => new Date()`, `now = new Date(Date.now())`, `props.now ?? new
 * Date()`, `given || new Date()`. A comment between the bracket or comma and
 * the name (a JSDoc line above a parameter) does not hide it. A plain `const
 * now = new Date()` is a read, which CLOCK_OR_ZONE_READ already covers.
 */
const SKIPPED = String.raw`(?:\s|\/\*(?:(?!\*\/)[\s\S])*\*\/|\/\/[^\n]*)*`;
const THE_CLOCK = String.raw`(?:new Date\(\s*Date\.now\(\s*\)\s*\)|new Date\(\s*\)|Date\.now\(\s*\))`;
const CLOCK_DEFAULT = new RegExp(
  String.raw`[,({]${SKIPPED}\w+\s*(?::[^=;{}()]*)?=\s*(?:\(\s*\)\s*=>\s*)?${THE_CLOCK}|(?:\?\?|\|\|)=?\s*${THE_CLOCK}`,
  "g",
);
/**
 * An optional `now` parameter or prop (`now?: Date`). A fallback to the clock
 * that CLOCK_DEFAULT cannot see (`if (!now) now = new Date()`, `now ? now :
 * new Date()`) needs its "now" to be optional, so none is: every caller says
 * whose clock it is.
 */
const OPTIONAL_NOW = /\bnow\s*\?\s*:/g;
/**
 * A mention of a formatter that writes a time in the machine's own time zone
 * (`getHours()` and the like inside): `formatMovementWhen` in
 * src/components/movement-row.tsx, `formatWhen` in src/components/stock-check/
 * format.ts and in src/components/intake/snapshot.ts, `formatLooseDate` in
 * src/lib/loose.ts. A call, an alias (`import { formatWhen as when }`), a
 * re-export and `ns.formatWhen` all name it.
 */
const ZONE_FORMATTER_NAME = /\bformat(?:MovementWhen|When|LooseDate)\b/g;
/** A file that starts with the `"use client"` directive (comments may come before it). */
const USE_CLIENT =
  /^\s*(?:(?:\/\*[\s\S]*?\*\/|\/\/[^\n]*)\s*)*["']use client["']/;
/**
 * A file that runs only on the server: it starts with `"use server"` (the
 * browser calls such a file's actions over the network and never runs it) or
 * it imports `server-only`.
 */
const SERVER_ONLY =
  /^\s*(?:(?:\/\*[\s\S]*?\*\/|\/\/[^\n]*)\s*)*["']use server["']|^\s*import\s+["']server-only["']/m;

function offences(text: string, pattern: RegExp): string[] {
  return [...text.matchAll(pattern)].map((match) => match[0]);
}

/**
 * The module paths a file imports at run time: `import … from "x"`,
 * `export … from "x"`, `import "x"` and `import("x")`. An import of types
 * only (`import type …`, `import { type A } …`) is gone after compiling, so it
 * is left out.
 */
function importsOf(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(
    /\b(?:import|export)\s+(type\s+)?([^;"']*?)\s*from\s*["']([^"']+)["']/g,
  )) {
    const [, typeOnly, clause, path] = match;
    if (typeOnly) continue;
    const braces = clause.match(/\{([\s\S]*)\}/);
    if (braces && clause.replace(/\{[\s\S]*\}/, "").trim() === "") {
      const names = braces[1]
        .split(",")
        .map((name) => name.trim())
        .filter(Boolean);
      if (names.length > 0 && names.every((name) => /^type\s/.test(name))) {
        continue;
      }
    }
    found.push(path);
  }
  for (const match of text.matchAll(/\bimport\s*["']([^"']+)["']/g)) {
    found.push(match[1]);
  }
  for (const match of text.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)) {
    found.push(match[1]);
  }
  return found;
}

/** The file a module path means inside `srcDir` (the `@/` alias or a relative path), or null for a package. */
function resolveImport(
  srcDir: string,
  from: string,
  path: string,
): string | null {
  const base = path.startsWith("@/")
    ? join(srcDir, path.slice(2))
    : path.startsWith(".")
      ? resolve(dirname(from), path)
      : null;
  if (!base) return null;
  for (const candidate of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    join(base, "index.ts"),
    join(base, "index.tsx"),
  ]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

/**
 * Every source file that `roots` import, directly or through other files, and
 * the roots themselves. A file that runs only on the server (`SERVER_ONLY`) is
 * where the walk stops: a client component calls a server action over the
 * network, it does not run it.
 */
function reachableFrom(srcDir: string, roots: string[]): Set<string> {
  const seen = new Set<string>();
  const queue = [...roots];
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const path of importsOf(readFileSync(file, "utf8"))) {
      const target = resolveImport(srcDir, file, path);
      if (
        target &&
        /\.(ts|tsx)$/.test(target) &&
        !seen.has(target) &&
        !SERVER_ONLY.test(readFileSync(target, "utf8"))
      ) {
        queue.push(target);
      }
    }
  }
  return seen;
}

const isClientText = (text: string) => USE_CLIENT.test(text);
const namesZoneFormatter = (text: string) =>
  offences(text, ZONE_FORMATTER_NAME).length > 0;

/**
 * The "use client" files under `srcDir` that import, directly or through other
 * files, a file that is not a client file and that names a zone formatter,
 * other than the files that define one (`defining`): a server component that
 * writes a time in the server's zone and hands it on as text. A client file
 * that reaches one would write that component's time in the browser's zone.
 */
function clientFilesReachingZoneWriters(
  srcDir: string,
  defining: string[],
): string[] {
  const all = sourceFiles(srcDir);
  const writers = new Set(
    all.filter((file) => {
      const text = readFileSync(file, "utf8");
      return (
        !defining.includes(relative(srcDir, file)) &&
        namesZoneFormatter(text) &&
        !isClientText(text)
      );
    }),
  );
  return all
    .filter((file) => isClientText(readFileSync(file, "utf8")))
    .flatMap((client) =>
      [...reachableFrom(srcDir, [client])]
        .filter((file) => writers.has(file))
        .map(
          (file) => `${relative(srcDir, client)} -> ${relative(srcDir, file)}`,
        ),
    )
    .sort();
}

describe("the scanners", () => {
  it("find a client file by its directive", () => {
    expect(USE_CLIENT.test('"use client";\n\nimport x from "x";')).toBe(true);
    expect(USE_CLIENT.test('// a note\n/* more */\n"use client"')).toBe(true);
    expect(USE_CLIENT.test('import x from "x";\n"use client"')).toBe(false);
    expect(USE_CLIENT.test("export const a = 1;")).toBe(false);
  });

  it("find a read of the clock, the zone or the locale", () => {
    for (const text of [
      "new Date()",
      "Date.now()",
      "new Intl.DateTimeFormat()",
      "d.getHours()",
      "d.toDateString()",
      'd.toLocaleDateString("en-GB")',
    ]) {
      expect(offences(text, CLOCK_OR_ZONE_READ), text).toHaveLength(1);
    }
    expect(offences("new Date(iso)", CLOCK_OR_ZONE_READ)).toEqual([]);
  });

  it("find a parameter or prop that falls back to the clock", () => {
    for (const text of [
      "function f(iso: string, now: Date = new Date()) {}",
      "function f(now = new Date()) {}",
      "function f(\n  now: Date = new Date(),\n) {}",
      "function f(\n  date: Date,\n  /** The caller's clock. */\n  now: Date = new Date(),\n) {}",
      "function f(\n  date: Date,\n  // The caller's clock.\n  now: Date = new Date(),\n) {}",
      "function f(a: number, now: number = Date.now()) {}",
      "function f(date: Date, now: Date = new Date(Date.now())) {}",
      "const C = ({ now = new Date() }: P) => null;",
      "const C = ({ id, now = Date.now() }) => null;",
      "function f(clock = () => new Date()) {}",
      "function f(a: Map<string, number>, now: Date = new Date()) {}",
      "const at = (input.now ?? new Date()).toISOString();",
      "const at = options.now ?? Date.now();",
      "const now = given || new Date();",
      "const at = options.now || Date.now();",
      "now ||= new Date();",
      "const at = options.now ?? new Date(Date.now());",
    ]) {
      expect(offences(text, CLOCK_DEFAULT), text).toHaveLength(1);
    }
    for (const text of [
      "const now = new Date();",
      "function f(iso: string, now: Date) {}",
      "function f(now?: Date) {}",
      "function f(now: Date = fixed) {}",
      "function f(\n  /** The caller's clock. */\n  now: Date,\n) {}",
      "const C = ({ now }: { now: Date }) => null;",
      "const browserClock = (): Date => new Date();",
      "if (ok) {\n  start(new Date(renderedAt));\n}",
      "const x = a ?? b;",
      "const x = a || b;",
      "const x = a || new Date(iso);",
      "type P = {\n  /** a */\n  id: string;\n  /** b */\n  now: Date;\n};\nconst d = new Date();",
    ]) {
      expect(offences(text, CLOCK_DEFAULT), text).toEqual([]);
    }
  });

  it("find an optional now and leave a required one and a ternary alone", () => {
    for (const text of [
      "function f(now?: Date) {}",
      "function f(date: Date, now ?: Date) {}",
      "type P = { id: string; now?: Date };",
      "const C = ({ now }: { now?: Date }) => null;",
    ]) {
      expect(offences(text, OPTIONAL_NOW), text).toHaveLength(1);
    }
    for (const text of [
      "function f(now: Date) {}",
      "const C = ({ now }: { now: Date }) => null;",
      "const x = now ? 1 : 2;",
      "const x = ok ? now : later;",
      "const t = now?.getTime();",
      "function f(known?: Date) {}",
    ]) {
      expect(offences(text, OPTIONAL_NOW), text).toEqual([]);
    }
  });

  it("find a mention of a formatter that writes the machine's own zone", () => {
    for (const text of [
      "formatMovementWhen(date, now)",
      "formatMovementWhen(date, useNow(renderedAt))",
      "const t = formatWhen(draft.updatedAt, now);",
      "<b>{x.formatWhen(when, now)}</b>",
      'import { formatMovementWhen as when } from "@/components/movement-row";',
      'import { formatWhen as when } from "./snapshot";',
      'export { formatWhen } from "./snapshot";',
      'import { formatWhen } from "./snapshot";',
      "addedOn: formatLooseDate(photo.addedAt)",
      'import { formatLooseDate as when } from "@/lib/loose";',
    ]) {
      expect(offences(text, ZONE_FORMATTER_NAME), text).toHaveLength(1);
    }
    for (const text of [
      "reformatWhen(x)",
      "formatSince(iso)",
      "formatWhenX()",
      "formatLooseDates(list)",
      "looseSummary(lines, 3)",
    ]) {
      expect(offences(text, ZONE_FORMATTER_NAME), text).toEqual([]);
    }
  });

  it("find the modules a file imports at run time, and not the types", () => {
    const text = [
      'import { a } from "./a";',
      'import type { B } from "./b";',
      'import { type C, type D } from "./c";',
      'import { type E, e } from "./e";',
      'import f, { type F } from "./f";',
      'import * as g from "@/g";',
      'export * from "./h";',
      'export { i } from "../i";',
      'export type { J } from "./j";',
      'import "./side-effect";',
      'const k = import("./k");',
      "import {",
      "  l,",
      '} from "./l";',
    ].join("\n");
    expect(importsOf(text)).toEqual([
      "./a",
      "./e",
      "./f",
      "@/g",
      "./h",
      "../i",
      "./l",
      "./side-effect",
      "./k",
    ]);
  });

  it("find a client file that reaches a server component that writes a zone time, through a helper or an alias", () => {
    const dir = mkdtempSync(join(tmpdir(), "hydration-boundary-"));
    try {
      const src = join(dir, "src");
      mkdirSync(join(src, "components"), { recursive: true });
      const write = (name: string, text: string) =>
        writeFileSync(join(src, name), text);
      write(
        "components/movement-row.tsx",
        "export function formatMovementWhen() {}",
      );
      write(
        "components/movements.tsx",
        'import { formatMovementWhen } from "./movement-row";\nexport const Movements = () => formatMovementWhen();',
      );
      write(
        "components/helper.ts",
        'import { Movements } from "./movements";\nexport const h = Movements;',
      );
      write(
        "components/direct.tsx",
        '"use client";\nimport { Movements } from "./movements";',
      );
      write(
        "components/indirect.tsx",
        '"use client";\nimport { h } from "@/components/helper";',
      );
      write(
        "components/only-types.tsx",
        '"use client";\nimport type { Movements } from "./movements";',
      );
      write(
        "components/action.ts",
        '"use server";\nimport { Movements } from "./movements";\nexport const act = Movements;',
      );
      write(
        "components/calls-action.tsx",
        '"use client";\nimport { act } from "./action";',
      );
      write(
        "components/unrelated.tsx",
        '"use client";\nimport { formatMovementWhen as ignored } from "./movement-row";',
      );
      expect(
        clientFilesReachingZoneWriters(src, ["components/movement-row.tsx"]),
      ).toEqual([
        "components/direct.tsx -> components/movements.tsx",
        "components/indirect.tsx -> components/movements.tsx",
      ]);
      // A client file that calls a server action does not run the action's
      // imports (calls-action.tsx), and one that names the formatter reaches
      // the file that defines it, not a writer (unrelated.tsx): that is the
      // other rule's business.
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("find a locale-free compare and leave an explicit locale alone", () => {
    expect(offences("a.localeCompare(b)", LOCALE_FREE_COMPARE)).toEqual([
      ".localeCompare(b)",
    ]);
    expect(offences("a[0].localeCompare(b[0])", LOCALE_FREE_COMPARE)).toEqual([
      ".localeCompare(b[0])",
    ]);
    expect(offences('a.localeCompare(b, "en")', LOCALE_FREE_COMPARE)).toEqual(
      [],
    );
    expect(
      offences(
        'a.localeCompare(b, "en", { numeric: true })',
        LOCALE_FREE_COMPARE,
      ),
    ).toEqual([]);
  });

  it("find a format in the machine's locale and leave an explicit one alone", () => {
    expect(offences("d.toLocaleDateString()", LOCALE_FREE_FORMAT)).toHaveLength(
      1,
    );
    expect(
      offences("d.toLocaleString(undefined, {})", LOCALE_FREE_FORMAT),
    ).toHaveLength(1);
    expect(
      offences('d.toLocaleDateString("en-GB", {})', LOCALE_FREE_FORMAT),
    ).toEqual([]);
  });
});

const SRC = join(ROOT, "src");
const isClientFile = (file: string) => isClientText(readFileSync(file, "utf8"));

/** Every "use client" file under src. */
function clientFiles(): string[] {
  return sourceFiles(SRC).filter(isClientFile);
}

/**
 * The files the browser runs: src/lib and src/components (shared with server
 * components, so anything may end up in the browser), every file under src
 * that starts with "use client" (a page's own client components, such as the
 * printer page's status and formats sections), and every file those import,
 * directly or through other files (a plain module under src/app that a client
 * component uses, such as a query parser).
 */
function sharedFiles(): string[] {
  return [
    ...new Set([
      ...sourceFiles(join(SRC, "lib")),
      ...sourceFiles(join(SRC, "components")),
      ...reachableFrom(SRC, clientFiles()),
    ]),
  ].sort();
}

/**
 * The shared files that read the clock, the zone or the locale, and why each
 * is safe. A new one is not: add it here only after its text cannot differ
 * between the server's render and the browser's first render (it counts from
 * `renderedAt`, it is written by the server and sent as text, or it runs in an
 * event handler or an effect, after hydration). Each reason says only what is
 * true of the file today; a file that stops reading leaves the list.
 */
const READS_THE_CLOCK: Record<string, string> = {
  "src/components/clock.ts":
    "the one file that reads the browser's clock during a render, and only once hydrated (useNow, useBrowserNow)",
  "src/components/movement-row.tsx":
    'formatMovementWhen writes in the machine\'s own zone (getHours): the zone-formatter rules below keep every "use client" file from naming it and from importing a server component that calls it, so the server writes the text and sends it as text',
  "src/components/intake/snapshot.ts":
    "formatWhen writes in the machine's own zone: the server writes it into DraftRow.when, and the one client file that names it (draft-list.tsx) writes it again only once hydrated, from useBrowserNow",
  "src/components/scan/take-keys.ts":
    "Date.now() makes an idempotency key in an event handler (Take out's and each Put away sheet's)",
  "src/components/freshness/freshness-notice.tsx":
    "Date.now() runs in an effect, after hydration",
  "src/components/inventory/make-key.ts":
    "Date.now() makes a key in an event handler",
  "src/lib/loose.ts":
    "formatLooseDate writes a date in the machine's own zone (getDate): the zone-formatter rules below keep every \"use client\" file from naming it and from importing a file that calls it, so the server writes the text (the place pages' loader, the MCP read tools) and sends it as text",
};

/**
 * The files that define a formatter that writes the machine's own time zone
 * (`formatMovementWhen`; `formatWhen` in two places, the second one a
 * pass-through to the first; `formatLooseDate`). They name it and are not
 * server components that draw it.
 */
const DEFINES_ZONE_FORMATTER = [
  "src/components/movement-row.tsx",
  "src/components/intake/snapshot.ts",
  "src/components/stock-check/format.ts",
  "src/lib/loose.ts",
];

/**
 * The "use client" files that may name a formatter that writes the machine's
 * own time zone, and why. The reason is checked as far as a scan can: such a
 * file must get its clock from `useBrowserNow` (null until hydrated), so the
 * first render shows what the server wrote.
 */
const NAMES_ZONE_FORMATTER: Record<string, string> = {
  "src/components/intake/draft-list.tsx":
    "formatWhen only once hydrated: the first render shows DraftRow.when as the server wrote it (useBrowserNow is null until then)",
};

describe("text shared with the browser", () => {
  const shared = sharedFiles();
  const names = shared.map((file) => relative(ROOT, file));

  it("has files to check: the client components under src/app and what they import", () => {
    expect(shared.length).toBeGreaterThan(0);
    expect(names).toContain(
      "src/app/(app)/settings/printer/status-section.tsx",
    );
    expect(names).toContain("src/app/(app)/labels/status-strip.tsx");
    // Plain modules, with no directive, that client components import.
    expect(names).toContain("src/app/(app)/inventory/query.ts");
    expect(names).toContain("src/app/(app)/settings/labels/copies.ts");
    expect(names).toContain("src/app/fonts.ts");
  });

  it("reads the clock, the zone or the locale only where a reason is written down", () => {
    const reading = shared
      .filter(
        (file) =>
          offences(readFileSync(file, "utf8"), CLOCK_OR_ZONE_READ).length > 0,
      )
      .map((file) => relative(ROOT, file))
      .sort();
    expect(reading).toEqual(Object.keys(READS_THE_CLOCK).sort());
  });

  it("has no parameter, prop or fallback that defaults to the clock", () => {
    const found = shared.flatMap((file) =>
      offences(readFileSync(file, "utf8"), CLOCK_DEFAULT).map(
        (hit) => `${relative(ROOT, file)}: ${hit.replace(/\s+/g, " ")}`,
      ),
    );
    expect(found).toEqual([]);
  });

  it("has no optional now, so no helper can fall back to the clock unseen", () => {
    const found = shared.flatMap((file) =>
      offences(readFileSync(file, "utf8"), OPTIONAL_NOW).map(() =>
        relative(ROOT, file),
      ),
    );
    expect(found).toEqual([]);
  });

  it("names a formatter that writes the machine's own zone in a client file only where a reason is written down", () => {
    const naming = clientFiles()
      .filter((file) => namesZoneFormatter(readFileSync(file, "utf8")))
      .map((file) => relative(ROOT, file))
      .sort();
    expect(naming).toEqual(Object.keys(NAMES_ZONE_FORMATTER).sort());
  });

  it("has a defining file for each of those formatters, and the list is not stale", () => {
    for (const name of DEFINES_ZONE_FORMATTER) {
      const text = readFileSync(join(ROOT, name), "utf8");
      expect(namesZoneFormatter(text), name).toBe(true);
      expect(isClientText(text), name).toBe(false);
    }
  });

  it("gives such a client file its clock from useBrowserNow, which is null until hydrated", () => {
    for (const name of Object.keys(NAMES_ZONE_FORMATTER)) {
      const text = readFileSync(join(ROOT, name), "utf8");
      expect(text, name).toMatch(/\buseBrowserNow\(\)/);
      expect(text, name).not.toMatch(CLOCK_OR_ZONE_READ);
    }
  });

  it("imports no server component that writes a zone time into any client file, directly or through other files", () => {
    expect(
      clientFilesReachingZoneWriters(
        SRC,
        DEFINES_ZONE_FORMATTER.map((name) => relative(SRC, join(ROOT, name))),
      ),
    ).toEqual([]);
  });

  it("sorts and formats in a named locale, never the machine's own", () => {
    const found = shared.flatMap((file) => {
      const text = readFileSync(file, "utf8");
      return [
        ...offences(text, LOCALE_FREE_COMPARE),
        ...offences(text, LOCALE_FREE_FORMAT),
      ].map((hit) => `${relative(ROOT, file)}: ${hit}`);
    });
    expect(found).toEqual([]);
  });

  it("hides no hydration mismatch: nothing under src uses suppressHydrationWarning", () => {
    const found = sourceFiles(SRC).flatMap((file) =>
      offences(readFileSync(file, "utf8"), SUPPRESSED).map(() =>
        relative(ROOT, file),
      ),
    );
    expect(found).toEqual([]);
  });
});
