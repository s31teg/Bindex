import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const iconsDir = join(root, "design/icons");
const lucideDir = join(root, "node_modules/lucide-react/dist/esm/icons");

/** Every .ts and .tsx file under src, tests left out. */
function sources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) sources(path, out);
    else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry)) {
      out.push(path);
    }
  }
  return out;
}

/** Trash2 -> trash-2, ArrowUpFromLine -> arrow-up-from-line, Link2 -> link-2. */
function kebab(name: string): string {
  return name
    .replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`)
    .replace(/\d+/g, (run) => `-${run}`)
    .replace(/^-/, "");
}

/** The icon names imported from "lucide-react": `A as B` is A, type imports are left out. */
function importedIcons(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  const statement = /import\s+(type\s+)?\{([^}]*)\}\s*from\s*"lucide-react"/g;
  for (const file of sources(join(root, "src"))) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(statement)) {
      if (match[1]) continue;
      for (const part of (match[2] ?? "").split(",")) {
        const specifier = part.trim();
        if (!specifier || specifier.startsWith("type ")) continue;
        const name = specifier.split(/\s+as\s+/)[0] ?? "";
        if (name === "LucideIcon") continue;
        const kebabName = kebab(name);
        found.set(kebabName, [...(found.get(kebabName) ?? []), file]);
      }
    }
  }
  return found;
}

const iconFiles = readdirSync(iconsDir)
  .filter((file) => file.endsWith(".svg"))
  .sort();
const names = iconFiles.map((file) => file.replace(/\.svg$/, ""));

type Element = { tag: string; attrs: Record<string, string> };

/** The elements of a Lucide module, following an alias module to the one that holds the data. */
async function lucideElements(name: string): Promise<Element[]> {
  let path = join(lucideDir, `${name}.mjs`);
  for (let hops = 0; hops < 5; hops++) {
    const text = readFileSync(path, "utf8");
    const alias = /export \{ default \} from '\.\/([^']+)\.mjs';/.exec(text);
    if (!alias) break;
    path = join(lucideDir, `${alias[1]}.mjs`);
  }
  const module = (await import(pathToFileURL(path).href)) as {
    __iconData?: { node: [string, Record<string, string>][] };
  };
  if (!module.__iconData) throw new Error(`${name}: no __iconData in ${path}`);
  return module.__iconData.node.map(([tag, attrs]) => {
    const { key: _key, ...rest } = attrs;
    return { tag, attrs: rest };
  });
}

/** The elements drawn in a file of the set, in order. */
function fileElements(text: string): Element[] {
  const out: Element[] = [];
  for (const match of text.matchAll(
    /<(?!svg\b)([a-z]+)((?:\s+[\w-]+="[^"]*")*)\s*\/>/g,
  )) {
    const attrs: Record<string, string> = {};
    for (const attr of (match[2] ?? "").matchAll(/([\w-]+)="([^"]*)"/g)) {
      attrs[attr[1] ?? ""] = attr[2] ?? "";
    }
    out.push({ tag: match[1] ?? "", attrs });
  }
  return out;
}

const ROOT_TAG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter">';

describe("the icon set of design/icons", () => {
  const imported = importedIcons();

  it("has a file for every icon the app draws", () => {
    expect(imported.size).toBeGreaterThan(30);
    const missing = [...imported.keys()]
      .filter((name) => !names.includes(name))
      .sort();
    expect(missing).toEqual([]);
  });

  it("is drawn whole: every file is imported somewhere", () => {
    const unused = names.filter((name) => !imported.has(name));
    expect(unused).toEqual([]);
  });

  it("holds exactly 60 icons", () => {
    expect(iconFiles).toHaveLength(60);
  });

  it.each(
    names,
  )("%s is Lucide's outline with the Bindex treatment", async (name) => {
    const text = readFileSync(join(iconsDir, `${name}.svg`), "utf8");
    const lines = text.split("\n");
    expect(lines[0]).toMatch(
      new RegExp(`^<!-- Lucide ${name} \\(ISC licence, [^)]*\\)[^>]*-->$`),
    );
    expect(lines[1]).toBe(ROOT_TAG);
    expect(fileElements(text)).toEqual(await lucideElements(name));
  });
});
