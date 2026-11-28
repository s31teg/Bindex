/** True when an opening tag carries the boolean `disabled` attribute (not just a `disabled:` class). */
export function isDisabled(tag: string | undefined): boolean {
  return /\sdisabled(?:=""|[\s>])/.test(tag ?? "");
}

/** True when an opening tag carries aria-disabled="true" (focusable but inert). */
export function isAriaDisabled(tag: string | undefined): boolean {
  return /\saria-disabled="true"/.test(tag ?? "");
}
