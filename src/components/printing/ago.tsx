"use client";

import { useNow } from "@/components/clock";
import { ageWords } from "./printer-state";

/**
 * "just now", "5 min ago": how long ago `iso` was. Its first render counts from
 * `renderedAt`, the time the server rendered at, so hydration finds the text
 * the server wrote; once hydrated it counts from the browser's clock.
 */
export function Ago({
  iso,
  renderedAt,
}: {
  iso: string | null;
  renderedAt: string;
}) {
  return ageWords(iso, useNow(renderedAt));
}
