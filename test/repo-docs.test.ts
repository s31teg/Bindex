import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ADD_ROW_WORDS,
  archivedAddWords,
  archivedCheckWords,
  BLOCKED_HINTS,
  BLOCKED_LABEL,
  SHOW_UNARCHIVE,
} from "../src/components/places/add-here-model";
import {
  addedStatus,
  rememberedStatus,
  unpairedStatus,
} from "../src/components/scan/put-away-model";
import {
  ALREADY_BACK,
  doneText,
  LOCKED_TAKE_LINE,
  takeFailureText,
  takeNotice,
  undoFailureText,
  undoneText,
} from "../src/components/scan/take-out-model";
import { archivedWords } from "../src/lib/archived-words";
import { LOCATION_KINDS } from "../src/lib/domain";
import { NO_NAVIGATION_WORDS } from "../src/lib/navigation/back";
import {
  GRIDFINITY_PICTURES,
  INSERT_PICTURES,
  README_PICTURES,
} from "./helpers/readme-pictures";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path: string) => readFileSync(join(root, path), "utf8");

const markdownPages = [
  "README.md",
  "CONTRIBUTING.md",
  "SECURITY.md",
  ...readdirSync(join(root, "docs"))
    .filter((f) => f.endsWith(".md"))
    .map((f) => `docs/${f}`),
  ...readdirSync(join(root, "design"))
    .filter((f) => f.endsWith(".md"))
    .map((f) => `design/${f}`),
];

/** The anchors GitHub gives the headings of a Markdown file. */
function anchorsOf(page: string): Set<string> {
  const anchors = new Set<string>();
  let fenced = false;
  for (const line of read(page).split("\n")) {
    if (line.startsWith("```")) fenced = !fenced;
    const heading = fenced ? null : /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (!heading) continue;
    anchors.add(
      (heading[1] as string)
        .replace(/`/g, "")
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s-]/gu, "")
        .trim()
        .replace(/\s/g, "-"),
    );
  }
  return anchors;
}

describe("public repository files", () => {
  it("ships the Lucide licence beside the icons copied from Lucide", () => {
    const icons = readdirSync(join(root, "design/icons"));
    expect(icons.filter((f) => f.endsWith(".svg")).length).toBeGreaterThan(0);
    const licence = read("design/icons/LICENSE-lucide.txt");
    expect(licence).toContain("ISC License");
    expect(licence).toContain("Permission to use, copy, modify");
    expect(read("README.md")).toContain("design/icons/LICENSE-lucide.txt");
  });

  const iconFiles = () =>
    readdirSync(join(root, "design/icons"))
      .filter((f) => f.endsWith(".svg"))
      .map((f) => f.slice(0, -".svg".length))
      .sort();

  it("names the icons of design/icons in section 6's table, once each", () => {
    const spec = read("design/design-spec.md");
    const start = spec.indexOf("## 6. Icons");
    expect(start).toBeGreaterThan(-1);
    const table = spec.slice(start, spec.indexOf("\n---", start));
    const rows = [
      ...table.matchAll(/^\| ([a-z0-9-]+) \| `icons\/([a-z0-9-]+)\.svg` \|/gm),
    ];
    for (const [, name, file] of rows) expect(name).toBe(file);
    expect(rows.map((m) => m[1]).sort()).toEqual(iconFiles());
  });

  it("draws exactly the icons of design/icons on the Foundations board", () => {
    const drawn = [
      ...read("design/boards/foundations.html").matchAll(
        /data-icon="([^"]+)"/g,
      ),
    ]
      .map((m) => m[1])
      .sort();
    expect(drawn).toEqual(iconFiles());
  });

  it("keeps the owner's private agent notes out of the committed CLAUDE.md", () => {
    expect(read("CLAUDE.md")).not.toMatch(/sub-agent/i);
    expect(read(".gitignore")).toContain("/CLAUDE.local.md");
  });

  it("documents every variable of .env.example in the README", () => {
    const names = [
      ...read(".env.example").matchAll(/^#? ?([A-Z][A-Z0-9_]+)=/gm),
    ].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(5);
    const readme = read("README.md");
    for (const name of names) {
      expect(readme.includes(`\`${name}\``), `${name} missing`).toBe(true);
    }
  });

  it("uses only screenshots that exist, and leaves none unused", () => {
    const readme = read("README.md");
    const used = [...readme.matchAll(/docs\/screenshots\/([\w.-]+\.png)/g)].map(
      (m) => m[1],
    );
    const files = readdirSync(join(root, "docs/screenshots")).filter((f) =>
      f.endsWith(".png"),
    );
    const everything = [
      readme,
      ...readdirSync(join(root, "docs"))
        .filter((f) => f.endsWith(".md"))
        .map((f) => read(`docs/${f}`)),
    ].join("\n");
    for (const name of used) {
      expect(files, name).toContain(name);
    }
    for (const name of files) {
      expect(everything.includes(name), `${name} is not referenced`).toBe(true);
    }
  });

  it("uses exactly the pictures that the generator in e2e/80-readme-pictures.spec.ts writes", () => {
    const used = new Set(
      [...read("README.md").matchAll(/docs\/screenshots\/([\w.-]+\.png)/g)].map(
        (m) => m[1],
      ),
    );
    expect(new Set(README_PICTURES).size, "a name twice in the list").toBe(
      README_PICTURES.length,
    );
    expect([...used].sort()).toEqual([...README_PICTURES].sort());
  });

  it("has a generator that names every picture of the README", () => {
    const spec = read("e2e/80-readme-pictures.spec.ts");
    for (const name of README_PICTURES) {
      expect(
        spec.includes(`"${name}"`),
        `${name} is not named in e2e/80-readme-pictures.spec.ts`,
      ).toBe(true);
    }
  });

  it("shows the insert preview with a <picture> that follows the reader's colour scheme", () => {
    const [light, dark] = INSERT_PICTURES;
    const readme = read("README.md");
    const shown = new RegExp(
      `<picture>\\s*<source media="\\(prefers-color-scheme: dark\\)" srcset="docs/screenshots/${dark}">\\s*<img src="docs/screenshots/${light}" alt="[^"]+"[^>]*>\\s*</picture>`,
    );
    expect(readme).toMatch(shown);
    // In the insert section, after its first paragraph and before its first list.
    const section =
      /## A printable insert for organiser box bins\n([\s\S]*?)\n## /.exec(
        readme,
      )?.[1] as string;
    expect(section.indexOf("<picture>")).toBeGreaterThan(0);
    expect(section.indexOf("<picture>")).toBeLessThan(section.indexOf("\n- "));
  });

  it("shows the Gridfinity bin's preview the same way, in its own section", () => {
    const [light, dark] = GRIDFINITY_PICTURES;
    const readme = read("README.md");
    const section =
      /## A Gridfinity bin with a label shelf\n([\s\S]*?)\n## /.exec(
        readme,
      )?.[1] as string;
    expect(section).toMatch(
      new RegExp(
        `<picture>\\s*<source media="\\(prefers-color-scheme: dark\\)" srcset="docs/screenshots/${dark}">\\s*<img src="docs/screenshots/${light}" alt="[^"]+"[^>]*>\\s*</picture>`,
      ),
    );
    expect(section).toContain("https://s31teg.github.io/Bindex/gridfinity/");
    expect(section.indexOf("<picture>")).toBeLessThan(section.indexOf("\n- "));
  });

  it("links only to files and folders that exist, and to anchors that exist", () => {
    for (const page of markdownPages) {
      const text = read(page);
      const links = [...text.matchAll(/\]\(([^)\s]*)\)/g)]
        .map((m) => m[1] as string)
        .filter((l) => !/^[a-z]+:/i.test(l));
      for (const link of links) {
        const [file, anchor] = link.split("#") as [string, string | undefined];
        const target = file === "" ? page : join(dirname(page), file);
        expect(existsSync(join(root, target)), `${page} -> ${link}`).toBe(true);
        if (anchor && target.endsWith(".md")) {
          expect(
            anchorsOf(target).has(anchor),
            `${page} -> ${link}: no such heading`,
          ).toBe(true);
        }
      }
    }
  });

  it("points every image and icon of the README at a file that exists", () => {
    const sources = [
      ...read("README.md").matchAll(/(?:src|srcset)="([^"\s]+)"/g),
    ].map((m) => m[1] as string);
    expect(sources.length).toBeGreaterThan(5);
    for (const source of sources) {
      expect(existsSync(join(root, source)), source).toBe(true);
    }
  });
});

describe("the documents agree with the code", () => {
  const clientIp = read("src/server/auth/client-ip.ts");
  const login = read("src/server/auth/login.ts");
  const constant = (source: string, name: string) => {
    const match = new RegExp(`export const ${name} = (\\d+)`).exec(source);
    expect(match, `${name} not found`).not.toBeNull();
    return Number(match?.[1]);
  };

  it("gives TRUSTED_PROXY_HOPS the default the code and Compose have", () => {
    const fallback = constant(clientIp, "DEFAULT_TRUSTED_PROXY_HOPS");
    const row = read("README.md")
      .split("\n")
      .find((line) => line.startsWith("| `TRUSTED_PROXY_HOPS` |"));
    expect(row).toBeDefined();
    expect(row?.trim().endsWith(`| \`${fallback}\` |`)).toBe(true);
    expect(read("docker-compose.yml")).toContain(
      `TRUSTED_PROXY_HOPS: \${TRUSTED_PROXY_HOPS:-${fallback}}`,
    );
    const deployment = read("docs/deployment.md");
    expect(deployment).toMatch(
      new RegExp(`directly \\(the default\\)[^|]*\\| \`${fallback}\` \\|`),
    );
    // A single proxy is only safe with the port bound to loopback.
    expect(deployment).toContain("BINDEX_PORT=127.0.0.1:3060");
    expect(read("README.md")).toContain("BINDEX_PORT=127.0.0.1:3060");
  });

  it("says in SECURITY.md what sign-in limits the code has", () => {
    const security = read("SECURITY.md");
    const burst = constant(login, "LOGIN_USER_BURST_LIMIT");
    const hourly = constant(login, "LOGIN_USER_LIMIT");
    const pair = constant(login, "LOGIN_PAIR_LIMIT");
    const ip = constant(login, "LOGIN_IP_LIMIT");
    const known = constant(login, "LOGIN_KNOWN_DEVICE_LIMIT");
    expect(security).toContain(
      `${burst} failures a minute and ${hourly} an hour`,
    );
    expect(security).toContain(
      `${pair} failures per address and user name, and ${ip} per address`,
    );
    expect(security).toContain(`${known} failures in 15 minutes`);
    expect(security).toContain("bindex_device");
    expect(security).not.toContain("Wait, or restart the app");
  });

  it("describes the Content-Security-Policy and how to report", () => {
    const security = read("SECURITY.md");
    expect(security).toContain("Content-Security-Policy");
    expect(security).toContain("'unsafe-inline'");
    expect(security).toContain("'wasm-unsafe-eval'");
    expect(security).toContain("iOS 16");
    expect(security).toContain("Report a vulnerability");
    expect(security).toContain(
      "open an issue that says only that you have a security report",
    );
  });

  it("lists DB_WAIT_SECONDS as passed on by Compose", () => {
    expect(read("docker-compose.yml")).toContain(
      `DB_WAIT_SECONDS: \${DB_WAIT_SECONDS:-60}`,
    );
    expect(read("README.md")).toMatch(
      /\| `DB_WAIT_SECONDS` \|[^\n]*migrate` service in Compose/,
    );
  });

  it("names the tool label's third line as the code builds it", () => {
    expect(read("src/server/printing/jobs.ts")).toContain(
      "item.spec ?? item.brand ?? item.category",
    );
    expect(read("docs/printing.md")).toContain(
      "The spec, else the brand, else the category",
    );
    expect(read("design/label-spec.json")).toContain(
      "the spec, else the brand, else the category",
    );
  });

  it("uses the names the app has, and none it dropped", () => {
    const dropped = [
      "the count replaces",
      "Print drawer label",
      "Compose does not pass",
      "Settings > Labels",
      "Step 2 of 3",
      "DRAWER 2",
      "Print glyph test",
      "Refresh status",
      "Reinstall",
      "7 formats installed",
      "Cancel everything queued",
      "Everything with a store link",
    ];
    for (const page of markdownPages) {
      // Amendment 19 of the design spec records the old names on purpose.
      const text = read(page)
        .split("\n")
        .filter((line) => !line.startsWith("19. **Names the app now uses.**"))
        .join("\n");
      for (const phrase of dropped) {
        expect(text.includes(phrase), `${page} still says "${phrase}"`).toBe(
          false,
        );
      }
    }
    expect(read("design/screens.md")).toContain("Label settings");
    expect(read("design/design-spec.md")).toContain("Names the app now uses");
  });

  it("says where a label is printed from, in the words the buttons have", () => {
    const readme = read("README.md");
    expect(readme).toContain(
      "On an organiser box, select a compartment and press Print label under the part in it: it prints that part's label, and Print box label prints the box's own. On any other place, press Print place label.",
    );
    // The README's words are the buttons' words.
    const actions = read("src/components/places/place-actions.tsx");
    expect(actions).toContain('label: "Print box label"');
    expect(actions).toContain('label: "Print place label"');
    // The "Print label" button of a compartment's item is rendered and checked
    // in src/components/places/item-label-sheet.test.tsx (it asserts the
    // rendered text), not here: a source file that says it proves nothing.
    expect(read("src/components/places/item-label-logic.ts")).toContain(
      '"Part label"',
    );
    expect(read("src/components/places/item-label-logic.ts")).toContain(
      '"Tool label"',
    );
    for (const page of ["docs/printing.md", "design/screens.md"]) {
      const text = read(page);
      expect(text, page).toContain("Print box label");
      expect(text, page).toContain("Part label");
    }
    expect(read("design/screens.md")).toContain("Print place label");
    expect(read("docs/printing.md")).toContain("Print place label");
    expect(read("design/design-spec.md")).toContain(
      "Print a part's label from its compartment; the place label says what it prints.",
    );
  });

  it("says in the README's Status what the first push's CI run covered, and what is still untried", () => {
    const readme = read("README.md");
    const status = readme.slice(readme.indexOf("## Status"));
    expect(status).not.toContain("CI has not run");
    expect(status).toContain("**Docker and CI have run.**");
    expect(status).toContain("the first push's CI run passed all four jobs");
    expect(status).toContain("On 28 November 2026");
    // The four jobs are the ones .github/workflows/ci.yml has.
    const ci = read(".github/workflows/ci.yml");
    const jobs = ci.slice(ci.indexOf("\njobs:\n"));
    expect(jobs.match(/^ {2}[a-z0-9-]+:$/gm)).toHaveLength(4);
    for (const words of [
      "lint, type check, tests and the production build",
      "the end-to-end suite",
      "the Docker image and Compose smoke test (on linux/amd64)",
      "the secret scan",
    ]) {
      expect(status, words).toContain(words);
    }
    expect(ci).toContain("Lint, type check, test, build");
    expect(ci).toContain("End-to-end tests");
    expect(ci).toContain("Docker image and Compose smoke test");
    expect(ci).toContain("Secret scan");
    // What stays untried is still said.
    expect(status).toContain("a Linux host");
    expect(status).toContain("the `tunnel` profile");
  });

  it("promises a reading of a photo only where the server says photos are read", () => {
    // /add and "Put something here" ask isVisionEnabled(); the words come from one place.
    const words = read("src/components/intake/photo-words.ts");
    expect(words).toContain("Photos are not read on this server");
    for (const page of [
      "src/app/(app)/add/page.tsx",
      "src/components/places/put-here.tsx",
    ]) {
      const text = read(page);
      expect(text, page).not.toContain("Bindex reads the packaging");
      expect(text, page).not.toContain("is read for you to check");
    }
    expect(read("src/app/(app)/add/page.tsx")).toContain("isVisionEnabled()");
    expect(read("src/app/(app)/places/_box-view.tsx")).toContain(
      "isVisionEnabled()",
    );
    // The README does not say a photo is read without saying the key it needs.
    const readme = read("README.md");
    expect(readme).toContain(
      "With an Anthropic key Bindex reads the name, size, pack size and product code",
    );
    expect(readme).toContain("Without an Anthropic key photos are not read");
  });

  it("documents the stock-check fields and the print warnings", () => {
    const api = read("docs/api.md");
    for (const word of ["movedSinceCount", "commitQty", "scopeLocationId"]) {
      expect(api).toContain(word);
    }
    expect(read("src/server/services/stock-checks.ts")).toContain(
      "commitQty: ",
    );
    expect(api).toContain('"warnings": []');
    expect(read("docs/mcp.md")).toContain("`locations` array");
  });

  it("names the printer controls and the reorder labels the app has", () => {
    const printerDir = "src/app/(app)/settings/printer";
    const printerSource = readdirSync(join(root, printerDir))
      .filter((f) => f.endsWith(".tsx") && !f.includes(".test."))
      .map((f) => read(`${printerDir}/${f}`))
      .join("\n");
    const screens = read("design/screens.md");
    // The app has no "method" control: tracking is Gap, Black mark or Continuous.
    expect(screens).not.toContain("Direct thermal");
    for (const name of [
      "Print character test",
      "Cancel queued labels",
      "Install or verify",
      "Remove Bindex formats",
      "Apply to printer",
      "Test connection",
      "Offsets and fine tuning",
    ]) {
      expect(printerSource, `${name} is not in the printer screen`).toContain(
        name,
      );
      expect(screens, `${name} is not in screens.md`).toContain(name);
    }
    const modes = read("src/app/(app)/reorder/modes.ts");
    const spec = read("design/design-spec.md");
    for (const label of ["Low and out", "All with a link"]) {
      expect(modes).toContain(`label: "${label}"`);
      expect(spec).toContain(`"${label}"`);
      expect(screens).toContain(`"${label}"`);
    }
  });

  it("starts the tunnel only after its settings are in .env", () => {
    const deployment = read("docs/deployment.md");
    const start = deployment.indexOf("## The tunnel profile");
    const section = deployment.slice(
      start,
      deployment.indexOf("\n## ", start + 1),
    );
    const up = section.indexOf("docker compose --profile tunnel up -d");
    expect(up).toBeGreaterThan(0);
    for (const setting of [
      "TUNNEL_TOKEN=",
      "PUBLIC_BASE_URL=",
      "TRUSTED_PROXY_HOPS=1",
      "BINDEX_PORT=127.0.0.1:3060",
    ]) {
      const at = section.indexOf(setting);
      expect(at, `${setting} is not in the tunnel steps`).toBeGreaterThan(-1);
      expect(at, `${setting} comes after the up command`).toBeLessThan(up);
    }
    expect(section).toContain("docker compose --profile tunnel up -d` again");
  });

  it("quotes the messages the services and the print preview really give", () => {
    const api = read("docs/api.md");
    const locations = read("src/server/services/locations.ts");
    for (const sentence of [
      "Move the stock out first, then archive it.",
      "It is already archived, so it stays out of the way.",
      "Archive it instead.",
    ]) {
      expect(locations, sentence).toContain(sentence);
      expect(api, sentence).toContain(sentence);
    }
    expect(locations).toContain("Or archive it instead.");
    expect(api).toContain(
      "Move the item assigned to it to another place first",
    );
    expect(locations).toContain("another place first, then it can be deleted");
    // The label warning names the two controls of the printer screen.
    const fit = read("src/lib/labels/fit.ts");
    for (const name of [
      "Print character test",
      "This printer prints × ° Ø correctly",
    ]) {
      expect(fit).toContain(`“${name}”`);
      expect(api).toContain(`“${name}”`);
    }
  });

  it("describes availability and stock-check counting as the services do", () => {
    const api = read("docs/api.md");
    const mcp = read("docs/mcp.md");
    expect(read("src/server/services/availability.ts")).toContain(
      "status: resolution.kind",
    );
    // A missing line carries the nearest items, which are not matches.
    expect(api).toContain("**are not matches**");
    expect(api).toContain("`itemId` is a UUID or the short code");
    expect(mcp).toContain("nothing in the inventory has that size");
    expect(read("src/server/mcp/tools/read.ts")).toContain(
      "nothing in the inventory has that size",
    );
    // matches: true counts the stock now, never the snapshot.
    expect(api).toContain("It is **not** the snapshot");
    expect(read("src/server/services/stock-checks.ts")).toContain(
      "It is not the snapshot",
    );
    // The check's paths are full paths, and the summary always has the result fields.
    expect(api).not.toContain('"scopePath": "Box 01"');
    expect(api).toContain("`totalRemoved`; the last three are always there");
    expect(read("docs/architecture.md")).not.toContain(
      "expected versus counted",
    );
  });

  it("documents the store lookup: the typed query, every none reason and the live test", () => {
    const api = read("docs/api.md");
    const lookup = read("src/server/services/store/lookup.ts");
    const route = read("src/app/api/v1/intakes/[id]/lookup/route.ts");
    expect(route).toContain("query: z.string()");
    expect(api).toContain(`-d '{"query": "AB012"}'`);
    for (const reason of [
      "no_data",
      "no_candidates",
      "index_empty",
      "store_unreachable",
      "name_needed",
    ]) {
      expect(lookup, reason).toContain(`"${reason}"`);
      expect(api, reason).toContain(`\`${reason}\``);
    }
    const live = read("src/server/services/store/live.test.ts");
    expect(live).toContain("BINDEX_LIVE_STORE_TEST");
    expect(read("CONTRIBUTING.md")).toContain(
      "BINDEX_LIVE_STORE_TEST=1 npx vitest run src/server/services/store/live.test.ts",
    );
    expect(read("README.md")).toContain("CONTRIBUTING.md#the-live-store-test");
    // The typed text is matched locally and never sent to the store.
    expect(read("SECURITY.md")).toContain("never sent to the store");
    expect(read("src/server/services/store/adapter.ts")).toContain(
      "add all to cart",
    );
    expect(read("docs/architecture.md")).toContain("Add All To Cart");
  });

  it("lists every reason an availability line can carry, in the REST and MCP documents", () => {
    const source = read("src/server/services/availability.ts");
    const block = /REASON_KINDS = \[([^\]]*)\]/.exec(source)?.[1] ?? "";
    const kinds = [...block.matchAll(/"([a-z_]+)"/g)].map(
      (m) => m[1] as string,
    );
    expect(kinds.length).toBeGreaterThan(5);
    const api = read("docs/api.md");
    const mcp = read("docs/mcp.md");
    for (const kind of kinds) {
      expect(api, kind).toContain(`\`${kind}\``);
      expect(mcp, kind).toContain(`\`${kind}\``);
    }
    expect(api).toContain("requestedItemId");
    expect(mcp).toContain("requestedItemId");
  });

  it("describes the strict word rule, the dimensions and the MCP texts, and no longer the old half rule", () => {
    const api = read("docs/api.md");
    const mcp = read("docs/mcp.md");
    const source = read("src/server/services/availability.ts");
    const tool = read("src/server/mcp/tools/read.ts");
    for (const [name, text] of [
      ["docs/api.md", api],
      ["docs/mcp.md", mcp],
    ] as const) {
      expect(text, name).toContain("`other_dimension`");
      expect(text, name).not.toMatch(/more than half|fewer than half/i);
      expect(text, name).not.toContain("words are soft");
      expect(text, name).not.toContain("Words are soft");
      // The neutral function words the code ignores are all listed.
      for (const word of [
        "in",
        "to",
        "or",
        "by",
        "on",
        "at",
        "no",
        "pc",
        "ea",
      ]) {
        expect(source, word).toContain(`"${word}",`);
        expect(text, `${name} ${word}`).toContain(`\`${word}\``);
      }
      // "a", "an", "x", the number words and pack, bag and pair are neutral
      // only where they are function words: the code has no blanket entry
      // for them, and the document says where they are neutral.
      const neutral = source
        .slice(
          source.indexOf("const NEUTRAL_WORDS"),
          source.indexOf("]);", source.indexOf("const NEUTRAL_WORDS")),
        )
        .replace(/\/\/.*$/gm, "");
      for (const word of ["a", "an", "x", "one", "pack", "bag", "pair"]) {
        expect(neutral, word).not.toContain(`"${word}",`);
        expect(text, `${name} ${word}`).toContain(`\`${word}\``);
      }
      expect(text, name).toContain("`X-axis belt`");
      expect(text, name).toContain("`USB A cable`");
      expect(text, name).toContain('`2.5" drill bit`');
      expect(text, name).toContain("`.5 mm shim`");
      expect(text, name).toContain("`10 uF capacitor`");
    }
    expect(api).toContain("Words are strict");
    expect(api).toContain("**Dimensions.**");
    expect(api).toContain(
      "`size` is `null` except for `other_dimension`, `size_not_carried` and `size_not_found`",
    );
    // The two hints the tool gives for an unknown id and an unknown code are the documented ones.
    for (const hint of [
      "Check the itemId (or short code), or describe the part in a query instead",
      "Check the product code, or describe the part in a query instead",
    ]) {
      expect(tool, hint).toContain(hint);
      expect(mcp, hint).toContain(hint);
    }
    expect(mcp).toContain("A line comes back `ambiguous` in four cases");
    expect(tool).toContain("later dimension (a thickness or a length)");
    expect(mcp).toContain("later dimension (a thickness or a length)");
    // The grid answer names its own box and each item's place.
    expect(read("src/server/services/locations.ts")).toContain(
      "locationId: stock.locationId,",
    );
    expect(api).toMatch(/"grid": \{\n\s+"id": /);
    expect(api).toContain("`locationId`");
  });

  it("states the count rule (a x N after a number is a dimension) and the typographic marks, with examples the code reads that way", async () => {
    const { prepareQuery } = await import("@/server/services/availability");
    const api = read("docs/api.md");
    const mcp = read("docs/mcp.md");
    for (const [name, text] of [
      ["docs/api.md", api],
      ["docs/mcp.md", mcp],
    ] as const) {
      expect(text, name).toContain("(R7)");
      expect(text, name).toContain("(R8)");
      // Two examples of each: a size group and a count; the curly quote and the signs.
      expect(text, name).toContain("`8mm x 3`");
      expect(text, name).toContain("`M3 washers x4`");
      expect(text, name).toContain("`1/4-20 x 1” bolt`");
      expect(text, name).toContain("`M3×12`, `M3*12` and `M3X12`");
      expect(text, name).toContain("**Known limits**");
      for (const limit of [
        "`4x 6x3 magnet`",
        "`2x 608 bearings`",
        "`200 heat inserts M3`",
        "`Nema17`",
        "`20T`",
        "`M2,5`",
        "`0.5`",
      ]) {
        expect(text, `${name} ${limit}`).toContain(limit);
      }
      // 608ZZ as one word works now (R11): it is no longer a limit.
      expect(text, name).not.toContain("`608ZZ` written as one word");
    }
    // The documented examples are what the code does.
    expect(prepareQuery("8mm x 3 o-ring")).toBe("8 x 3 mm o-ring");
    expect(prepareQuery("M3 washers x4")).toBe("M3 washers");
    expect(prepareQuery("1/4-20 x 1” bolt")).toBe('1/4-20 x 1" bolt');
    expect(prepareQuery("M3*12")).toBe(prepareQuery("M3X12"));
    // size for size_not_found is the normalised form, as the documents say.
    expect(api).toContain("`M3x8` gives `M3×8`");
    expect(mcp).toContain("`M3x8` gives `M3×8`");
    // The missing text prints "<n> in stock", never a hard-coded unit.
    const tool = read("src/server/mcp/tools/read.ts");
    expect(tool).toContain("c.quantity} in stock [itemId");
    expect(tool).not.toContain("pcs [itemId");
    expect(mcp).toContain("1 in stock [itemId ...]");
    expect(mcp).not.toContain("pcs [itemId");
  });

  it("states the everyday rules R9 to R13 and the two amendments, with examples the code reads that way", async () => {
    const { namedSizes, prepareQuery } = await import(
      "@/server/services/availability"
    );
    const api = read("docs/api.md");
    const mcp = read("docs/mcp.md");
    for (const [name, text] of [
      ["docs/api.md", api],
      ["docs/mcp.md", mcp],
    ] as const) {
      for (const rule of ["R9", "R10", "R11", "R12", "R13"]) {
        expect(text, `${name} ${rule}`).toContain(`(${rule})`);
      }
      // Two examples of each rule.
      for (const example of [
        "`4010 fan 24V`",
        "`100 M3 washers`",
        "`12 V relay`",
        "`hinge 2`",
        "`608 bearing`",
        "`MG996 servo`",
        "`linear rail 250`",
        "`MGN9x250 linear rail`",
        "`6 ft x 2 USB cable`",
        "`USB cable 6 ft`",
        "`6x3mm x 3 magnet`",
        "`8x300 mm x 8 rod`",
        "`stand-off`",
        "`4 off`",
      ]) {
        expect(text, `${name} ${example}`).toContain(example);
      }
    }
    // The sentence that said units are never words, and the one that said
    // 608ZZ is read as one size, are gone from both.
    for (const text of [api, mcp]) {
      expect(text).not.toContain("Units (`mm`");
      expect(text).not.toContain("is read as one size, not as `608-ZZ`");
    }
    expect(api).toContain("`1/4×2 in`");
    expect(api).not.toContain("`1/4 by 2 inch`");
    expect(api).toContain(
      "assumes a `Hex bolt` `M6×20` in stock, which the demo data does not hold",
    );
    // The documented examples are what the code does.
    expect(namedSizes("4010 fan 24V")).toEqual(["4010", "24v"]);
    expect(namedSizes("100 M3 washers")).toEqual(["m3"]);
    expect(namedSizes("12 V relay")).toEqual(namedSizes("12V relay"));
    expect(namedSizes("hinge 2")).toEqual(["2"]);
    expect(prepareQuery("608ZZ bearing")).toBe(prepareQuery("608-ZZ bearing"));
    expect(prepareQuery("MG996R servo")).toBe("MG996-R servo");
    expect(prepareQuery("6' x 2 USB cable")).toBe(
      prepareQuery("6 ft x 2 USB cable"),
    );
    expect(prepareQuery("USB cable x 2")).toBe("USB cable");
    expect(prepareQuery("6x3mm x 3 magnet")).toBe("6x3 x 3 mm magnet");
    expect(prepareQuery("8x300 mm x 8 rod")).toBe("8x300 x 8 mm rod");
    expect(prepareQuery("M3 stand-off")).toBe("M3 stand-off");
    expect(prepareQuery("M3 washer 4 off")).toBe("M3 washer");
    // The tool tells Claude about units, in the words the code carries.
    expect(read("src/server/mcp/tools/read.ts")).toContain(
      "A number and its unit are one size ('12 V', '100 uF', '2 m')",
    );
  });

  it("states the rules R14 to R23 and the new units, with examples the code reads that way", async () => {
    const { namedSizes, prepareQuery } = await import(
      "@/server/services/availability"
    );
    const api = read("docs/api.md");
    const mcp = read("docs/mcp.md");
    for (const [name, text] of [
      ["docs/api.md", api],
      ["docs/mcp.md", mcp],
    ] as const) {
      for (const rule of [
        "R14",
        "R15",
        "R16",
        "R17",
        "R18",
        "R19",
        "R20",
        "R21",
        "R22",
        "R23",
      ]) {
        expect(text, `${name} ${rule}`).toMatch(new RegExp(`\\b${rule}\\b`));
      }
      // Two examples of each rule, and of the new units.
      for (const example of [
        "`12 point socket`",
        "`4 jaw chuck`",
        "`50mm duct tape`",
        "`duct tape 50mm x 25m`",
        "`hose clamp 12-22 mm`",
        "`DC motor 6-12 V`",
        "`2 XT60 connectors`",
        "`2 X1C nozzles`",
        "`5x20 in-line fuse holder`",
        "`inline fuse holder 5x20mm`",
        "`1/4 fender washer`",
        "`1/2 BSP adaptor`",
        "`3/8-16 x 2 bolt`",
        '`3/8-16 x 2" x 2 bolt`',
        "`8mm o-ring`",
        "`o-ring 2mm`",
        "`60 grit sanding disc`",
        "`5 min epoxy`",
        "`16 GB SD card`",
        "`2.4GHz receiver`",
        "`24 bit ADC`",
        "`1/4-20 tap`",
        "`3/8-16 x 2 x 2 bolt`",
        "`8mm LED`",
        "`2 XL gloves`",
        "`X1 nozzle`",
        "`3flute`",
        "`22 AWG wire`",
        "`2 X-axis belts`",
      ]) {
        expect(text, `${name} ${example}`).toContain(example);
      }
      // The limits that hold.
      for (const limit of [
        "`300 lumen torch`",
        "`End mill HSS 4 flute coated`",
        "`Dowel pin 3`",
        "`hose clamp 12-22`",
        "`400 wet and dry paper`",
        "`10-32 NF`",
      ]) {
        expect(text, `${name} ${limit}`).toContain(limit);
      }
    }
    expect(api).toContain("`duct tape 25m x 50mm`");
    expect(api).toContain("`AB12CD`");
    // The documented examples are what the code does.
    // Units: a number and its unit are one size, whatever the spelling.
    expect(namedSizes("60 grit sanding disc")).toEqual(["60grit"]);
    expect(namedSizes("80grit sanding disc")).toEqual(
      namedSizes("80-grit sanding disc"),
    );
    expect(namedSizes("80 grit sanding disc")).toEqual(["80grit"]);
    expect(namedSizes("30 minute epoxy")).toEqual(namedSizes("30 min epoxy"));
    expect(namedSizes("5 min epoxy")).toEqual(["5min"]);
    expect(namedSizes("5 L masonry paint")).toEqual(
      namedSizes("masonry paint 5l"),
    );
    expect(namedSizes("10 litre masonry paint")).toEqual(["10l"]);
    expect(namedSizes("16 GB SD card")).toEqual(["16gb"]);
    expect(namedSizes("24 tpi hacksaw blade")).toEqual(["24tpi"]);
    expect(namedSizes("2.4GHz receiver")).toEqual(
      namedSizes("2.4 GHz receiver"),
    );
    expect(namedSizes("grit paper")).toEqual([]);
    // R14: the count opens the line and is no size.
    expect(namedSizes("12 point socket")).toEqual([]);
    expect(namedSizes("4 jaw chuck")).toEqual([]);
    // R15: each dimension keeps its unit.
    expect(prepareQuery("19 mm×20 m tape")).toBe("19mm x 20m tape");
    expect(namedSizes("duct tape 50mm x 25m")).toEqual(["50mm", "25m"]);
    expect(namedSizes("50mm duct tape")).toEqual(["50mm"]);
    // R16: a range is one size, and 608 - 8 mm is none.
    expect(namedSizes("hose clamp 12-22 mm")).toEqual(["12-22mm"]);
    expect(namedSizes("12-22mm hose clamp")).toEqual(["12-22mm"]);
    expect(namedSizes("DC motor 6-12 V")).toEqual(["6-12v"]);
    expect(namedSizes("6-12V DC motor")).toEqual(["6-12v"]);
    expect(namedSizes("Bearing 608 - 8 mm bore")).toEqual(["608", "8mm"]);
    expect(namedSizes("#10-24 machine screw")).toEqual(["10-24"]);
    // R17: an X in front of letters and digits is a letter.
    expect(namedSizes("2 XT60 connectors")).toEqual(["xt60"]);
    expect(namedSizes("2 X1C nozzles")).toEqual(["x1c"]);
    expect(prepareQuery("2 x XT60 connector")).toBe("XT60 connector");
    expect(prepareQuery("2x XT60 connector")).toBe("XT60 connector");
    expect(prepareQuery("4x M3 washer")).toBe("M3 washer");
    // R18: in-line is one word.
    expect(prepareQuery("in-line fuse holder")).toBe("inline fuse holder");
    expect(prepareQuery("in line fuse holder")).toBe("inline fuse holder");
    expect(prepareQuery("5x20 in-line fuse holder")).toBe(
      "5x20 inline fuse holder",
    );
    // R21: one more dimension after a length with a unit.
    expect(namedSizes('3/8-16 x 2" x 2 bolt')).toEqual(["3/8-16x2x2"]);
    expect(namedSizes('3/8-16 x 2" bolt')).toEqual(["3/8-16x2"]);
    expect(namedSizes("3/8-16 x 2 x 2 bolt")).toEqual(["3/8-16x2x2"]);
    // An X glued to letters is a letter, a glued X1 before a word is a name.
    expect(prepareQuery("2 XL gloves")).toBe("2 XL gloves");
    expect(prepareQuery("2 X-axis belts")).toBe("2 X-axis belts");
    expect(prepareQuery("X1 nozzle")).toBe("X1 nozzle");
    expect(prepareQuery("P1S nozzle x1")).toBe("P1S nozzle");
    // A number glued to a word is the number and the word, a unit is left whole.
    expect(prepareQuery("3flute end mill")).toBe("3-flute end mill");
    expect(prepareQuery("5inch pipe")).toBe("5inch pipe");
    // The tool tells Claude the count may be a size.
    expect(read("src/server/mcp/tools/read.ts")).toContain(
      "A number that opens a line in front of a word may be a size of the part",
    );
  });

  it("lists the known limits as cautious ones and ones that resolve, and states the last rules as the code has them", async () => {
    const { namedSizes, prepareQuery } = await import(
      "@/server/services/availability"
    );
    const resolves =
      "the line resolves, to an item the writer may not have meant";
    for (const [name, text, after] of [
      ["docs/api.md", read("docs/api.md"), "| `status` | Meaning |"],
      ["docs/mcp.md", read("docs/mcp.md"), "Every line has `requestedItemId`"],
    ] as const) {
      const start = text.indexOf("**Known limits**");
      const middle = text.indexOf(resolves, start);
      const end = text.indexOf(after, middle);
      expect(start, name).toBeGreaterThan(0);
      expect(middle, name).toBeGreaterThan(start);
      expect(end, name).toBeGreaterThan(middle);
      const cautious = text.slice(start, middle);
      const resolving = text.slice(middle, end);
      // A line that resolves is never listed under "comes back cautious".
      for (const limit of [
        "`4x 6x3 magnet`",
        "`200 heat inserts M3`",
        "`Nema17`",
        "`mm²`",
        "°C`",
        "`M2,5 pan head screw`",
        "`Dowel pin 3`",
        "`hose clamp 12-22`",
        "`400 wet and dry paper`",
        "`10-32 NF`",
      ]) {
        expect(cautious, `${name} cautious ${limit}`).toContain(limit);
      }
      for (const limit of [
        "`60 sanding disc`",
        "`300 lumen torch`",
        "`End mill HSS 4 flute coated`",
        "`8mm LED`",
        "`5x20 glass fuse`",
      ]) {
        expect(resolving, `${name} resolves ${limit}`).toContain(limit);
        expect(cautious, `${name} cautious ${limit}`).not.toContain(limit);
      }
      // Two numbers before two words, an a that ends the line, a comma.
      expect(text, name).toContain("`2 gang 1 way light switch`");
      expect(text, name).toContain("`USB cable type A`");
      expect(text, name).not.toContain("also when they end it");
      // The documents state the rules, not how they changed.
      expect(text, name).not.toMatch(/\bamends\b/);
    }
    // What the code reads: a comma between digits gives two sizes, and a
    // count after a comma is gone before the sizes are read.
    expect(namedSizes("M2,5 pan head screw")).toEqual(["m2", "5"]);
    expect(prepareQuery("hex nut M3,4 pcs")).not.toMatch(/\d,\d/);
    expect(read("src/server/mcp/tools/read.ts")).toContain(
      "Write a decimal with a point ('M2.5')",
    );
  });

  it("keeps the design and README facts of the lookup, refusal and table changes", () => {
    const spec = read("design/design-spec.md");
    const screens = read("design/screens.md");
    const readme = read("README.md");
    expect(spec).toContain("22. **Supplier link, refused photo,");
    for (const text of [spec, screens]) {
      expect(text).toContain("Open store page");
      expect(text).toContain("Open that item");
      expect(text).toContain("These store products fit. Choose yours.");
      expect(text).toContain(
        "M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012",
      );
      expect(text).not.toContain("at most 40% of the table");
    }
    expect(read("src/components/intake/store-find.ts")).toContain(
      "These store products fit. Choose yours.",
    );
    expect(read("src/components/intake/refusal.ts")).toContain(
      '"Open that item"',
    );
    expect(readme).toContain(
      'Type or paste the bag\'s printed line ("M4x10 BHCS Machine Screw") into Find',
    );
    expect(readme).toContain(
      "fills an empty Name and Spec from the matched variant's wording",
    );
    expect(readme).toContain('A code on its own ("AA175") needs a name');
    expect(readme).toContain("117 look-ups of 31 products matched 77");
  });

  it("records the item total, the full paths and the archive sentence as the services give them", () => {
    const locations = read("src/server/services/locations.ts");
    const api = read("docs/api.md");
    expect(locations).toContain(". Move the stock out first.`");
    expect(api).toContain(
      'Cannot archive "<name>": <reasons>. Move the stock out first.',
    );
    expect(locations).toContain("totalQty: number;");
    expect(api).toContain("`totalQty`");
    expect(api).not.toContain('"pathText": "Box 01 / A1"');
  });

  it("names the onScrim token where the design files and the CSS agree", () => {
    const tokens = JSON.parse(read("design/tokens.json")) as {
      color: Record<"light" | "dark", Record<string, string>>;
    };
    for (const theme of ["light", "dark"] as const) {
      expect(tokens.color[theme]?.onScrim, theme).toBe("#F1F1EE");
    }
    expect(read("src/app/globals.css")).toContain("--on-scrim: #f1f1ee;");
    const spec = read("design/design-spec.md");
    expect(spec).toContain("| `onScrim` |");
    expect(spec).toContain("**Find field, item total, row wrap");
  });

  it("says in the README that Add item differs on a phone and a desktop", () => {
    const readme = read("README.md");
    expect(readme).toContain("On a desktop");
    expect(readme).toContain("is a separate button on the Inventory page");
    expect(read("src/components/top-bar.tsx")).toContain(
      'addHref = "/inventory/new"',
    );
    expect(read("src/components/inventory/add-menu.tsx")).toContain(
      "From a packaging photo",
    );
  });

  it("describes adding from a place and the name the packaging gives, as the screens and the code have them", () => {
    const readme = read("README.md");
    const screens = read("design/screens.md");
    const spec = read("design/design-spec.md");
    // The sheet and the add screens have the words the documents use.
    const sheet = read("src/components/places/put-here.tsx");
    for (const words of ["Take photo", "Add by hand", "Add a new item here"]) {
      expect(sheet, words).toContain(words);
      expect(screens, words).toContain(words);
      expect(spec, words).toContain(words);
    }
    expect(read("src/app/(app)/inventory/new/page.tsx")).toContain(
      "Add from a packaging photo instead",
    );
    expect(read("src/app/(app)/add/page.tsx")).toContain(
      "The new item will live in ",
    );
    for (const text of [screens, spec]) {
      expect(text).toContain("Add from a packaging photo instead");
      expect(text).toContain("The new item will live in");
    }
    // The README says what the owner does, and what the name is.
    expect(readme).toContain(
      "Select an empty compartment of an organiser box, press Put something here and then Take photo",
    );
    expect(readme).toContain(
      "the camera opens at once (on a desktop, the file chooser), and the draft starts with that compartment as its place",
    );
    expect(readme).toContain(
      "/add?place=<code> says where the new item will live",
    );
    expect(readme).toContain("The name is the bag's own words");
    expect(readme).toContain(
      '"M4x10 BHCS Machine Screw (10PCS) - AA175" gives the name "BHCS Machine Screw" and the size M4x10',
    );
    expect(readme).toContain("the label reads M4x10, then BHCS MACHINE SCREW");
    expect(readme).toContain("What you typed is never replaced.");
    expect(readme).toContain("Without an Anthropic key photos are not read");
    // The words are the code's: the vision prompt says the same, and the label flows a long name.
    expect(read("src/server/services/vision.ts")).toContain(
      '"M4x10 BHCS Machine Screw (10PCS) - AA175" gives "BHCS Machine Screw"',
    );
    expect(read("src/lib/product-code.ts")).toContain(
      "export function nameFromProductLine",
    );
    expect(spec).toContain("25. **Put something here: Take photo,");
    for (const page of ["docs/architecture.md", "docs/api.md"]) {
      expect(read(page), page).toContain("bag's own words");
    }
    expect(read("docs/architecture.md")).toContain("`nameFromProductLine`");
    expect(read("docs/printing.md")).toContain(
      "the name continues on the third line at a word boundary",
    );
    // The example of a name that continues really continues (src/lib/product-names.test.ts), and the BHCS name does not.
    expect(read("docs/printing.md")).toContain(
      "`M3x8`, `SOCKET HEAD CAP`, `SCREW`",
    );
    expect(read("docs/printing.md")).toContain(
      "`BHCS MACHINE SCREW` is 18 characters",
    );
    for (const page of ["design/design-spec.md", "design/screens.md"]) {
      expect(read(page), page).toContain("SOCKET HEAD CAP");
      expect(read(page), page).not.toContain(
        "prints M4x10 / BHCS MACHINE SCREW / (nothing)",
      );
    }
  });

  it("describes the stock-check sentences (lines, not items) and the several-places rows as the screens give them", () => {
    const screens = read("design/screens.md");
    const spec = read("design/design-spec.md");
    // A check counts lines: the sentences the screens show say so.
    expect(screens).toContain("N lines will change.");
    expect(screens).not.toContain("N items will change");
    expect(screens).toContain("2 lines left to count.");
    expect(read("src/components/stock-check/format.ts")).toContain(
      "will change. Each change is written to the item's history.",
    );
    expect(read("src/components/stock-check/check-session.tsx")).toContain(
      "left to count.",
    );
    // A part kept in several places lays each row out by the single-place rule.
    expect(spec).toContain("A part kept in several places has one such row");
    expect(screens).toContain("A part kept in several places repeats the row");
    const stock = read("src/components/inventory/item-stock.tsx");
    expect(stock).toContain(
      'className="flex flex-wrap items-center gap-x-3 gap-y-1"',
    );
    expect(stock).toContain('className="min-w-0 max-w-full"');
  });
});

describe("installing, backing up and restoring: what Compose and the documents say", () => {
  const compose = read("docker-compose.yml");
  const service = (name: string) => {
    const start = compose.indexOf(`\n  ${name}:`);
    const next = compose.indexOf("\n\n  ", start + 1);
    return compose.slice(start, next === -1 ? undefined : next);
  };
  const deployment = read("docs/deployment.md");
  const readme = read("README.md");
  const envExample = read(".env.example");
  const section = (text: string, heading: string) => {
    const start = text.indexOf(`\n${heading}\n`);
    expect(start, heading).toBeGreaterThan(-1);
    const next = text.indexOf("\n## ", start + 1);
    return text.slice(start, next === -1 ? undefined : next);
  };

  it("keeps the password out of the database URL, for migrate and app", () => {
    // A password with @ : / # ? would be read as part of the URL.
    expect(compose).not.toMatch(/postgres:\/\/bindex:/);
    for (const name of ["migrate", "app"]) {
      const text = service(name);
      expect(text, name).toContain(
        "DATABASE_URL: postgres://bindex@db:5432/bindex",
      );
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a Compose variable
      expect(text, name).toContain("PGPASSWORD: ${POSTGRES_PASSWORD}");
    }
  });

  it("builds the app image on every up, so a redeploy or an up after git pull runs the new code", () => {
    // Portainer does not rebuild an image that already exists unless the file
    // says pull_policy: build; the same setting stops Compose looking for
    // bindex:latest in a registry when the image is missing.
    expect(service("app")).toMatch(/\n {4}pull_policy: build\n/);
    // The other service that uses the image never builds or pulls it.
    expect(service("migrate")).toContain("pull_policy: never");
    expect(service("migrate")).not.toMatch(/pull_policy:\s*build/);
    const updating = section(deployment, "## Updating");
    expect(updating).toContain("`pull_policy: build`");
    expect(updating).toContain("no `--build` needed");
    expect(updating).not.toContain("never rebuilds");
    expect(updating).not.toMatch(/Only `--build` rebuilds/);
    const quick = section(readme, "## Backups and updating");
    expect(quick).toContain("`pull_policy: build`");
    expect(quick).not.toMatch(/Only `--build` rebuilds/);
    expect(quick).not.toContain("reuses the one you have");
    expect(section(deployment, "## Restoring")).toContain(
      "`up` builds the image from the code in this folder",
    );
    // The comment in the file says why.
    expect(service("app")).toContain("Portainer");
    expect(service("app")).toContain("git pull");
  });

  it("is called docker-compose.yml, the name Portainer looks for, and nothing names the old file", () => {
    expect(existsSync(join(root, "docker-compose.yml"))).toBe(true);
    expect(existsSync(join(root, "compose.yaml"))).toBe(false);
    expect(existsSync(join(root, "compose.yml"))).toBe(false);
    const files = [
      "README.md",
      "CONTRIBUTING.md",
      "SECURITY.md",
      ".env.example",
      ".dockerignore",
      "scripts/backup.sh",
      "docker-compose.yml",
      ".github/workflows/ci.yml",
      ...markdownPages,
    ];
    for (const file of files) {
      expect(read(file), file).not.toMatch(/(?<![-\w])compose\.ya?ml\b/);
    }
    expect(read(".dockerignore").split("\n")).toContain("docker-compose.yml");
  });

  it("hides from the image's build no folder that the code or the tests import from", () => {
    // The image's build type-checks every TypeScript file it is given, the
    // tests included, so a folder that one of them imports from has to be in
    // the build context. With site/ ignored the image did not build.
    const ignored = new Set(
      read(".dockerignore")
        .split("\n")
        .map((line) => line.trim().replace(/\/$/, ""))
        .filter(
          (line) => line && !line.startsWith("#") && !line.startsWith("!"),
        ),
    );
    const sources: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(join(root, dir), {
        withFileTypes: true,
      })) {
        const path = `${dir}/${entry.name}`;
        if (entry.isDirectory()) walk(path);
        else if (/\.(ts|tsx|mts)$/.test(entry.name)) sources.push(path);
      }
    };
    for (const dir of ["src", "test", "scripts"]) walk(dir);
    expect(sources.length).toBeGreaterThan(100);
    const hidden: string[] = [];
    for (const file of sources) {
      for (const match of read(file).matchAll(
        /(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g,
      )) {
        const target = join(dirname(file), match[1] as string);
        const top = target.split("/")[0] as string;
        if (ignored.has(top)) hidden.push(`${file} imports ${match[1]}`);
      }
    }
    expect(hidden).toEqual([]);
  });

  it("gives the image's build no TypeScript file of the root that imports a file the build is not given", () => {
    // The image's build type-checks every TypeScript file it is given. A file
    // of the root that imports another has to be hidden with it or shown with
    // it: the WebKit configuration imports the main one, which the image is
    // not given, and with only that one hidden the image did not build.
    const ignored = new Set(
      read(".dockerignore")
        .split("\n")
        .map((line) => line.trim())
        .filter(
          (line) => line && !line.startsWith("#") && !line.startsWith("!"),
        ),
    );
    const shown = readdirSync(root).filter(
      (name) => /\.(ts|tsx|mts)$/.test(name) && !ignored.has(name),
    );
    expect(shown).toContain("next.config.ts");
    const broken: string[] = [];
    for (const file of shown) {
      for (const match of read(file).matchAll(
        /(?:from|import)\s*\(?\s*["']\.\/([^"'/]+)["']/g,
      )) {
        const name = match[1] as string;
        const hidden = [name, `${name}.ts`, `${name}.tsx`, `${name}.mts`];
        if (hidden.some((candidate) => ignored.has(candidate))) {
          broken.push(`${file} imports ./${name}`);
        }
      }
    }
    expect(broken).toEqual([]);
  });

  it("has a Deploying with Portainer section that says what has not been tried", () => {
    const text = section(deployment, "## Deploying with Portainer");
    for (const part of [
      "https://github.com/s31teg/Bindex.git",
      "refs/heads/main",
      "docker-compose.yml",
      "POSTGRES_PASSWORD",
      "PUBLIC_BASE_URL",
      "TRUSTED_PROXY_HOPS",
      "`TZ`",
      "BINDEX_PORT",
      "port is already allocated",
      "ANTHROPIC_API_KEY",
      "Leave the others out",
      "DATABASE_URL",
      "a few minutes",
      "BINDEX FIRST-RUN SETUP",
      "log of the `app` container",
      "Pull and redeploy",
      "pull_policy: build",
      "TCP port 9100",
      "Nobody has run this project's `backup` profile in Portainer",
      "relative to the repository folder",
      "expect it to need absolute paths",
      "`tunnel` profile has not been tried in Portainer either",
    ]) {
      expect(text, part).toContain(part);
    }
    expect(section(readme, "## Quick start")).toContain(
      "docs/deployment.md#deploying-with-portainer",
    );
    expect(deployment).toContain(
      "- [Deploying with Portainer](#deploying-with-portainer)",
    );
  });

  it("lets the backup service stop at once", () => {
    const backup = service("backup");
    expect(backup).toContain("init: true");
    // The postgres image's stop signal is SIGINT, which its shell ignores.
    expect(backup).toContain("stop_signal: SIGTERM");
  });

  it("keeps type-check build info out of the image build context", () => {
    expect(read(".dockerignore").split("\n")).toContain("*.tsbuildinfo");
  });

  it("gives one rule for the database password in all four places", () => {
    const places = {
      ".env.example": envExample,
      "README Quick start": section(readme, "## Quick start"),
      "README Configuration": section(readme, "## Configuration"),
      "deployment First start": section(deployment, "## First start"),
    };
    // One rule, in the same words, wherever it is given. A comment wraps, so
    // line breaks and the "# " that starts a comment line count as spaces.
    const rule =
      "may use any characters except a single quote and a line break";
    for (const [name, text] of Object.entries(places)) {
      expect(text.replace(/\s*\n(?:#\s*)?/g, " "), name).toContain(rule);
      expect(text, name).toContain("openssl rand -hex 24");
      expect(text, name).toContain("p@ss/w:rd#1");
      // The old rule, which was a workaround for the URL.
      expect(text, name).not.toMatch(/URL-safe|letters and digits only/i);
      expect(text, name).not.toMatch(/embedded in a connection URL/i);
    }
    expect(section(readme, "## Configuration")).toContain("`PGPASSWORD`");
  });

  it("lists the same characters to percent-encode in a hand-written DATABASE_URL, % and the space included", () => {
    const encoded =
      "must have `@ : / # ? %` and spaces percent-encoded (as `%40 %3A %2F %23 %3F %25` and `%20`)";
    expect(section(readme, "## Configuration")).toContain(encoded);
    expect(envExample.replace(/\s*\n#\s*/g, " ")).toContain(
      encoded.replaceAll("`", ""),
    );
    // The migrate message for a host name that is really a piece of a password.
    expect(read("scripts/migrate-core.ts")).toContain(
      "(@ : / # ? % or a space)",
    );
  });

  it("tells the owner that PostgreSQL keeps its first password, with the three ways out", () => {
    const first = section(deployment, "## First start");
    expect(first).toContain("only when it first creates");
    expect(first).toContain("put the original password back");
    // psql asks for the new password itself: nothing to quote, so a $, a
    // backtick or a backslash reaches the database as typed.
    expect(first).toContain(
      "docker compose exec db psql -U bindex -c '\\password bindex'",
    );
    expect(first).not.toContain("ALTER USER");
    expect(first).toContain("docker compose down -v");
    expect(section(readme, "## Quick start")).toContain(
      "PostgreSQL keeps the password it was first started with",
    );
    // The migrate message says the same, in the same words.
    const core = read("scripts/migrate-core.ts");
    expect(core).toContain("keeps the password it was first");
    expect(core).toContain("docker compose down -v");
    expect(core).toContain(
      "docker compose exec db psql -U bindex -c '\\\\password bindex'",
    );
    expect(core).not.toContain("ALTER USER");
  });

  it("quotes in Updating the lines migrate really logs", () => {
    const updating = section(deployment, "## Updating");
    const core = read("scripts/migrate-core.ts");
    expect(updating).toContain("applied 1 migration(s)");
    // biome-ignore lint/suspicious/noTemplateCurlyInString: source text
    expect(core).toContain("`applied ${applied} migration(s)`");
    expect(updating).toContain("nothing to apply: the database is up to date");
    expect(core).toContain('"nothing to apply: the database is up to date"');
  });

  it("restores the photos with an image the stack already uses", () => {
    const restoring = section(deployment, "## Restoring");
    expect(restoring).toContain("postgres:17-alpine \\\n     tar -xzf");
    expect(restoring).not.toMatch(/\salpine \\/);
  });

  it("moves to another machine with both volumes made by Compose", () => {
    const moving = section(deployment, "## Moving to another machine");
    expect(moving).toContain("docker compose up --no-start --build");
    expect(moving).toContain("docker compose up -d --wait db");
    expect(moving).not.toContain("docker compose up -d db");
  });

  it("says who owns the backups, and that they stay private", () => {
    const backups = section(deployment, "## Backups");
    expect(backups).toContain("mode 600");
    expect(backups).toContain("belong to root");
    expect(backups).toContain("mkdir -m 700 backups");
    expect(backups).toContain("sudo chown");
    expect(section(readme, "## Backups and updating")).toContain("mode 600");
    // Dumps written before the script set its umask are fixed at each run.
    expect(backups).toContain(
      "sets mode 600 on the dumps and archives already in the folder",
    );
    expect(section(readme, "## Backups and updating")).toContain(
      "each run also sets mode 600 on the files already in the folder",
    );
    expect(read("scripts/backup.sh")).toContain("protect_existing");
  });

  it("says that a new setup code replaces the one before it", () => {
    const cli = read("docs/cli.md");
    expect(cli).toContain("A new code replaces the one before it.");
    expect(cli).toContain("It replaces any earlier code.");
    expect(cli).toContain("the last one is current");
    expect(section(deployment, "## First start")).toContain(
      "A new code replaces the one before it",
    );
    expect(section(readme, "## Quick start")).toContain(
      "A new code replaces the one before it",
    );
  });
});

describe("what the first Docker run changed: printer addresses, health and who made a change", () => {
  const printing = read("docs/printing.md");
  const api = read("docs/api.md");
  const security = read("SECURITY.md");
  const mcp = read("docs/mcp.md");
  const deployment = read("docs/deployment.md");

  it("tells a Docker user which printer address to enter", () => {
    expect(printing).toContain("127.0.0.1");
    expect(printing).toContain("the Bindex container itself");
    expect(printing).toContain("the Bindex image has no ping");
    // The message for this machine's own address says the same thing.
    expect(read("src/server/printing/zebra-client.ts")).toContain(
      "is this machine itself",
    );
  });

  it("explains a refused connection as a wrong port or address, in the message and the guide", () => {
    const client = read("src/server/printing/zebra-client.ts");
    expect(client).toContain("check the port (a Zebra listens on 9100)");
    expect(client).not.toContain("check that it is switched on");
    expect(printing).toContain("nothing listens on that port");
  });

  it("names the three answers of the health check", () => {
    for (const word of ["`ok`", "`degraded`", "`misconfigured`"]) {
      expect(api).toContain(word);
    }
    expect(deployment).toContain('"status":"misconfigured"');
    expect(read("src/server/services/health.ts")).toContain('"misconfigured"');
  });

  it("points an error page at the app's log", () => {
    expect(read("src/components/status/error-screen.tsx")).toContain(
      "docker compose logs app",
    );
  });

  it("says where the maker of a stock change is shown, and where not", () => {
    expect(security).toContain("do not show who made a movement");
    expect(mcp).toContain("do not show who made a movement");
  });

  it("says what protects a page's server action", () => {
    expect(security).toContain("SameSite=Lax");
    expect(read("docs/architecture.md")).toContain(
      "the pages' server actions rely on the `SameSite=Lax` cookie",
    );
  });

  it("names the setup-code command in the start-up box", () => {
    expect(read("src/server/auth/setup.ts")).toContain(
      "or run the setup-code command",
    );
  });
});

describe("the scanner: what the documents say is what the code does", () => {
  const spec = read("design/design-spec.md");
  const screens = read("design/screens.md");
  const readme = read("README.md");
  const deployment = read("docs/deployment.md");

  it("records the square, the markers and the photo chooser in the design documents", () => {
    expect(spec).toMatch(/^24\. \*\*The scanner outlines every code/m);
    for (const page of [spec, screens]) {
      expect(page).toContain("Which label?");
      expect(page).toContain("square");
      expect(page).toContain("marker");
    }
  });

  it("quotes the captions the scanner really shows", () => {
    const markers = read("src/components/scan/markers.ts");
    // The sentences are built in captionFor; the documents give them with example values.
    expect(markers).toContain(
      "in the square. Move closer so that one is in the square, or tap the one you want.",
    );
    expect(markers).toContain(
      "is outside the square. Move it into the square, or tap it.",
    );
    for (const page of [spec, screens]) {
      expect(page).toContain(
        "in the square. Move closer so that one is in the square, or tap the one you want.",
      );
      expect(page).toContain(
        "is outside the square. Move it into the square, or tap it.",
      );
    }
  });

  it("says a phone needs https for the live camera, and what works without it", () => {
    expect(readme).toContain("Live camera scanning needs HTTPS");
    expect(readme).toContain("type the six-character code");
    expect(readme).toContain("it never guesses which one you meant");
    expect(deployment).toMatch(/live camera needs an? https/i);
  });

  it("keeps the scanner's pure parts pure and its decoder on this page", () => {
    for (const file of [
      "geometry.ts",
      "sighting.ts",
      "markers.ts",
      "pace.ts",
      "photo-choice.ts",
    ]) {
      const source = read(`src/components/scan/${file}`);
      expect(source, file).not.toMatch(/\b(document|window|navigator)\./);
      expect(source, file).not.toContain("@/server");
    }
    const decode = read("src/components/scan/decode.ts");
    expect(decode).not.toContain("new Worker");
    expect(decode).not.toMatch(/https?:\/\//);
  });

  it("uses Index Blue for one marker only: the one that will be taken", () => {
    const overlay = read("src/components/scan/scan-overlay.tsx");
    expect(overlay.match(/stroke-accent/g) ?? []).toHaveLength(1);
  });

  it("tells the README reader what the scanner takes by itself and what it never does", () => {
    // The Scan bullet in the features list.
    expect(readme).toContain("The scanner outlines every code on the screen");
    expect(readme).toContain("held still in it for about half a second");
    expect(readme).toContain(
      "A label that stays in view is not taken again, through up to 2 seconds of glare too",
    );
    expect(readme).toContain(
      "tap it after a moment, or take it out of the picture for 4 seconds and bring it back",
    );
    expect(readme).toContain(
      "In Take out, a Bindex label, or a product code or remembered barcode that exactly one part carries, opens a sheet that asks how many (it starts at 1); nothing is taken until you press Take out.",
    );
    expect(readme).not.toContain("is taken without a press");
    expect(readme).not.toContain("a second and a half");
    expect(readme).not.toContain("a shop's address");
    // Live scanning, coming back to the tab, and the photo of several labels.
    expect(readme).toContain("an outline on every code on the screen");
    expect(readme).toContain(
      "a label cut off by the screen's edge is not read",
    );
    expect(readme).toContain(
      "When you come back to the tab, a label the camera reads in the square in its first 1.5 seconds back counts as already seen, so tap it to take it",
    );
    expect(readme).not.toContain(
      "the camera's first picture when you come back",
    );
    expect(readme).not.toContain("This rests on the first picture");
    expect(readme).toContain(
      "or how many parts match a barcode that several parts carry",
    );
    expect(readme).toContain(
      "If the code reader cannot be loaded, the screen says so and asks you to type the code printed on the label, or to try again",
    );
    expect(readme).not.toContain("the screen leads with the typed code");
  });

  it("says in the known limits what was checked with video files and what was not", () => {
    const limits = readme.slice(
      readme.indexOf("iPhone Safari has not been tested"),
    );
    expect(limits).toContain("with video files played as the camera");
    expect(limits).toContain("a reading about every 0.9 seconds");
    expect(limits).toContain(
      "What is held after coming back to a hidden tab was also run in Chrome with the first pictures after the return blacked out, and in simulations; no end-to-end test covers it",
    );
    expect(limits).toContain("It is untested on a real camera");
    expect(limits).toContain("921,600 pixels");
    expect(limits).toContain(
      "about 8 ms on an Apple M4 Pro, which is not a phone",
    );
    expect(limits).toContain(
      "The mapping for the portrait picture a real phone gives is covered by unit tests only",
    );
    expect(limits).not.toContain("as it stood before its last change");
    expect(limits).not.toContain("by the end-to-end suite");
    expect(limits).not.toContain("not by a run in Chrome");
  });
});

describe("the CI workflow file is one GitHub can read", () => {
  const lines = read(".github/workflows/ci.yml").split("\n");

  // The repository has no YAML parser to load the file with, so this guards
  // the mistake that has happened: a one-line value that holds a colon
  // followed by a space ("grep -q 'pull_policy: build'") is not valid YAML,
  // and GitHub then runs no job at all. Such a command goes in a block scalar.
  it("writes no one-line value that holds a colon and a space", () => {
    const offending = lines
      .map((line, index) => ({ line, number: index + 1 }))
      .filter(({ line }) => {
        const value = /^\s*(?:-\s+)?[A-Za-z_-]+:\s+(.*)$/.exec(line)?.[1];
        if (value === undefined) return false;
        const plain = value.trim();
        // Block scalars, quoted strings, flow collections and comments are fine.
        if (/^[|>'"[{#]/.test(plain) || plain === "") return false;
        return /:\s/.test(plain.replace(/\s+#.*$/, ""));
      })
      .map(({ line, number }) => `${number}: ${line.trim()}`);
    expect(offending).toEqual([]);
  });

  it("keeps its four jobs, each with steps", () => {
    const text = lines.join("\n");
    for (const job of ["check", "e2e", "docker", "gitleaks"]) {
      expect(text, job).toMatch(new RegExp(`^  ${job}:$`, "m"));
    }
    expect(text.match(/^ {4}steps:$/gm) ?? []).toHaveLength(4);
  });

  it("gives every step a command or an action", () => {
    // A step begins with "      - "; what follows up to the next step must hold run: or uses:.
    const steps = lines
      .join("\n")
      .split(/^ {6}- /m)
      .slice(1);
    expect(steps.length).toBeGreaterThan(10);
    for (const step of steps) {
      expect(/(^|\n)\s*(run|uses):/.test(`\n${step}`), step.slice(0, 80)).toBe(
        true,
      );
    }
  });
});

describe("running behind a sign-in proxy: what the documents say", () => {
  const mcp = read("docs/mcp.md");
  const readme = read("README.md");
  const deployment = read("docs/deployment.md");
  const claim = "as it stood in November 2026";

  it("names both Cloudflare Access headers in the MCP document, with placeholders only", () => {
    expect(mcp).toContain("CF-Access-Client-Id");
    expect(mcp).toContain("CF-Access-Client-Secret");
    for (const placeholder of ["<client id>", "<client secret>", "<token>"]) {
      expect(mcp, placeholder).toContain(placeholder);
    }
    const hosts = [...mcp.matchAll(/https?:\/\/([^/\s"'`)>]+)/g)].map(
      (m) => m[1] as string,
    );
    expect(hosts.length).toBeGreaterThan(3);
    for (const host of hosts) {
      expect(host, host).toMatch(
        /^(bindex\.example\.com|192\.0\.2\.\d{1,3}|127\.0\.0\.1|localhost)(:\d+)?$/,
      );
    }
    // Nothing that looks like a real Access team domain or a header value.
    expect(mcp).not.toMatch(
      /cloudflareaccess\.com|\.access\.|[0-9a-f]{32}\.access/,
    );
  });

  it("gives both ways through, and says not to turn on Managed OAuth", () => {
    expect(mcp).toContain("### Behind a sign-in proxy");
    expect(mcp).toContain("Bypass policy that includes Everyone");
    expect(mcp).toContain("Service Auth");
    expect(mcp).toContain("Service Tokens");
    expect(mcp).toMatch(/do not turn on Cloudflare's "Managed OAuth"/i);
    expect(mcp).toContain("Unexpected content type: text/html");
    expect(mcp).toContain("--header");
    expect(mcp.match(/--header "/g)?.length ?? 0).toBeGreaterThanOrEqual(4);
  });

  it("says what has and has not been tried, in the same words in all three places", () => {
    for (const [name, text] of [
      ["docs/mcp.md", mcp],
      ["README.md", readme],
      ["docs/deployment.md", deployment],
    ] as const) {
      expect(text, name).toContain(
        `Cloudflare's documentation ${claim}. The project has not run them against a Cloudflare account.`,
      );
    }
  });

  it("keeps the README's statement that photo reading has not been run against the live service", () => {
    expect(readme).toContain("has not been run against the live service");
  });

  it("says in the browser section that an open page shows Sign in again", () => {
    expect(mcp).toContain('"Sign in again"');
    expect(deployment).toContain('"Sign in again"');
    expect(deployment).toContain('"Bindex was updated"');
  });
});

describe("the notice for a page that is out of date or signed out: what the documents say", () => {
  const architecture = read("docs/architecture.md");

  it("names the test that pins Next's header, and that test imports Next's constant", () => {
    const path = "src/components/freshness/observe-fetch.test.ts";
    expect(architecture).toContain(path);
    expect(existsSync(join(root, path))).toBe(true);
    expect(read(path)).toContain("NEXT_ACTION_NOT_FOUND_HEADER");
    expect(architecture).toContain("x-nextjs-action-not-found");
    expect(read("src/components/freshness/observe-fetch.ts")).toContain(
      '"x-nextjs-action-not-found"',
    );
  });

  it("describes the build id in the health reply and the notice in the design files", () => {
    expect(architecture).toContain("BINDEX_BUILD_ID");
    expect(read("docs/api.md")).toMatch(/"build": "/);
    expect(read("docs/api.md")).toContain("`build` is the id of the build");
    expect(read("src/app/api/health/route.ts")).toContain("build: buildId()");
    expect(read("design/design-spec.md")).toMatch(
      /^28\. \*\*The notice for a page that is out of date or signed out\./m,
    );
    expect(read("design/screens.md")).toContain("### X1 Update notice");
  });

  it("quotes the notice's words as the code has them", async () => {
    const { NOTICE_COPY } = await import("@/components/freshness/copy");
    const spec = read("design/design-spec.md");
    const screens = read("design/screens.md");
    for (const copy of Object.values(NOTICE_COPY)) {
      expect(spec, copy.title).toContain(copy.text);
      expect(screens, copy.title).toContain(copy.text);
    }
  });
});

describe("pictures of parts: what the documents say is what the code does", () => {
  const readme = read("README.md");
  const section = readme.slice(
    readme.indexOf("## Pictures of parts"),
    readme.indexOf("## Labels and the printer"),
  );

  it("names every part type the engine supports, by the code it has there", async () => {
    const { PICTURE_TYPES } = await import("@/lib/part-picture");
    expect(PICTURE_TYPES.length).toBeGreaterThan(0);
    for (const type of PICTURE_TYPES) {
      expect(section, `the type ${type}`).toContain(`\`${type}\``);
    }
    // ... and no code that the engine does not have.
    const named = [...section.matchAll(/\| `([a-z]+)` \|/g)].map((m) => m[1]);
    expect(named.sort()).toEqual([...PICTURE_TYPES].sort());
  });

  it("names every thread size the engine draws, and no other", async () => {
    const { THREAD_SIZES } = await import("@/lib/part-picture");
    const line = /Thread sizes: (.*?)\. The length/.exec(section)?.[1] ?? "";
    const listed = line.split(/,\s*|\s+and\s+/).filter(Boolean);
    expect(listed).toEqual([...THREAD_SIZES]);
  });

  it("says what is drawn, from what, that no supplier file is used, and that an unknown part gets none", () => {
    expect(section).toContain("drawn by Bindex itself");
    expect(section).toContain("dimensions the standards publish");
    expect(section).toContain("No supplier's CAD file or picture is used");
    expect(section).toContain("A part Bindex cannot recognise gets no picture");
    // The two parts that the owner's answers now draw, and the lock nut that stays undrawn.
    expect(section).toContain(
      'A "Self Tapping Screw" whose name does not say the head is drawn with a button head',
    );
    expect(section).toContain(
      'A "Self Locking Nut" is drawn as a nylon-insert nut',
    );
    expect(section).toContain("an all-metal lock nut gets none");
    expect(readme).toContain("The labels do not change");
  });

  it("states the limits: for drawing and not engineering, and checked in Chrome only", () => {
    const status = readme.slice(readme.indexOf("## Status"));
    expect(status).toContain("not for engineering");
    expect(status).toContain("checked in Chrome only");
    expect(status).toContain("estimates");
  });

  it("is on the design side as amendments 30 and 33", () => {
    const spec = read("design/design-spec.md");
    expect(spec).toMatch(/^33\. \*\*Pictures and categories of dowel pins/m);
    expect(spec).toContain("`PICTURE_VERSION` stays 2");
    expect(read("docs/api.md")).toContain("`squarenut`");
    expect(read("docs/architecture.md")).toContain("**Dowel pin** (`dowel`");
    expect(spec).toMatch(
      /^39\. \*\*Self-tapping screws that name no head, and the nylon-insert lock nut\./m,
    );
    expect(read("docs/api.md")).toContain("`nylocnut`");
    expect(read("docs/architecture.md")).toContain(
      "**Nylon-insert lock nut** (`nylocnut`",
    );
  });

  it("is on the design side as amendment 30, in screens.md and in the architecture page", () => {
    expect(read("design/design-spec.md")).toMatch(
      /^30\. \*\*Pictures of parts\./m,
    );
    expect(read("design/screens.md")).toContain("## Pictures of parts");
    expect(read("docs/architecture.md")).toContain(
      "### Where the screens show them",
    );
    // The component the documents name exists.
    expect(existsSync(join(root, "src/components/part-picture.tsx"))).toBe(
      true,
    );
  });
});

describe("turning sign-in off: what the documents say is what the code does", () => {
  const security = read("SECURITY.md");
  const readme = read("README.md");
  const deployment = read("docs/deployment.md");
  const cli = read("docs/cli.md");
  const api = read("docs/api.md");
  const architecture = read("docs/architecture.md");
  const mcp = read("docs/mcp.md");
  const login = read("src/server/auth/login.ts");
  const access = read("src/server/auth/cloudflare-access.ts");
  const section = (text: string, heading: string) => {
    const start = text.indexOf(`\n${heading}\n`);
    expect(start, heading).toBeGreaterThan(-1);
    const next = text.slice(start + 1).search(/\n#{2,3} /);
    return next === -1
      ? text.slice(start)
      : text.slice(start, start + 1 + next);
  };
  const constant = (source: string, name: string) => {
    const match = new RegExp(`export const ${name} = (\\d+)`).exec(source);
    expect(match, `${name} not found`).not.toBeNull();
    return Number(match?.[1]);
  };

  it("has a SECURITY.md section with both ways, the three variables, the seven password-protected changes and the sentence that the addresses keep nobody out, and still every pinned limit", () => {
    const when = section(security, "### When sign-in is off");
    expect(when).toContain("**Behind Cloudflare Access.**");
    expect(when).toContain("**On a home network.**");
    expect(when).toContain("Cf-Access-Jwt-Assertion");
    expect(when).toContain("Cf-Ray");
    expect(when).toContain("`BINDEX_SIGN_IN=always`");
    expect(security).toContain("BINDEX_ACCESS_TEAM_DOMAIN");
    expect(security).toContain("BINDEX_ACCESS_AUD");
    expect(when).toContain("The chosen addresses do not keep anyone out");
    expect(when).toContain("no environment variable turns sign-in off");
    // The seven changes that still need the password, as the handlers have them.
    for (const change of [
      "turning sign-in back on",
      "changing the password",
      "making an API token",
      "adding an address",
      "changing a printer's address or port",
      "the label address",
      "sending raw ZPL to a printer",
    ]) {
      expect(when, change).toContain(change);
    }
    // What the code gives the browser that types the password, and what it refuses a cookie.
    expect(when).toContain("known-device cookie");
    expect(when).toContain("(403, and 503 when the setting cannot be read)");
    // The limits the document already pinned are still said.
    expect(security).toContain(
      `${constant(login, "LOGIN_USER_BURST_LIMIT")} failures a minute and ${constant(login, "LOGIN_USER_LIMIT")} an hour`,
    );
    expect(security).toContain(
      `${constant(login, "LOGIN_KNOWN_DEVICE_LIMIT")} failures in 15 minutes`,
    );
    expect(security).toContain("SameSite=Lax");
  });

  it("lists the Access keys in the outbound table, with the times the key store has", () => {
    const row = security
      .split("\n")
      .find((line) =>
        line.startsWith("| Sign-in is off behind Cloudflare Access"),
      );
    expect(row).toBeDefined();
    expect(row).toContain("/cdn-cgi/access/certs");
    expect(row).toContain("at most once an hour");
    expect(row).toContain("at most once a minute");
    expect(row).toContain("no cookies");
    expect(access).toContain("const KEY_LIFETIME_MS = 60 * 60 * 1000;");
    expect(access).toContain("const FETCH_INTERVAL_MS = 60 * 1000;");
    expect(access).toContain("/cdn-cgi/access/certs");
    expect(access).toContain("const LEEWAY_SECONDS = 60;");
    expect(security).toContain("(with a minute's leeway)");
    expect(security).toContain("Nothing is sent anywhere by default.");
  });

  it("no longer says that nothing is open at an IP address, or that a tick keeps anyone out", () => {
    for (const [name, text] of [
      ["SECURITY.md", security],
      ["docs/deployment.md", deployment],
      ["README.md", readme],
    ] as const) {
      expect(text, name).not.toMatch(/not its IP address/i);
      expect(text, name).not.toMatch(/if you tick that address/i);
      expect(text, name).not.toMatch(/nothing is open at an ip address/i);
    }
    expect(security).toContain("a request names its own address");
    expect(deployment).toContain(
      "The addresses you tick do not keep any of them out",
    );
  });

  it("says plainly what each kind of off does not protect against", () => {
    const when = section(security, "### When sign-in is off");
    expect(when).toContain(
      "What the Access kind does not protect against: anyone who passes your Access policy",
    );
    expect(when).toContain("not on every request afterwards");
    expect(when).toContain(
      "What the home-network kind does not protect against: every device and program that can reach Bindex's port",
    );
    expect(when).toContain("A proxy other than Cloudflare adds no `Cf-Ray`");
  });

  it("says that the Access check follows Cloudflare's documentation and was never run against Cloudflare", () => {
    for (const [name, text] of [
      ["SECURITY.md", security],
      ["README.md", readme],
      ["docs/deployment.md", deployment],
    ] as const) {
      expect(text, name).toContain(
        '"Validate JWTs" (updated 17 November 2026)',
      );
      expect(text, name).toMatch(/real (Access token|Cloudflare tunnel)/);
    }
    // The statement about the MCP steps stays as it was in all three places.
    expect(deployment).toContain(
      "Cloudflare's documentation as it stood in November 2026. The project has not run them against a Cloudflare account.",
    );
  });

  it("tells an owner behind Access, step by step, where the two values are and what to check", () => {
    const sign = section(deployment, "## Sign-in off");
    expect(sign).toContain("**Application Audience (AUD) tag**");
    expect(sign).toContain("64 hexadecimal characters");
    expect(sign).toContain("**team domain**");
    expect(sign).toContain(
      "BINDEX_ACCESS_TEAM_DOMAIN=example-team.cloudflareaccess.com",
    );
    expect(sign).toContain(
      "BINDEX_ACCESS_AUD=<the 64 characters of the AUD tag>",
    );
    expect(sign).toContain("/cdn-cgi/access/certs");
    expect(sign).toContain("**What to check afterwards.**");
    expect(sign).toContain("sign-in status");
    expect(sign).toContain("Cf-Access-Jwt-Assertion");
    expect(sign).toContain("Could not fetch Cloudflare Access's signing keys");
    expect(sign).toContain("**On a home network.**");
    expect(sign).toContain("**Never on the open internet.**");
    expect(sign).toContain("**Behind your own reverse proxy.**");
    expect(sign).toContain("`BINDEX_SIGN_IN=always`");
    // The log line the key store writes, as deployment.md quotes it.
    expect(access).toContain(
      "Could not fetch Cloudflare Access's signing keys",
    );
    // The proxy rule asks for the names a proxy writes on every request to stay unticked.
    expect(sign).toContain(
      "Never tick a name your proxy writes on every request",
    );
  });

  it("tells a restore, a move and a lost password about the switch", () => {
    const restore = section(deployment, "## Restoring");
    expect(restore).toContain(
      "docker compose exec app node dist/cli.cjs sign-in status",
    );
    expect(restore).toContain("`sign-in on` first");
    const moving = section(deployment, "## Moving to another machine");
    expect(moving).toContain(
      "docker compose exec app node dist/cli.cjs sign-in status",
    );
    const lost = section(deployment, "## Lost password");
    expect(lost).toContain("dist/cli.cjs sign-in on");
    expect(deployment).toContain("BINDEX_ACCESS_TEAM_DOMAIN");
    expect(deployment).toContain("BINDEX_ACCESS_AUD");
    expect(deployment).toContain(
      "(only while sign-in is on; set `BINDEX_SIGN_IN=always`",
    );
  });

  it("documents the three variables in the README with the values the code accepts", () => {
    const rowOf = (name: string) =>
      readme.split("\n").find((line) => line.startsWith(`| \`${name}\` |`));
    for (const name of [
      "BINDEX_SIGN_IN",
      "BINDEX_ACCESS_TEAM_DOMAIN",
      "BINDEX_ACCESS_AUD",
    ]) {
      const row = rowOf(name);
      expect(row, name).toBeDefined();
      expect(row?.trim().endsWith("| none |"), name).toBe(true);
    }
    expect(rowOf("BINDEX_SIGN_IN")).toContain("`always`");
    expect(rowOf("BINDEX_SIGN_IN")).toContain("no value turns sign-in off");
    expect(read("src/server/env.ts")).toContain('"always"');
    expect(rowOf("BINDEX_ACCESS_TEAM_DOMAIN")).toContain("Set both or neither");
    expect(readme).toContain("[Sign-in off](docs/deployment.md#sign-in-off)");
    expect(readme).toContain(
      "has not been run through a real Cloudflare tunnel",
    );
  });

  it("documents sign-in on and sign-in status in the words the command prints", () => {
    const source = read("scripts/cli/sign-in.ts");
    const run = read("scripts/cli/run.ts");
    expect(cli).toContain("### `sign-in on`");
    expect(cli).toContain("### `sign-in status`");
    for (const line of [
      "Sign-in was already on.",
      "Sign-in needed.",
      "Sign-in always needed (BINDEX_SIGN_IN is set).",
      "Sign-in is needed: the setting could not be read.",
      "Sign-in was turned off, but the Cloudflare Access settings have changed since, so it is needed.",
      "for a home network. Anything that can reach Bindex gets in without a password at:",
      "A valid Access token gets in without a password at:",
    ]) {
      expect(source, `code: ${line}`).toContain(line);
      expect(cli, `docs: ${line}`).toContain(line);
    }
    expect(source).toContain("Sign-in is on. Signed out ${plural(");
    expect(cli).toContain("Sign-in is on. Signed out 4 browsers.");
    const usage =
      'sign-in: use "sign-in on" or "sign-in status". Sign-in is turned off in Settings > Account, with the password.';
    expect(run).toContain(usage);
    expect(cli).toContain(usage);
  });

  it("describes the REST refusal, its 503 and the routes as the guard has them", () => {
    const guards = read("src/server/auth/guards.ts");
    for (const message of [
      "Sign-in is off, so a browser session cannot use this endpoint. Use an API token.",
      "Could not check the sign-in setting. Try again.",
    ]) {
      expect(guards, message).toContain(message);
      expect(api, message).toContain(message);
    }
    expect(api).toContain('"details": {"signInOff": true}');
    expect(api).toContain("(`unavailable`,");
    expect(api).toContain(
      "A browser session still holds `read`, `write` and `print`",
    );
  });

  it("puts /enter, the signInOff row and the redirect rule in the architecture page", () => {
    expect(architecture).toMatch(
      /^\| `\/enter` \| Starts a session without the password while sign-in is off/m,
    );
    expect(architecture).toContain("`/I/<code>`");
    expect(architecture).toContain(
      "given without the password while sign-in is off",
    );
    expect(architecture).toContain("`signInOff`");
    expect(architecture).toContain(
      "no page other than `/login` and `/enter` redirecting to a path taken from the request",
    );
    expect(architecture).toContain(
      "https://<team domain>/cdn-cgi/access/certs",
    );
    expect(read("src/app/enter/route.ts")).toContain("GET /enter");
    expect(read("src/proxy.ts")).not.toMatch(/@\/server/);
  });

  it("says in the architecture page that /enter checks the cookie came back and never sends a browser round in a circle", () => {
    expect(architecture).toContain(
      "It checks that the browser kept the cookie before sending it on",
    );
    expect(architecture).toContain(
      "A browser it sends to `/login` is shown the form and is not sent back",
    );
    expect(architecture).toContain(
      "except for a browser `/enter` has just sent to it",
    );
  });

  it("says in the design where the sign-in page does not go on to /enter", () => {
    expect(read("design/design-spec.md")).toContain(
      "the one exception is a browser that `/enter` has just sent back to `/login` (`entered=0`), which is shown the form with no new words and is not sent on again",
    );
    expect(read("design/screens.md")).toContain(
      "except for a browser that /enter has just sent back (it could not give it a session): that browser sees the form, with no new words, and is not sent on again",
    );
  });

  it("keeps /enter and the pages behind Access in the MCP document, which still names no team", () => {
    expect(mcp).toContain(
      "keep `/enter` and the pages behind Access; only `/mcp` and `/api/v1` may bypass it",
    );
    expect(mcp).not.toMatch(/cloudflareaccess\.com/);
  });

  it("uses only placeholder team names and audience tags", () => {
    for (const page of [
      "README.md",
      "SECURITY.md",
      "docs/deployment.md",
      "docs/cli.md",
      "docs/api.md",
      "docs/architecture.md",
      ".env.example",
    ]) {
      const text = read(page);
      for (const match of text.matchAll(/([\w<>-]+)\.cloudflareaccess\.com/g)) {
        expect(match[1], `${page}: ${match[0]}`).toMatch(
          /^(example-team|<team>)$/,
        );
      }
      // No audience tag: a run of 64 hexadecimal characters is not a placeholder.
      expect(text, page).not.toMatch(/\b[0-9a-f]{64}\b/);
    }
  });
});

describe("loose contents (design-spec amendment 42)", () => {
  it("says in the README that a place's photo is sent only when you press Read the photo", () => {
    const readme = read("README.md");
    expect(readme).toContain("only when you press Read the photo");
    expect(readme).toContain("### Loose contents");
    // The sentence that sets up the section's picture, and the picture, are drawn ones.
    expect(readme).toContain("docs/screenshots/loose-contents-phone.png");
    expect(readme).toContain("Loose contents are never counted");
  });

  it("lists Read the photo among what Bindex sends out, in SECURITY.md", () => {
    const security = read("SECURITY.md");
    expect(security).toContain("press Read the photo on a place");
    expect(security).toContain("The Anthropic API");
  });

  it("has amendment 42 in the design manual, after amendment 41", () => {
    const spec = read("design/design-spec.md");
    expect(spec).toMatch(/^42\. \*\*Loose contents:/m);
    expect(spec.indexOf("\n42. **Loose contents:")).toBeGreaterThan(
      spec.indexOf("\n41. **"),
    );
    expect(spec).toMatch(/^#{3,4} 7\.34 Place row/m);
    expect(spec).toMatch(/^#{3,4} 7\.35 Checklist with Save/m);
  });

  it("has the loose contents screens in screens.md", () => {
    const screens = read("design/screens.md");
    for (const id of ["M23", "M24", "M25", "M26", "D7"]) {
      expect(screens, id).toMatch(new RegExp(`^### ${id} `, "m"));
    }
    expect(screens).toContain("### Sample data for the loose contents screens");
  });
});

describe("storage boxes and bags are in the documents (design-spec amendment 44)", () => {
  it("states the kinds once in docs/api.md, from the code's own list, and documents both routes", () => {
    const api = read("docs/api.md");
    const quoted = LOCATION_KINDS.map((kind) => `\`${kind}\``);
    const list = `${quoted.slice(0, -1).join(", ")} and ${quoted.at(-1)}`;
    const sentence = `A place's \`kind\` is one of ${list}.`;
    expect(api.split(sentence).length - 1, "the kinds sentence").toBe(1);
    // The sentence that listed seven kinds is gone.
    expect(api).not.toContain("`box`, `compartment`, `other`. A storage box");
    expect(api).toContain("### `POST /locations/{idOrCode}/bags` (write)");
    expect(api).toContain("### `POST /locations/{idOrCode}/bags/undo` (write)");
    expect(api).toContain("A bag is not a bagged part");
    expect(api).toContain("send one call per size");
  });

  it("says in docs/mcp.md how Claude finds and names a bag", () => {
    const mcp = read("docs/mcp.md");
    expect(mcp).toContain("storage boxes and bags");
    expect(mcp).toContain("A hit may be a bag (kind `bag`)");
    expect(mcp).toContain("Which bag are the SD cards in?");
  });

  it("has the section of a storage box's labels in docs/printing.md, and the hardware step that checks a roll that runs out", () => {
    const printing = read("docs/printing.md");
    expect(printing).toContain("\n## A storage box and its bags\n");
    expect(printing).toContain("(#a-storage-box-and-its-bags)");
    expect(printing).toContain("A roll that runs out in the middle of a batch");
    expect(printing).toContain("If fewer came out, load a new roll");
  });

  it("gives the way back from the new kinds as one UPDATE in docs/migrations.md", () => {
    const migrations = read("docs/migrations.md");
    expect(migrations).toContain(
      "UPDATE locations SET kind = 'other' WHERE kind IN ('storage_box', 'bag');",
    );
    expect(migrations).toContain("### The way back");
  });

  it("has the README's section after Loose contents, with its drawn picture", () => {
    const readme = read("README.md");
    const loose = readme.indexOf("### Loose contents");
    const storage = readme.indexOf("### Storage boxes and bags");
    expect(loose).toBeGreaterThan(-1);
    expect(storage).toBeGreaterThan(loose);
    expect(storage).toBeLessThan(readme.indexOf("\n## Configuration"));
    const section = readme.slice(storage, readme.indexOf("\n## ", storage));
    expect(section).toContain("docs/screenshots/storage-box-phone.png");
    expect(section).toContain("Add bags");
    expect(section).toContain("a label is never sent to the wrong roll");
    expect(section).toContain("A bag here is a place");
    expect(readme).toContain("and storage boxes with their bags");
    // The picture is the last of the generator's phone pictures, after the loose contents one.
    expect(README_PICTURES.indexOf("storage-box-phone.png")).toBe(
      README_PICTURES.indexOf("loose-contents-phone.png") + 1,
    );
  });

  it("has amendment 44 after amendment 43, with recipe 7.36 and the widened 7.34", () => {
    const spec = read("design/design-spec.md");
    expect(spec).toMatch(
      /^44\. \*\*Storage boxes and bags: two kinds of place, bags added and numbered in one go, a description printed on the small label, and a box's labels printed from one sheet\.\*\*/m,
    );
    expect(spec.indexOf("\n44. **Storage boxes and bags")).toBeGreaterThan(
      spec.indexOf("\n43. **"),
    );
    expect(spec).toMatch(
      /^#{3,4} 7\.34 Place row \(Inventory search, Loose in the bins, Bags in a storage box\)/m,
    );
    expect(spec).toMatch(/^#{3,4} 7\.36 Labels for a box/m);
    expect(spec.indexOf("### 7.36 Labels for a box")).toBeGreaterThan(
      spec.indexOf("### 7.35 Checklist with Save"),
    );
    expect(spec.indexOf("### 7.36 Labels for a box")).toBeLessThan(
      spec.indexOf("## 8. Screen recipes"),
    );
  });

  it("has the storage box screens and their sample data in screens.md", () => {
    const screens = read("design/screens.md");
    for (const id of ["M27", "M28", "M29", "M30", "D8"]) {
      expect(screens, id).toMatch(new RegExp(`^### ${id} `, "m"));
    }
    expect(screens).toContain("### Sample data for the storage box screens");
    expect(screens).toContain("short code `4F7HQX`");
    expect(screens).toContain("storage-box-phone.png");
    // M6 and D2 point to the new pages.
    expect(screens).toContain('"Storage box" and "Bag" (M27, M30');
    expect(screens).toContain("A storage box's page on a desktop is D8.");
  });

  it("names the end-to-end flows that keep it, and they exist", () => {
    const spec = read("design/design-spec.md");
    for (const file of [
      "e2e/96-storage-boxes.spec.ts",
      "e2e/96-storage-boxes-desktop.spec.ts",
    ]) {
      expect(spec, file).toContain(file);
      expect(existsSync(join(root, file)), file).toBe(true);
    }
    // The two states of flow 91 and the label pin it names are in the tree.
    const states = read("e2e/support/button-rows-states.ts");
    expect(states).toContain("export async function storageBox(");
    expect(states).toContain("export async function bagPage(");
    expect(
      existsSync(join(root, "src/server/printing/place-label-text.test.ts")),
    ).toBe(true);
  });

  it("describes the sheet and the service in docs/architecture.md", () => {
    const architecture = read("docs/architecture.md");
    expect(architecture).toContain("### Storage boxes and bags");
    expect(architecture).toContain("`addBags` (`src/server/services/bags.ts`)");
    expect(architecture).toContain("`src/server/printing/place-labels.ts`");
    expect(architecture).toContain("one `printLabels` call per size");
  });
});

describe("Put away is in the documents (design-spec amendment 45)", () => {
  const spec = read("design/design-spec.md");
  const screens = read("design/screens.md");
  const readme = read("README.md");

  it("has amendment 45 after amendment 44, with recipe 7.37 and the edits of 7.4, 7.24 and the display row", () => {
    expect(spec).toMatch(
      /^45\. \*\*Put away: a fourth scan mode for stock coming in, barcodes an item remembers, where it goes in large type, one press that adds what arrived, and a label line that says only what Bindex recorded\.\*\*/m,
    );
    expect(spec.indexOf("\n45. **Put away")).toBeGreaterThan(
      spec.indexOf("\n44. **Storage boxes and bags"),
    );
    expect(spec).toMatch(/^#{3,4} 7\.37 Put away sheet/m);
    expect(spec.indexOf("### 7.37 Put away sheet")).toBeGreaterThan(
      spec.indexOf("### 7.36 Labels for a box"),
    );
    expect(spec.indexOf("### 7.37 Put away sheet")).toBeLessThan(
      spec.indexOf("## 8. Screen recipes"),
    );
    // 7.4, 7.24 and the display row say what is true now.
    expect(spec).toContain(
      "The scanner's switch has four (Look up, Take out, Count, Put away): under 480 px it takes its own full-width row",
    );
    expect(spec).toContain(
      "- **Put away.** In Put away the item's sheet is M31 (recipe 7.37)",
    );
    const use =
      "On a phone: only the place's own name in the Put away sheet (amendment 45), read at arm's length. The scan result title is h2";
    expect(spec).toContain(use);
    expect(spec).not.toContain("Never on phone; the scan result title is h2");
    expect(spec).not.toContain("`display` is desktop-only");
    const tokens = JSON.parse(read("design/tokens.json")) as {
      type: { display: { use: string } };
    };
    expect(tokens.type.display.use).toContain(use);
  });

  it("names the end-to-end flows and the unit test that keep it, and they exist", () => {
    for (const file of [
      "e2e/97-put-away.spec.ts",
      "e2e/97-put-away-learn.spec.ts",
      "e2e/97-put-away-desktop.spec.ts",
      "e2e/98-scan-barcode.spec.ts",
      "src/app/(app)/scan/handlers.barcode.test.ts",
    ]) {
      expect(spec, file).toContain(file);
      expect(existsSync(join(root, file)), file).toBe(true);
    }
    const states = read("e2e/support/button-rows-states.ts");
    for (const state of ["putAway", "whichSheets", "itemBarcodes"]) {
      expect(spec, state).toContain(`\`${state}\``);
      expect(states, state).toContain(`export async function ${state}(`);
    }
  });

  it("has M31 to M33, D9 and their sample data in screens.md, and the lines M2, M3 and M4 gain", () => {
    for (const id of ["M31", "M32", "M33", "D9"]) {
      expect(screens, id).toMatch(new RegExp(`^### ${id} `, "m"));
    }
    expect(screens).toContain("### Sample data for the Put away screens");
    expect(screens).toContain("put-away-phone.png");
    expect(screens).toContain("5012345678900");
    expect(screens.indexOf("### M31 ")).toBeGreaterThan(
      screens.indexOf("### M30 "),
    );
    expect(screens.indexOf("### D9 ")).toBeGreaterThan(
      screens.indexOf("### D8 "),
    );
    expect(screens).toContain("the card Barcodes (design-spec amendment 45)");
    expect(screens).toContain(
      "The new item will remember the barcode 5012345678924. The quantity you save is what arrived, so do not add this packet again in Put away.",
    );
    expect(screens).toContain(
      "Look up (selected), Take out, Count, Put away; under 480 px it has its own row",
    );
  });

  it("says in docs/api.md and docs/mcp.md that a barcode is remembered, found, and never looked up", () => {
    const api = read("docs/api.md");
    expect(api).toContain("### Barcodes");
    expect(api).toContain("`barcode`");
    expect(api).toContain('match: "barcode"');
    const mcp = read("docs/mcp.md");
    expect(mcp).toContain("Bindex never looks a barcode up anywhere");
    // The one-line summary of search_parts in Settings, API & MCP, and the README's table, name it.
    const tools = read("src/app/(app)/settings/api/mcp-tools.ts");
    expect(tools).toContain("short code, product code or a remembered barcode");
    expect(readme).toContain(
      "| `search_parts` | Find parts and tools by words, size, short code, product code or a remembered barcode,",
    );
  });

  it("has the README's Put away bullet and section, with the one drawn picture, after the storage box picture in the generator's list", () => {
    expect(readme).toContain(
      "- **Puts a delivery away.** Switch the scanner to Put away",
    );
    expect(readme).toContain("Print is a button; nothing prints by itself.");
    expect(readme).toContain(
      "Bindex never sends a barcode anywhere to find out what it is.",
    );
    const section = readme.indexOf("### Putting a delivery away");
    expect(section).toBeGreaterThan(
      readme.indexOf("### Storage boxes and bags"),
    );
    expect(section).toBeLessThan(readme.indexOf("\n## Configuration"));
    expect(
      readme.slice(section, readme.indexOf("\n## Configuration")),
    ).toContain("docs/screenshots/put-away-phone.png");
    expect(readme).toContain("(#putting-a-delivery-away)");
    expect(README_PICTURES.indexOf("put-away-phone.png")).toBe(
      README_PICTURES.indexOf("storage-box-phone.png") + 1,
    );
    // The picture is drawn: the generator draws the packet the camera sees, with the word "illustration".
    const generator = read("e2e/80-readme-pictures.spec.ts");
    expect(generator).toContain('"put-away-phone.png"');
    expect(generator).toContain("illustration");
    expect(generator).toContain("5012345678900");
  });
});

describe("The default minimum is in the documents (design-spec amendment 47)", () => {
  const spec = read("design/design-spec.md");
  const screens = read("design/screens.md");

  it("has amendment 47 after amendment 45 (and after 46 when it is there), and recipe 7.39 before section 8", () => {
    expect(spec).toMatch(
      /^47\. \*\*A default minimum: one number, set in Settings/m,
    );
    expect(spec.indexOf("\n47. **A default minimum")).toBeGreaterThan(
      spec.indexOf("\n45. **Put away"),
    );
    const at46 = spec.indexOf("\n46. **");
    if (at46 !== -1) {
      expect(spec.indexOf("\n47. **A default minimum")).toBeGreaterThan(at46);
    }
    expect(spec).toContain("### 7.39 Setting card with a number");
    expect(spec.indexOf("### 7.39 Setting card with a number")).toBeGreaterThan(
      spec.indexOf("### 7.37 Put away sheet"),
    );
    expect(spec.indexOf("### 7.39 Setting card with a number")).toBeLessThan(
      spec.indexOf("## 8. Screen recipes"),
    );
  });

  it("names the two flows and the unit test that keep it, and they exist", () => {
    for (const file of [
      "e2e/84-default-minimum.spec.ts",
      "e2e/84-default-minimum-desktop.spec.ts",
      "src/server/services/minimum.test.ts",
    ]) {
      expect(spec, file).toContain(file);
      expect(existsSync(join(root, file)), file).toBe(true);
    }
  });

  it("has M35, D11 and their sample data in screens.md, and the sentences M1, M2, M9, M10, D1 and D3 gain", () => {
    expect(screens).toMatch(/^### M35 /m);
    expect(screens).toMatch(/^### D11 /m);
    expect(screens).toContain(
      "### Sample data for the Reorder settings screens",
    );
    expect(screens.indexOf("### M35 ")).toBeGreaterThan(
      screens.indexOf("### M33 "),
    );
    expect(screens.indexOf("### D11 ")).toBeGreaterThan(
      screens.indexOf("### D9 "),
    );
    expect(screens).toContain('"Low 7" and "Out 2" with the default');
    expect(screens).toContain(
      'five rows: "Printer", "Label settings", "Reorder settings", "API & MCP" and "Account"',
    );
    expect(screens).toContain(
      "settings sub-navigation: Printer (active), Label settings, Reorder settings, API & MCP, Account.",
    );
    expect(screens).toContain("Low at or below 10, the default minimum.");
    expect(screens).toContain('"LOW · DEFAULT 10"');
  });

  it("says LOW · DEFAULT 10 in the chip's use, in tokens.json and in the type table", () => {
    const tokens = JSON.parse(read("design/tokens.json")) as {
      type: { chip: { use: string } };
    };
    expect(tokens.type.chip.use).toContain("LOW · DEFAULT 10");
    expect(spec).toContain(
      "Status chips: LOW · MIN 10, LOW · DEFAULT 10, OUT, COUNTED",
    );
  });

  it("states the rule in docs/architecture.md and the README", () => {
    const architecture = read("docs/architecture.md");
    expect(architecture).toContain("**The minimum in force.**");
    expect(architecture).toContain("`minQtyInForceSql`");
    const readme = read("README.md");
    expect(readme).toContain(
      "A default minimum (Settings > Reorder settings) covers every part that has none of its own.",
    );
    expect(readme).toContain(
      "| `low_stock` | Items at or below their minimum in force (their own, or the default minimum) | `read` |",
    );
  });

  it("has the board low-stock.html, named in the file table and drawn from the app (no script, no address)", () => {
    expect(existsSync(join(root, "design/boards/low-stock.html"))).toBe(true);
    expect(spec).toContain("`boards/low-stock.html`");
    const board = read("design/boards/low-stock.html");
    expect(board).not.toMatch(/<script|onclick=|127\.0\.0\.1|localhost/);
    expect(board).toContain("Low · min 20");
    expect(board).toContain("Low · default 10");
    expect(board).toContain("Parts are low at or below");
  });
});

describe("the test label follows the roll (design-spec amendment 49)", () => {
  const POINTER =
    "Bindex prints only 35 × 15 mm labels. The switch for 50 × 40 mm labels is in Label settings, under Label sizes.";
  const SMALL_LINE =
    "Workshop Zebra has the 35 × 15 mm roll in, so the test label and the character test print at 35 × 15 mm.";
  const FINE_TUNING_LINE =
    "The offsets move 35 × 15 mm labels only. A 50 × 40 mm label is sent without them.";
  const APPLY_WARNING =
    "The 50 × 40 mm roll is in. Apply to printer sends the 35 × 15 mm roll's size: untick “Save in the printer”, or apply it with the small roll in.";

  it("has amendment 49 in the design manual, after amendment 45", () => {
    const spec = read("design/design-spec.md");
    expect(spec).toMatch(/^49\. \*\*The test label follows the roll;/m);
    expect(
      spec.indexOf("\n49. **The test label follows the roll;"),
    ).toBeGreaterThan(spec.indexOf("\n45. **"));
    expect(spec).toContain(POINTER);
    expect(spec).toContain(FINE_TUNING_LINE);
    expect(spec).toContain(APPLY_WARNING);
    // The section 8 rows say it too.
    expect(spec).toContain(
      'label card "Media" (with the second size off, a line and the link "Turn on 50 × 40 mm labels", amendment 49; ',
    );
    expect(spec).toContain(
      "in one row, amendment 40; with the second size on, a line above them naming the roll and the size the tests print at, amendment 49",
    );
  });

  it("has both Test card sentences and the pointer in screens.md, and the two lines of the Printer page", () => {
    const screens = read("design/screens.md");
    expect(screens).toContain(SMALL_LINE);
    expect(screens).toContain(
      'Workshop Zebra has the 35 × 15 mm roll in, so the test label and the character test print at 35 × 15 mm."; with the 50 × 40 mm roll it adds "The offsets under Fine tuning do not move them."',
    );
    expect(screens).toContain(POINTER);
    expect(screens).toContain(FINE_TUNING_LINE);
    expect(screens).toContain(APPLY_WARNING);
  });

  it("says in docs/printing.md what the test label does and that darkness is one setting", () => {
    const printing = read("docs/printing.md");
    expect(printing).toContain("**The test label follows the roll.**");
    expect(printing).toContain("Darkness is one setting for both rolls.");
    expect(printing).toContain(
      "The offsets move only 35 × 15 mm labels: a 50 × 40 mm label and its test label are sent with none of them.",
    );
    expect(printing).toContain(
      "press Print test label and Print character test,",
    );
  });

  it("says in docs/api.md and docs/architecture.md what the two routes answer and how", () => {
    expect(read("docs/api.md")).toContain('"size": "35x15"');
    expect(read("docs/architecture.md")).toContain("`buildLargeTestLabel`");
  });

  it("has the 50 × 40 mm test label in label-spec.json and the pointer on board D.5", () => {
    const spec = JSON.parse(read("design/label-spec.json")) as {
      large: { testLabel: unknown; characterTest: unknown };
    };
    expect(spec.large.testLabel).toBeTruthy();
    expect(spec.large.characterTest).toBeTruthy();
    const board = read("design/boards/components.html");
    const frame = board.indexOf("D.5 Settings · Printer");
    const media = board.indexOf(">Media</h2>", frame);
    expect(board.indexOf(POINTER, media)).toBe(
      media +
        ">Media</h2>".length +
        '<p style="color:#575A60;font-size:14px;line-height:20px;margin:0px">'
          .length,
    );
  });
});

describe("Choosing a part's picture is in the documents (design-spec amendment 48)", () => {
  const spec = read("design/design-spec.md");
  const screens = read("design/screens.md");

  it("has amendment 48 after amendment 47 (and after 46 when it is there), and recipe 7.40 before section 8", () => {
    expect(spec).toMatch(
      /^48\. \*\*Choosing a part's picture, and a spec Bindex offers to correct\./m,
    );
    const at48 = spec.indexOf("\n48. **Choosing a part's picture");
    expect(at48).toBeGreaterThan(spec.indexOf("\n47. **A default minimum"));
    const at46 = spec.indexOf("\n46. **");
    if (at46 !== -1) expect(at48).toBeGreaterThan(at46);
    expect(at48).toBeLessThan(spec.indexOf("\n49. **"));
    const at740 = spec.indexOf("### 7.40 Picture field and Choose picture");
    expect(at740).toBeGreaterThan(spec.indexOf("### 7.39 "));
    expect(at740).toBeLessThan(spec.indexOf("## 8. Screen recipes"));
  });

  it("names the two flows, the suggestion's test and the rule's test, and they exist", () => {
    for (const file of [
      "e2e/58-picture-choice.spec.ts",
      "e2e/58-picture-choice-desktop.spec.ts",
      "src/lib/picture-choice/suggest.test.ts",
      "test/picture-rule.test.ts",
    ]) {
      expect(spec, file).toContain(file);
      expect(existsSync(join(root, file)), file).toBe(true);
    }
  });

  it("has M36, M37 and D12 in screens.md, in order, with their sample data, and the sentences that M3 and Pictures of parts gain", () => {
    expect(screens).toMatch(/^### M36 /m);
    expect(screens).toMatch(/^### M37 /m);
    expect(screens).toMatch(/^### D12 /m);
    expect(screens.indexOf("### M36 ")).toBeGreaterThan(
      screens.indexOf("### M35 "),
    );
    expect(screens.indexOf("### M37 ")).toBeGreaterThan(
      screens.indexOf("### M36 "),
    );
    expect(screens.indexOf("### D12 ")).toBeGreaterThan(
      screens.indexOf("### D11 "),
    );
    expect(screens).toContain("### Sample data for the picture screens");
    const pictures = screens.slice(
      screens.indexOf("## Pictures of parts"),
      screens.indexOf("## Categories"),
    );
    expect(pictures).toContain("choose a part's picture");
    expect(pictures).toContain("a tool never shows one. ");
    expect(screens).toContain(
      'After Kind, the Picture field (design-spec 7.40): Heat-set insert, M3×5×4, Brass is "Drawn as: heat-set insert, M3, 5 mm across, 4 mm long, brass."',
    );
  });

  it("has section 8's rows for M36, M37 and D12, and the icon row's new use", () => {
    expect(spec).toContain("| Add by hand and Edit item (M36) |");
    expect(spec).toContain("| Choose picture (M37) |");
    expect(spec).toContain("| Edit item (D12) |");
    expect(spec).toContain(
      '| chevron-left | `icons/chevron-left.svg` | Back; "All pictures" in Choose picture |',
    );
    expect(spec).toContain(
      "name, spec, material, kind, picture (7.40), category, quantity,",
    );
  });

  it("says in the manual exactly what the app says (the words of src/lib/picture-choice/words.ts)", async () => {
    const words = await import("@/lib/picture-choice/words");
    const insert = {
      type: "insert",
      thread: "M3",
      length: 4,
      outerDiameter: 5,
      material: "brass",
    } as const;
    const insertM2 = {
      ...insert,
      thread: "M2",
      length: 3,
      outerDiameter: 4,
    } as const;
    const hexM4 = {
      type: "nut",
      thread: "M4",
      length: null,
      outerDiameter: null,
      material: "steel",
    } as const;
    const socket = {
      type: "shcs",
      thread: "M3",
      length: 23,
      outerDiameter: null,
      material: "steel",
    } as const;
    const sentences = [
      words.NO_PICTURE_YET,
      words.NO_PICTURE_YET_CAPTION,
      words.drawnAs(words.describeDrawing(insert)),
      words.drawnAs(words.describeDrawing(insertM2)),
      words.BINDEX_DECIDES_CAPTION,
      words.NO_PICTURE,
      words.specCaption("insert"),
      words.METAL_CAPTION,
      words.NEODYMIUM_CAPTION,
      words.materialCaption("Nylon"),
      words.NAME_CAPTION,
      words.DID_YOU_MEAN,
      words.specWas("M2×4.3.2"),
      words.UNDO,
      words.chosenLine(words.describeDrawing(hexM4)),
      words.CHOSEN_CAPTION,
      words.NONE_CHOSEN_LINE,
      words.wouldDraw(words.describeDrawing(socket)),
      words.WOULD_NOT_DRAW,
      words.CHOOSE_PICTURE,
      words.SHOW_NO_PICTURE,
      words.LET_BINDEX_DECIDE,
      words.sheetDescription("Heat-Insert Nut", "insert"),
      words.numberError(2, 25),
      words.PREVIEW_INVALID,
      words.ALL_PICTURES,
      words.USE_THIS_PICTURE,
    ];
    const recipe = spec.slice(
      spec.indexOf("### 7.40 Picture field and Choose picture"),
      spec.indexOf("## 8. Screen recipes"),
    );
    for (const sentence of sentences) {
      expect(recipe + screens + spec, sentence).toContain(sentence);
    }
    // Every state of recipe 7.40 that quotes the field's words quotes them as the app does.
    expect(recipe).toContain(
      `"${words.NO_PICTURE}" / "${words.specCaption("insert")}"`,
    );
    expect(recipe).toContain(
      `"${words.chosenLine(words.describeDrawing(hexM4))}" / "${words.CHOSEN_CAPTION}"`,
    );
    expect(recipe).toContain(
      `"${words.NONE_CHOSEN_LINE}" / "${words.wouldDraw(words.describeDrawing(socket))}"`,
    );
    expect(recipe).toContain(
      `"${words.NONE_CHOSEN_LINE}" / "${words.WOULD_NOT_DRAW}"`,
    );
    // The eight group headings and the fourteen pictures' names are the ones the sheet shows.
    for (const group of words.TYPE_GROUPS) {
      expect(screens, group.heading).toContain(group.heading);
    }
  });

  it("states the rule in docs/architecture.md, docs/migrations.md, docs/api.md, docs/mcp.md and SECURITY.md", () => {
    const architecture = read("docs/architecture.md");
    expect(architecture).toContain(
      "### What an item shows: its chosen picture, or the decision",
    );
    expect(architecture).toContain("`itemDrawing`");
    expect(architecture).toContain("picture-choice/");
    expect(read("docs/migrations.md")).toContain(
      "`items.picture_choice` (0008)",
    );
    expect(read("docs/api.md")).toContain("`pictureChoice`");
    expect(read("docs/mcp.md")).toContain("`none-chosen`");
    expect(read("SECURITY.md")).toContain("chosen picture");
  });

  it("has the paragraph 'Choosing a picture.' in the README's Pictures of parts, and the pinned sentences still there", () => {
    const readme = read("README.md");
    const section = readme.slice(
      readme.indexOf("## Pictures of parts"),
      readme.indexOf("## Labels and the printer"),
    );
    expect(section).toContain("**Choosing a picture.**");
    expect(section).toContain("A part Bindex cannot recognise gets no picture");
    expect(section).toContain("**Let Bindex decide**");
    expect(readme).toContain("add-phone.png");
  });

  it("has the board picture-choice.html, named in the file table and drawn from the app (no script, no address)", () => {
    expect(existsSync(join(root, "design/boards/picture-choice.html"))).toBe(
      true,
    );
    expect(spec).toContain("`boards/picture-choice.html`");
    const board = read("design/boards/picture-choice.html");
    expect(board).not.toMatch(/<script|onclick=|127\.0\.0\.1|localhost/);
    expect(board.length).toBeLessThan(1_000_000);
    for (const text of [
      "Did you mean:",
      "Choose picture",
      "Show no picture",
      "Let Bindex decide",
      "Nearest to the name: Heat-set insert.",
      "Enter a number from 2 to 25.",
    ]) {
      expect(board, text).toContain(text);
    }
  });

  it("changes no label and no part of the engine (the files stay as they were)", async () => {
    const { PICTURE_VERSION } = await import("@/lib/part-picture");
    expect(PICTURE_VERSION).toBe(2);
    expect(
      existsSync(join(root, "src/server/printing/label-pin.test.ts")),
    ).toBe(true);
  });
});

describe("one Add here on a place's page (design-spec amendment 50)", () => {
  const spec = read("design/design-spec.md");
  const screens = read("design/screens.md");
  // Amendment 50 alone: up to the next amendment, so that a sentence of a later one cannot stand in for it.
  const amendment = spec.slice(
    spec.indexOf("\n50. **"),
    spec.indexOf("\n51. **"),
  );
  // The put-here label is "Something in" and the compartment's name.
  const labels = Object.entries(ADD_ROW_WORDS).map(([key, words]) =>
    key === "put-here" ? `${words.label} B2` : words.label,
  );
  const hints = Object.values(ADD_ROW_WORDS).map((words) => words.hint);

  it("has amendment 50 after amendment 49, with recipes 7.41 and 7.42 after 7.39", () => {
    expect(spec).toMatch(
      /^50\. \*\*One "Add here" on a place's page, and a row of three\./m,
    );
    expect(spec.indexOf("\n50. **")).toBeGreaterThan(spec.indexOf("\n49. **"));
    const at39 = spec.indexOf("### 7.39 ");
    const at41 = spec.indexOf("### 7.41 ");
    const at42 = spec.indexOf("### 7.42 ");
    expect(at41).toBeGreaterThan(at39);
    expect(at42).toBeGreaterThan(at41);
    expect(at42).toBeLessThan(spec.indexOf("## 8. Screen recipes"));
  });

  it("gives amendment 50 every label and hint of the sheet, the blocked row and the archived words", () => {
    for (const text of [...labels, ...hints, BLOCKED_LABEL]) {
      expect(amendment, text).toContain(text);
    }
    expect(amendment).toContain(BLOCKED_HINTS.map);
    expect(amendment).toContain(BLOCKED_HINTS.edit);
    expect(amendment).toContain(SHOW_UNARCHIVE);
    expect(amendment).toContain(archivedAddWords("<archived name>"));
    expect(amendment).toContain(archivedCheckWords("<archived name>"));
    expect(amendment).toContain('"Open <archived name>"');
  });

  it("says what an archived page still offers: a gridded drawer's Add bins link, and a storage box that lists its bags", () => {
    expect(amendment).toContain(
      "offer no address that adds something or starts a check. The one exception is a drawer with a grid and the bins on it",
    );
    expect(amendment).toContain('"Arrange bins in <drawer>" on a bin\'s page');
    expect(amendment).toContain("apart from those links,");
    expect(amendment).not.toContain("the drawer's two links");
    expect(amendment).not.toContain(
      "Nothing on such a page offers an address that adds something.",
    );
    expect(amendment).toContain(
      "An archived storage box, and one inside an archived place, still lists its bags",
    );
    expect(amendment).toContain("a storage box that holds no bag");
    const readme = read("README.md");
    expect(readme).toContain(
      'a drawer with a grid, and the bins on it, keep their links to the drawer\'s bins page, "Add bins", "Arrange bins" and "Arrange bins in <drawer>", and that page says the drawer is archived',
    );
    const m27 = screens.slice(
      screens.indexOf("### M27 "),
      screens.indexOf("### M28 "),
    );
    expect(m27).toContain("one that holds bags lists them as any box does");
  });

  it("says that closing the sheet returns focus to the Add here on the page at that moment, even after a redraw", () => {
    expect(spec).toContain(
      "Closing the Add sheet, or a sheet it opened, puts focus on the Add here that is on the page at that moment",
    );
    expect(spec).toContain(
      "when the page behind was drawn again or the window crossed 1024 px while the sheet was open",
    );
  });

  it("says that a press is a touch by the pointerdown that began it (WebKit says mouse on the click)", () => {
    expect(amendment).toContain(
      "What makes a press a touch is the pointerdown (or touchstart) that began it, not the click",
    );
  });

  it("draws the sheet in screens.md as M38, and the desktop one as D13", () => {
    expect(screens).toMatch(/^### M38 /m);
    expect(screens).toMatch(/^### D13 /m);
    const m38 = screens.slice(
      screens.indexOf("### M38 "),
      screens.indexOf("### M7 "),
    );
    for (const text of [...labels, BLOCKED_LABEL, BLOCKED_HINTS.map]) {
      expect(m38, text).toContain(text);
    }
    expect(m38).toContain(archivedAddWords("Wall rack"));
    expect(m38).toContain(archivedCheckWords("<archived name>"));
    expect(screens.indexOf("### M38 ")).toBeGreaterThan(
      screens.indexOf("### M35 "),
    );
    expect(screens.indexOf("### D13 ")).toBeGreaterThan(
      screens.indexOf("### D11 "),
    );
  });

  it("keeps M5 and M12 in the words of the new page", () => {
    const m5 = screens.slice(
      screens.indexOf("### M5 "),
      screens.indexOf("### M14 "),
    );
    expect(m5).toContain("Run of sizes");
    expect(m5).toContain("Add a run");
    expect(m5).not.toContain("the actions");
    expect(m5).not.toContain("no primary action");
    const m12 = screens.slice(
      screens.indexOf("### M12 "),
      screens.indexOf("### M13 "),
    );
    expect(m12).toContain("Add here, then Run of sizes");
    expect(m12).toContain("### M12 Add a run");
  });

  it("points every older sentence that the amendment replaces to amendment 50", () => {
    expect(spec).toContain("(The block is replaced by amendment 50.)");
    expect(spec).toContain(
      "the card is quiet where Add here is the primary: amendment 50",
    );
    expect(spec).toContain(
      "(They are now Add here, then Part or Tool: amendment 50.)",
    );
    const item = (n: number) => {
      const start = spec.indexOf(`\n${n}. **`);
      const end = spec.indexOf("\n\n", start + 1);
      return spec.slice(start, end);
    };
    for (const n of [19, 20, 23, 32, 36, 42, 44]) {
      expect(item(n), `amendment ${n}`).toContain("amendment 50");
    }
    // The two rules that named the old buttons now name the new one.
    expect(spec).not.toContain(
      "are the kind-specific actions on a place page.",
    );
    expect(spec).toContain(
      'A place\'s page adds through its one "Add here", whose sheet offers Part and Tool (amendment 50).',
    );
    expect(spec).not.toContain(
      "The actions of a place are one block of secondary buttons",
    );
  });

  it("says in the README and docs/printing.md where the old buttons went", () => {
    const readme = read("README.md");
    expect(readme).toContain("### Adding to a place");
    expect(readme).toContain("Add here, then Part");
    expect(readme).toContain("Add here, then Run of sizes");
    expect(readme).toContain("Add here, then Grid");
    expect(readme).toContain("On a phone these read Print");
    expect(read("docs/printing.md")).toContain(
      "On a phone these read Print, at the foot of the page",
    );
  });

  it("draws the new frames on the board and none of the old block's buttons", () => {
    const board = read("design/boards/components.html");
    expect(board).toContain("M38 · Add to Wall rack");
    expect(board).toContain("D13 · Add to Box 07");
    for (const old of [
      "Add part here",
      "Add tool here",
      "Add organiser box here",
      "</svg>Add a run</a>",
    ]) {
      expect(board, old).not.toContain(old);
    }
  });
});

describe("Back goes back, and a scanner success is a green note (design-spec amendments 51 and 52)", () => {
  const spec = read("design/design-spec.md");
  const screens = read("design/screens.md");
  const architecture = read("docs/architecture.md");
  const contributing = read("CONTRIBUTING.md");
  const readme = read("README.md");
  /** Source text that holds a template placeholder, written with `@{` so that the test file has none. */
  const code = (text: string) => text.replaceAll("@{", "${");

  const amendment = (n: number) => {
    const start = spec.indexOf(`\n${n}. **`);
    expect(start, `amendment ${n}`).toBeGreaterThan(-1);
    const next = spec.indexOf("\n\n", start + 1);
    return spec.slice(start, next === -1 ? undefined : next);
  };

  it("has amendments 51 and 52 after amendment 49, and recipe 7.43 after 7.40 and before section 8", () => {
    expect(spec).toMatch(
      /^51\. \*\*Back goes back; links say where they go\./m,
    );
    expect(spec).toMatch(
      /^52\. \*\*A success in the scanner's sheets is the green note\./m,
    );
    const at51 = spec.indexOf("\n51. **");
    const at52 = spec.indexOf("\n52. **");
    expect(at51).toBeGreaterThan(spec.indexOf("\n49. **"));
    expect(at52).toBeGreaterThan(at51);
    const at743 = spec.indexOf("### 7.43 Back");
    expect(at743).toBeGreaterThan(
      spec.indexOf("### 7.40 Picture field and Choose picture"),
    );
    expect(at743).toBeLessThan(spec.indexOf("## 8. Screen recipes"));
    expect(spec.split("### 7.43 ").length, "recipe 7.43 once").toBe(2);
  });

  it("names the flow's files and the rules' tests, and they exist, with the WebKit configuration", () => {
    const text = amendment(51);
    for (const file of [
      "e2e/62-back.spec.ts",
      "e2e/62-back-forms.spec.ts",
      "e2e/62-back-desktop.spec.ts",
      "e2e/62-back-foundation.spec.ts",
      "e2e/62-back-foundation-desktop.spec.ts",
      "e2e/62-back-focus.spec.ts",
      "e2e/62-archived-place.spec.ts",
      "src/lib/navigation/back.test.ts",
      "src/lib/navigation/from.test.ts",
      "src/lib/navigation/pages.test.ts",
      "playwright.webkit.config.ts",
    ]) {
      expect(text, file).toContain(
        file.replace(/^.*\/(?=[^/]+\.test\.ts$)/, ""),
      );
      expect(existsSync(join(root, file)), file).toBe(true);
    }
    const config = read("playwright.webkit.config.ts");
    expect(config).toContain("PLAYWRIGHT_WEBKIT_PATH");
    expect(config).toContain("**/01-first-run.spec.ts");
    expect(config).toContain("**/62-back*.spec.ts");
  });

  it("says the quiet line of a browser with no Navigation API as the code does, on More and Account", () => {
    expect(amendment(51)).toContain(NO_NAVIGATION_WORDS);
    expect(screens).toContain(NO_NAVIGATION_WORDS);
    expect(read("src/components/back/no-navigation-note.tsx")).toContain(
      "NO_NAVIGATION_WORDS",
    );
    expect(read("src/app/(app)/more/page.tsx")).toContain("<NoNavigationNote");
    expect(read("src/app/(app)/settings/account/page.tsx")).toContain(
      "<NoNavigationNote",
    );
    expect(amendment(51)).toContain(
      "More (under the line with the app's version)",
    );
    expect(amendment(51)).toContain("Account (at the end of its content)");
  });

  it("says the archived sentences and the two tool screens as the code does", () => {
    const text = amendment(51);
    expect(text).toContain(archivedWords("<name>", "count"));
    expect(text).toContain(archivedWords("<name>", "add"));
    const screen = read("src/components/status/place-tool-screens.tsx");
    for (const sentence of [
      "has no compartments to merge or split",
      "Merge and split are for an organiser box with a grid.",
      "has no bins to arrange",
      "Arrange bins is for a drawer, shelf or other place with a Gridfinity grid. Add one on its page.",
    ]) {
      expect(screen, sentence).toContain(sentence);
      expect(text, sentence).toContain(sentence);
    }
    const start = read("src/app/(app)/check/start/archived-screen.tsx");
    expect(start).toContain("Could not start the check");
    expect(text).toContain("Could not start the check");
    expect(text).toContain("Back to stock checks");
    expect(read("docs/api.md")).toContain('"archived"');
  });

  it("says where Delete ends and what the browser's forward shows, in the words of the not-found screens", () => {
    const text = amendment(51);
    expect(text).toContain("Delete ends where Back goes");
    expect(text).toContain(
      "the browser's forward shows the deleted item's page as the app's own not-found page",
    );
    expect(text).toContain("it never shows the item as if it were still there");
    expect(text).toContain("under one key");
    expect(read("src/components/inventory/item-menu.tsx")).toContain(
      "leaveDeleted(",
    );
    expect(architecture).toContain("`leaveDeleted`");
    const notFound = read("src/components/status/not-found-screens.tsx");
    expect(notFound).toContain("No item or place has this code");
    expect(text).toContain("No item or place has this code");
    expect(read("src/app/(app)/inventory/item-panel.tsx")).toContain(
      "Nothing has the code",
    );
    expect(text).toContain(
      "Nothing has the code <code>. It may have been deleted.",
    );
  });

  it("has the Back rules in the recipes it changes, and the words of the Back as BackLink makes them", () => {
    expect(spec).toContain(
      "**A sheet closes when its page is left** (amendment 51)",
    );
    expect(spec).toContain("**Close details goes back** (amendment 51)");
    expect(spec).toContain(
      "**A success inside a sheet is the green note** (amendment 52, 7.14)",
    );
    expect(spec).toContain(
      "**Back** is the link of recipe 7.43 (amendment 51)",
    );
    expect(read("src/components/back/back-link.tsx")).toContain(
      code("`Back to @{to}`"),
    );
    expect(read("src/components/back/back-link.tsx")).toContain("min-h-11");
    expect(read("src/components/back/back-link.tsx")).toContain("text-accent");
    expect(architecture).toContain(
      "**Back.** The app's Back and the browser's back agree.",
    );
    for (const name of [
      "backDistance",
      "traverseTo",
      "ScrollKeeper",
      "keepWhenLeft",
    ]) {
      expect(architecture, name).toContain(name);
    }
    expect(screens).toContain("- Back: every pushed screen has one Back");
  });

  it("says every success line of the scanner's sheets as the code says it, keeps the toasts out, and says which of the scanner's pop-ups are green", () => {
    const text = amendment(52);
    expect(text).toContain(rememberedStatus("5012345678900", true));
    expect(text).toContain(unpairedStatus("5012345678900"));
    expect(text).toContain(addedStatus(20, "Box 01 / B2", 152));
    expect(text).toContain("Undone. 132 in B2 now.");
    expect(text).toContain(rememberedStatus("5012345678900", false));
    const put = read("src/components/scan/put-away-sheet.tsx");
    expect(put).toContain(
      code(
        "Undone. @{fresh.data.view.target?.quantity ?? 0} in @{at.name} now.",
      ),
    );
    expect(put).toContain("DoneNote");
    const scanner = read("src/components/scan/scanner.tsx");
    for (const line of [
      code("`Removed @{-amount}. @{done.data.item.quantity} left.`"),
      code("`Added @{amount}. @{done.data.item.quantity} left.`"),
      code("`Undone. @{undone.data.item.quantity} left.`"),
    ]) {
      expect(scanner, line).toContain(line);
    }
    for (const line of [
      "Removed 5. 4 left.",
      "Added 1. 5 left.",
      "Undone. 5 left.",
    ]) {
      expect(text, line).toContain(line);
      expect(screens, line).toContain(line);
    }
    expect(read("src/components/scan/scan-sheet.tsx")).toContain("DoneNote");
    expect(existsSync(join(root, "src/components/scan/done-note.tsx"))).toBe(
      true,
    );
    expect(text).toContain("The scanner's pop-up messages are unchanged");
    expect(text).toContain("which amendment 35 keeps in ink");
    expect(text).toContain(
      "(Changed by amendment 54: the scanner's pop-ups for a stock change it has just made, and their Undo, are green.)",
    );
    expect(screens).toContain(
      'the green note "Added 20 to Box 01 / B2. 152 there now." with [Undo] inside it',
    );
  });

  it("tells a contributor how to run the WebKit run, and the README says what was and was not checked", () => {
    for (const word of [
      "playwright.webkit.config.ts",
      "PLAYWRIGHT_WEBKIT_PATH",
      "pressUntil",
      "webkit-cut-off",
      "WEBKIT_CUT_OFF",
      "hydratedBack",
    ]) {
      expect(contributing, word).toContain(word);
    }
    expect(read("test/helpers/webkit-noise.ts")).toContain("WEBKIT_CUT_OFF");
    expect(read("e2e/support/back.ts")).toContain(
      "export async function pressUntil",
    );
    expect(read("e2e/support/test.ts")).toContain("webkit-cut-off");
    expect(readme).toContain("Playwright's WebKit build on macOS");
    expect(readme).toContain("nothing was checked on an iPhone");
  });

  it("holds no machine path in what it adds", () => {
    for (const [name, text] of [
      ["design-spec", amendment(51) + amendment(52)],
      ["CONTRIBUTING", contributing],
      ["architecture", architecture],
      ["README", readme],
    ] as const) {
      expect(text, name).not.toMatch(/\/Users\/|\/private\/tmp|\/home\/[a-z]/);
    }
  });
});

describe("Take out asks how many (design-spec amendment 54)", () => {
  const spec = read("design/design-spec.md");
  const screens = read("design/screens.md");
  const readme = read("README.md");
  const architecture = read("docs/architecture.md");
  const model = read("src/components/scan/take-out-model.ts");
  /** Source text that holds a template placeholder, written with `@{` so that the test file has none. */
  const code = (text: string) => text.replaceAll("@{", "${");

  const amendment = (n: number) => {
    const start = spec.indexOf(`\n${n}. **`);
    expect(start, `amendment ${n}`).toBeGreaterThan(-1);
    const next = spec.indexOf("\n\n", start + 1);
    return spec.slice(start, next === -1 ? undefined : next);
  };
  /** A recipe of section 7, from its heading to the next one. */
  const recipe = (heading: string) => {
    const start = spec.indexOf(`### ${heading}`);
    expect(start, heading).toBeGreaterThan(-1);
    const next = spec.indexOf("\n### ", start + 1);
    return spec.slice(start, next === -1 ? undefined : next);
  };
  /** A screen of screens.md, from its heading to the next one. */
  const screen = (heading: string) => {
    const start = screens.indexOf(`### ${heading}`);
    expect(start, heading).toBeGreaterThan(-1);
    const next = screens.indexOf("\n### ", start + 1);
    return screens.slice(start, next === -1 ? undefined : next);
  };
  const insert = (
    quantity: number,
    state: "ok" | "low" | "out" = "ok",
    min: number | null = null,
    minByDefault = false,
  ) => ({
    name: "Heat-set insert",
    spec: "M3×5×4",
    quantity,
    state,
    min,
    minByDefault,
  });

  it("has amendment 54 after amendment 52, and recipe 7.46 after 7.43 and before section 8", () => {
    expect(spec).toMatch(/^54\. \*\*Take out asks how many\./m);
    expect(spec.indexOf("\n54. **")).toBeGreaterThan(spec.indexOf("\n52. **"));
    expect(spec.split("### 7.46 ").length, "recipe 7.46 once").toBe(2);
    expect(spec.indexOf("### 7.46 Take out sheet")).toBeGreaterThan(
      spec.indexOf("### 7.43 Back"),
    );
    expect(spec.indexOf("### 7.46 Take out sheet")).toBeLessThan(
      spec.indexOf("## 8. Screen recipes"),
    );
    expect(screens).toContain("### M40 Take out");
    expect(screens).toContain("### D15 Take out on a desktop");
  });

  it("says the pop-up's words as the Take out model makes them, with the part's name", () => {
    const text = amendment(54);
    for (const words of [
      doneText(3, insert(129)),
      undoneText(3, insert(0), 132),
      doneText(1, insert(3, "low", 10, true)),
      doneText(3, insert(0, "out")),
    ]) {
      expect(text, words).toContain(words);
    }
    expect(doneText(3, insert(129))).toBe(
      "Removed 3 Heat-set insert M3×5×4. 129 left.",
    );
    expect(undoneText(3, insert(0), 132)).toBe(
      "Put back 3 Heat-set insert M3×5×4. 132 left.",
    );
    expect(recipe("7.21 Toast")).toContain(doneText(3, insert(129)));
    expect(recipe("7.21 Toast")).toContain(undoneText(3, insert(0), 132));
    // The words on the data of M40 and D15 (172 in all, 3 taken).
    for (const page of [screen("M40 Take out"), screen("D15 Take out")]) {
      expect(page).toContain(doneText(3, insert(169)));
      expect(page).toContain(undoneText(3, insert(0), 172));
    }
    expect(model).toContain(
      code("`Removed @{removed} @{nameOf(item)}. @{leftText(item)}`"),
    );
    expect(model).toContain(
      code("`Put back @{removed} @{nameOf(item)}. @{left} left.`"),
    );
  });

  it("says the sheet's sentences as the sheet and the server say them", () => {
    const text = amendment(54) + recipe("7.46 Take out sheet");
    for (const words of [
      "Take out 3",
      "How many to take out",
      "Comes from",
      "Where it comes from",
      "Taking out…",
      takeNotice("5012345678900"),
      LOCKED_TAKE_LINE,
      ALREADY_BACK,
      undoFailureText("silent"),
      takeFailureText("thrown"),
      "Enter an amount from 1 to 132.",
      "Only 1 is in B2: enter 1.",
      "Heat-set insert M3×5×4 is archived. Restore it from its page to take stock out.",
      "That place is gone. Close this and scan the label again.",
      "Box 03 / A1 is archived or inside an archived place, so nothing can be taken out of it.",
      "Heat-set insert M3×5×4 is not kept in Box 03 / A1. Close this and scan the label again.",
      "Only 2 in Office / Shelf A / Box 01 / B2",
    ]) {
      expect(text, words).toContain(words);
    }
    expect(model).toContain(code("`Enter an amount from 1 to @{n}.`"));
    expect(model).toContain(
      code("`Only 1 is in @{state.view.from?.name}: enter 1.`"),
    );
    expect(model).toContain(
      code(
        "`@{nameOf(view.item)} is archived. Restore it from its page to take stock out.`",
      ),
    );
    const handlers = read("src/app/(app)/scan/handlers.ts");
    expect(handlers).toContain(
      code(
        "`@{name} is archived. Restore it from its page to take stock out.`",
      ),
    );
    expect(handlers).toContain(
      code(
        "`@{short} is archived or inside an archived place, so nothing can be taken out of it.`",
      ),
    );
    expect(handlers).toContain(
      code(
        "`@{name} is not kept in @{short}. Close this and scan the label again.`",
      ),
    );
    expect(read("src/app/(app)/scan/take-out-view.ts")).toContain(
      "That place is gone. Close this and scan the label again.",
    );
    expect(read("src/components/scan/take-out-sheet.tsx")).toContain(
      "How many to take out",
    );
    expect(read("src/components/scan/take-out-sheet.tsx")).toContain(
      "Where it comes from",
    );
  });

  it("says what a take whose sheet was closed does, the reader's exception and the limits", () => {
    const text = amendment(54);
    expect(text).toContain(
      "a label slid into the square just as a sheet closes can be held and then needs a tap",
    );
    expect(text).toContain(
      "A take still on its way when the sheet is closed goes on: when its answer is a success within the 20 seconds an answer may take, the same green pop-up with Undo says it",
    );
    expect(text).toContain(
      "when a sheet is open then, or a lookup is waiting whose sheet opens a moment later (the label scanned again while the take was on its way), the pop-up is drawn beneath it and the person may not have seen it, so the key is kept for two minutes as after an unknown answer",
    );
    expect(text).toContain(
      "when nothing is open and no lookup is waiting the pop-up is seen, the key is spent as after any known answer",
    );
    expect(text).toContain(
      "Undo on that pop-up ends the two minutes at the press, whatever Undo's own answer turns out to be: a person who pressed it has seen the take",
    );
    expect(text).toContain(
      "a take that was put back is never answered as taken",
    );
    expect(text).toContain(
      "Put away's pop-up Undo does the same: focus goes back to the typed field when its sheet began there",
    );
    expect(text).toContain(
      "Those were put back since. Press Take out again to take them.",
    );
    expect(text).toContain(
      "Those were taken back since. Press Add again to add them.",
    );
    expect(text).toContain(
      "A tap or a click in the number field selects the number, in WebKit as in Chrome, so the first digit typed replaces it",
    );
    expect(text).toContain(
      'A label whose lookup is still running is refused again, as in every mode, with "Already looking that one up."',
    );
    expect(text).toContain(
      "A refusal or an unknown answer that comes after the sheet is gone shows nothing",
    );
    expect(text).toContain(
      "while a take or an Undo has not been answered the next label's lookup waits for it",
    );
    expect(text).toContain(
      "the waiting lookup gives up after its own 20 seconds",
    );
    expect(text).toContain(
      "Undo's answer that comes after a newer pop-up is shown only if it is an error",
    );
    expect(text).toContain("Put away's number is held the same way");
    expect(text).toContain(
      "so a press can never send a number the screen does not show",
    );
    expect(recipe("7.46 Take out sheet")).toContain(
      "a label slid into the square just as a sheet closes can be held and then needs a tap",
    );
    expect(recipe("7.46 Take out sheet")).toContain("A scan never takes.");
    expect(screen("M40 Take out")).toContain(
      "A label slid into the square just as the sheet closes counts as already seen and needs a tap",
    );
  });

  it("has the pointers in what it changes, and the words of the amendments it changes", () => {
    expect(amendment(35)).toContain(
      "Toasts stay ink (but the scanner's pop-ups for a stock change it has just made, and their Undo, are green: amendment 54)",
    );
    expect(amendment(45)).toContain(
      "(Take out clears it too since amendment 54.)",
    );
    expect(amendment(45)).toContain(
      "so Take out takes one (Take out: amendment 54)",
    );
    expect(amendment(47)).toContain(
      "(now the Take out sheet's green pop-up, amendment 54)",
    );
    expect(amendment(24)).toContain(
      "(Take out: changed by amendment 54; a tap opens the Take out sheet and nothing is removed until its primary is pressed.)",
    );
    expect(recipe("7.9 Quantity stepper")).toContain("`holdOver`");
    expect(recipe("7.9 Quantity stepper")).toContain(
      "the Take out sheet sets 1, amendment 54",
    );
    expect(recipe("7.14 Label card")).toContain(
      "`OK_BAR` and `ON_OK_BUTTON` of `src/components/ui/toast.tsx`",
    );
    expect(recipe("7.21 Toast")).toContain("- done:");
    expect(recipe("7.21 Toast")).toContain(
      "A toast is green only in the scanner, for a stock change it has just made and its Undo (`done`, amendment 54); every other toast is ink.",
    );
    expect(recipe("7.24 Bottom sheet")).toContain(
      "**Take out.** In Take out the item's sheet is M40 (recipe 7.46, amendment 54)",
    );
    expect(recipe("7.32 Scanner overlay")).toContain(
      "in Take out the Take out sheet, 7.46",
    );
    expect(spec).toContain(
      "on a hit, the dark scan-result bottom sheet (7.24; in Take out the sheet of 7.46)",
    );
    // The constants live where the code has them.
    const toast = read("src/components/ui/toast.tsx");
    expect(toast).toContain("export const OK_BAR");
    expect(toast).toContain("export const ON_OK_BUTTON");
    expect(read("src/components/printing/sent-note.tsx")).toContain("SENT_BAR");
  });

  it("measures M40 and D15, and draws them on the board", () => {
    const m40 = screen("M40 Take out");
    for (const measured of [
      "630 tall (214 to 844)",
      "the footer is 763 to 844 (81 tall)",
      "776 to 828 (52 tall)",
      "552 tall from 16",
      "358 × 60",
      "How it was measured",
    ]) {
      expect(m40, measured).toContain(measured);
    }
    const d15 = screen("D15 Take out");
    for (const measured of [
      "440 wide (500 to 940)",
      "635 tall",
      "89 tall",
      "448 × 60",
      "Measured in the production build at 1440 × 900",
    ]) {
      expect(d15, measured).toContain(measured);
    }
    expect(screens).toContain(
      "M40 and D15 (Take out, design-spec amendment 54) are drawn on the same data, with 40 of the insert in Box 07 / Bag 2.",
    );
    expect(screen("M4 Scan")).toContain(
      "or in Take out the Take out sheet (M40) asks how many.",
    );
    expect(screen("M4 Scan")).toContain(
      "to take several of one part, choose the number in the Take out sheet",
    );
    expect(screen("M31 Put away")).toContain(
      "with Undo over the camera, green (design-spec amendment 54",
    );
    const board = read("design/boards/components.html");
    expect(board).toContain("Take out asks how many · amendment 54");
    expect(board).toContain("Take out · the sheet before the take, two places");
    expect(board).toContain("Take out · the green pop-up above the caption");
    expect(board).toContain(
      "K.7 d · Closed after Add: the green pop-up with Undo over the camera",
    );
    expect(board).not.toContain(
      "K.7 d · Closed after Add: the toast with Undo over the camera",
    );
    expect(spec).toContain("| `boards/components.html` | Board, 1440 × 61402:");
  });

  it("tells the README, the architecture and the API what Take out does now", () => {
    expect(readme).toContain(
      "opens a sheet that asks how many (it starts at 1); nothing is taken until you press Take out.",
    );
    expect(architecture).toContain("so one lookup opens one sheet");
    expect(architecture).toContain(
      "After a lookup the caption says the label was looked up, in every mode",
    );
    expect(architecture).toContain("`takeStockHandler`");
    expect(architecture).not.toContain("`takeOutHandler`");
    expect(architecture).toContain(
      "Put away and Take out clear their typed field after a Find (Take out since amendment 54",
    );
    expect(architecture).toContain(
      "**Take out** (design-spec amendment 54) asks how many.",
    );
    expect(architecture).toContain(
      "a take that answers after its sheet was closed is reported too (within the 20 seconds an answer may take; a later one is not), and keeps its key for two minutes only when a sheet is open at the moment the answer comes",
    );
    expect(architecture).toContain(
      "The pop-up's Undo spends the key at the press",
    );
    expect(architecture).toContain(
      "Those were put back since. Press Take out again to take them.",
    );
    expect(architecture).toContain(
      "Those were taken back since. Press Add again to add them.",
    );
    expect(architecture).toContain("`movementWasUndone`");
    expect(architecture).toContain("The app's server actions go one at a time");
    expect(read("docs/api.md")).toContain(
      "and the scanner's Take out opens its sheet for it.",
    );
    // What the architecture names is in the code.
    for (const [file, name] of [
      ["src/app/(app)/scan/take-out-view.ts", "takeOutView"],
      ["src/app/(app)/scan/handlers.ts", "takeStockHandler"],
      ["src/app/(app)/scan/actions.ts", "takeOutStock"],
      ["src/app/(app)/scan/actions.ts", "takeOutViewAction"],
      ["src/components/scan/take-out-undo.ts", "undoAnswerShown"],
      ["src/components/scan/take-out-model.ts", "undoAnswerShown"],
      ["src/components/ui/quantity-stepper.tsx", "holdOver"],
    ] as const) {
      expect(read(file), `${name} in ${file}`).toContain(name);
    }
  });

  it("names the flow's files and the rules' tests, and they exist", () => {
    const text = amendment(54);
    for (const file of [
      "e2e/63-take-out-sheet.spec.ts",
      "e2e/63-take-out-sheet-desktop.spec.ts",
      "e2e/support/take-out.ts",
      "src/components/scan/take-out-model.test.ts",
      "src/components/scan/take-out-undo.test.ts",
      "src/components/scan/take-out-sheet.test.tsx",
      "src/app/(app)/scan/handlers.take-sheet.test.ts",
    ]) {
      expect(text, file).toContain(
        file.replace(/^.*\/(?=[^/]+\.(test|spec)\.tsx?$)/, ""),
      );
      expect(existsSync(join(root, file)), file).toBe(true);
    }
  });

  it("runs flow 63's phone file in WebKit too, and says so to a contributor and the README reader", () => {
    const config = read("playwright.webkit.config.ts");
    expect(config).toContain("**/63-take-out-sheet.spec.ts");
    expect(config).not.toContain("**/63-take-out-sheet-desktop.spec.ts");
    expect(read("CONTRIBUTING.md")).toContain(
      "`e2e/63-take-out-sheet.spec.ts`",
    );
    expect(amendment(54)).toContain(
      "flow 63's phone file also runs in Playwright's WebKit build (`playwright.webkit.config.ts`)",
    );
    expect(readme).toContain(
      "the Take out sheet that asks how many (its phone flow), were also checked in Playwright's WebKit build on macOS",
    );
    expect(readme).toContain("nothing was checked on an iPhone");
  });

  it("holds no machine path in what it adds", () => {
    for (const [name, text] of [
      ["design-spec", amendment(54) + recipe("7.46 Take out sheet")],
      ["screens", screen("M40 Take out") + screen("D15 Take out")],
      ["architecture", architecture],
      ["README", readme],
    ] as const) {
      expect(text, name).not.toMatch(/\/Users\/|\/private\/tmp|\/home\/[a-z]/);
    }
  });
});
