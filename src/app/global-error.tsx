"use client";

import "./globals.css";
import { StatusScreen } from "@/components/status/status-screen";
import { Button } from "@/components/ui";
import { archivo, martianMono } from "./fonts";

/**
 * The last resort: the root layout itself failed. It replaces the layout, so it
 * brings its own document, styles and fonts, and uses a plain link out rather
 * than a router that may be what broke.
 */
export default function GlobalError({
  error,
  retry,
}: {
  error: { digest?: string };
  retry: () => void;
}) {
  return (
    <html
      lang="en"
      className={`${archivo.variable} ${martianMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <StatusScreen
          title="Something went wrong"
          reference={error.digest}
          action={
            <Button variant="secondary" onClick={() => retry()}>
              Try again
            </Button>
          }
        >
          Bindex could not start this page. Try again; if it keeps happening,
          check that the app and its database are running, and read the app's
          log (docker compose logs app).
        </StatusScreen>
      </body>
    </html>
  );
}
