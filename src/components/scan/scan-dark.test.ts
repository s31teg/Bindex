import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "../../..");
const globals = readFileSync(join(root, "src/app/globals.css"), "utf8");
const scan = readFileSync(join(__dirname, "scan-dark.css"), "utf8");

const declarations = (block: string) =>
  [...block.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map(
    (m) => `${m[1]}: ${m[2]?.trim().toLowerCase()}`,
  );

describe("the always-dark scan screen", () => {
  it("uses exactly the dark colour variables of globals.css", () => {
    const dark =
      /@media \(prefers-color-scheme: dark\)\s*{\s*:root\s*{([^}]*)}/.exec(
        globals,
      )?.[1] ?? "";
    const mine = /:root:has\(\[data-scan-screen\]\)\s*{([^}]*)}/.exec(
      scan,
    )?.[1];
    expect(mine).toBeDefined();
    expect(declarations(mine ?? "")).toEqual(declarations(dark));
    expect(declarations(dark).length).toBeGreaterThan(20);
  });

  it("asks for the dark native controls too", () => {
    expect(scan).toContain("color-scheme: dark");
  });
});
