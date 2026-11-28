/**
 * Short codes: six characters of Crockford base32 (0-9 and A-Z without I, L, O
 * and U), about a billion combinations. The code is the identifier in label
 * URLs (`/I/<code>`) and QR payloads. It is not a secret.
 *
 * Shared by server and client: this module must not import Node built-ins
 * (a client import of `node:crypto` makes the bundler ship a large polyfill).
 * Randomness comes from Web Crypto, which Node and every browser provide.
 */

export const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const CODE_LENGTH = 6;

/** Same pattern as the CHECK constraint on public_codes.code. */
export const CODE_PATTERN = /^[0-9A-HJKMNP-TV-Z]{6}$/;

/** A new random code. Unbiased: 32 symbols divide the 256 byte values evenly. */
export function generateCode(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  let code = "";
  for (const byte of bytes) {
    code += CODE_ALPHABET[byte & 31];
  }
  return code;
}

/** True for a canonical code (upper-case, correct alphabet and length). */
export function isValidCode(value: string): boolean {
  return CODE_PATTERN.test(value);
}

/**
 * Forgiving clean-up of typed or read-aloud input: upper-case, I and L become
 * 1, O becomes 0, spaces and hyphens are dropped. It does not check the result;
 * use `parseCode` for that.
 */
export function normaliseCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[\s-]+/g, "")
    .replace(/[IL]/g, "1")
    .replace(/O/g, "0");
}

/** The canonical code for user input, or null if it cannot be one. */
export function parseCode(input: string): string | null {
  const code = normaliseCode(input);
  return isValidCode(code) ? code : null;
}

/**
 * The code in whatever a scanner or a person produced: a bare code ("ab12-cd"),
 * or a label URL such as "https://bindex.example.com/I/AB12CD" (any host, with
 * or without a query string). Returns null when no valid code is found.
 */
export function extractCode(input: string): string | null {
  const text = input.trim();
  const match = /\/i\/([^/?#\s]+)\/?(?:[?#].*)?$/i.exec(text);
  return parseCode(match ? (match[1] ?? "") : text);
}
