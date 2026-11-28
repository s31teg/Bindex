/** Joins class names, skipping falsy values. Callers avoid conflicting utilities. */
export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}
