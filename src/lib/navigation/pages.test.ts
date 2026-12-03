import { readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { isAppPagePath } from "./pages";

const APP = fileURLToPath(new URL("../../app", import.meta.url));

/** Every `page.tsx` under src/app, as the route it serves, `[param]` replaced by a sample segment. */
function pageRoutes(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return pageRoutes(path);
    if (entry.name !== "page.tsx") return [];
    const segments = relative(APP, dir)
      .split(sep)
      .filter((segment) => segment !== "" && !/^\(.*\)$/.test(segment))
      .map((segment) => (/^\[.+\]$/.test(segment) ? "A1B2C3" : segment));
    return [`/${segments.join("/")}`];
  });
}

describe("isAppPagePath", () => {
  it("accepts every page of the app", () => {
    for (const path of [
      "/",
      "/inventory",
      "/inventory/new",
      "/inventory/run",
      "/inventory/run/done",
      "/i/7K2Q9X",
      "/i/7K2Q9X/edit",
      "/i/7K2Q9X/movements",
      "/i/0b9f6d1e-1f3c-4a58-9d9c-3d5a1d2f7a10",
      "/I/7K2Q9X",
      "/places",
      "/places/4BQRA3",
      "/places/4BQRA3/grid",
      "/places/4BQRA3/bins",
      "/scan",
      "/check",
      "/check/start",
      "/check/4BQRA3",
      "/check/4BQRA3/review",
      "/labels",
      "/labels/print",
      "/reorder",
      "/more",
      "/settings",
      "/settings/printer",
      "/settings/labels",
      "/settings/reorder",
      "/settings/api",
      "/settings/account",
      "/add",
      "/add/4BQRA3",
    ]) {
      expect(isAppPagePath(path), path).toBe(true);
    }
  });

  it("refuses what is not a page: the API, the MCP endpoint, files, the sign-in pages and typed-in guesses", () => {
    for (const path of [
      "/api/v1/items",
      "/api/health",
      "/mcp",
      "/media/x/full.jpg",
      "/manifest.webmanifest",
      "/favicon.ico",
      "/login",
      "/setup",
      "/enter",
      "/dev/ui",
      "/a/b",
      "/inventory/other",
      "/i",
      "/i/",
      "/i/7K2Q9X/other",
      "/i/7K2Q9X/edit/more",
      "/I/7K2Q9X/edit",
      "/places/4BQRA3/other",
      `/i/${"A".repeat(65)}`,
      "/i/a.b",
      "/inventory/",
      "",
    ]) {
      expect(isAppPagePath(path), JSON.stringify(path)).toBe(false);
    }
  });

  it("accepts every page under src/app but the sign-in pages and the development tools, so a new page cannot be forgotten", () => {
    const routes = pageRoutes(APP).filter(
      (route) =>
        !/^\/(?:login|setup)$/.test(route) && !route.startsWith("/dev/"),
    );
    // The walk found the app (a wrong folder would pass an empty list).
    expect(routes.length).toBeGreaterThan(25);
    expect(routes).toContain("/");
    expect(routes).toContain("/i/A1B2C3/edit");
    for (const route of routes) {
      expect(isAppPagePath(route), route).toBe(true);
    }
  });
});
