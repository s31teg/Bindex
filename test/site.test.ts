import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path: string) => readFileSync(join(root, path), "utf8");

/** Every file under site/, as paths relative to the repository root. */
function siteFiles(dir = "site"): string[] {
  return readdirSync(join(root, dir)).flatMap((name) => {
    const path = `${dir}/${name}`;
    return statSync(join(root, path)).isDirectory() ? siteFiles(path) : [path];
  });
}

describe("the Pages workflow file is one GitHub can read", () => {
  const text = read(".github/workflows/pages.yml");
  const lines = text.split("\n");

  // The repository has no YAML parser, so this guards the mistake that has
  // happened in ci.yml: a one-line value that holds a colon followed by a space
  // is not valid YAML, and GitHub then runs no job at all.
  it("writes no one-line value that holds a colon and a space", () => {
    const offending = lines
      .map((line, index) => ({ line, number: index + 1 }))
      .filter(({ line }) => {
        const value = /^\s*(?:-\s+)?[A-Za-z_-]+:\s+(.*)$/.exec(line)?.[1];
        if (value === undefined) return false;
        const plain = value.trim();
        if (/^[|>'"[{#]/.test(plain) || plain === "") return false;
        return /:\s/.test(plain.replace(/\s+#.*$/, ""));
      })
      .map(({ line, number }) => `${number}: ${line.trim()}`);
    expect(offending).toEqual([]);
  });

  it("indents with spaces only, in steps of two", () => {
    expect(text).not.toContain("\t");
    for (const line of lines) {
      const indent = /^ */.exec(line)?.[0].length ?? 0;
      expect(indent % 2, line).toBe(0);
    }
  });

  it("runs on a push to main that touches site/, and by hand", () => {
    expect(text).toMatch(
      /^on:\n {2}push:\n {4}branches:\n {6}- main\n {4}paths:\n {6}- "site\/\*\*"\n {2}workflow_dispatch:/m,
    );
    expect(text).not.toMatch(/pull_request/);
  });

  it("asks for only the permissions the three Pages actions need", () => {
    const block = /^permissions:\n((?: {2}.*\n)+)/m.exec(text)?.[1] ?? "";
    expect(
      block
        .trim()
        .split("\n")
        .map((l) => l.trim()),
    ).toEqual(["contents: read", "pages: write", "id-token: write"]);
    // No job widens them.
    expect(text.match(/^ {4}permissions:/gm) ?? []).toHaveLength(0);
  });

  it("uses the three official actions, publishing the site folder", () => {
    for (const action of [
      "actions/configure-pages@v",
      "actions/upload-pages-artifact@v",
      "actions/deploy-pages@v",
    ]) {
      expect(text, action).toContain(`uses: ${action}`);
    }
    expect(text).toMatch(
      /upload-pages-artifact@v\d+\n\s+with:\n\s+path: site\n/,
    );
    expect(text).toContain("environment:\n      name: github-pages");
    expect(text).toMatch(
      /url: \$\{\{ steps\.deployment\.outputs\.page_url \}\}/,
    );
    // Every action is one of GitHub's own.
    for (const match of text.matchAll(/uses:\s+(\S+)/g)) {
      expect(match[1], match[0]).toMatch(/^actions\//);
    }
  });

  it("has a build job and a deploy job that waits for it, and each step holds a command or an action", () => {
    const jobs = text.slice(text.indexOf("\njobs:\n"));
    expect(jobs.match(/^ {2}[a-z0-9-]+:$/gm)).toEqual([
      "  build:",
      "  deploy:",
    ]);
    // The deploy step is in a job of its own: in the same job as the upload
    // it ran before the artifact could be found (the first run failed so).
    const deploy = jobs.slice(jobs.indexOf("\n  deploy:\n"));
    expect(deploy).toMatch(/^ {4}needs: build$/m);
    expect(deploy).toContain("environment:\n      name: github-pages");
    expect(deploy).not.toContain("upload-pages-artifact");
    expect(jobs.slice(0, jobs.indexOf("\n  deploy:\n"))).not.toContain(
      "deploy-pages",
    );
    const steps = jobs.split(/^ {6}- /m).slice(1);
    expect(steps.length).toBeGreaterThanOrEqual(4);
    for (const step of steps) {
      expect(
        /(^|\n)\s*(?:id:.*\n\s*)?(run|uses):/.test(`\n${step}`),
        step.slice(0, 60),
      ).toBe(true);
    }
  });

  it("runs its steps in order: check out, configure, upload, deploy, with the deployment's id just before deploy", () => {
    const uses = [
      ...text.matchAll(/^ {6}-.*?uses:\s+(\S+)|^ {8}uses:\s+(\S+)/gm),
    ].map((m) => (m[1] ?? m[2]).replace(/@.*/, ""));
    expect(uses).toEqual([
      "actions/checkout",
      "actions/configure-pages",
      "actions/upload-pages-artifact",
      "actions/deploy-pages",
    ]);
    // The step that deploys is the one named "deployment", which the
    // environment's url reads.
    expect(text).toMatch(
      /- id: deployment\n {8}uses: actions\/deploy-pages@v\d+\n?$/,
    );
    expect(text.indexOf("- id: deployment")).toBeGreaterThan(
      text.indexOf("upload-pages-artifact"),
    );
  });

  it("is said, in the documents, to need Pages switched on once by hand, and what to do if the push came first", () => {
    const site = read("docs/site.md");
    expect(site).toContain("GitHub Actions");
    expect(site).toMatch(/once, by hand/);
    expect(site).toContain(".github/workflows/pages.yml");
    // The first push fails at configure-pages, not at the deploy step, and a
    // later change to site/ or a manual run is what publishes.
    expect(site).toContain("configure-pages");
    expect(site).not.toMatch(/the deploy step fails/);
    expect(site).toMatch(/Run workflow/);
    expect(read(".github/workflows/pages.yml")).toMatch(/Run workflow/);
  });
});

describe("the site asks nothing of any other origin", () => {
  const files = siteFiles().filter((f) =>
    [".html", ".js", ".css", ".svg"].includes(extname(f)),
  );

  it("has the files the page needs", () => {
    for (const f of [
      "site/index.html",
      "site/insert/index.html",
      "site/insert/insert.css",
      "site/insert/page.js",
      "site/insert/viewer.js",
      "site/insert/params.js",
      "site/insert/geometry.js",
      "site/insert/stl.js",
      "site/insert/threemf.js",
      "site/gridfinity/index.html",
      "site/gridfinity/gridfinity.css",
      "site/gridfinity/page.js",
      "site/gridfinity/params.js",
      "site/gridfinity/geometry.js",
    ]) {
      expect(existsSync(join(root, f)), f).toBe(true);
    }
  });

  it("holds no web address except links to this repository", () => {
    const found: string[] = [];
    for (const file of files) {
      // A link a person can follow is not a request the page makes: only an
      // <a href> to this repository is let through.
      const text = read(file).replace(
        /<a\b[^>]*\bhref="https:\/\/github\.com\/[^"/]+\/Bindex(?:\/[^"]*)?"/g,
        "<a",
      );
      for (const match of text.matchAll(/(?:https?:)?\/\/[A-Za-z0-9.-]+/g)) {
        // The XML namespaces of an SVG or a 3MF, and the type of a 3MF
        // relationship, are names, not requests.
        const at = match.index ?? 0;
        const context = text.slice(Math.max(0, at - 12), at);
        if (/(?:xmlns(?::\w+)?|Type)="$/.test(context)) continue;
        // A comment's "//" is not an address: only a scheme or a host counts.
        if (match[0].startsWith("//") && !/["'(\s=]$/.test(context)) continue;
        found.push(`${file}: ${match[0]}`);
      }
    }
    expect(found).toEqual([]);
  });

  it("starts no address with a slash, so a project site works under /<repository>/", () => {
    const found: string[] = [];
    for (const file of files.filter((f) => /\.(html|css|js)$/.test(f))) {
      const text = read(file);
      for (const match of text.matchAll(
        /\b(?:href|src|srcset|action|poster)="(\/[^"]*)"|url\(\s*["']?(\/[^)"']*)|from\s+"(\/[^"]*)"|import\(\s*"(\/[^"]*)"/g,
      )) {
        found.push(`${file}: ${match[0]}`);
      }
    }
    expect(found).toEqual([]);
  });

  it("uses no way to talk to the network, to store, or to load code from elsewhere", () => {
    const banned =
      /\b(?:fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource|importScripts|Worker|SharedWorker|ServiceWorker|serviceWorker|localStorage|sessionStorage|indexedDB|document\.cookie|eval|Function)\s*\(|navigator\.serviceWorker|@import|<iframe|<form[^>]*\baction=/;
    const found: string[] = [];
    for (const file of files) {
      const text = read(file)
        // Words in a comment or a sentence are not calls.
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|\s)\/\/.*$/gm, "$1");
      const match = banned.exec(text);
      if (match) found.push(`${file}: ${match[0]}`);
    }
    expect(found).toEqual([]);
  });

  it("loads its scripts, styles and images only from its own folder", () => {
    for (const page of ["site/index.html", "site/insert/index.html"]) {
      const dir = page.replace(/index\.html$/, "");
      const text = read(page);
      const refs = [
        ...text.matchAll(
          /<(?:script|link|img|source)\b[^>]*?\b(?:src|href|srcset)="([^"]+)"/g,
        ),
      ].map((m) => m[1] as string);
      expect(refs.length, page).toBeGreaterThan(2);
      for (const ref of refs) {
        expect(ref, ref).not.toMatch(/^(?:[a-z]+:)?\/\//i);
        expect(
          existsSync(join(root, relative(root, join(root, dir, ref)))),
          `${page} -> ${ref}`,
        ).toBe(true);
      }
      // Scripts are modules of the site itself.
      expect(text).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>\s*\S/);
    }
  });
});

describe("the README says what the page really offers", () => {
  const readme = read("README.md");
  const start = readme.indexOf("## A printable insert for organiser box bins");
  const section = readme.slice(
    start,
    readme.indexOf("\n## ", start + 4) === -1
      ? undefined
      : readme.indexOf("\n## ", start + 4),
  );
  const page = read("site/insert/index.html");

  it("has the section", () => {
    expect(start).toBeGreaterThan(0);
  });

  it("names the two file types, which are the two downloads of the page", () => {
    const buttons = [
      ...page.matchAll(
        /id="download-[a-z0-9]+"[^>]*>\s*Download ([A-Z0-9]+)\s*</g,
      ),
    ].map((m) => m[1]);
    expect(buttons.sort()).toEqual(["3MF", "STL"]);
    for (const kind of buttons) expect(section).toContain(`**${kind}**`);
    // No format the page does not offer.
    expect(section).not.toMatch(/\bSTEP\b|\bOBJ\b|\bIGES\b/);
  });

  it("says it runs in the browser, and what was and was not checked", () => {
    expect(section).toContain("runs in your browser");
    expect(section).toContain("What was checked.");
    expect(section).toContain("What was not.");
    expect(section).toMatch(
      /Nobody on the project has printed a generated file or sliced one/,
    );
    expect(page).toMatch(
      /Nobody on the project has printed a generated file or sliced one/,
    );
  });

  it("points at the page's folder and its document, which exist", () => {
    expect(section).toContain("(site/)");
    expect(section).toContain("(docs/site.md)");
    expect(existsSync(join(root, "docs/site.md"))).toBe(true);
  });
});
