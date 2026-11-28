/**
 * A key that makes one tap one movement even if the request is sent twice.
 * `crypto.randomUUID` only exists on secure pages, and the app is often opened
 * over plain http on the home network, so fall back to random digits.
 */
export function makeKey(): string {
  const random = globalThis.crypto?.randomUUID?.();
  if (random) return random;
  return `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}
