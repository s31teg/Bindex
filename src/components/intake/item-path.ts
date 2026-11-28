/**
 * The route of an item's page. Items live at their short code (`/i/<code>`,
 * what a label's QR code opens); the row id works too, for an item that has no
 * code yet.
 */
export function itemPath(item: { id: string; code: string | null }): string {
  return `/i/${item.code ?? item.id}`;
}
