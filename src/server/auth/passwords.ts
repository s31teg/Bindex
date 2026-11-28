import "server-only";
import * as nodeCrypto from "node:crypto";
import { promisify } from "node:util";

/**
 * Password hashing with a memory-hard function from node:crypto and no
 * dependencies: argon2id where the running Node provides `crypto.argon2`
 * (24.7 and later), scrypt otherwise.
 *
 * The stored string is self-describing, in the PHC style:
 *
 *   $argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>
 *   $scrypt$n=32768,r=8,p=1$<salt>$<hash>
 *
 * (salt and hash are unpadded base64). Verification reads the algorithm and
 * parameters from the string, so raising the parameters later does not lock
 * anyone out; `needsRehash` says when a successful login should store a fresh
 * hash.
 */

const ARGON2_VERSION = 19;
const SALT_BYTES = 16;
const KEY_BYTES = 32;

/** Upper bound on accepted password length (bytes), so a request cannot burn CPU on a huge input. */
export const MAX_PASSWORD_BYTES = 1024;

/** OWASP's minimum argon2id recommendation: 19 MiB, 2 passes, 1 lane. */
const ARGON2_PARAMS = { m: 19_456, t: 2, p: 1 } as const;
/** OWASP's scrypt recommendation: N = 2^15, r = 8, p = 1 (32 MiB). */
const SCRYPT_PARAMS = { n: 32_768, r: 8, p: 1 } as const;

type Argon2Fn = (
  algorithm: "argon2id",
  parameters: {
    message: Buffer;
    nonce: Buffer;
    parallelism: number;
    tagLength: number;
    memory: number;
    passes: number;
  },
  callback: (error: Error | null, key: Buffer) => void,
) => void;

const argon2: Argon2Fn | undefined =
  typeof (nodeCrypto as { argon2?: unknown }).argon2 === "function"
    ? ((nodeCrypto as unknown as { argon2: Argon2Fn }).argon2 as Argon2Fn)
    : undefined;

const scrypt = promisify(nodeCrypto.scrypt) as (
  password: Buffer,
  salt: Buffer,
  keylen: number,
  options: nodeCrypto.ScryptOptions,
) => Promise<Buffer>;

/** The algorithm new hashes use on this runtime. */
export function preferredAlgorithm(): "argon2id" | "scrypt" {
  return argon2 ? "argon2id" : "scrypt";
}

const b64 = (buffer: Buffer) => buffer.toString("base64").replace(/=+$/, "");
const fromB64 = (value: string) => Buffer.from(value, "base64");

function deriveArgon2(
  password: Buffer,
  salt: Buffer,
  params: { m: number; t: number; p: number },
  length: number,
): Promise<Buffer> {
  const fn = argon2;
  if (!fn) {
    return Promise.reject(
      new Error("argon2 is not available on this Node.js version"),
    );
  }
  return new Promise((resolve, reject) => {
    fn(
      "argon2id",
      {
        message: password,
        nonce: salt,
        parallelism: params.p,
        tagLength: length,
        memory: params.m,
        passes: params.t,
      },
      (error, key) => (error ? reject(error) : resolve(key)),
    );
  });
}

function deriveScrypt(
  password: Buffer,
  salt: Buffer,
  params: { n: number; r: number; p: number },
  length: number,
): Promise<Buffer> {
  return scrypt(password, salt, length, {
    N: params.n,
    r: params.r,
    p: params.p,
    maxmem: 128 * params.n * params.r + 8 * 1024 * 1024,
  });
}

type Parsed =
  | {
      algorithm: "argon2id";
      params: { m: number; t: number; p: number };
      salt: Buffer;
      hash: Buffer;
    }
  | {
      algorithm: "scrypt";
      params: { n: number; r: number; p: number };
      salt: Buffer;
      hash: Buffer;
    };

function parseParams(text: string | undefined): Record<string, number> | null {
  if (!text) return null;
  const out: Record<string, number> = {};
  for (const pair of text.split(",")) {
    const [key, value] = pair.split("=");
    if (!key || !value || !/^\d{1,9}$/.test(value)) return null;
    out[key] = Number(value);
  }
  return out;
}

function parse(stored: string): Parsed | null {
  const parts = stored.split("$");
  // "" , algorithm, [v=19,] params, salt, hash
  if (parts[0] !== "") return null;
  const algorithm = parts[1];
  if (algorithm === "argon2id" && parts.length === 6) {
    if (parts[2] !== `v=${ARGON2_VERSION}`) return null;
    const p = parseParams(parts[3]);
    if (!p || !p.m || !p.t || !p.p) return null;
    const salt = fromB64(parts[4] ?? "");
    const hash = fromB64(parts[5] ?? "");
    if (salt.length < 8 || hash.length < 16) return null;
    return { algorithm, params: { m: p.m, t: p.t, p: p.p }, salt, hash };
  }
  if (algorithm === "scrypt" && parts.length === 5) {
    const p = parseParams(parts[2]);
    if (!p || !p.n || !p.r || !p.p) return null;
    const salt = fromB64(parts[3] ?? "");
    const hash = fromB64(parts[4] ?? "");
    if (salt.length < 8 || hash.length < 16) return null;
    return { algorithm, params: { n: p.n, r: p.r, p: p.p }, salt, hash };
  }
  return null;
}

function toBuffer(password: string): Buffer {
  const buffer = Buffer.from(password, "utf8");
  if (buffer.length > MAX_PASSWORD_BYTES) {
    throw new RangeError(`password is longer than ${MAX_PASSWORD_BYTES} bytes`);
  }
  return buffer;
}

/** Hashes a password with a fresh random salt. */
export async function hashPassword(password: string): Promise<string> {
  const message = toBuffer(password);
  const salt = nodeCrypto.randomBytes(SALT_BYTES);
  if (argon2) {
    const { m, t, p } = ARGON2_PARAMS;
    const hash = await deriveArgon2(message, salt, ARGON2_PARAMS, KEY_BYTES);
    return `$argon2id$v=${ARGON2_VERSION}$m=${m},t=${t},p=${p}$${b64(salt)}$${b64(hash)}`;
  }
  const { n, r, p } = SCRYPT_PARAMS;
  const hash = await deriveScrypt(message, salt, SCRYPT_PARAMS, KEY_BYTES);
  return `$scrypt$n=${n},r=${r},p=${p}$${b64(salt)}$${b64(hash)}`;
}

/**
 * Checks a password against a stored hash in constant time. Anything that is
 * not a hash this module can read (including an over-long password) is simply
 * a non-match.
 */
export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const parsed = parse(stored);
  if (!parsed) return false;
  let message: Buffer;
  try {
    message = toBuffer(password);
  } catch {
    return false;
  }
  let actual: Buffer;
  try {
    actual =
      parsed.algorithm === "argon2id"
        ? await deriveArgon2(
            message,
            parsed.salt,
            parsed.params,
            parsed.hash.length,
          )
        : await deriveScrypt(
            message,
            parsed.salt,
            parsed.params,
            parsed.hash.length,
          );
  } catch {
    return false;
  }
  return (
    actual.length === parsed.hash.length &&
    nodeCrypto.timingSafeEqual(actual, parsed.hash)
  );
}

/**
 * True when a stored hash should be replaced after a successful login: it is
 * unreadable, uses a different algorithm from the one preferred on this
 * runtime, or was made with weaker parameters than today's.
 */
export function needsRehash(stored: string): boolean {
  const parsed = parse(stored);
  if (!parsed) return true;
  if (parsed.algorithm !== preferredAlgorithm()) return true;
  if (parsed.algorithm === "argon2id") {
    return (
      parsed.params.m < ARGON2_PARAMS.m ||
      parsed.params.t < ARGON2_PARAMS.t ||
      parsed.params.p !== ARGON2_PARAMS.p ||
      parsed.hash.length < KEY_BYTES
    );
  }
  return (
    parsed.params.n < SCRYPT_PARAMS.n ||
    parsed.params.r < SCRYPT_PARAMS.r ||
    parsed.params.p !== SCRYPT_PARAMS.p ||
    parsed.hash.length < KEY_BYTES
  );
}

let dummyHash: Promise<string> | undefined;

/**
 * Spends the time of a real verification. Call it when a login names an
 * unknown user, so response time does not reveal which usernames exist.
 */
export async function verifyAgainstDummy(password: string): Promise<false> {
  dummyHash ??= hashPassword("bindex-timing-equaliser");
  await verifyPassword(password, await dummyHash);
  return false;
}
