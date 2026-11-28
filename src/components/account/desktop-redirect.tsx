"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * From 1024 px the sidebar and the settings sub-navigation are on screen, so
 * the phone's list of sections would be a dead end: go to `to` instead. The
 * server cannot know the viewport, so this decides in the browser. On a phone
 * it does nothing.
 */
export function DesktopRedirect({ to }: { to: string }) {
  const router = useRouter();
  useEffect(() => {
    if (window.matchMedia("(min-width: 1024px)").matches) {
      router.replace(to as Route);
    }
  }, [router, to]);
  return null;
}
