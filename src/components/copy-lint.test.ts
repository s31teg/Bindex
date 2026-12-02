import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * One name for each thing, on every screen. This reads the UI's source and
 * fails when a name that was retired comes back, so a new screen cannot call
 * the same thing something else.
 */
const root = join(__dirname, "..");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return name === "server" || name === "dev" ? [] : sources(path);
    }
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)
      ? [path]
      : [];
  });
}

const files = sources(root).map((path) => ({
  path: path.slice(root.length + 1),
  text: readFileSync(path, "utf8"),
}));

/** [what, a pattern that must not appear in the UI's source]. */
const RETIRED: [string, RegExp][] = [
  ["the labels queue is Labels, not Print tray", /Print tray/],
  [
    "a place's label action is Print box label, Print bin label, Print bag label, Print labels or Print place label, never named after another kind",
    /Print (drawer|shelf|room|cabinet) label/,
  ],
  [
    "the add form is Add item, not Add part",
    /(title|label)[=:]\s*["{`]Add part["`}]/,
  ],
  [
    "a place's add actions are one Add here; the old labels are retired (amendment 50)",
    /Add (part|tool) here|Add organiser box here/,
  ],
  [
    "the label settings are Label settings, not a second Labels",
    /title="Labels"[\s\S]{0,80}settings/,
  ],
];

describe("two meanings of bag (design-spec amendment 44)", () => {
  it("no place screen says 'bagged': a bag is a place, a bagged part is an item", () => {
    const found = files.filter(
      (file) =>
        /^(components\/places|app\/\(app\)\/places)\//.test(file.path) &&
        /bagged/i.test(file.text),
    );
    expect(found.map((file) => file.path)).toEqual([]);
  });
});

describe("one name for each thing", () => {
  it("has files to read", () => {
    expect(files.length).toBeGreaterThan(100);
  });

  it.each(RETIRED)("%s", (_what, pattern) => {
    const found = files.filter((file) => pattern.test(file.text));
    expect(found.map((file) => file.path)).toEqual([]);
  });

  it("the sidebar's Labels is the queue and the settings section is Label settings", () => {
    const nav = files.find((file) => file.path === "components/nav-items.ts");
    expect(nav?.text).toContain('label: "Labels", href: "/labels"');
    expect(nav?.text).toContain(
      'label: "Label settings", href: "/settings/labels"',
    );
  });

  it("the sidebar's Reorder is the list and the settings section is Reorder settings", () => {
    const nav = files.find((file) => file.path === "components/nav-items.ts");
    expect(nav?.text).toContain('label: "Reorder", href: "/reorder"');
    expect(nav?.text).toContain(
      'label: "Reorder settings", href: "/settings/reorder"',
    );
  });
});
