import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { locateZxingFile, ZXING_WASM_URL } from "./wasm";

const root = join(__dirname, "../../..");
const bundled = join(
  root,
  "node_modules/zxing-wasm/dist/reader/zxing_reader.wasm",
);
const served = join(root, "public", ZXING_WASM_URL);

describe("self-hosted decoder", () => {
  it("serves the same bytes as the installed zxing-wasm reader build", () => {
    // Fails after an upgrade of zxing-wasm or barcode-detector until the file is copied again:
    // cp node_modules/zxing-wasm/dist/reader/zxing_reader.wasm public/wasm/
    expect(
      readFileSync(served).equals(readFileSync(bundled)),
      "public/wasm/zxing_reader.wasm differs from node_modules/zxing-wasm/dist/reader/zxing_reader.wasm",
    ).toBe(true);
  });

  it("ships the licence notices of zxing-wasm (MIT) and zxing-cpp (Apache-2.0) beside the binary", () => {
    // Both licences ask for their notice to go with redistributed copies.
    const notice = readFileSync(join(root, "public/wasm/LICENSE"), "utf8");
    const mit = readFileSync(
      join(root, "node_modules/zxing-wasm/LICENSE"),
      "utf8",
    );
    expect(notice).toContain(mit.trim());
    expect(notice).toContain("Copyright (c) 2023 Ze-Zheng Wu");
    expect(notice).toContain("zxing-cpp");
    expect(notice).toContain("Apache License, Version 2.0");
    expect(notice).toContain("https://github.com/zxing-cpp/zxing-cpp");
  });

  it("points the loader at this app, never at a CDN", () => {
    expect(ZXING_WASM_URL.startsWith("/")).toBe(true);
    expect(locateZxingFile("zxing_reader.wasm", "https://cdn.example/")).toBe(
      ZXING_WASM_URL,
    );
    expect(locateZxingFile("other.js", "/base/")).toBe("/base/other.js");
  });

  it("is the reader build, which is what barcode-detector loads", () => {
    const detector = readFileSync(
      join(root, "node_modules/barcode-detector/dist/es/zxing-exported.js"),
      "utf8",
    );
    // The library derives the file name from the bundled variant; if it ever
    // moves to another variant, the copy in public/ must follow.
    expect(detector).toContain("zxing-wasm/dist/es/reader/index.js");
    expect(ZXING_WASM_URL.endsWith("zxing_reader.wasm")).toBe(true);
  });
});
