import type { Metadata, Viewport } from "next";
import { ScrollKeeper } from "@/components/back/scroll-keeper";
import { FreshnessNotice } from "@/components/freshness/freshness-notice";
import { archivo, martianMono } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Bindex", template: "%s · Bindex" },
  description:
    "Self-hosted workshop inventory: parts in organiser boxes, tools in cabinets, and QR labels.",
  applicationName: "Bindex",
  // Add to Home Screen on iOS: standalone and named "Bindex". The status bar
  // is "default" (opaque, text colour follows the system theme). Not
  // "black-translucent": that paints white clock and battery over the light
  // page background (#EDEDED) and lets scrolled content pass under the inset.
  appleWebApp: {
    capable: true,
    title: "Bindex",
    statusBarStyle: "default",
  },
  formatDetection: { telephone: false, email: false, address: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ededed" },
    { media: "(prefers-color-scheme: dark)", color: "#0e0f12" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${archivo.variable} ${martianMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {children}
        <FreshnessNotice />
        <ScrollKeeper />
      </body>
    </html>
  );
}
