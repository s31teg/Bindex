import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "./manifest";

const root = process.cwd();

describe("web app manifest", () => {
  const m = manifest();

  it("installs as a standalone app named Bindex", () => {
    expect(m.name).toBe("Bindex");
    expect(m.short_name).toBe("Bindex");
    expect(m.display).toBe("standalone");
    expect(m.start_url).toBe("/");
    expect(m.description).toBeTruthy();
  });

  it("offers Home Screen shortcuts that open the scanner in Take out, Count and Put away, in that order", () => {
    const shortcuts = m.shortcuts ?? [];
    expect(shortcuts.map((s) => s.name)).toEqual([
      "Take out",
      "Count",
      "Put away",
    ]);
    expect(shortcuts.map((s) => s.url)).toEqual([
      "/scan?mode=take-out",
      "/scan?mode=count",
      "/scan?mode=put-away",
    ]);
  });

  it("takes its colours from the light bg token", () => {
    const css = readFileSync(join(root, "src/app/globals.css"), "utf8");
    const bg = /--bg:\s*(#[0-9a-f]{6})/i.exec(css)?.[1]?.toLowerCase();
    expect(bg).toBeTruthy();
    expect(m.background_color?.toLowerCase()).toBe(bg);
    expect(m.theme_color?.toLowerCase()).toBe(bg);
  });

  it("lists 192, 512 and a maskable 512 icon that exist on disk", () => {
    const icons = m.icons ?? [];
    const find = (sizes: string, purpose: string) =>
      icons.find((i) => i.sizes === sizes && i.purpose === purpose);
    for (const icon of [
      find("192x192", "any"),
      find("512x512", "any"),
      find("512x512", "maskable"),
    ]) {
      expect(icon).toBeTruthy();
      expect(icon?.type).toBe("image/png");
      expect(existsSync(join(root, "public", icon?.src ?? "missing"))).toBe(
        true,
      );
    }
  });
});

describe("icon files", () => {
  it.each([
    "src/app/icon.svg",
    "src/app/favicon.ico",
    "src/app/apple-icon.png",
    "public/brand/lockup.svg",
    "public/brand/lockup-dark.svg",
  ])("%s exists", (file) => {
    expect(existsSync(join(root, file))).toBe(true);
  });
});
