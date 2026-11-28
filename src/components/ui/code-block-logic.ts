/** How long the Copy button reads "Copied" after a successful copy. */
export const COPIED_MS = 2000;

/** The polite announcement for a copy: spoken once when it succeeds, empty otherwise. */
export function copyAnnouncement(copied: boolean): string {
  return copied ? "Copied to clipboard" : "";
}

/**
 * Writes `text` with the given clipboard function. Resolves true on success
 * and false when the write is refused (no permission, no secure context): the
 * button then stays "Copy" and nothing is announced.
 */
export async function copyText(
  writeText: (text: string) => Promise<void>,
  text: string,
): Promise<boolean> {
  try {
    await writeText(text);
    return true;
  } catch {
    return false;
  }
}
