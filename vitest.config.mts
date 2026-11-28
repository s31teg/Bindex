import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const fromRoot = (path: string) =>
  fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^server-only$/,
        replacement: fromRoot("./test/stubs/server-only.ts"),
      },
      { find: /^@\//, replacement: `${fromRoot("./src")}/` },
    ],
  },
  test: {
    environment: "node",
    globalSetup: ["./test/helpers/global-setup.ts"],
    // Booting PGlite and applying migrations takes a moment per test file.
    testTimeout: 30_000,
    hookTimeout: 120_000,
    include: [
      "src/**/*.test.ts",
      // Component and page tests render with react-dom/server in the node
      // environment; behaviour that needs no DOM lives in pure modules.
      "src/**/*.test.tsx",
      "scripts/**/*.test.ts",
      "test/**/*.test.ts",
    ],
    passWithNoTests: false,
  },
});
