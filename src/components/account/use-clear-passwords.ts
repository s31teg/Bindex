import { type RefObject, useEffect } from "react";

/**
 * Empties the password fields of `form` once its action has started. React
 * has already read the form by then. After a successful sign-in the page
 * redirects, and the app keeps the old page mounted but hidden; without this
 * the typed password would stay in that hidden page's field.
 */
export function useClearPasswordsWhilePending(
  form: RefObject<HTMLFormElement | null>,
  pending: boolean,
): void {
  useEffect(() => {
    if (!pending) return;
    for (const input of form.current?.querySelectorAll<HTMLInputElement>(
      "input[type=password]",
    ) ?? []) {
      input.value = "";
    }
  }, [form, pending]);
}
