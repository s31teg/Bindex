"use client";

import { ErrorScreen } from "@/components/status/error-screen";

/** A crash on a page of this group: what happened in words, and Try again. */
export default function ErrorPage({
  error,
  retry,
}: {
  error: { digest?: string };
  retry: () => void;
}) {
  return (
    <ErrorScreen
      error={error}
      retry={retry}
      framed={true}
      home={{ href: "/inventory", label: "Inventory" }}
    />
  );
}
