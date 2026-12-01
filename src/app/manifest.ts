import type { MetadataRoute } from "next";

/**
 * Web app manifest. The colours are the light-theme `bg` token from
 * src/app/globals.css (design/tokens.json); a manifest cannot follow the
 * colour scheme, so the per-scheme theme colours live in the root layout's
 * viewport export.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Bindex",
    short_name: "Bindex",
    description:
      "Self-hosted workshop inventory: parts in organiser boxes, tools in cabinets, and QR labels.",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ededed",
    theme_color: "#ededed",
    // Long-press the Home Screen icon: straight into the scanner's mode.
    shortcuts: [
      { name: "Take out", url: "/scan?mode=take-out" },
      { name: "Count", url: "/scan?mode=count" },
      { name: "Put away", url: "/scan?mode=put-away" },
    ],
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
