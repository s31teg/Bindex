/** True when an opening tag carries the boolean `disabled` attribute (not just a `disabled:` class). */
export function isDisabled(tag: string | undefined): boolean {
  return /\sdisabled(?:=""|[\s>])/.test(tag ?? "");
}

/** True when an opening tag carries aria-disabled="true" (focusable but inert). */
export function isAriaDisabled(tag: string | undefined): boolean {
  return /\saria-disabled="true"/.test(tag ?? "");
}

/**
 * The `data-size` of every button or link inside a sheet's or dialog's footer
 * (`data-modal-footer`), in document order, from rendered markup.
 */
export function footerSizes(html: string): string[] {
  const sizes: string[] = [];
  for (const footer of html.matchAll(
    /data-modal-footer=""[^>]*>([\s\S]*?)<\/div>/g,
  )) {
    for (const tag of (footer[1] ?? "").matchAll(
      /<(?:button|a)\b[^>]*\sdata-size="(md|lg)"/g,
    )) {
      sizes.push(tag[1] ?? "");
    }
  }
  return sizes;
}
