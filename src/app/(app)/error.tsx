"use client";

import { unstable_isUnrecognizedActionError } from "next/navigation";
import { UpdateScreen } from "@/components/freshness/update-screen";
import { ErrorScreen } from "@/components/status/error-screen";

/**
 * A crash on a page of this group: what happened in words, and Try again. A
 * page that is from before an update (its server action is unknown to the
 * server) says so and offers Reload instead.
 */
export default function ErrorPage({
  error,
  retry,
}: {
  error: { digest?: string };
  retry: () => void;
}) {
  if (unstable_isUnrecognizedActionError(error)) {
    return <UpdateScreen framed={true} />;
  }
  return (
    <ErrorScreen
      error={error}
      retry={retry}
      framed={true}
      home={{ href: "/inventory", label: "Inventory" }}
    />
  );
}
