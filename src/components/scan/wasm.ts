/**
 * Where the browser fetches the barcode decoder from. The file is copied from
 * node_modules/zxing-wasm/dist/reader into public/wasm, so the app never asks a
 * CDN for it (the library's default is jsDelivr). wasm.test.ts fails when the
 * copy differs from the installed package, so an upgrade cannot leave it stale.
 */
export const ZXING_WASM_URL = "/wasm/zxing_reader.wasm";

/**
 * The `locateFile` hook for zxing-wasm: the .wasm file comes from this app;
 * anything else the loader asks for keeps the loader's own prefix.
 */
export function locateZxingFile(path: string, prefix: string): string {
  return path.endsWith(".wasm") ? ZXING_WASM_URL : prefix + path;
}
