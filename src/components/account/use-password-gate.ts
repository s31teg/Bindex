"use client";

import { useCallback, useState } from "react";

type Outcome =
  | { ok: true }
  | { ok: false; error: { fields?: Record<string, string> | undefined } };

/**
 * The password a form sends while sign-in is off, and the server's answer for
 * it. `settle` reads an action's outcome: a `password` field error is kept for
 * the field (and makes it appear), and the typed password is dropped after a
 * failure and after a success, so it never lingers on the page.
 */
export function usePasswordGate() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | undefined>(undefined);

  const settle = useCallback(<T extends Outcome>(outcome: T): T => {
    setPassword("");
    setError(outcome.ok ? undefined : outcome.error.fields?.password);
    return outcome;
  }, []);

  return { password, setPassword, error, settle };
}
