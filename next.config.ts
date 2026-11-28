import { randomUUID } from "node:crypto";
import type { NextConfig } from "next";

/**
 * One id per build, the same in the client chunks and the server output, and
 * different in the next build. A page keeps the id of the build it came from;
 * /api/health reports the id of the build that is running; when they differ
 * the page is out of date (src/components/freshness).
 *
 * It is made here, once, and put in the environment, so that every process of
 * the same build (Next runs the config again in its workers) reads the value
 * the first one made. A value already in the environment is kept: it lets a
 * pipeline name its builds. Next replaces process.env.BINDEX_BUILD_ID in both
 * bundles with the value of `env` below.
 */
process.env.BINDEX_BUILD_ID ||= randomUUID();

/**
 * The Content-Security-Policy of a production build, tested against every
 * screen (see SECURITY.md and test/next-config.test.ts):
 *
 * - script-src 'unsafe-inline': Next streams its flight data in inline
 *   scripts, and a nonce cannot be used with Cache Components and prerendered
 *   shells.
 * - script-src 'wasm-unsafe-eval': the scanner's QR decoder is WebAssembly.
 *   It is why the scanner needs iOS 16 or later. No eval, no new Function.
 * - img-src data:, media-src and worker-src 'self': photos and thumbnails come
 *   from /media on the same origin; the camera is a MediaStream (srcObject),
 *   which media-src does not govern; no worker is started, and the app creates
 *   no blob: URLs.
 * - No upgrade-insecure-requests: the app is served over plain HTTP on a home
 *   network as well as through an HTTPS proxy.
 *
 * Production only: the development server needs eval and a websocket.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "media-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

/** The headers for every response. X-Frame-Options stays for old browsers. */
export function securityHeaders(
  env: string | undefined = process.env.NODE_ENV,
) {
  return [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "same-origin" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Permissions-Policy", value: "camera=(self)" },
    ...(env === "production"
      ? [{ key: "Content-Security-Policy", value: CONTENT_SECURITY_POLICY }]
      : []),
  ];
}

const nextConfig: NextConfig = {
  output: "standalone",
  typedRoutes: true,
  poweredByHeader: false,
  env: { BINDEX_BUILD_ID: process.env.BINDEX_BUILD_ID },
  cacheComponents: true,
  // zxing-wasm reads its .wasm from disk at run time (src/server/services/
  // media.ts), so the file tracer cannot see it. Without this the standalone
  // build ships no decoder.
  outputFileTracingIncludes: {
    "/*": ["./node_modules/zxing-wasm/dist/reader/zxing_reader.wasm"],
  },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    // Printed labels carry upper-case URLs (QR alphanumeric mode), so
    // /I/<CODE> must reach the /i/[code] route.
    return [{ source: "/I/:code", destination: "/i/:code" }];
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders() }];
  },
};

export default nextConfig;
