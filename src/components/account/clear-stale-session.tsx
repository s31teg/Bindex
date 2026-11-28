"use client";

import { useEffect } from "react";
import { clearStaleSessionAction } from "@/app/(auth)/login/actions";

/**
 * Rendered on /login when the browser sent a cookie that is not a live
 * session. A Server Component cannot clear a cookie, so this asks the server
 * to, once, as soon as the page is up. Renders nothing.
 */
export function ClearStaleSession() {
  useEffect(() => {
    void clearStaleSessionAction();
  }, []);
  return null;
}
