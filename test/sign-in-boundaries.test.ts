import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The structural promises of the sign-in-off feature, checked as text: the
 * proxy stays free of server code, no screen calls the endpoints that refuse a
 * browser session while sign-in is off, the setting has one writer, and
 * Cloudflare's address appears in one file only.
 */

const ROOT = fileURLToPath(new URL("..", import.meta.url));

function files(dir: string, keep: (path: string) => boolean): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "node_modules" || entry.name === ".next"
        ? []
        : files(path, keep);
    }
    return keep(path) ? [path] : [];
  });
}

const isSource = (path: string) =>
  /\.(ts|tsx)$/.test(path) && !/\.test\.tsx?$/.test(path);

const text = (path: string) => readFileSync(path, "utf8");
const rel = (path: string) => relative(ROOT, path).split("\\").join("/");

describe("src/proxy.ts", () => {
  it("imports nothing from src/server", () => {
    const source = text(join(ROOT, "src", "proxy.ts"));
    const specifiers = [
      ...source.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)["']([^"']+)["']/g),
    ].map((match) => match[1] as string);
    expect(specifiers.length).toBeGreaterThan(0);
    for (const specifier of specifiers) {
      expect(specifier, specifier).not.toMatch(/^@\/server(\/|$)/);
      expect(specifier, specifier).not.toMatch(/^(?:\.\.?\/)+.*server\//);
      expect(specifier, specifier).not.toBe("server-only");
    }
  });
});

describe("client code", () => {
  it("calls no REST endpoint that refuses a browser session while sign-in is off", () => {
    const roots = [join(ROOT, "src", "components"), join(ROOT, "src", "lib")];
    const app = join(ROOT, "src", "app");
    const inScreens = (path: string) =>
      isSource(path) && !rel(path).startsWith("src/app/api/");
    const found = [
      ...roots.flatMap((dir) => files(dir, isSource)),
      ...files(app, inScreens),
    ];
    expect(found.length).toBeGreaterThan(100);
    const forbidden = /\/api\/v1\/(?:settings|printers|tokens)\b/;
    for (const path of found) {
      expect(text(path), rel(path)).not.toMatch(forbidden);
    }
  });
});

describe("the signInOff setting", () => {
  const sources = [
    ...files(join(ROOT, "src"), isSource),
    ...files(join(ROOT, "scripts"), isSource),
  ];

  it("is written only by src/server/auth/sign-in.ts (and cleared at start-up by sign-in-startup.ts)", () => {
    const writers = sources
      .filter((path) =>
        /(?:setSetting|clearSetting)\s*\(\s*[\w.]+\s*,\s*["']signInOff["']/.test(
          text(path),
        ),
      )
      .map(rel);
    expect(writers).toEqual(["src/server/auth/sign-in.ts"]);

    // Raw deletes of app_settings rows by key: the one place that turns it on,
    // and the start-up clean-up. setup.ts deletes its own setup code only.
    const deleters = sources
      .filter((path) =>
        /delete\(\s*appSettings\s*\)|delete from app_settings/i.test(
          text(path),
        ),
      )
      .map(rel)
      .sort();
    expect(deleters).toEqual([
      "src/server/auth/setup.ts",
      "src/server/auth/sign-in-startup.ts",
      "src/server/auth/sign-in.ts",
      "src/server/services/settings.ts",
    ]);
    expect(text(join(ROOT, "src/server/auth/setup.ts"))).not.toMatch(
      /signInOff/,
    );
  });
});

describe("Cloudflare Access", () => {
  it("only cloudflare-access.ts fetches from cloudflareaccess.com", () => {
    const sources = [
      ...files(join(ROOT, "src"), isSource),
      ...files(join(ROOT, "scripts"), isSource),
    ];
    const mentions = sources
      .filter((path) => /cdn-cgi\/access\/certs/.test(text(path)))
      .map(rel);
    expect(mentions).toEqual(["src/server/auth/cloudflare-access.ts"]);
    // And nothing outside it builds a request to the team's host.
    for (const path of sources) {
      if (rel(path) === "src/server/auth/cloudflare-access.ts") continue;
      expect(text(path), rel(path)).not.toMatch(
        /(?:fetch|safeFetch|request)\s*\([^)]*cloudflareaccess\.com/,
      );
    }
  });

  it("goes through the guarded fetch of the supplier store", () => {
    const source = text(join(ROOT, "src/server/auth/cloudflare-access.ts"));
    expect(source).toMatch(/from "@\/server\/services\/store\/safe-fetch"/);
    expect(source).toMatch(/allowHosts:\s*\[config\.teamDomain\]/);
    expect(source).not.toMatch(/\bfetch\(\s*["`']/);
  });
});

describe("every file under src/server", () => {
  it('starts with import "server-only" (the new ones included)', () => {
    for (const path of [
      "src/server/auth/sign-in.ts",
      "src/server/auth/request-addresses.ts",
      "src/server/auth/cloudflare-access.ts",
      "src/server/auth/owner-password.ts",
      "src/server/auth/password-context.ts",
      "src/server/auth/sign-in-startup.ts",
    ]) {
      expect(
        text(join(ROOT, path)).startsWith('import "server-only";'),
        path,
      ).toBe(true);
    }
  });
});
